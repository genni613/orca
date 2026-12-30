export type AssistantPhase = 'off' | 'connecting' | 'online' | 'reconnecting' | 'failed'
export type GroupLink = { id: string; chat: string }
export type ProjectActivity = { id: string; at: number; reason: string }
export type AssistantState = {
  appId: string
  identified: boolean
  configured: boolean
  enabled: boolean
  phase: AssistantPhase
  error?: string
  account?: string
  space?: string
  links: GroupLink[]
  activity: ProjectActivity[]
  hasBindings: boolean
}
export type AssistantAction =
  | { type: 'status' | 'stop' | 'forget' }
  | { type: 'identify'; account: string; appId: string; openId: string }
  | { type: 'start'; appId: string; secret?: string }
  | { type: 'bind' | 'unbind'; scope: string; id: string; chat: string }
export type AssistantApi = {
  request: (action: AssistantAction) => Promise<AssistantState>
  subscribe: (callback: (state: AssistantState, alert?: ProjectActivity) => void) => () => void
}
