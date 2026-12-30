import { create } from 'zustand'
import type { AssistantAction, AssistantState } from '../../../shared/feishu-assistant'
export const useAssistant = create<{
  state?: AssistantState
  pending: boolean
  error?: string
  jump?: { id: string; space: string; account: string }
}>(() => ({ pending: false }))
export async function assistantRequest(action: AssistantAction) {
  const api = window.api?.feishuAssistant
  if (!api) {
    useAssistant.setState({ error: '请重启本机 Clam 开发版。' })
    return false
  }
  useAssistant.setState({ pending: true, error: undefined })
  try {
    const state = await api.request(action)
    useAssistant.setState({ state, error: state.error })
    return !state.error
  } catch {
    useAssistant.setState({ error: '无法访问需求群智能体，请检查本机配置。' })
    return false
  } finally {
    useAssistant.setState({ pending: false })
  }
}
