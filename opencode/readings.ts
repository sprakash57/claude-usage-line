import type { ModelRef, ProviderInfo, SessionContextUsageInfo, UsageLimitsInfo } from '@opencode/client'
import { evaluateCache, evaluateLoaded, type Cache, type Loaded } from '../hooks/lib/extras'
import type { Readings } from '../hooks/lib/verdict'

export type RateLimit = {
  kind: string
  percentUsed: number
  resetsAt?: number
}

// OpenCode returns milliseconds, while Claude's shared reading type uses ISO.
export const commonReadings = (r: {
  now: number
  compactPct?: number
  rateLimits: RateLimit[]
  costUsd: number
  spentToday: number
}): Readings => ({
  now: r.now,
  compactPct: r.compactPct,
  rateLimits: r.rateLimits.map(l => ({
    kind: l.kind,
    percentUsed: l.percentUsed,
    resetsAt: l.resetsAt === undefined ? undefined : new Date(l.resetsAt).toISOString(),
  })),
  costUsd: r.costUsd,
  spentToday: r.spentToday,
})

export const compactionPct = (u: SessionContextUsageInfo) => {
  const threshold = u.window.compactionTrigger ?? u.window.limit
  return threshold > 0 ? (100 * u.window.measured) / threshold : undefined
}

export const cacheReading = (
  u: SessionContextUsageInfo,
  responses: number,
  running: boolean,
  idleMs?: number,
  ttlMs?: number,
): Cache => {
  const last = u.cache.last
  return evaluateCache(
    { read: last.cacheRead, write: last.cacheWrite, uncached: last.input },
    responses,
    running || ttlMs === undefined ? undefined : idleMs,
    ttlMs ?? 0,
  )
}

export const loadedReading = (u: SessionContextUsageInfo): Loaded => {
  const skills = u.buckets.find(b => b.id === 'skills')
  const instructions = u.buckets.find(b => b.id === 'baseline')
  const tokens = (skills?.tokens ?? 0) + (instructions?.tokens ?? 0)
  return evaluateLoaded(skills?.count ?? 0, instructions?.count ?? 0, tokens, u.window.limit)
}

export const usageLimits = (
  info: UsageLimitsInfo | null,
  model?: ModelRef,
  providers: readonly ProviderInfo[] = [],
): RateLimit[] => {
  if (!info) return []
  if (!info || !model) return []
  const limits: RateLimit[] = []
  const provider = providers.find(p => p.id === model.providerID)
  const go = model.providerID === 'opencode-go' || (model.providerID === 'opencode' && provider?.canonical === 'opencode-go')
  if (go && info.go) {
    limits.push(
      { kind: 'five_hour', percentUsed: info.go.rolling.percent, resetsAt: info.go.rolling.resetsAt },
      { kind: 'seven_day', percentUsed: info.go.weekly.percent, resetsAt: info.go.weekly.resetsAt },
      { kind: 'monthly', percentUsed: info.go.monthly.percent, resetsAt: info.go.monthly.resetsAt },
    )
  }
  for (const b of info.budgets.filter(b => b.picked && b.limit > 0)) {
    const applies = b.vendors.length === 0 || b.vendors.includes(model.providerID) ||
      b.models.some(m => m.providerID === model.providerID && m.modelID === model.id)
    if (applies) limits.push({ kind: 'spend_limit', percentUsed: (100 * b.spent) / b.limit, resetsAt: b.resetsAt })
  }
  return limits
}

export const dayStart = (now: number) => {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export const durationMs = (value: string | undefined) => {
  const match = /^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/.exec(value ?? '')
  if (!match) return undefined
  const unit = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2] as 'ms' | 's' | 'm' | 'h' | 'd']
  return Number(match[1]) * unit
}
