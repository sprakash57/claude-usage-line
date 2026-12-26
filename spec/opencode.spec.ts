import { describe, expect, test } from 'bun:test'
import type { ModelInfo, OpenCodeClient, ProviderInfo, SessionContextUsageInfo, UsageLimitsInfo } from '@opencode/client'
import { cacheReading, commonReadings, compactionPct, durationMs, loadedReading, usageLimits } from '../opencode/readings'
import { initialUsage, updateUsage } from '../opencode/usage'
import { beat, emptyPresence, leave, STALE_MS, sweep, waiting } from '../opencode/presence'

const usage = (overrides: Partial<SessionContextUsageInfo> = {}): SessionContextUsageInfo => ({
  sessionID: 'ses_one',
  throughSeq: 1,
  compacted: false,
  compactionCount: 0,
  estimatedTotal: 17_000,
  window: { measured: 17_000, limit: 100_000, compactionTrigger: 85_000, lastOutput: 0, lastReasoning: 0 },
  cache: { last: { input: 500, cacheRead: 18_000, cacheWrite: 1_500 }, session: { input: 500, cacheRead: 18_000, cacheWrite: 1_500 }, misses: 0 },
  media: { count: 0, bytes: 0 },
  prompt: { source: 'live', system: [], tools: [] },
  buckets: [],
  steps: [],
  ...overrides,
})

describe('OpenCode usage snapshots', () => {
  const now = new Date(2026, 11, 20, 12, 0).getTime()
  const model = { providerID: 'anthropic', id: 'claude-sonnet' }
  const modelInfo = {
    id: model.id, modelID: model.id, providerID: model.providerID, name: 'Claude',
    capabilities: { tools: true, input: ['text'], output: ['text'] }, variants: [],
    cost: [{ input: 3, output: 15, cache: { read: 0.3, write: 3.75 } }],
    status: 'active', enabled: true, limit: { context: 200_000, output: 8_000 },
    time: { released: now },
  } satisfies ModelInfo
  const provider = {
    id: model.providerID, name: 'Anthropic', activation: 'enabled', package: '@opencode/ai/providers/anthropic',
    settings: { cache: { ttl: '5m' as const } },
  } satisfies ProviderInfo
  const fakeClient = (priced = true) => ({
    session: {
      get: async () => ({
        id: 'ses_one', projectID: 'p', cost: 2.5, tokens: { input: 1, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: now, updated: now }, location: { directory: '/project' }, model,
      }),
    },
    experimental: {
      usage: { limits: async () => ({ location: { directory: '/project' }, data: null }) },
      session: {
        contextUsage: async () => usage({ buckets: [{ id: 'skills', tokens: 100, count: 2, items: [] }] }),
        stats: async () => ({ cost: 7.4 }),
      },
    },
    model: { list: async () => ({ data: [{ ...modelInfo, cost: priced ? modelInfo.cost : [] }] }) },
    provider: { list: async () => ({ data: [provider] }) },
  }) as unknown as OpenCodeClient

  test('priced sessions show daily estimate, context, loaded skills and cache', async () => {
    const state = initialUsage({})
    await updateUsage(fakeClient(), 'ses_one', state, { now: () => now, responded: true })
    const result = await updateUsage(fakeClient(), 'ses_one', state, { now: () => now + 60_000, responded: true })
    expect(result.text).toBe('🟢 compact 20% · $7.40 today · 🟢 cache 90% 5m · 2 skills · 0 mem')
  })

  test('free or subscription-priced models are not assigned a pay-per-token bill', async () => {
    const result = await updateUsage(fakeClient(false), 'ses_one', initialUsage({}), { now: () => now })
    expect(result.text).toBe('⚪ 5h – · ⚪ wk – · 🟢 compact 20% · ⚪ cache – · 2 skills · 0 mem')
  })
})

