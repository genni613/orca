import type { DashboardCardDisplayState } from './dashboard-snapshot'
export type ProjectLink = {
  repoId: string
  base: string
  branch: string
  source: string
}

export type Space = { key: string; name: string; slug?: string }
export type TestingChecklist = Pick<Item, 'id' | 'title' | 'status'> & {
  url?: string
  stories: string[]
}

export type Defect = Pick<Item, 'id' | 'title' | 'status'> & {
  stories: string[]
  mine: boolean
  owners: string[]
  url?: string
  description: string
}
export function unresolved(bug: Defect) {
  return ['OPEN', '未开始', '已确认', '重新打开', '挂起'].includes(bug.status)
}

export type Item = {
  id: string
  title: string
  status: string
  roles?: string[]
  prdKeys?: string[]
  prdTitle?: string
}
export type Detail = Item & {
  url: string
  summary: string
  cards?: Prd[]
  summaryDoc?: string
  roles: string[]
  nodes: string[]
  stateFlow?: boolean
  nodeWarning: string
}
export type Prd = {
  key: string
  title: string
  source: string
  url?: string
  body?: string
  note?: string
}
export type Prds = { docs: Prd[]; note: string; retry?: boolean }
export type Plan = {
  id: string
  title: string
  stage: string
  node: string
  start: string
  end: string
  passed: boolean
  reached: boolean
}
export type Week = { today: string; monday: string; rows: Plan[] }

export type Board = {
  partial?: boolean
  spaces: Space[]
  current?: Space
  scope: string
  items: Item[]
  more: boolean
  week?: Week
  warning?: string
}
export type Result<T> = { value: T } | { error: string; reset: boolean }
export type Connection =
  | { state: 'connected'; name: string; account: string; spaces: Space[]; current?: Space }
  | {
      state:
        | 'unavailable'
        | 'missing'
        | 'login'
        | 'access'
        | 'changed'
        | 'error'
        | 'cancelled'
        | 'disconnected'
    }
export type ConnectionAction =
  | 'restore'
  | 'check'
  | 'disconnect'
  | 'reconnect'
  | 'login'
  | 'cancel'
  | 'select'
export type LocalBot = { id: string; name: string }
export type AgentActivity = {
  key: string
  state: DashboardCardDisplayState
  name: string
  task: string
  branch: string
}
export type BotReports = Record<string, BotWorkspaceReport>
export type BotWorkspace = {
  agents?: AgentActivity[]
  bot: string
  repo: string
  root: string
  path: string
  branch: string
  base: string
}
export type BotWorkspaceReport = { tracking: boolean; rows: BotWorkspace[]; incomplete?: boolean }
export type MeegleApi = {
  assignedDefects: (scope: string) => Promise<Result<Defect[]>>
  linkedDefects: (scope: string) => Promise<Result<Defect[]>>
  checklists: (scope: string) => Promise<Result<TestingChecklist[]>>
  agentReports: (scope: string) => Promise<Result<BotReports>>
  botWorkspaces: (scope: string, id: string) => Promise<Result<BotWorkspaceReport>>
  titles: (scope: string, keys: string[]) => Promise<Result<Record<string, string>>>
  bots: (scope: string, id: string) => Promise<Result<LocalBot[]>>
  handoff: (
    scope: string,
    id: string,
    bot: string,
    body: string
  ) => Promise<'sent' | 'cancelled' | 'unknown' | 'blocked'>
  connection: (action: ConnectionAction, key?: string) => Promise<Connection>
  canWarm?: () => Promise<boolean>
  board: (
    key?: string,
    search?: string,
    preview?: (board: Board) => void,
    force?: boolean
  ) => Promise<Result<Board>>
  more: (scope: string) => Promise<Result<Pick<Board, 'items' | 'more'>>>
  detail: (scope: string, id: string) => Promise<Result<Detail>>
  documents: (scope: string, id: string) => Promise<Result<Prds>>
}
