import { expect, mock, test } from 'claude-code/testing'
import type { On, SessionUsage } from 'claude-code'

const NOW = new Date(2026, 9, 28, 13, 43).getTime()
const MIN = 60_000

// stands for the engine: the usage figures, the status line and toasts
const engine = (on: On, usage: () => Partial<SessionUsage>, sessionId = () => 'sess-1') => {
  const lines: (string | undefined)[] = []
  const toasts: string[] = []
  on('session.usage', () => ({
    value: { startedAt: NOW, context: { percent: 22 } as SessionUsage['context'], rateLimits: [], cost: { usd: 0 }, ...usage() },
  }))
  on('session.id', () => ({ value: sessionId() }))
  on('ui.status', (_, e) => {
    lines.push(e.text)
    return { value: undefined }
  })
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  return { lines, toasts }
}

const start = { cwd: '/', surface: 'terminal', isInteractive: true } as const

test('before any response the light is unknown', async ($, on) => {
  mock.clock(on, { now: NOW })
  mock.store(on)
  const { lines, toasts } = engine(on, () => ({}))
  await $.session.start(start)
  expect(lines.at(-1)).toBe('⚪ 5h – · ⚪ wk – · ⚪ compact – · ⚪ cache –')
  expect(toasts).toEqual([])
})

test('a red 5h names the limit, counts down each minute, and toasts once', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  const resetsAt = new Date(NOW + 47 * MIN).toISOString()
  const { lines, toasts } = engine(on, () => ({ rateLimits: [{ kind: 'five_hour', percentUsed: 94, resetsAt }] }))
  await $.session.start(start)
  expect(lines.at(-1)).toBe('🔴 5h 94% ↑10 · resets 14:30 (47m) · ⚪ compact – · ⚪ cache –')

  await clock.advance(MIN)
  expect(lines.at(-1)).toContain('(46m)')
  expect(toasts).toHaveLength(1)
  expect(toasts[0]).toStartWith('5h 94%')
})

test('API sessions add up today across sessions in the store', async ($, on) => {
  mock.clock(on, { now: NOW })
  const store = new Map<string, unknown>([['spend:2026-10-28:other', 4], ['spend:2026-10-01:old', 99]])
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  const { lines } = engine(on, () => ({ cost: { usd: 3.4 } }))
  await $.session.start(start)
  expect(lines.at(-1)).toBe('⚪ compact – · $7.40 today · ⚪ cache –')
  // this session wrote only its own entry, and the month-old one was pruned
  expect(Object.fromEntries(store)).toEqual({ 'spend:2026-10-28:other': 4, 'spend:2026-10-28:sess-1': 3.4 })
})

test('a budget from config turns the light amber', { options: { dailyBudgetUsd: 10 } }, async ($, on) => {
  mock.clock(on, { now: NOW })
  mock.store(on, { 'spend:2026-10-28:other': 4 })
  const { lines } = engine(on, () => ({ cost: { usd: 3.4 } }))
  await $.session.start(start)
  expect(lines.at(-1)).toBe('⚪ compact – · 🟡 $7.40/$10 · ⚪ cache –')
})

test('a failing reading keeps the last line and does not throw', async ($, on) => {
  mock.clock(on, { now: NOW })
  mock.store(on)
  let fail = false
  const { lines } = engine(on, () => {
    if (fail) throw new Error('boom')
    return {}
  })
  await $.session.start(start)
  fail = true
  await $.session.start(start)
  expect(lines.at(-1)).toBe('⚪ 5h – · ⚪ wk – · ⚪ compact – · ⚪ cache –')
})

test('two limits crossing together make one toast', { options: { amberPct: 10 } }, async ($, on) => {
  mock.clock(on, { now: NOW })
  mock.store(on)
  const resetsAt = new Date(NOW + 3 * 60 * MIN).toISOString()
  const { lines, toasts } = engine(on, () => ({
    rateLimits: [{ kind: 'five_hour', percentUsed: 30, resetsAt }, { kind: 'seven_day', percentUsed: 40, resetsAt }],
  }))
  await $.session.start(start)
  expect(lines.at(-1)).toStartWith('🟡 5h 30%')
  expect(lines.at(-1)).toContain('🟡 wk 40%')
  expect(toasts).toHaveLength(1)
  expect(toasts[0]).toStartWith('5h 30%')
})

