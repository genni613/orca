import { changed, protect } from './meegle-session'
import { assignedDefects, linkedDefects } from '../meegle/defects'
import { checklists } from '../meegle/testing-checklists'
import { cards, previewBoard } from '../meegle/board-preview'
import { isTrustedUIRenderer } from './ui'
import { registerAssistant, selectAssistantAccount } from './feishu-assistant'
import { randomUUID } from 'node:crypto'
import { registerMeegleHandoff } from './meegle-handoff'
import { botWorkspaces, agentReports } from '../meegle/bot-workspaces'
import { localBots } from '../meegle/bot-handoff'
import { ipcMain, shell, type WebContents } from 'electron'
import { canWarm, connection, assertConnected } from '../meegle/connection'
import type { ConnectionAction, Connection, Board, Space } from '../../shared/meegle'
import { readMcp as read, Notice } from '../meegle/mcp'
import { identity, type Identity } from '../meegle/spaces'
import { brief, list, type Cursor } from '../meegle/requirements'
import { detail } from '../meegle/detail'
import { startBoard, takeStart, type BoardConfig } from '../meegle/board-start'
import { documentFields, descriptionCards, loadPrds } from '../meegle/prd'
import { documentTitles, larkAccount, noDocumentAccess, fetchDoc } from '../meegle/lark-documents'

type Session = {
  scope: string
  account: string
  space: Space
  metadata: BoardConfig
  ids: Set<string>
  links: Map<string, string>
  pending: Map<string, ReturnType<typeof brief>>
  next?: Cursor
}
const connections = new WeakMap<WebContents, Extract<Connection, { state: 'connected' }>>()
const latestBoard = new WeakMap<WebContents, symbol>()
const sessions = new WeakMap<WebContents, Session>()
function readItem(s: Session, id: string) {
  const pending = s.pending.get(id)
  if (pending) {
    return pending
  }
  const item = brief(read, s.space, s.metadata.config, id, documentFields).finally(() =>
    s.pending.delete(id)
  )
  s.pending.set(id, item)
  return item
}

function sessionFor(sender: WebContents, me: Pick<Identity, 'key'>, scope: string, id?: string) {
  const s = sessions.get(sender)
  if (!s || s.account !== me.key || s.scope !== scope || (id !== undefined && !s.ids.has(id))) {
    throw changed()
  }
  assertConnected(me.key, s.space.key)
  return s
}

