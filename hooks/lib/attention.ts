// This session's prompts waiting on the person, by the tool call that asked.
//
// A prompt waits from the `ask` verdict at `tool.check` until that call
// settles at `tool.call`, allowed or denied. While any waits, the session
// marks itself in the store every session shares, so the others can count it.

export type Attention = {
  // tool_use_id → the loop whose call waits on the person: an agent id, or MAIN
  readonly pending: Readonly<Record<string, string>>
}

export const emptyAttention = (): Attention => ({ pending: {} })

// the session's own loop, which carries no agent id
export const MAIN = 'main'

// the key a waiting session marks itself under, apart from the spend ledger's
export const waitKey = (sessionId: string) => `wait:${sessionId}`

type Check = { agentId?: string; tool_use_id?: string; approver?: string }

// whose real call waits on a person's answer, if this verdict asks one
export const waiterOf = (e: Check, decision: string) =>
  decision === 'ask' && e.approver === 'person' && e.tool_use_id ? (e.agentId ?? MAIN) : undefined

export const asked = (s: Attention, toolUseId: string, agentId: string): Attention => ({
  pending: { ...s.pending, [toolUseId]: agentId },
})

export const settled = (s: Attention, toolUseId: string): Attention => {
  if (!(toolUseId in s.pending)) return s
  const { [toolUseId]: _, ...rest } = s.pending
  return { pending: rest }
}

// agents, not prompts: two prompts from one agent are one agent waiting
export const count = (s: Attention) => new Set(Object.values(s.pending)).size

const keep = (s: Attention, ok: (agentId: string) => boolean): Attention => {
  const entries = Object.entries(s.pending)
  const kept = entries.filter(([, agentId]) => ok(agentId))
  return kept.length === entries.length ? s : { pending: Object.fromEntries(kept) }
}

// an agent whose turn ended waits on nothing, whatever its calls reported
export const agentEnded = (s: Attention, agentId: string) => keep(s, id => id !== agentId)

const ENDED = new Set(['completed', 'failed', 'killed'])

// against `$.agent.list()`: a call that never settled (a kill mid-prompt)
// must not keep its agent counted once the agent is gone or ended
export const prune = (s: Attention, agents: readonly { id: string; status: string }[]) => {
  const live = new Set(agents.filter(a => !ENDED.has(a.status)).map(a => a.id))
  return keep(s, id => id === MAIN || live.has(id))
}

// a mark not renewed for this long is a session that crashed or closed
export const STALE_MS = 45_000

export const isWaitKey = (key: string) => key.startsWith('wait:')

const markedAt = (v: unknown) =>
  typeof v === 'object' && v !== null && typeof (v as { at?: unknown }).at === 'number' ? (v as { at: number }).at : undefined

// other sessions' marks: the fresh ones count, the stale or malformed can go
export const sortWaits = (marks: readonly (readonly [string, unknown])[], ownKey: string, now: number) => {
  let fresh = 0
  const stale: string[] = []
  for (const [key, value] of marks) {
    if (!isWaitKey(key) || key === ownKey) continue
    const at = markedAt(value)
    if (at !== undefined && now - at <= STALE_MS) fresh++
    else stale.push(key)
  }
  return { fresh, stale }
}