test('cache, skills and memory come from the breakdown, and the cache counts down when idle', { options: { cacheTtlMin: 5 } }, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  const breakdown = {
    percentage: 12,
    rawMaxTokens: 200_000,
    skills: { totalSkills: 72, includedSkills: 72, tokens: 3_000, skillFrontmatter: [] },
    memoryFiles: [{ path: '/r/CLAUDE.md', type: 'Project', tokens: 900 }, { path: '/u/CLAUDE.md', type: 'User', tokens: 400 }],
    apiUsage: { input_tokens: 500, output_tokens: 80, cache_creation_input_tokens: 20_000, cache_read_input_tokens: 0 },
  }
  const resetsAt = new Date(NOW + 3 * 60 * MIN).toISOString()
  const { lines } = engine(on, () => ({
    context: { percent: 10, window: 200_000, breakdown } as unknown as SessionUsage['context'],
    rateLimits: [{ kind: 'five_hour', percentUsed: 5, resetsAt }],
  }))
  on('turn.complete', () => ({ text: '' }))
  const turn = { answer: 'OK', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' } as const
  await $.session.start(start)
  // a cold start: written, nothing read yet
  await $.turn.complete(turn)
  expect(lines.at(-1)).toEndWith('🟢 compact 12% · ⚪ cache – · 72 skills · 2 mem')
  // a subagent's turn doesn't count
  breakdown.apiUsage = { input_tokens: 500, output_tokens: 80, cache_creation_input_tokens: 1_500, cache_read_input_tokens: 18_000 }
  await $.turn.complete({ ...turn, agentId: 'a1' })
  expect(lines.at(-1)).toEndWith('⚪ cache – · 72 skills · 2 mem')
  await $.turn.complete(turn)
  expect(lines.at(-1)).toEndWith('🟢 cache 90% 5m · 72 skills · 2 mem')
  await clock.advance(3 * MIN)
  expect(lines.at(-1)).toEndWith('🟢 cache 90% 2m · 72 skills · 2 mem')
  await clock.advance(3 * MIN)
  expect(lines.at(-1)).toEndWith('🟡 cache 90% cold · 72 skills · 2 mem')
})

