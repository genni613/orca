import { Notice, malformed, record, type ReadProject } from './mcp'
import type { Space } from '../../shared/meegle'
import { rows, required, text, type Schema, type Row } from './requirements'
export type Identity = { key: string; user: string; name: string }
// Identity is bound to the active token. Explicit rechecks and handoffs bypass the cache.
export async function identity(read: ReadProject, fresh = false): Promise<Identity> {
  const raw = await read('user me', { fresh })
  const data: Row = Array.isArray(raw) ? { list: raw } : record(raw)
  const users = data.list ?? data.users ?? data.user_list ?? data.user_infos
  if (Array.isArray(users) && users.length !== 1) {
    throw malformed()
  }
  const me = record(Array.isArray(users) ? users[0] : (data.user ?? data.user_info ?? data))
  const user = required(me.user_key)
  return {
    user,
    name: text(me.name_cn) || text(me.name_en) || user,
    key: JSON.stringify([text(me.tenant_key ?? me.tenant_id), user])
  }
}

async function paged(load: (page: number) => Promise<unknown>, ...keys: string[]) {
  const result: Row[] = []
  for (let page = 1; page <= 20; page++) {
    const data = await load(page)
    const part = rows(data, ...keys)
    result.push(...part)
    const meta = Array.isArray(data) ? {} : record(data)
    const more = meta.pagination ? record(meta.pagination).has_more : meta.has_more
    if (more === false || (part.length < 50 && !more)) {
      return result
    }
  }
  throw new Notice('空间或配置分页过多，请核对飞书项目返回。')
}

export async function spaces(read: ReadProject, key?: string): Promise<Space[]> {
  const list = await paged(
    (page_num) => read('project search', { page_num, ...(key ? { project_key: key } : {}) }),
    'projects',
    'project_list',
    'project_infos'
  )
  return list.map((p) => ({
    key: required(p.project_key ?? p.key),
    name: required(p.project_name ?? p.name),
    slug: text(p.simple_name) || undefined
  }))
}

export async function storyType(read: ReadProject, project_key: string) {
  const types = rows(
    await read('workitem meta-types', { project_key }),
    'work_item_types',
    'work_item_type_list',
    'types'
  )
  const key = (r: Row) => text(r.type_key ?? r.work_item_type_key ?? r.key)
  const story =
    types.find((t) => key(t) === 'story') ??
    types.find((t) => text(t.type_name ?? t.work_item_type_name ?? t.name) === '需求')
  if (!story || !key(story)) {
    throw new Notice('未识别到需求类型，请检查空间配置。')
  }
  const check = types.find(
    (t) => text(t.type_name ?? t.work_item_type_name ?? t.name) === '提测清单'
  )
  return { story: key(story), checklist: check && key(check) }
}

export async function schema(
  read: ReadProject,
  project_key: string,
  type: string
): Promise<Schema> {
  const params = { project_key, work_item_type: type }
  const roles = await paged(
    (page_num) => read('workitem meta-roles', { ...params, page_num }),
    'roles',
    'role_list',
    'role_configs'
  )
  if (!roles.length) {
    throw new Notice('缺少角色配置，无法筛选本人需求。')
  }
  return {
    type,
    roles: [...new Set(roles.map((r) => required(r.role_name ?? r.name)))],
    statusKey: 'work_item_status'
  }
}
