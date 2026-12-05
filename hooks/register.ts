import type { EngineInterface, PluginOptions, Register } from 'claude-code'
import { check, emptyAlerts } from './lib/alerts'
import {
  agentEnded,
  asked,
  count,
  emptyAttention,
  isWaitKey,
  MAIN,
  prune as pruneAttention,
  settled,
  sortWaits,
  waiterOf,
  waitKey,
  type Attention,
} from './lib/attention'
import { cacheTtlMs, evaluateCache, evaluateLoaded } from './lib/extras'
import { emptyTrack, sample, turnsLeft } from './lib/forecast'
import { line, wallText } from './lib/format'
import { dayKey, keysFor, spendKey, staleKeys, sum } from './lib/ledger'
import { DEFAULTS, evaluate, type Config, type Readings } from './lib/verdict'

const REFRESH_MS = 60_000
// how often a waiting session renews its mark for the others
const HEARTBEAT_MS = 15_000
// how often a session looks for others waiting on the person
const WATCH_MS = 5_000

const num = (v: unknown, fallback?: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) ? n : fallback
}

export const readConfig = (o: PluginOptions): Config => ({
  amberPct: num(o.amberPct, DEFAULTS.amberPct)!,
  redPct: num(o.redPct, DEFAULTS.redPct)!,
  compactAmberPct: num(o.compactAmberPct, DEFAULTS.compactAmberPct)!,
  compactRedPct: num(o.compactRedPct, DEFAULTS.compactRedPct)!,
  dailyBudgetUsd: num(o.dailyBudgetUsd),
  alerts: o.alerts === 'off' || o.alerts === 'every' ? o.alerts : DEFAULTS.alerts,
  cacheTtlMin: num(o.cacheTtlMin),
})

// what one load of the module remembers between draws; `register` starts it over
const fresh = (config: Config) => ({
  config,
  alerts: emptyAlerts(),
  attention: emptyAttention(),
  // the key this session's waiting mark stands under, while it does
  markedKey: undefined as string | undefined,
  // other sessions waiting on the person, as last seen
  others: 0,
  fiveHour: emptyTrack(),
  compact: emptyTrack(),
  compactEpoch: 0,
  lastCompact: undefined as number | undefined,
  lastSpend: undefined as number | undefined,
  // the conversation the counts below belong to; /clear starts a new one
  startedAt: undefined as number | undefined,
  responses: 0,
  lastResponseAt: undefined as number | undefined,
  // while a turn runs the cache is being refreshed, so no countdown
  turnActive: false,
  // Claude Code's own cache lifetime choices, read at session start
  ttlEnv: undefined as string | undefined,
  ttlSetting: undefined as unknown,
  warned: false,
  timer: undefined as { cancel: () => void } | undefined,
  heartbeat: undefined as { cancel: () => void } | undefined,
  watch: undefined as { cancel: () => void } | undefined,
  // draws one at a time, so the timer and a turn never race on alert state
  queue: Promise.resolve(),
})

let s = fresh(DEFAULTS)

async function spentToday($: EngineInterface, startedAt: number, usd: number, now: number) {
  if (usd !== s.lastSpend) {
    await $.store.set(spendKey(dayKey(startedAt), await $.session.id()), usd)
    s.lastSpend = usd
  }
  const keys = keysFor(await $.store.keys(), dayKey(now))
  return sum(await Promise.all(keys.map(k => $.store.get(k))))
}

async function draw($: EngineInterface, turnEnded: boolean) {
  // `summary` estimates locally (no API calls) and gives the auto-compact window
  const usage = await $.session.usage({ breakdown: 'summary' })
  const now = await $.clock.now()
  const compactPct = usage.context.breakdown?.percentage
  const costUsd = usage.cost?.usd ?? 0
  const fivePct = usage.rateLimits.find(l => l.kind === 'five_hour')?.percentUsed

  // /clear and compaction both start a conversation the cache has never seen
  const cleared = s.startedAt !== undefined && usage.startedAt !== s.startedAt
  const compacted = compactPct !== undefined && s.lastCompact !== undefined && compactPct < s.lastCompact - 10
  if (cleared || compacted) {
    s.compactEpoch++
    s.responses = 0
    s.lastResponseAt = undefined
    s.compact = emptyTrack()
  }
  s.startedAt = usage.startedAt
  s.lastCompact = compactPct ?? s.lastCompact
  if (turnEnded) {
    s.responses++
    s.lastResponseAt = now
    s.turnActive = false
    s.fiveHour = sample(s.fiveHour, fivePct)
    s.compact = sample(s.compact, compactPct)
  }

  const api = usage.rateLimits.length === 0 && costUsd > 0
  const readings: Readings = {
    now,
    compactPct,
    rateLimits: usage.rateLimits,
    costUsd,
    spentToday: api ? await spentToday($, usage.startedAt, costUsd, now) : 0,
  }
  const v = evaluate(readings, s.config)
  const w = v.wall
  const turns =
    w?.id === 'five_hour' ? turnsLeft(w.value, s.fiveHour) : w?.id === 'compact' ? turnsLeft(w.value, s.compact) : undefined
  const b = usage.context.breakdown
  const last = b?.apiUsage
  const idleMs = s.turnActive || s.lastResponseAt === undefined ? undefined : now - s.lastResponseAt
  const cache = evaluateCache(
    last && { read: last.cache_read_input_tokens, write: last.cache_creation_input_tokens, uncached: last.input_tokens },
    s.responses,
    idleMs,
    cacheTtlMs({
      overrideMin: s.config.cacheTtlMin,
      env: s.ttlEnv,
      setting: s.ttlSetting,
      mode: v.mode,
      overLimit: usage.rateLimits.some(l => l.kind !== 'spend_limit' && l.percentUsed >= 100),
    }),
  )
  const memoryTokens = b?.memoryFiles.reduce((a, m) => a + m.tokens, 0) ?? 0
  const loaded =
    b &&
    evaluateLoaded(b.skills?.totalSkills ?? 0, b.memoryFiles.length, (b.skills?.tokens ?? 0) + memoryTokens, b.rawMaxTokens)
  $.ui.status(line(v, now, turns, { cache, loaded, attention: s.others }))

  const result = check(v.walls, v.wall, s.config.alerts, s.alerts, { day: dayKey(now), compactEpoch: s.compactEpoch })
  s.alerts = result.state
  for (const d of result.due) $.ui.toast(wallText(d, now), { timeoutMs: 8000 })
}

