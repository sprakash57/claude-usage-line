import { describe, expect, test } from 'bun:test'
import { agentEnded, asked, count, emptyAttention, MAIN, prune, settled, sortWaits, waiterOf, waitKey } from '../hooks/lib/attention'

// a subagent's Bash call as tool.check carries it in a session (spike, 2026-11-25)
const check = { tool: 'Bash', agentId: 'a8aab849f8d3dfd21', tool_use_id: 'toolu_01X', approver: 'person' } as const

describe('waiterOf', () => {
  test("a subagent's ask that a person answers waits on them", () => {
    expect(waiterOf(check, 'ask')).toBe('a8aab849f8d3dfd21')
  })

  test("the session's own ask counts too: the main loop waits as 'main'", () => {
    expect(waiterOf({ ...check, agentId: undefined }, 'ask')).toBe(MAIN)
  })

  test('an allow or a deny asks nobody', () => {
    expect(waiterOf(check, 'allow')).toBeUndefined()
    expect(waiterOf(check, 'deny')).toBeUndefined()
  })

  test('an ask nobody can answer (a -p run) waits on no one', () => {
    expect(waiterOf({ ...check, approver: undefined }, 'ask')).toBeUndefined()
  })

  test('a query with no call behind it has nothing to wait on', () => {
    expect(waiterOf({ ...check, tool_use_id: undefined }, 'ask')).toBeUndefined()
  })
})

describe('count', () => {
  test('nothing waiting is zero', () => {
    expect(count(emptyAttention())).toBe(0)
  })

  test('counts agents, not prompts', () => {
    let s = asked(emptyAttention(), 'tu1', 'a1')
    s = asked(s, 'tu2', 'a1')
    s = asked(s, 'tu3', 'a2')
    expect(count(s)).toBe(2)
  })

  test("a settled call stops counting, and an agent's last one takes it off", () => {
    let s = asked(asked(emptyAttention(), 'tu1', 'a1'), 'tu2', 'a1')
    s = settled(s, 'tu1')
    expect(count(s)).toBe(1)
    s = settled(s, 'tu2')
    expect(count(s)).toBe(0)
  })

  test('settling a call that never waited changes nothing', () => {
    const s = asked(emptyAttention(), 'tu1', 'a1')
    expect(settled(s, 'other')).toBe(s)
  })
})

describe('safety net', () => {
  test("an agent's ended turn clears all of its prompts and no one else's", () => {
    let s = asked(asked(asked(emptyAttention(), 'tu1', 'a1'), 'tu2', 'a1'), 'tu3', 'a2')
    s = agentEnded(s, 'a1')
    expect(s.pending).toEqual({ tu3: 'a2' })
  })

  test('agents that ended or left the list stop counting; live ones stay', () => {
    let s = asked(emptyAttention(), 'tu1', 'running')
    s = asked(s, 'tu2', 'killed')
    s = asked(s, 'tu3', 'gone')
    s = asked(s, 'tu4', 'failed')
    s = prune(s, [
      { id: 'running', status: 'running' },
      { id: 'killed', status: 'killed' },
      { id: 'failed', status: 'failed' },
    ])
    expect(s.pending).toEqual({ tu1: 'running' })
  })

  test("the main loop isn't an agent the list knows, so the list never drops it", () => {
    const s = asked(emptyAttention(), 'tu1', MAIN)
    expect(prune(s, [])).toBe(s)
  })

  test('nothing to drop leaves the state as it was', () => {
    const s = asked(emptyAttention(), 'tu1', 'a1')
    expect(prune(s, [{ id: 'a1', status: 'waiting' }])).toBe(s)
    expect(agentEnded(s, 'other')).toBe(s)
  })
})

test("a session's waiting mark has its own key, apart from the spend ledger's", () => {
  expect(waitKey('sess-1')).toBe('wait:sess-1')
})

describe('sortWaits', () => {
  const now = 1_000_000

  test("other sessions' fresh marks count; this session's own never does", () => {
    const marks = [['wait:a', { at: now - 1_000 }], ['wait:b', { at: now }], ['wait:me', { at: now }]] as const
    expect(sortWaits(marks, 'wait:me', now)).toEqual({ fresh: 2, stale: [] })
  })

  test('a mark not renewed for 45 s is a session that crashed or closed: it can go', () => {
    const marks = [['wait:alive', { at: now - 45_000 }], ['wait:gone', { at: now - 45_001 }]] as const
    expect(sortWaits(marks, 'wait:me', now)).toEqual({ fresh: 1, stale: ['wait:gone'] })
  })

  test("a mark that isn't one is dropped, and other keys are left alone", () => {
    const marks = [['wait:odd', 'yes'], ['wait:empty', undefined], ['spend:2026-12-05:x', 4]] as const
    expect(sortWaits(marks, 'wait:me', now)).toEqual({ fresh: 0, stale: ['wait:odd', 'wait:empty'] })
  })
})
