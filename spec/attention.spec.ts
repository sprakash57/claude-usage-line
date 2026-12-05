import { describe, expect, test } from 'bun:test'
import { agentEnded, asked, count, emptyAttention, needsPerson, prune, settled } from '../hooks/lib/attention'

// a subagent's Bash call as tool.check carries it in a session (spike, 2026-11-25)
const check = { tool: 'Bash', agentId: 'a8aab849f8d3dfd21', tool_use_id: 'toolu_01X', approver: 'person' } as const

describe('needsPerson', () => {
  test("a subagent's ask that a person answers waits on them", () => {
    expect(needsPerson(check, 'ask')).toBe(true)
  })

  test('the session you are typing in never counts', () => {
    expect(needsPerson({ ...check, agentId: undefined }, 'ask')).toBe(false)
  })

  test('an allow or a deny asks nobody', () => {
    expect(needsPerson(check, 'allow')).toBe(false)
    expect(needsPerson(check, 'deny')).toBe(false)
  })

  test('an ask nobody can answer (a -p run) waits on no one', () => {
    expect(needsPerson({ ...check, approver: undefined }, 'ask')).toBe(false)
  })

  test('a query with no call behind it has nothing to wait on', () => {
    expect(needsPerson({ ...check, tool_use_id: undefined }, 'ask')).toBe(false)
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

  test('nothing to drop leaves the state as it was', () => {
    const s = asked(emptyAttention(), 'tu1', 'a1')
    expect(prune(s, [{ id: 'a1', status: 'waiting' }])).toBe(s)
    expect(agentEnded(s, 'other')).toBe(s)
  })
})