// a failed draw keeps the last line on screen and never reaches the session
function redraw($: EngineInterface, turnEnded: boolean) {
  s.queue = s.queue.then(() => draw($, turnEnded)).catch(err => {
    if (s.warned) return
    s.warned = true
    $.ui.log(`usage-line: draw failed: ${err instanceof Error ? err.message : String(err)}`, { to: 'debug' })
  })
  return s.queue
}

async function readTtl($: EngineInterface) {
  s.ttlEnv = await $.env.get('CLAUDE_CODE_PROMPT_CACHE_TTL').catch(() => undefined)
  s.ttlSetting = await $.settings.read({ key: 'promptCacheTtl' }).catch(() => undefined)
}

async function prune($: EngineInterface) {
  const keys = await $.store.keys()
  const now = await $.clock.now()
  await Promise.all(staleKeys(keys, now).map(k => $.store.delete(k)))
}

// marks this session as waiting while any prompt waits, and unmarks it
// after; a failed write is retried at the next change or heartbeat. The id
// is read each time: after /clear the process goes on under a new one
async function mark($: EngineInterface) {
  const stale = s.markedKey
  if (count(s.attention) > 0) {
    const key = waitKey(await $.session.id())
    if (stale && stale !== key) await $.store.delete(stale)
    await $.store.set(key, { at: await $.clock.now() })
    s.markedKey = key
  } else if (stale) {
    await $.store.delete(stale)
    s.markedKey = undefined
  }
}

async function update($: EngineInterface, next: Attention) {
  if (next === s.attention) return
  s.attention = next
  await mark($).catch(() => {})
}

// counts the other sessions marked as waiting, never this one, and clears
// the marks of sessions that stopped renewing them; redraws on a change
async function watchOthers($: EngineInterface) {
  const keys = (await $.store.keys()).filter(isWaitKey)
  const marks = await Promise.all(keys.map(async k => [k, await $.store.get(k)] as const))
  const { fresh, stale } = sortWaits(marks, waitKey(await $.session.id()), await $.clock.now())
  await Promise.all(stale.map(k => $.store.delete(k)))
  if (fresh === s.others) return
  s.others = fresh
  await redraw($, false)
}

// a failed list keeps the count as it was; the next minute tries again
async function reconcile($: EngineInterface) {
  if (count(s.attention) === 0) return
  const agents = await $.agent.list().catch(() => undefined)
  if (agents) await update($, pruneAttention(s.attention, agents))
}

function tick($: EngineInterface) {
  return reconcile($).then(() => redraw($, false))
}

export const register: Register = (on, options) => {
  s.timer?.cancel()
  s.heartbeat?.cancel()
  s.watch?.cancel()
  s = fresh(readConfig(options))

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    s.timer?.cancel()
    s.timer = $.clock.every(REFRESH_MS, () => tick($))
    s.heartbeat?.cancel()
    s.heartbeat = $.clock.every(HEARTBEAT_MS, () => (count(s.attention) > 0 || s.markedKey ? mark($).catch(() => {}) : undefined))
    s.watch?.cancel()
    s.watch = $.clock.every(WATCH_MS, () => watchOthers($).catch(() => {}))
    await prune($).catch(() => {})
    await readTtl($)
    await redraw($, false)
    return result
  })

  on('session.measure', async ($, e, next) => {
    await redraw($, false)
    return next(e)
  })

  // a subagent's turns run on its own cache and leave the session's as it was
  on('turn.start', async ($, e, next) => {
    if (e.agentId) return next(e)
    s.turnActive = true
    void redraw($, false)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    // a loop whose turn ended waits on nothing
    await update($, agentEnded(s.attention, e.agentId ?? MAIN))
    await redraw($, !e.agentId)
    return result
  })

  // a prompt waits on the person from the ask until its call settles; both
  // hooks only watch, the verdict and the call pass unchanged
  // a failure here must never decide anything: the catch hands back what the
  // hooks beneath settled to, replayed, so nothing runs twice
  on('tool.check', async ($, e, next) => {
    const result = await next(e)
    const waiter = waiterOf(e, result.decision)
    if (waiter && e.tool_use_id) await update($, asked(s.attention, e.tool_use_id, waiter))
    return result
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    try {
      return await next(e)
    } finally {
      if (e.tool_use_id) await update($, settled(s.attention, e.tool_use_id))
    }
  }).catch(($, e, next) => next(e))

  on('session.end', async ($, e, next) => {
    await update($, emptyAttention())
    return next(e)
  })
}
