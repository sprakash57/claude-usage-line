import { Plugin } from '@opencode/plugin'
import { UsageLine } from './rpc'
import { beat, emptyPresence, leave, sweep, waiting } from './presence'

export default Plugin.define({
  id: 'usage-line',
  async setup(ctx) {
    const presence = emptyPresence()
    const registration = await ctx.rpc.register(UsageLine, {
      heartbeat: async value => {
        const input = value as { clientID: string; sessionID: string }
        const changed = beat(presence, input.clientID, input.sessionID, Date.now())
        if (changed) await registration.events.emit('changed', { clientID: input.clientID })
        return { sessions: waiting(presence, input.clientID, Date.now()) }
      },
      watch: async value => {
        const input = value as { clientID: string }
        return { sessions: waiting(presence, input.clientID, Date.now()) }
      },
      leave: async value => {
        const input = value as { clientID: string }
        if (leave(presence, input.clientID, Date.now())) {
          await registration.events.emit('changed', { clientID: input.clientID })
        }
        return { sessions: waiting(presence, input.clientID, Date.now()) }
      },
    })
    const timer = setInterval(() => {
      if (sweep(presence, Date.now())) void registration.events.emit('changed', { clientID: '' })
    }, 15_000)
    return () => {
      clearInterval(timer)
      presence.clients.clear()
      void registration.dispose()
    }
  },
})
