/** @jsxImportSource @opentui/solid */
import { createEffect, createSignal, getOwner, runWithOwner } from 'solid-js'
import { Plugin } from '@opencode/plugin/tui'
import type { Context } from '@opencode/plugin/tui/context'
import { attentionText } from '../hooks/lib/format'
import { initialUsage, updateUsage } from './usage'
import { UsageLine, type PresenceResult } from './rpc'

export const startUsageLine = (context: Context) => {
  const state = initialUsage(context.options)
  const raw = context.client.rpc(UsageLine)
  const rpc = {
    heartbeat: (input: { clientID: string; sessionID: string }) => raw.heartbeat(input) as Promise<PresenceResult>,
    watch: (input: { clientID: string }) => raw.watch(input) as Promise<PresenceResult>,
    leave: (input: { clientID: string }) => raw.leave(input) as Promise<PresenceResult>,
    events: raw.events,
  }
  const clientID = crypto.randomUUID()
  const [session, setSession] = createSignal<string>()
  const [running, setRunning] = createSignal(false)
  const [text, setText] = createSignal('')
  const [waiting, setWaiting] = createSignal(0)
  const [slotSession, setSlotSession] = createSignal<string>()
  const pending = new Map<string, Set<string>>()
  const lastText = new Map<string, string>()
  let marked: string | undefined
  let stopped = false
  let refreshing = false
  let queued: { responded: boolean } | undefined
  let active: Promise<void> = Promise.resolve()
  const timers: ReturnType<typeof setInterval>[] = []

  const status = () => [text(), waiting() ? attentionText(waiting()) : ''].filter(Boolean).join(' · ')
  const publish = (sessions: string[]) => { if (!stopped) setWaiting(sessions.length) }
  const watch = () => rpc.watch({ clientID }).then(result => publish(result.sessions)).catch(() => {})
  const leave = () => {
    if (!marked) return Promise.resolve()
    marked = undefined
    return rpc.leave({ clientID }).then(result => publish(result.sessions)).catch(() => {})
  }
  const waitingChanged = async () => {
    const id = session()
    const waitingHere = id !== undefined && context.data.session.family(id).some(member => (pending.get(member)?.size ?? 0) > 0)
    if (!id || !waitingHere) {
      await leave()
      return
    }
    if (marked && marked !== id) await leave()
    try {
      const result = await rpc.heartbeat({ clientID, sessionID: id })
      marked = id
      publish(result.sessions)
    } catch { /* the next heartbeat retries; usage remains usable without presence */ }
  }

  const refresh = (responded = false) => {
    if (refreshing) {
      queued = { responded: queued?.responded === true || responded }
      return active
    }
    refreshing = true
    active = (async () => {
      try {
        do {
          const next = queued
          queued = undefined
          const turnEnded = next?.responded === true || responded
          responded = false
          const id = session()
          if (!id) break
          try {
            const result = await updateUsage(context.client, id, state, { running: running(), responded: turnEnded })
            if (stopped || session() !== id) continue
            lastText.set(id, result.text)
            setText(result.text)
            for (const toast of result.toasts) context.ui.toast.show({ ...toast, duration: 8000, sessionID: id })
          } catch (error) {
            // Retain the last good reading for this session, including across navigation.
            if (session() === id && lastText.has(id)) setText(lastText.get(id)!)
            console.error('usage-line:', error)
          }
        } while (queued)
      } finally {
        refreshing = false
      }
    })()
    return active
  }
  const select = (id: string | undefined) => {
    if (session() === id) return
    void leave()
    setSession(id)
    setRunning(id ? context.data.session.status(id) === 'running' : false)
    setText(id ? lastText.get(id) ?? '' : '')
    void refresh()
  }
  const root = (id: string) => context.data.session.root(id)
  const matches = (id: string) => session() === root(id)

  select(slotSession())

  const stops = [
    context.data.on('session.execution.started', e => {
      if (e.data.sessionID !== session()) return
      setRunning(true)
      void refresh()
    }),
    context.data.on('session.execution.succeeded', e => {
      if (e.data.sessionID !== session()) return
      setRunning(false)
      void refresh(true)
    }),
    context.data.on('session.execution.failed', e => {
      if (e.data.sessionID !== session()) return
      setRunning(false)
      void refresh()
    }),
    context.data.on('session.execution.interrupted', e => {
      if (e.data.sessionID !== session()) return
      setRunning(false)
      void refresh()
    }),
    context.data.on('session.usage.updated', e => {
      if (matches(e.data.sessionID)) void refresh()
    }),
    context.data.on('session.compaction.ended', e => {
      if (matches(e.data.sessionID)) void refresh()
    }),
    context.data.on('permission.asked', e => {
      const id = e.data.sessionID
      const ids = pending.get(id) ?? new Set<string>()
      ids.add(e.data.id)
      pending.set(id, ids)
      if (matches(id)) void waitingChanged()
    }),
    context.data.on('permission.replied', e => {
      const id = e.data.sessionID
      const ids = pending.get(id)
      ids?.delete(e.data.requestID)
      if (!ids?.size) pending.delete(id)
      if (matches(id)) void waitingChanged()
    }),
    rpc.events.on('changed', () => { void watch() }),
  ]
  const owner = getOwner()
  const unregister = context.ui.slot({
    append: 'prompt.footer.status',
    render: props => {
      setSlotSession(props.sessionID)
      return <text>{status()}</text>
    },
  })
  if (owner) runWithOwner(owner, () => createEffect(() => select(slotSession())))
  timers.push(setInterval(() => { if (marked) void waitingChanged() }, 15_000))
  timers.push(setInterval(() => { void refresh(); void watch() }, 60_000))

  return () => {
    stopped = true
    for (const dispose of stops) dispose()
    unregister()
    for (const timer of timers) clearInterval(timer)
    void rpc.leave({ clientID }).catch(() => {})
  }
}

export default Plugin.define({
  id: 'usage-line.tui',
  setup: startUsageLine,
})
