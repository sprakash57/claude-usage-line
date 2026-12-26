import type { ModelInfo, OpenCodeClient, ProviderInfo } from '@opencode/client'
import { readConfig } from '../hooks/lib/config'
import { emptyTrack, sample, turnsLeft, type Track } from '../hooks/lib/forecast'
import { line, wallText } from '../hooks/lib/format'
import { check, emptyAlerts, type AlertState } from '../hooks/lib/alerts'
import { dayKey } from '../hooks/lib/ledger'
import { evaluate, type Config } from '../hooks/lib/verdict'
import { cacheReading, commonReadings, compactionPct, dayStart, durationMs, loadedReading, usageLimits } from './readings'

export type UsageOptions = { now?: () => number; running?: boolean; responded?: boolean }
type Toast = { message: string; variant: 'warning' | 'error' }
type Reading = Awaited<ReturnType<OpenCodeClient['experimental']['session']['contextUsage']>>

export type UsageState = {
  config: Config
  histories: Map<string, History>
  alerts: Map<string, AlertState>
}

type History = {
  last?: Reading
  responses: number
  lastResponseAt?: number
  compactEpoch: number
  fiveHour: Track
  compact: Track
}

export const initialUsage = (options: Record<string, unknown>): UsageState => ({
  config: readConfig(options),
  histories: new Map(),
  alerts: new Map(),
})

const fresh = (): History => ({ responses: 0, compactEpoch: 0, fiveHour: emptyTrack(), compact: emptyTrack() })

const timeToLive = (config: Config, session: { model?: { providerID: string; id: string } }, models: ModelInfo[], providers: ProviderInfo[]) => {
  if (config.cacheTtlMin !== undefined && config.cacheTtlMin > 0) return config.cacheTtlMin * 60_000
  if (!session.model) return undefined
  const model = models.find(m => m.providerID === session.model!.providerID && m.id === session.model!.id)
  const provider = providers.find(p => p.id === session.model!.providerID)
  return durationMs(model?.settings?.cache?.ttl ?? provider?.settings?.cache?.ttl)
}

export const updateUsage = async (
  client: OpenCodeClient,
  sessionID: string,
  state: UsageState,
  options: UsageOptions = {},
) => {
  const now = (options.now ?? Date.now)()
  const history = state.histories.get(sessionID) ?? fresh()
  state.histories.set(sessionID, history)
  const session = await client.session.get({ sessionID })
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const location = { directory: session.location.directory }
  const [usage, limits, stats, modelResult, providerResult] = await Promise.all([
    client.experimental.session.contextUsage({ sessionID, topItems: 1 }),
    client.experimental.usage.limits({ location }),
    client.experimental.session.stats({ from: dayStart(now), timezone, tools: 'none' }),
    client.model.list({ location }),
    client.provider.list({ location }),
  ])
  const previous = history.last
  const compacted = !!previous && usage.compactionCount > previous.compactionCount
  if (compacted) {
    history.responses = 0
    history.lastResponseAt = undefined
    history.compact = emptyTrack()
    history.compactEpoch++
  }
  const responded = options.responded === true
  if (responded) history.responses++
  if (responded) history.lastResponseAt = now
  const compactPct = compactionPct(usage)
  const rateLimits = session.model ? usageLimits(limits.data, session.model, providerResult.data) : []
  const model = session.model && modelResult.data.find(m => m.providerID === session.model!.providerID && m.id === session.model!.id)
  const priced = model?.cost.some(tier => tier.input > 0 || tier.output > 0) === true
  const costUsd = priced ? session.cost : 0
  const spentToday = priced ? stats.cost : 0
  const verdict = evaluate(commonReadings({ now, compactPct, rateLimits, costUsd, spentToday }), state.config)
  if (responded) {
    history.fiveHour = sample(history.fiveHour, rateLimits.find(l => l.kind === 'five_hour')?.percentUsed)
    history.compact = sample(history.compact, compactPct)
  }
  const named = verdict.wall
  const turns = named?.id === 'five_hour' ? turnsLeft(named.value, history.fiveHour)
    : named?.id === 'compact' ? turnsLeft(named.value, history.compact) : undefined
  const cache = cacheReading(usage, history.responses, options.running === true, history.lastResponseAt === undefined ? undefined : now - history.lastResponseAt, timeToLive(state.config, session, modelResult.data, providerResult.data))
  const text = line(verdict, now, turns, { cache, loaded: loadedReading(usage) })
  const old = state.alerts.get(sessionID) ?? emptyAlerts()
  const alerts = check(verdict.walls, named, state.config.alerts, old, { day: dayKey(now), compactEpoch: history.compactEpoch })
  state.alerts.set(sessionID, alerts.state)
  const toasts: Toast[] = alerts.due.map(wall => ({
    message: wallText(wall, now),
    variant: (wall.level === 'red' ? 'error' : 'warning') as Toast['variant'],
  }))
  history.last = usage
  return { text, toasts, responded, compactPct }
}
