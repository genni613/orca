import { Notice, record, type ReadProject } from './mcp'
import type { Detail, Space } from '../../shared/meegle'
import { rows, required, text, type brief } from './requirements'
function mine(owners: unknown, user: string) {
  return (
    Array.isArray(owners) &&
    owners.some(
      (o) =>
        (typeof o === 'object' && o ? text(record(o).user_key ?? record(o).key) : text(o)) === user
    )
  )
}

export async function detail(
  read: ReadProject,
  space: Space,
  type: string,
  id: string,
  user: string,
  item: Awaited<ReturnType<typeof brief>>
): Promise<Detail> {
  const { data, summary } = item
  const slug = data.owned_project && text(record(data.owned_project).simple_name)
  const route = type === 'story' ? 'story' : ''
  const url =
    text(data.url ?? data.work_item_url ?? data.link) ||
    (typeof slug === 'string' && /^[a-zA-Z0-9_-]+$/.test(slug) && route
      ? `https://project.feishu.cn/${slug}/${route}/detail/${id}`
      : '')
  const members = data.role_members ?? data.role_owners
  const roles = Array.isArray(members)
    ? members
        .map(record)
        .filter((r) => mine(r.members ?? r.owners ?? r.user_keys, user))
        .map((r) => text(r.role_name ?? r.role ?? r.name))
        .filter(Boolean)
    : []
  const result: Detail = {
    ...summary,
    roles,
    summary:
      text(data.description) || (data.description ? '描述格式暂不支持，请在飞书项目中查看。' : ''),
    url:
      /^https:\/\/project\.feishu\.cn\/[^\s?#]+$/.test(url) && url.split('/').includes(id)
        ? url
        : '',
    nodes: [],
    nodeWarning: ''
  }
  if (
    data.work_item_mod === '状态流' ||
    data.workflow_type === 'state' ||
    data.is_state_flow === true
  ) {
    return { ...result, stateFlow: true }
  }
  if (Array.isArray(data.work_item_current_node)) {
    result.nodes = data.work_item_current_node
      .map(record)
      .map((node) => required(node.name) + (mine(node.owners, user) ? ' · 我负责' : ''))
    return result
  }
  try {
    const response = await read('workflow get-node', {
      project_key: space.key,
      work_item_id: id,
      page_num: 1
    })
    const nodes = rows(response, 'nodes', 'node_list', 'node_infos')
    for (const n of nodes) {
      if (
        n.is_current === true ||
        ['doing', 'in_progress', '进行中'].includes(text(n.status ?? n.node_status))
      ) {
        result.nodes.push(
          required(n.node_name ?? n.name) +
            (mine(n.owners ?? n.node_owners, user) ? ' · 我负责' : '')
        )
      }
    }
    if (nodes.length >= 20) {
      result.nodeWarning = '仅检查了前 20 个节点，请查看原文。'
    } else if (nodes.length && !result.nodes.length) {
      result.nodeWarning = '未确认活跃节点，请查看原文。'
    }
  } catch (e) {
    if (e instanceof Notice && (e.reason === 'login' || e.reason === 'changed')) {
      throw e
    }
    result.nodeWarning = '节点读取失败，可重新加载详情。'
  }
  return result
}
