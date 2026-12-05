// Agents blocked on a permission prompt, by the tool call that asked.
//
// A prompt waits from the `ask` verdict at `tool.check` until that call
// settles at `tool.call`, allowed or denied. The session you are typing in
// never counts: its prompt is already in front of you.

export type Attention = {
  // tool_use_id → the agent whose call waits on the person
  readonly pending: Readonly<Record<string, string>>
}

export const emptyAttention = (): Attention => ({ pending: {} })

type Check = { agentId?: string; tool_use_id?: string; approver?: string }

// an ask that a person answers, from a subagent's or teammate's real call
export const needsPerson = (e: Check, decision: string): e is Check & { agentId: string; tool_use_id: string } =>
  decision === 'ask' && e.approver === 'person' && !!e.agentId && !!e.tool_use_id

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
