import type { AssistantPhase } from '../../shared/feishu-assistant'
import type { EventHandles } from '@larksuiteoapi/node-sdk'

export type Incoming = Parameters<NonNullable<EventHandles['im.message.receive_v1']>>[0]
const silent = () => {}
const logger = { error: silent, warn: silent, info: silent, debug: silent, trace: silent }
export async function socket(
  appId: string,
  appSecret: string,
  phase: (next: AssistantPhase) => void,
  receive: (event: Incoming) => void
) {
  const { EventDispatcher, WSClient, Domain } = await import('@larksuiteoapi/node-sdk')
  const eventDispatcher = new EventDispatcher({ logger }).register({
    'im.message.receive_v1': async (event) => receive(event)
  })
  const client = new WSClient({
    appId,
    appSecret,
    domain: Domain.Feishu,
    logger,
    autoReconnect: true,
    handshakeTimeoutMs: 15000,
    onReady: () => phase('online'),
    onError: () => phase('failed'),
    onReconnecting: () => phase('reconnecting'),
    onReconnected: () => phase('online')
  })
  return {
    start: () => client.start({ eventDispatcher }),
    close: () => client.close({ force: true })
  }
}
