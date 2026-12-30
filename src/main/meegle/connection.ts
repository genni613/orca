import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { getAppEnvironment } from '../../shared/app-environment'
import { authorize, disconnect } from './oauth'
import type { Connection, ConnectionAction } from '../../shared/meegle'
import { rememberStart } from './board-start'
import { identity, spaces, storyType } from './spaces'
import { digest } from './lark-documents'
import { readMcp, Notice } from './mcp'

type Preferences = { disabled?: boolean; account?: string; space?: string }
const path = () => join(getAppEnvironment().getPath('userData'), 'meegle-preferences.json')
function preferences(): Preferences {
  if (!existsSync(path())) {
    return {}
  }
  return JSON.parse(readFileSync(path(), 'utf8'))
}
export function canWarm() {
  const p = preferences()
  return !!(p.account && p.space && !p.disabled)
}
function save(value: Preferences) {
  writeFileSync(path(), JSON.stringify(value), { mode: 0o600 })
}
let auth: AbortController | undefined
let revision = 0
export function assertEnabled() {
  if (preferences().disabled) {
    throw new Notice('已在 Orca 断开。', 'changed')
  }
}
export function assertConnected(account: string, space?: string) {
  const p = preferences()
  if (p.disabled || p.account !== digest(account) || (space && p.space !== space)) {
    throw new Notice('请重新检查飞书项目连接。', 'changed')
  }
}
export async function connection(
  action: ConnectionAction,
  key?: string,
  open?: (url: string) => Promise<void>
): Promise<Connection> {
  try {
    if (action === 'cancel' || action === 'disconnect') {
      revision++
      auth?.abort()
      if (action === 'disconnect') {
        save({ ...preferences(), disabled: true })
        disconnect()
        return { state: 'disconnected' }
      }
      return { state: 'cancelled' }
    }
    if (!['restore', 'check', 'select', 'login', 'reconnect'].includes(action) || auth) {
      return { state: 'error' }
    }
    const currentRevision = ++revision
    const pref = preferences()
    if (action === 'restore' && (!pref.account || !pref.space)) {
      return { state: 'disconnected' }
    }
    if (pref.disabled && action !== 'reconnect') {
      return { state: 'disconnected' }
    }
    if (action === 'login' || action === 'reconnect') {
      if (!open) {
        return { state: 'error' }
      }
      const controller = new AbortController()
      auth = controller
      try {
        if (!(await authorize(controller.signal, open)) || currentRevision !== revision) {
          return { state: 'cancelled' }
        }
        if (pref.disabled) {
          save({ ...pref, disabled: false })
        }
      } catch (e) {
        if (controller.signal.aborted) {
          return { state: 'cancelled' }
        }
        throw e
      } finally {
        auth = undefined
      }
    }
    const me = await identity(readMcp, action === 'check')
    const account = digest(me.key)
    if (action === 'restore' && account !== pref.account) {
      return { state: 'changed' }
    }
    const options = await spaces(readMcp)
    if (currentRevision !== revision) {
      return { state: 'cancelled' }
    }
    const selected = pref.account === account ? (action === 'select' ? key : pref.space) : undefined
    const current = options.length === 1 ? options[0] : options.find((s) => s.key === selected)
    if (action === 'restore' && (!current || current.key !== pref.space)) {
      return { state: 'changed' }
    }
    // Prepare the type only for automatic startup.
    const type = action === 'restore' && current ? storyType(readMcp, current.key) : undefined
    void type?.catch(() => undefined)
    const owner = await identity(readMcp)
    if (owner.key !== me.key) {
      return { state: 'changed' }
    }
    if (currentRevision !== revision) {
      return { state: 'cancelled' }
    }
    if (pref.account !== account || pref.space !== current?.key) {
      save({ account, space: current?.key })
    }
    const info: Connection = {
      state: 'connected',
      name: me.name,
      account,
      spaces: options,
      current
    }
    if (current) {
      rememberStart(info, owner, type)
    }
    return info
  } catch (e) {
    if (e instanceof Notice && e.reason !== 'other' && e.reason !== 'query') {
      return { state: e.reason }
    }
    return { state: 'error' }
  }
}
