import { BrowserWindow, dialog, ipcMain, type WebContents } from 'electron'
import { prepareTracking } from '../meegle/bot-workspaces'
import { localBots, sendHandoff } from '../meegle/bot-handoff'
import { identity, type Identity } from '../meegle/spaces'
import { readMcp as read } from '../meegle/mcp'

const sending = new WeakSet<WebContents>()
export function registerMeegleHandoff(
  sessionFor: (
    sender: WebContents,
    me: Identity,
    scope: string,
    id: string
  ) => { space: { key: string } }
) {
  ipcMain.handle(
    'meegle:handoff',
    async ({ sender }, scope: string, id: string, botId: string, body: string) => {
      if (
        sending.has(sender) ||
        typeof id !== 'string' ||
        typeof body !== 'string' ||
        !body.trim() ||
        body.length > 12000 ||
        process.env.ORCA_BACKGROUND_LAUNCH === '1'
      ) {
        return 'blocked'
      }
      sending.add(sender)
      try {
        const owner = BrowserWindow.fromWebContents(sender)
        if (!owner || !owner.isVisible()) {
          return 'blocked'
        }
        const bot = (await localBots()).find((b) => b.id === botId)
        if (!bot) {
          return 'blocked'
        }
        const me = await identity(read)
        const session = sessionFor(sender, me, scope, id)
        const tracking = prepareTracking(me.key, session.space.key, id, bot.id)
        const message = `${body}${tracking.instructions}`
        const answer = await dialog.showMessageBox(owner, {
          type: 'question',
          message: `移交给正式版 Orca 的 ${bot.name}（${bot.id}）？`,
          detail: message,
          buttons: ['取消', '发送并启动新对话'],
          defaultId: 0,
          cancelId: 0
        })
        if (answer.response !== 1) {
          return 'cancelled'
        }
        if ((await identity(read, true)).key !== me.key) {
          return 'blocked'
        }
        sessionFor(sender, me, scope, id)
        return await sendHandoff(bot, id, message, async () => {
          sessionFor(sender, me, scope, id)
          await tracking.save()
          sessionFor(sender, me, scope, id)
        })
      } catch {
        return 'blocked'
      } finally {
        sending.delete(sender)
      }
    }
  )
}