describe('OpenCode readings', () => {
  test('compaction uses the actual trigger rather than the full model window', () => {
    expect(compactionPct(usage())).toBe(20)
    expect(compactionPct(usage({ window: { measured: 1, limit: 0, lastOutput: 0, lastReasoning: 0 } }))).toBeUndefined()
  })

  test('cache follows shared rules, but only counts down when a TTL is known', () => {
    const u = usage()
    expect(cacheReading(u, 1, false, 0, 300_000).level).toBe('unknown')
    expect(cacheReading(u, 2, false, 60_000, 300_000)).toEqual({ level: 'green', hitPct: 90, warmMs: 240_000 })
    expect(cacheReading(u, 2, true, 60_000, 300_000).warmMs).toBeUndefined()
    expect(cacheReading(u, 2, false, 300_000, 300_000).level).toBe('amber')
    expect(cacheReading(u, 2, false, 60_000).warmMs).toBeUndefined()
  })

  test('loaded instruction and skill tokens share the context pressure warning', () => {
    const buckets = [
      { id: 'skills' as const, tokens: 3_000, count: 7, items: [] },
      { id: 'baseline' as const, tokens: 18_000, count: 2, items: [] },
    ]
    expect(loadedReading(usage({ buckets }))).toEqual({ skills: 7, memory: 2, level: 'amber' })
  })

  test('Go exposes rolling, weekly and monthly limits; only picked budgets appear', () => {
    const at = Date.parse('2026-12-21T00:00:00Z')
    const meter = (percent: number) => ({ percent, limited: false, resetsAt: at })
    const budget = (picked: boolean) => ({ id: 'b', limit: 100, spent: 25, scope: 'combined' as const, per: 'set' as const, coverage: 'all' as const, models: [], vendors: [], picked, shared: false, resetsAt: at })
    const info: UsageLimitsInfo = {
      workspace: { id: 'w', usageURL: 'https://example.test' },
      go: { rolling: meter(10), weekly: meter(20), monthly: meter(30) },
      budgets: [budget(true), budget(false), { ...budget(true), vendors: ['other'] }],
    }
    expect(usageLimits(info, { providerID: 'opencode-go', id: 'kimi-k3' })).toEqual([
      { kind: 'five_hour', percentUsed: 10, resetsAt: at },
      { kind: 'seven_day', percentUsed: 20, resetsAt: at },
      { kind: 'monthly', percentUsed: 30, resetsAt: at },
      { kind: 'spend_limit', percentUsed: 25, resetsAt: at },
    ])
    expect(usageLimits(info, { providerID: 'anthropic', id: 'claude-sonnet' })).toEqual([
      { kind: 'spend_limit', percentUsed: 25, resetsAt: at },
    ])
    expect(usageLimits(info, { providerID: 'ollama', id: 'local' })).toEqual([
      { kind: 'spend_limit', percentUsed: 25, resetsAt: at },
    ])
    expect(usageLimits({ ...info, budgets: [{ ...budget(true), vendors: ['other'] }] }, { providerID: 'ollama', id: 'local' })).toEqual([])
    expect(usageLimits(null, { providerID: 'opencode-go', id: 'kimi-k3' })).toEqual([])
  })

  test('API millisecond timestamps become the shared ISO reading format', () => {
    const at = Date.parse('2026-12-21T00:00:00Z')
    const result = commonReadings({ now: at, rateLimits: [{ kind: 'monthly', percentUsed: 25, resetsAt: at }], costUsd: 1, spentToday: 2 })
    expect(result.rateLimits[0].resetsAt).toBe('2026-12-21T00:00:00.000Z')
  })

  test('model cache duration strings are parsed without provider assumptions', () => {
    expect(durationMs('5m')).toBe(300_000)
    expect(durationMs('1.5h')).toBe(5_400_000)
    expect(durationMs('250ms')).toBe(250)
    expect(durationMs('one hour')).toBeUndefined()
  })
})

describe('waiting-session presence', () => {
  test('deduplicates clients by session, excludes the asking client, and expires crashes', () => {
    const p = emptyPresence()
    beat(p, 'a1', 'ses_a', 0)
    beat(p, 'a2', 'ses_a', 0)
    beat(p, 'b1', 'ses_b', 0)
    expect(waiting(p, 'viewer', 0)).toEqual(['ses_a', 'ses_b'])
    expect(waiting(p, 'a1', 0)).toEqual(['ses_b'])
    expect(waiting(p, 'a2', 0)).toEqual(['ses_b'])
    expect(sweep(p, STALE_MS)).toBe(false)
    expect(sweep(p, STALE_MS + 1)).toBe(true)
    expect(waiting(p, 'viewer', STALE_MS + 1)).toEqual([])
  })

  test('switching a client session replaces its old marker and leave clears it', () => {
    const p = emptyPresence()
    beat(p, 'a', 'ses_old', 0)
    beat(p, 'a', 'ses_new', 1)
    expect(waiting(p, 'viewer', 1)).toEqual(['ses_new'])
    leave(p, 'a', 2)
    expect(waiting(p, 'viewer', 2)).toEqual([])
  })
})