test('on a subscription the cache lives an hour unless Claude Code is told otherwise', async ($, on) => {
  mock.clock(on, { now: NOW })
  mock.store(on)
  const breakdown = {
    percentage: 12, rawMaxTokens: 200_000, memoryFiles: [],
    apiUsage: { input_tokens: 500, output_tokens: 80, cache_creation_input_tokens: 1_500, cache_read_input_tokens: 18_000 },
  }
  const resetsAt = new Date(NOW + 3 * 60 * MIN).toISOString()
  const { lines } = engine(on, () => ({
    context: { percent: 10, window: 200_000, breakdown } as unknown as SessionUsage['context'],
    rateLimits: [{ kind: 'five_hour', percentUsed: 5, resetsAt }],
  }))
  on('turn.complete', () => ({ text: '' }))
  const turn = { answer: 'OK', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' } as const
  await $.session.start(start)
  await $.turn.complete(turn)
  await $.turn.complete(turn)
  expect(lines.at(-1)).toContain('🟢 cache 90% 1h00m')
})

test('promptCacheTtl in settings sets the countdown', async ($, on) => {
  mock.clock(on, { now: NOW })
  mock.store(on)
  on('settings.read', () => ({ value: { promptCacheTtl: '5m' } }))
  const breakdown = {
    percentage: 12, rawMaxTokens: 200_000, memoryFiles: [],
    apiUsage: { input_tokens: 500, output_tokens: 80, cache_creation_input_tokens: 1_500, cache_read_input_tokens: 18_000 },
  }
  const resetsAt = new Date(NOW + 3 * 60 * MIN).toISOString()
  const { lines } = engine(on, () => ({
    context: { percent: 10, window: 200_000, breakdown } as unknown as SessionUsage['context'],
    rateLimits: [{ kind: 'five_hour', percentUsed: 5, resetsAt }],
  }))
  on('turn.complete', () => ({ text: '' }))
  const turn = { answer: 'OK', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' } as const
  await $.session.start(start)
  await $.turn.complete(turn)
  await $.turn.complete(turn)
  expect(lines.at(-1)).toContain('🟢 cache 90% 5m')
})

test('/clear and compaction start the cache count over', async ($, on) => {
  mock.clock(on, { now: NOW })
  mock.store(on)
  const breakdown = {
    percentage: 40, rawMaxTokens: 200_000, memoryFiles: [],
    apiUsage: { input_tokens: 500, output_tokens: 80, cache_creation_input_tokens: 1_500, cache_read_input_tokens: 18_000 },
  }
  let startedAt = NOW
  const resetsAt = new Date(NOW + 3 * 60 * MIN).toISOString()
  const { lines } = engine(on, () => ({
    startedAt,
    context: { percent: 10, window: 200_000, breakdown } as unknown as SessionUsage['context'],
    rateLimits: [{ kind: 'five_hour', percentUsed: 5, resetsAt }],
  }))
  on('turn.complete', () => ({ text: '' }))
  const turn = { answer: 'OK', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' } as const
  await $.session.start(start)
  await $.turn.complete(turn)
  await $.turn.complete(turn)
  expect(lines.at(-1)).toContain('🟢 cache 90%')

  startedAt = NOW + MIN // /clear
  await $.turn.complete(turn)
  expect(lines.at(-1)).toContain('⚪ cache –')
  await $.turn.complete(turn)
  expect(lines.at(-1)).toContain('🟢 cache 90%')

  breakdown.percentage = 8 // compacted
  await $.turn.complete(turn)
  expect(lines.at(-1)).toContain('⚪ cache –')
})

// stands for the engine's verdict: a person is asked only where one can answer
const verdict = (on: On) => on('tool.check', (_, e) => ({ decision: e.approver === 'person' ? 'ask' : 'allow' }) as const)
const prompt = (agentId: string | undefined, tool_use_id: string) =>
  ({ tool: 'Bash', input: { command: 'touch x' }, agentId, tool_use_id, approver: 'person' }) as const
// the call behind that prompt; the harness keeps a tool_use_id a test pins, though the type leaves it out
const call = (agentId: string | undefined, tool_use_id: string) =>
  ({ tool: 'Bash', command: 'touch x', agentId, tool_use_id }) as never
// the store every session on the machine shares, readable by the test
const shared = (on: On) => {
  const store = new Map<string, unknown>()
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => (store.set(e.key, e.value), { value: undefined }))
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  return store
}

test('a prompt marks this session as waiting until its last call settles', async ($, on) => {
  mock.clock(on, { now: NOW })
  const store = shared(on)
  const { lines } = engine(on, () => ({}))
  verdict(on)
  on('tool.call', () => ({ result: 'ok' }) as never)
  await $.session.start(start)

  // the session's own prompt and a subagent's both mark it
  await $.tool.check(prompt(undefined, 'tu1'))
  expect(store.get('wait:sess-1')).toEqual({ at: NOW })
  await $.tool.check(prompt('a1', 'tu2'))

  await $.tool.call(call(undefined, 'tu1'))
  expect(store.has('wait:sess-1')).toBe(true)
  await $.tool.call(call('a1', 'tu2'))
  expect(store.has('wait:sess-1')).toBe(false)
  // its own prompt is behind the dialog: this session's line never shows it
  expect(lines.some(l => l?.includes('need'))).toBe(false)
})

test('a denied or failed call clears the mark too', async ($, on) => {
  mock.clock(on, { now: NOW })
  const store = shared(on)
  engine(on, () => ({}))
  verdict(on)
  on('tool.call', () => {
    throw new Error('denied')
  })
  await $.session.start(start)
  await $.tool.check(prompt('a1', 'tu1'))
  expect(store.has('wait:sess-1')).toBe(true)
  await $.tool.call(call('a1', 'tu1')).catch(() => {})
  expect(store.has('wait:sess-1')).toBe(false)
})

test('the verdict passes through unchanged, and an allow marks nothing', async ($, on) => {
  mock.clock(on, { now: NOW })
  const store = shared(on)
  engine(on, () => ({}))
  verdict(on)
  await $.session.start(start)
  expect(await $.tool.check({ ...prompt('a1', 'tu1'), approver: undefined })).toEqual({ decision: 'allow' })
  expect(store.has('wait:sess-1')).toBe(false)
  expect(await $.tool.check(prompt('a1', 'tu2'))).toEqual({ decision: 'ask' })
  expect(store.has('wait:sess-1')).toBe(true)
})

test('a waiting session refreshes its mark so others can tell it is alive', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const store = shared(on)
  engine(on, () => ({}))
  verdict(on)
  await $.session.start(start)
  await $.tool.check(prompt('a1', 'tu1'))
  await clock.advance(15_000)
  expect(store.get('wait:sess-1')).toEqual({ at: NOW + 15_000 })
})

test('ending the session clears its mark', async ($, on) => {
  mock.clock(on, { now: NOW })
  const store = shared(on)
  engine(on, () => ({}))
  verdict(on)
  on('session.end', () => ({ sessionId: 'sess-1' }))
  await $.session.start(start)
  await $.tool.check(prompt(undefined, 'tu1'))
  await $.session.end({ reason: 'exit' } as never)
  expect(store.has('wait:sess-1')).toBe(false)
})

test("a subagent's ended turn clears its prompt", async ($, on) => {
  mock.clock(on, { now: NOW })
  const store = shared(on)
  engine(on, () => ({}))
  verdict(on)
  on('turn.complete', () => ({ text: '' }))
  await $.session.start(start)
  await $.tool.check(prompt('a1', 'tu1'))
  expect(store.has('wait:sess-1')).toBe(true)
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: true, turnId: 't', reason: 'aborted', agentId: 'a1' })
  expect(store.has('wait:sess-1')).toBe(false)
})

