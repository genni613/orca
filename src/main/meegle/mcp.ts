import { session, isCurrent, rejectSession } from './oauth'
import {
  denied,
  expired,
  malformed,
  Notice,
  parseJson,
  post,
  record,
  type ReadProject
} from './protocol'
export { malformed, Notice, record, parseJson, type ReadProject } from './protocol'
const tools = {
  'user me': 'search_user_info',
  'project search': 'search_project_info',
  'workitem meta-types': 'list_workitem_types',
  'workitem meta-fields': 'list_workitem_field_config',
  'workitem meta-roles': 'list_workitem_role_config',
  'workitem query': 'search_by_mql',
  'workitem get': 'get_workitem_brief',
  'workflow get-node': 'get_node_detail',
  'workhour list-schedule': 'list_schedule'
} as const
let seq = 0
type Session = Awaited<ReturnType<typeof session>>
const owners = new WeakMap<Session, Promise<unknown>>()
async function call(auth: Session, tool: string, args: Record<string, unknown>) {
  try {
    const id = ++seq
    const rpc = await post(
      '/mcp_server/v1',
      { jsonrpc: '2.0', id, method: 'tools/call', params: { name: tool, arguments: args } },
      auth.access
    )
    if (!isCurrent(auth)) {
      throw expired()
    }
    if (rpc.id !== id) {
      throw malformed()
    }
    const result = record(rpc.result ?? {})
    const content = Array.isArray(result.content) ? result.content.map(record) : []
    const text = content.find(
      (c) => c.type === 'text' && typeof c.text === 'string' && c.text && !/^log_?id:/.test(c.text)
    )?.text
    if (rpc.error || result.isError) {
      const message = JSON.stringify(rpc.error ?? text ?? '')
      if (/unauthenticated|not.logged|\b401\b|token.expired|未登录|登录过期/i.test(message)) {
        throw expired()
      }
      if (/forbidden|permission.denied|\b403\b|无权限|权限不足/i.test(message)) {
        throw denied()
      }
      throw new Notice('飞书项目查询失败，请检查权限和查询条件。', 'query')
    }
    if (typeof text !== 'string') {
      throw malformed()
    }
    return parseJson(text)
  } catch (error) {
    if (error instanceof Notice && error.reason === 'login') {
      rejectSession(auth)
    }
    throw error
  }
}
// Only the verified identity of this exact OAuth token may be reused.
export const readMcp: ReadProject = async (command, params = {}) => {
  const auth = await session()
  if (!isCurrent(auth)) {
    throw expired()
  }
  if (command !== 'user me') {
    return call(auth, tools[command], params)
  }
  if (params.fresh !== true && owners.has(auth)) {
    return owners.get(auth)
  }
  const pending = call(auth, tools[command], { user_keys: ['current_login_user()'] })
  owners.set(auth, pending)
  try {
    return await pending
  } catch (error) {
    if (owners.get(auth) === pending) {
      owners.delete(auth)
    }
    throw error
  }
}
