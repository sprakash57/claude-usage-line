import { Rpc } from '@opencode/plugin/rpc'

export type PresenceResult = { sessions: string[] }

const heartbeatInput = {
  type: 'object',
  properties: {
    clientID: { type: 'string' },
    sessionID: { type: 'string' },
  },
  required: ['clientID', 'sessionID'],
  additionalProperties: false,
} as const

const watchInput = {
  type: 'object',
  properties: { clientID: { type: 'string' } },
  required: ['clientID'],
  additionalProperties: false,
} as const

const waitingOutput = {
  type: 'object',
  properties: {
    sessions: { type: 'array', items: { type: 'string' } },
  },
  required: ['sessions'],
  additionalProperties: false,
} as const

const changed = {
  type: 'object',
  properties: { clientID: { type: 'string' } },
  required: ['clientID'],
  additionalProperties: false,
} as const

export const UsageLine = Rpc.define({
  id: 'usage-line',
  methods: {
    heartbeat: { input: heartbeatInput, output: waitingOutput },
    watch: { input: watchInput, output: waitingOutput },
    leave: { input: watchInput, output: waitingOutput },
  },
  events: { changed: { schema: changed } },
})
