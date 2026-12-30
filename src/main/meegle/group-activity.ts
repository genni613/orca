import type { Incoming } from './assistant-socket'
import type { Binding } from './assistant-config'
import type { ProjectActivity } from '../../shared/feishu-assistant'

import { digest } from './lark-documents'

export function identityDigest(appId: string, openId: string) {
  return digest(JSON.stringify([appId, openId]))
}
function mentionKeys(type: string, content: string) {
  const body = JSON.parse(content)
  if (type === 'text') {
    return new Set<string>(
      typeof body?.text === 'string' ? body.text.match(/@_(?:user_\d+|all)\b/g) : []
    )
  }
  const keys = new Set<string>()
  const post = body?.content
    ? body
    : Object.entries(body ?? {}).find(([key]) => /^[a-z]{2}_[a-z]{2}$/i.test(key))?.[1]
  if (post && typeof post === 'object' && 'content' in post && Array.isArray(post.content)) {
    for (const row of post.content) {
      if (!Array.isArray(row)) {
        continue
      }
      for (const node of row) {
        if (node?.tag === 'at' && typeof node.user_id === 'string') {
          keys.add(node.user_id)
        }
      }
    }
  }
  return keys
}
function mentionReason(event: Incoming, appId: string, identity?: string) {
  const m = event.message
  const keys = mentionKeys(m.message_type, m.content)
  let everyone = m.message_type === 'post' && (keys.has('all') || keys.has('all_members'))
  let me = false
  // Plain text placeholders alone are indistinguishable from typed lookalikes.
  if (Array.isArray(m.mentions)) {
    for (const mention of m.mentions) {
      if (!mention || mention.mentioned_type === 'bot') {
        continue
      }
      const openId = mention.id?.open_id
      if (
        mention.key === '@_all' &&
        keys.has('@_all') &&
        !openId &&
        !mention.id?.user_id &&
        !mention.id?.union_id
      ) {
        everyone = true
      } else if (
        identity &&
        mention.mentioned_type === 'user' &&
        event.tenant_key &&
        event.tenant_key === mention.tenant_key &&
        openId &&
        ((/^@_user_\d+$/.test(mention.key) && keys.has(mention.key)) || keys.has(openId)) &&
        identityDigest(appId, openId) === identity
      ) {
        me = true
      }
    }
  }
  if (me && everyone) {
    return '@我和所有人'
  }
  return me ? '@我' : everyone ? '@所有人' : undefined
}
export class GroupActivity {
  private seen = new Set<string>()
  private since = Date.now()
  receive(event: Incoming, appId: string, links: Binding[], identity?: string): ProjectActivity[] {
    if (!links.length || event?.app_id !== appId || event.sender?.sender_type !== 'user') {
      return []
    }
    const m = event.message
    if (m?.chat_type !== 'group' || !m.message_id || this.seen.has(m.message_id)) {
      return []
    }
    const at = Number(m.create_time)
    if (!Number.isSafeInteger(at) || at < this.since || at > Date.now() + 30000) {
      return []
    }
    const matches = links.filter((link) => link.chat === m.chat_id && at >= link.since)
    if (
      !matches.length ||
      (m.message_type !== 'text' && m.message_type !== 'post') ||
      typeof m.content !== 'string' ||
      m.content.length > 65536
    ) {
      return []
    }
    this.seen.add(m.message_id)
    if (this.seen.size > 4096) {
      this.seen.delete(this.seen.values().next().value ?? '')
    }
    try {
      const reason = mentionReason(event, appId, identity)
      return reason ? matches.map(({ id }) => ({ id, at, reason })) : []
    } catch {
      return []
    }
  }
}