export function registerMeegleHandlers(): void {
  registerAssistant(async (sender, scope, id) => {
    if (typeof id !== 'string') {
      throw changed()
    }
    const s = sessionFor(sender, await identity(read), scope, id)
    const info = connections.get(sender)
    if (!info) {
      throw changed()
    }
    return { account: info.account, space: s.space.key }
  })
  ipcMain.handle('meegle:can-warm', () => canWarm())
  ipcMain.handle(
    'meegle:connection',
    async ({ sender }, action: ConnectionAction, key?: string) => {
      if (!isTrustedUIRenderer(sender)) {
        return { state: 'unavailable' }
      }
      const result = await connection(action, key, (url) => shell.openExternal(url))
      selectAssistantAccount(result)
      const previous = connections.get(sender)
      if (
        result.state !== 'connected' ||
        previous?.account !== result.account ||
        previous.current?.key !== result.current?.key
      ) {
        latestBoard.delete(sender)
        sessions.delete(sender)
      }
      if (result.state === 'connected') {
        connections.set(sender, result)
      } else {
        connections.delete(sender)
      }
      return result
    }
  )
  ipcMain.handle(
    'meegle:board',
    async ({ sender }, key?: string, search = '', token?: string, force = !search) => {
      const revision = Symbol()
      latestBoard.set(sender, revision)
      const active = () => latestBoard.get(sender) === revision
      const start = takeStart(connections.get(sender), force || search ? undefined : key)
      let candidate: Session | undefined
      const result = await protect<Board>(async (me) => {
        if (
          typeof search !== 'string' ||
          search.length > 100 ||
          (key !== undefined && typeof key !== 'string')
        ) {
          throw new Notice('无效的查询条件。')
        }
        const info = connections.get(sender)
        const current = info?.current
        if (!active() || !info || !current || key !== current.key) {
          throw changed()
        }
        assertConnected(me.key, current.key)
        const options = info.spaces
        const scope = randomUUID()
        const { metadata, schedule } = await startBoard(
          me,
          current.key,
          force ? undefined : sessions.get(sender)?.metadata,
          start?.type
        )
        const { config } = metadata
        const links = new Map<string, string>()
        const session: Session = {
          links,
          scope,
          space: current,
          account: me.key,
          metadata,
          ids: new Set(),
          pending: new Map()
        }
        const listing = list(read, current, config, me.user, search.trim())
        const complete = Promise.all([listing, schedule] as const)
        if (!search && typeof token === 'string' && /^[a-f0-9-]{36}$/.test(token)) {
          void previewBoard(
            listing,
            schedule,
            links,
            async () => active() && (await identity(read)).key === me.key,
            (items, week) => {
              if (!active() || sender.isDestroyed() || !isTrustedUIRenderer(sender)) {
                return
              }
              assertConnected(me.key, current.key)
              for (const item of items) {
                session.ids.add(item.id)
              }
              sessions.set(sender, session)
              sender.send(`meegle:preview:${token}`, {
                scope,
                spaces: options,
                current,
                items,
                week,
                more: false,
                partial: true
              })
            }
          ).catch(() => undefined) // The guarded full read still reports failures.
        }
        const [page, week] = await complete
        candidate = {
          ...session,
          ids: new Set([...page.items, ...(week?.rows ?? [])].map((item) => item.id)),
          next: page.next
        }
        return {
          scope,
          spaces: options,
          current,
          items: cards(page.items, links),
          more: !!page.next,
          week,
          warning: week ? undefined : '个人排期读取失败或结果不完整，请刷新重试。'
        }
      }, start?.owner)
      if (!active()) {
        return { error: '已切换查询，请刷新。', reset: false }
      }
      if ('value' in result && candidate) {
        sessions.set(sender, candidate)
      } else if ('error' in result && result.reset) {
        sessions.delete(sender)
      }
      return result
    }
  )
  function section<T>(channel: string, load: (s: Session, me: Identity) => Promise<T>) {
    ipcMain.handle(channel, ({ sender }, scope: string) =>
      protect(async (me) => {
        const s = sessionFor(sender, me, scope)
        const result = await load(s, me)
        sessionFor(sender, me, scope)
        return result
      })
    )
  }
  section('meegle:checklists', (s) => checklists(read, s.space, s.metadata.types))
  section('meegle:assigned-defects', (s, me) => assignedDefects(read, s.space, me.user))
  section('meegle:linked-defects', (s, me) => linkedDefects(read, s.space, me.user, [...s.ids]))
  ipcMain.handle('meegle:more', ({ sender }, scope: string) =>
    protect(async (me) => {
      const s = sessionFor(sender, me, scope)
      if (!s.next) {
        throw changed()
      }
      const page = await list(read, s.space, s.metadata.config, me.user, '', s.next)
      s.next = page.next
      for (const item of page.items) {
        s.ids.add(item.id)
      }
      return { items: cards(page.items, s.links), more: !!page.next }
    })
  )
  ipcMain.handle('meegle:titles', ({ sender }, scope: string, keys: string[]) =>
    protect(async (me) => {
      const s = sessionFor(sender, me, scope)
      if (!Array.isArray(keys) || keys.length > 50) {
        throw changed()
      }
      const urls = keys.map((key) => {
        const url = s.links.get(key)
        if (!url) {
          throw changed()
        }
        return url
      })
      const owner = await larkAccount()
      const titles = await documentTitles(urls)
      if (owner !== (await larkAccount())) {
        throw changed()
      }
      return titles
    })
  )
  ipcMain.handle('meegle:bot-workspaces', async ({ sender }, scope: string, id?: string) => {
    try {
      const s = sessions.get(sender)
      if (!s || (id !== undefined && typeof id !== 'string')) {
        throw changed()
      }
      const owner = { key: s.account }
      sessionFor(sender, owner, scope, id)
      const value =
        id === undefined
          ? await agentReports(s.account, s.space.key, [...s.ids])
          : await botWorkspaces(s.account, s.space.key, id)
      sessionFor(sender, owner, scope, id)
      return { value }
    } catch (error) {
      return error instanceof Notice
        ? { error: error.message, reset: true }
        : { error: '无法核对 Bot 工作区，请检查正式版 Orca 是否运行。', reset: false }
    }
  })
  ipcMain.handle('meegle:bots', ({ sender }, scope: string, id: string) =>
    protect(async (me) => {
      if (typeof id !== 'string') {
        throw changed()
      }
      sessionFor(sender, me, scope, id)
      return localBots()
    })
  )
  registerMeegleHandoff(sessionFor)
  ipcMain.handle('meegle:detail', ({ sender }, scope: string, id: string) =>
    protect(async (me) => {
      if (typeof id !== 'string') {
        throw changed()
      }
      const s = sessionFor(sender, me, scope, id)
      const item = await detail(
        read,
        s.space,
        s.metadata.config.type,
        id,
        me.user,
        await readItem(s, id)
      )
      return { ...item, ...descriptionCards(item.summary) }
    })
  )
  ipcMain.handle('meegle:documents', ({ sender }, scope: string, id: string) =>
    protect(async (me) => {
      if (typeof id !== 'string') {
        throw changed()
      }
      const s = sessionFor(sender, me, scope, id)
      const [item, account] = await Promise.all([readItem(s, id), larkAccount().catch(() => null)])
      const docs = await loadPrds(item, account ? fetchDoc : noDocumentAccess)
      if (account && (await larkAccount().catch(() => null)) !== account) {
        throw changed()
      }
      return docs
    })
  )
}
