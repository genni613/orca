import type { Connection } from '../../shared/meegle'
import type { Schema } from './requirements'
import { readMcp as read } from './mcp'
import { identity, schema, storyType, type Identity } from './spaces'
import { statusNames, weekFor } from './schedule'
import { scheduleFailure } from './board-preview'

type Connected = Extract<Connection, { state: 'connected' }>
type WorkItemTypes = Awaited<ReturnType<typeof storyType>>
type Start = { owner: Identity; at: number; type?: Promise<WorkItemTypes> }
const starts = new WeakMap<Connected, Start>()

// The connection object stays in main. Its renderer copy cannot supply an identity.
export function rememberStart(info: Connected, owner: Identity, type?: Promise<WorkItemTypes>) {
  starts.set(info, { owner, at: performance.now(), type })
}
export function takeStart(info: Connected | undefined, key?: string) {
  if (!info) {
    return undefined
  }
  const start = starts.get(info)
  starts.delete(info)
  return start && key && info.current?.key === key && performance.now() - start.at < 1000
    ? start
    : undefined
}

export type BoardConfig = {
  account: string
  spaceKey: string
  types: WorkItemTypes
  config: Schema
  configTime: number
  names?: Map<string, string>
}
export async function startBoard(
  me: Identity,
  space: string,
  previous?: BoardConfig,
  preparedType?: Promise<WorkItemTypes>
) {
  const cached =
    previous?.account === me.key &&
    previous.spaceKey === space &&
    performance.now() - previous.configTime < 30 * 60000
      ? previous
      : undefined
  const types = cached?.types ?? (await (preparedType ?? storyType(read, space)))
  const type = types.story
  let names = cached?.names
  const pending = weekFor(read, space, me.user, type, 0, async () => {
    if (!names) {
      names = await statusNames(read, space, type)
    }
    return names
  })
  // The schedule may reject while schema is still pending.
  void pending.catch(() => undefined)
  const config = cached?.config ?? (await schema(read, space, type))
  const metadata: BoardConfig = {
    types,
    config,
    account: me.key,
    spaceKey: space,
    configTime: cached?.configTime ?? performance.now()
  }
  const schedule = pending.then((week) => {
    if (names?.size) {
      metadata.names = names
    }
    return week
  }, scheduleFailure)
  return { metadata, schedule }
}

// Share only concurrent preflight checks. Each completed read still verifies its owner.
let checking: Promise<Identity> | undefined
export function preflight() {
  checking ??= identity(read).finally(() => {
    checking = undefined
  })
  return checking
}
