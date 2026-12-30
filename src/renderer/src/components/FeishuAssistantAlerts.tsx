import { useEffect } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { assistantRequest, useAssistant } from './use-feishu-assistant'
import { meegleReads } from './meegle-reads'
import { warmMeegle, runMeegle, useMeegleState } from './use-meegle-connection'
export function FeishuAssistantAlerts() {
  useEffect(() => {
    void warmMeegle()
    const api = window.api?.feishuAssistant
    if (!api) {
      return
    }
    const unsubscribe = api.subscribe((state, alert) => {
      useAssistant.setState({ state })
      const { account, space } = state
      if (!alert || !account || !space) {
        return
      }
      meegleReads.invalidate(account, space, alert.id)
      toast(`飞书项目 #${alert.id} · ${alert.reason}`, {
        action: {
          label: '查看需求',
          onClick: () => {
            const current = useAssistant.getState().state
            if (current?.account !== account || current.space !== space) {
              return
            }
            useAssistant.setState({ jump: { account, space, id: alert.id } })
            useAppStore.getState().openTaskPage({ taskSource: 'meegle' })
          }
        }
      })
    })
    void assistantRequest({ type: 'status' }).then(() => {
      const status = useAssistant.getState().state
      if (status?.enabled && status.hasBindings && !useMeegleState.getState().info) {
        void runMeegle()
      }
    })
    return unsubscribe
  }, [])
  return null
}
