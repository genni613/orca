import type { Result } from '../../shared/meegle'
import { assertEnabled, assertConnected } from '../meegle/connection'
import { preflight } from '../meegle/board-start'
import { readMcp as read, Notice } from '../meegle/mcp'
import { identity, type Identity } from '../meegle/spaces'

export const changed = () => new Notice('账号或空间已变化，请刷新需求列表。', 'changed')

export async function protect<T>(
  load: (me: Identity) => Promise<T>,
  verified?: Identity
): Promise<Result<T>> {
  try {
    assertEnabled()
    const me = verified ?? (await preflight())
    assertConnected(me.key)
    const value = await load(me)
    if ((await identity(read)).key !== me.key) {
      throw changed()
    }
    assertConnected(me.key)
    return { value }
  } catch (error) {
    return error instanceof Notice
      ? { error: error.message, reset: ['login', 'changed', 'access'].includes(error.reason) }
      : { error: '读取飞书项目失败，请刷新重试。', reset: false }
  }
}
