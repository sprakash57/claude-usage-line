/** @jsxImportSource @opentui/solid */
import { describe, expect, test } from 'bun:test'
import { testRender } from '@opentui/solid'
import type { Context } from '@opencode/plugin/tui/context'
import { startUsageLine } from '../opencode/tui'

const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>(r => { resolve = r })
  return { promise, resolve }
}

describe('OpenCode TUI lifecycle', () => {
  test('renders the selected session, publishes permission presence, and cleans up', async () => {
    const renderer = await testRender(() => <text></text>, { width: 120, height: 4 })
    const dispose = () => renderer.renderer.destroy()
    await (async () => {
      const gate = deferred()
      const calls: { method: string; input: unknown }[] = []
      const listeners = new Map<string, (event: never) => void>()
      const texts: string[] = []
      let render: ((props: { sessionID?: string }) => unknown) | undefined
      let current: string | undefined
      const client = {
        rpc: () => ({
          heartbeat: async (input: unknown) => { calls.push({ method: 'heartbeat', input }); return { sessions: ['ses_other'] } },
          watch: async (input: unknown) => { calls.push({ method: 'watch', input }); return { sessions: [] } },
          leave: async (input: unknown) => { calls.push({ method: 'leave', input }); return { sessions: [] } },
          events: { on: () => () => {} },
        }),
        session: { get: async () => {
          await gate.promise
          return { id: current, projectID: 'p', cost: 1, tokens: {}, time: { created: 0, updated: 0 }, location: { directory: '/p' }, model: { providerID: 'anthropic', id: 'claude' } }
        } },
        experimental: {
          usage: { limits: async () => ({ data: null }) },
          session: {
            contextUsage: async () => ({
              sessionID: current, throughSeq: 1, compacted: false, compactionCount: 0, estimatedTotal: 10,
              window: { measured: 10, limit: 100, compactionTrigger: 80, lastOutput: 0, lastReasoning: 0 },
              cache: { last: { input: 0, cacheRead: 0, cacheWrite: 0 }, session: { input: 0, cacheRead: 0, cacheWrite: 0 }, misses: 0 },
              media: { count: 0, bytes: 0 }, prompt: { source: 'live', system: [], tools: [] }, buckets: [], steps: [],
            }),
            stats: async () => ({ cost: 1 }),
          },
        },
        model: { list: async () => ({ data: [] }) },
        provider: { list: async () => ({ data: [] }) },
      }
      const context = {
        options: {}, client,
        data: {
          session: { status: () => 'idle', root: (id: string) => id.startsWith('child') ? 'ses_one' : id, family: (id: string) => [id, `child-${id}`] },
          on: (type: string, callback: (event: never) => void) => {
            listeners.set(type, callback)
            return () => { listeners.delete(type) }
          },
        },
        ui: {
          slot: (input: { render: (props: { sessionID?: string }) => unknown }) => {
            render = input.render
            return () => { render = undefined }
          },
          toast: { show: () => {} },
        },
      } as unknown as Context
      const cleanup = startUsageLine(context)
      current = 'ses_one'
      texts.push(String(render?.({ sessionID: current })))
      await Promise.resolve()
      gate.resolve()
      for (let i = 0; i < 20 && !texts.at(-1)?.includes('compact'); i++) {
        await new Promise(resolve => setTimeout(resolve, 0))
        texts.push(String(render?.({ sessionID: current })))
      }
      expect(texts.at(-1)).toContain('compact')
      listeners.get('permission.asked')?.({ data: { sessionID: 'child-ses_one', id: 'req_one' } } as never)
      for (let i = 0; i < 20 && !calls.some(c => c.method === 'heartbeat'); i++) await new Promise(resolve => setTimeout(resolve, 0))
      expect(calls.some(c => c.method === 'heartbeat')).toBe(true)
      cleanup()
      expect(listeners.size).toBe(0)
      expect(render).toBeUndefined()
      expect(calls.at(-1)?.method).toBe('leave')
      dispose()
    })
  })

  test('loads the usage line when a session is selected before registration', async () => {
    const renderer = await testRender(() => <text></text>, { width: 120, height: 4 })
    const dispose = () => renderer.renderer.destroy()
    await (async () => {
      let render: ((props: { sessionID?: string }) => unknown) | undefined
      const client = {
        rpc: () => ({
          heartbeat: async () => ({ sessions: [] }),
          watch: async () => ({ sessions: [] }),
          leave: async () => ({ sessions: [] }),
          events: { on: () => () => {} },
        }),
        session: { get: async () => ({
          id: 'ses_one', projectID: 'p', cost: 1, tokens: {}, time: { created: 0, updated: 0 },
          location: { directory: '/p' }, model: { providerID: 'anthropic', id: 'claude' },
        }) },
        experimental: {
          usage: { limits: async () => ({ data: null }) },
          session: {
            contextUsage: async () => ({
              sessionID: 'ses_one', throughSeq: 1, compacted: false, compactionCount: 0, estimatedTotal: 10,
              window: { measured: 10, limit: 100, compactionTrigger: 80, lastOutput: 0, lastReasoning: 0 },
              cache: { last: { input: 0, cacheRead: 0, cacheWrite: 0 }, session: { input: 0, cacheRead: 0, cacheWrite: 0 }, misses: 0 },
              media: { count: 0, bytes: 0 }, prompt: { source: 'live', system: [], tools: [] }, buckets: [], steps: [],
            }),
            stats: async () => ({ cost: 1 }),
          },
        },
        model: { list: async () => ({ data: [] }) },
        provider: { list: async () => ({ data: [] }) },
      }
      const context = {
        options: {}, client,
        data: {
          session: { status: () => 'idle', root: (id: string) => id, family: (id: string) => [id] },
          on: () => () => {},
        },
        ui: {
          slot: (input: { render: (props: { sessionID?: string }) => unknown }) => {
            render = input.render
            return () => { render = undefined }
          },
          toast: { show: () => {} },
        },
      } as unknown as Context
      const cleanup = startUsageLine(context)
      render?.({ sessionID: 'ses_one' })
      for (let i = 0; i < 20 && !String(render?.({ sessionID: 'ses_one' })).includes('compact'); i++) {
        await new Promise(resolve => setTimeout(resolve, 0))
      }
      expect(String(render?.({ sessionID: 'ses_one' }))).toContain('compact')
      cleanup()
      dispose()
    })
  })
})
