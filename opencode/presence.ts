// A TUI publishes a heartbeat only while its current session waits for input.
// Other TUIs count distinct sessions, not prompts or connected clients.
export const STALE_MS = 45_000

export type Presence = {
  clients: Map<string, { sessionID: string; at: number }>
}

export const emptyPresence = (): Presence => ({ clients: new Map() })

export const sweep = (p: Presence, now: number) => {
  let removed = false
  for (const [id, mark] of p.clients) {
    if (now - mark.at <= STALE_MS) continue
    p.clients.delete(id)
    removed = true
  }
  return removed
}

export const waiting = (p: Presence, ownClient: string, now: number) => {
  sweep(p, now)
  const ownSessions = new Set([...p.clients].filter(([id]) => id === ownClient).map(([, mark]) => mark.sessionID))
  return [...new Set([...p.clients]
    .filter(([id, mark]) => id !== ownClient && !ownSessions.has(mark.sessionID))
    .map(([, mark]) => mark.sessionID))].sort()
}

const all = (p: Presence, now: number) => {
  sweep(p, now)
  return [...new Set([...p.clients.values()].map(mark => mark.sessionID))].sort().join('\0')
}

export const beat = (p: Presence, clientID: string, sessionID: string, now: number) => {
  const before = all(p, now)
  p.clients.set(clientID, { sessionID, at: now })
  return before !== all(p, now)
}

export const leave = (p: Presence, clientID: string, now: number) => {
  const before = all(p, now)
  const removed = p.clients.delete(clientID)
  return removed && before !== all(p, now)
}