test('a killed agent stops counting by the next minute', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const store = shared(on)
  engine(on, () => ({}))
  verdict(on)
  let status = 'running'
  on('agent.list', () => ({ value: [{ id: 'a1', status, type: 'general-purpose' }] as never }))
  await $.session.start(start)
  await $.tool.check(prompt('a1', 'tu1'))
  await clock.advance(MIN)
  expect(store.has('wait:sess-1')).toBe(true)
  status = 'killed'
  await clock.advance(MIN)
  expect(store.has('wait:sess-1')).toBe(false)
})

test('a failing agent list keeps the mark and the line', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const store = shared(on)
  const { lines } = engine(on, () => ({}))
  verdict(on)
  on('agent.list', () => {
    throw new Error('boom')
  })
  await $.session.start(start)
  await $.tool.check(prompt('a1', 'tu1'))
  await clock.advance(MIN)
  expect(store.has('wait:sess-1')).toBe(true)
  expect(lines.at(-1)).toBe('⚪ 5h – · ⚪ wk – · ⚪ compact – · ⚪ cache –')
})

test('after /clear the mark follows the new session id', async ($, on) => {
  mock.clock(on, { now: NOW })
  const store = shared(on)
  let id = 'sess-1'
  engine(on, () => ({}), () => id)
  verdict(on)
  on('session.end', () => ({ sessionId: id }))
  await $.session.start(start)
  await $.tool.check(prompt(undefined, 'tu1'))
  // /clear ends the conversation; the process goes on under a new id, with no session.start
  await $.session.end({ reason: 'clear' } as never)
  id = 'sess-2'
  await $.tool.check(prompt(undefined, 'tu2'))
  expect([...store.keys()]).toEqual(['wait:sess-2'])
})

test('a failed store write is retried by the heartbeat', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const store = new Map<string, unknown>()
  let down = true
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    if (down) throw new Error('locked')
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.delete', (_, e) => (store.delete(e.key), { value: undefined }))
  engine(on, () => ({}))
  verdict(on)
  await $.session.start(start)
  await $.tool.check(prompt('a1', 'tu1'))
  expect(store.has('wait:sess-1')).toBe(false)
  down = false
  await clock.advance(15_000)
  expect(store.get('wait:sess-1')).toEqual({ at: NOW + 15_000 })
})

test('another session waiting on you shows within 5 s, and goes when it stops', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const store = shared(on)
  const { lines } = engine(on, () => ({}))
  await $.session.start(start)
  expect(lines.at(-1)).toBe('⚪ 5h – · ⚪ wk – · ⚪ compact – · ⚪ cache –')

  store.set('wait:other', { at: NOW })
  await clock.advance(5_000)
  expect(lines.at(-1)).toBe('⚪ 5h – · ⚪ wk – · ⚪ compact – · ⚠ 1 session needs you · ⚪ cache –')
  store.set('wait:third', { at: NOW + 5_000 })
  await clock.advance(5_000)
  expect(lines.at(-1)).toContain('⚠ 2 sessions need you')

  store.delete('wait:other')
  store.delete('wait:third')
  await clock.advance(5_000)
  expect(lines.at(-1)).toBe('⚪ 5h – · ⚪ wk – · ⚪ compact – · ⚪ cache –')
})

test("this session's own mark never counts in its own line", async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const store = shared(on)
  const { lines } = engine(on, () => ({}))
  verdict(on)
  await $.session.start(start)
  await $.tool.check(prompt(undefined, 'tu1'))
  await clock.advance(5_000)
  expect(store.has('wait:sess-1')).toBe(true)
  expect(lines.some(l => l?.includes('need'))).toBe(false)
})

test("a crashed session's stale mark doesn't count and is cleared", async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const store = shared(on)
  const { lines } = engine(on, () => ({}))
  store.set('wait:crashed', { at: NOW - 60_000 })
  await $.session.start(start)
  await clock.advance(5_000)
  expect(lines.some(l => l?.includes('need'))).toBe(false)
  expect(store.has('wait:crashed')).toBe(false)
})

test('a call that throws beneath the watch runs once and still clears the mark', async ($, on) => {
  mock.clock(on, { now: NOW })
  const store = shared(on)
  engine(on, () => ({}))
  verdict(on)
  let runs = 0
  on('tool.call', () => {
    runs++
    throw new Error('boom')
  })
  await $.session.start(start)
  await $.tool.check(prompt('a1', 'tu1'))
  await $.tool.call(call('a1', 'tu1')).catch(() => {})
  expect(runs).toBe(1)
  expect(store.has('wait:sess-1')).toBe(false)
})
