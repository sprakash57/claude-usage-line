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
