import { ipcMain, type WebContents } from 'electron'
import { getAppEnvironment } from '../../shared/app-environment'
import type { AssistantAction, AssistantState } from '../../shared/feishu-assistant'
import type { Connection } from '../../shared/meegle'
import type { Target } from '../meegle/assistant-config'
import { FeishuAssistant } from '../meegle/assistant'
import { isTrustedUIRenderer, sendToTrustedUIRenderer } from './ui'

let service: FeishuAssistant | undefined
let target: Target | undefined
export function selectAssistantAccount(info: Connection) {
  target =
    info.state === 'connected' && info.current
      ? { account: info.account, space: info.current.key }
      : undefined
  service?.select(target)
}
export function registerAssistant(
  authorize: (sender: WebContents, scope: string, id: string) => Promise<Target>
) {
  ipcMain.handle(
    'meegle:assistant',
    async (event, action: AssistantAction): Promise<AssistantState> => {
      if (!isTrustedUIRenderer(event.sender) || event.senderFrame !== event.sender.mainFrame) {
        throw new Error('Untrusted renderer')
      }
      try {
        if (!service) {
          service = new FeishuAssistant((state, alert) =>
            sendToTrustedUIRenderer('meegle:assistant-state', { state, alert })
          )
          service.select(target)
          getAppEnvironment().onWillQuit(() => service?.close())
        }
        if (action.type === 'bind' || action.type === 'unbind') {
          const verified = await authorize(event.sender, action.scope, action.id)
          return service.apply(action, verified)
        }
        return service.apply(action)
      } catch {
        if (service) {
          return service.state('请重新检查飞书项目账号并刷新需求。')
        }
        throw new Error('Cannot load local assistant configuration')
      }
    }
  )
}
