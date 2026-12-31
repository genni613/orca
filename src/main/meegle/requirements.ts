import { Notice, malformed, record, type ReadProject } from './mcp'
import type { Item, Space } from '../../shared/meegle'

export type Row = Record<string, unknown>

export type Schema = { type: string; roles: string[]; statusKey: string }
export type Cursor = { session: string; group: string; page: number; count: number }

export function text(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim()
  }
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return String(value)
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const v = record(value)
    return text(v.label ?? v.name ?? v.text ?? v.value)
  }
  return ''
}

export function required(value: unknown) {
  const result = text(value)
  if (!result) {
    throw malformed()
  }
  return result
}

export function rows(value: unknown, ...keys: string[]): Row[] {
  if (Array.isArray(value)) {
    return value.map(record)
  }
  const root = record(value)
  for (const key of [...keys, 'list', 'items']) {
    const list = root[key]
    if (Array.isArray(list)) {
      return list.map(record)
    }
  }
  throw malformed()
}

export function field(name: string) {
  if (!name || /[\p{Cc}`\\]/u.test(name)) {
    throw new Notice('空间或角色名称含不支持的字符。')
  }
  return `\`${name}\``
}

export function query(space: Space, config: Schema, search: string) {
  if (/[\p{Cc}'\\]/u.test(search)) {
    throw new Notice('搜索不支持单引号、反斜杠和控制字符。')
  }
  const terms = config.roles.map((r) => `array_contains(${field(`__${r}`)}, current_login_user())`)
  if (!terms.length) {
    throw malformed()
  }
  const where = [`(${terms.join(' OR ')})`]
  if (search) {
    where.push(
      /^#?\d+$/.test(search)
        ? `${field('work_item_id')} = ${search.replace(/^#/, '')}`
        : `${field('name')} LIKE '%${search.replace(/[%_]/g, '\\$&')}%'`
    )
  }
  return `SELECT ${['work_item_id', 'name', 'description', config.statusKey, ...config.roles.map((role) => `__${role}`)].map(field).join(', ')} FROM ${field(
    space.name
  )}.${field(config.type)} WHERE ${where.join(' AND ')}`
}

function flatten(row: Row) {
  const fields = row.workitem_fields ?? row.work_item_fields ?? row.fields ?? row.field_value_pairs
  if (!fields) {
    return row
  }
  if (!Array.isArray(fields)) {
    return { ...record(fields), ...row }
  }
  const values: Row = {}
  for (const entry of fields.map(record)) {
    values[required(entry.field_key ?? entry.key ?? entry.field_name)] =
      entry.field_value ?? entry.value
  }
  return { ...values, ...row }
}

function item(raw: Row, space: Space, config: Schema): Item {
  const r = flatten(raw.work_item_info ? { ...raw, ...record(raw.work_item_info) } : raw)
  if (
    (r.project_key != null && required(r.project_key) !== space.key) ||
    (r.work_item_type_key != null && required(r.work_item_type_key) !== config.type)
  ) {
    throw malformed()
  }
  const id = required(r.work_item_id ?? r.id ?? r['工作项id'] ?? r['工作项ID'])
  if (!/^\d+$/.test(id)) {
    throw malformed()
  }
  return {
    id,
    title: required(r.name ?? r.work_item_name ?? r['名称']),
    status: text(r[config.statusKey] ?? r.work_item_status ?? r.status ?? r['状态'])
  }
}

export async function mqlPage(read: ReadProject, space: Space, mql: string, cursor?: Cursor) {
  const page = cursor?.page ?? 1
  const result = record(
    await read('workitem query', {
      project_key: space.key,
      ...(cursor
        ? {
            session_id: cursor.session,
            group_pagination_list: [{ group_id: cursor.group, page_num: page }]
          }
        : { mql })
    })
  )
  // Only the initial MQL response carries group metadata and the session.
  let group = cursor?.group
  let count = cursor?.count
  if (!cursor) {
    if (
      result.list === null &&
      text(result.session_id) &&
      result.search_status_info === null &&
      Object.keys(record(result.data)).length === 0
    ) {
      return { records: [], count: 0 }
    }
    const groups = rows(result)
    if (!groups.length) {
      return { records: [], count: 0 }
    }
    if (groups.length !== 1) {
      throw malformed()
    }
    const meta = groups[0]
    count = Number(required(meta.count))
    if (!Number.isSafeInteger(count) || count < 0) {
      throw malformed()
    }
    if (count === 0) {
      return { records: [], count: 0 }
    }
    group = required(rows(meta, 'group_infos')[0]?.group_id)
  }
  if (!group || !count) {
    throw malformed()
  }
  const records = rows(record(result.data)[group])
  if (!records.length) {
    throw malformed()
  }
  const next =
    count > page * 50
      ? { page: page + 1, session: cursor?.session ?? required(result.session_id), group, count }
      : undefined
  return { records, next, count }
}

export async function list(
  read: ReadProject,
  space: Space,
  config: Schema,
  user: string,
  search: string,
  cursor?: Cursor
) {
  const { records, next } = await mqlPage(
    read,
    space,
    cursor ? '' : query(space, config, search),
    cursor
  )
  const items = records.map((row) => {
    const values: Row = {}
    const roles = new Set<string>()
    for (const cell of rows(row, 'moql_field_list')) {
      const key = required(cell.key)
      if (key.startsWith('__')) {
        const role = text(cell.name).replace(/^__/, '')
        if (config.roles.includes(role) && cell.value_type === 'user_value_list' && cell.value) {
          const members = record(cell.value).user_value_list
          if (
            Array.isArray(members) &&
            members.some((member) => text(record(member).user_key) === user)
          ) {
            roles.add(role)
          }
        }
        continue
      }
      if (cell.value == null && (key === config.statusKey || key === 'description')) {
        continue
      }
      const value = record(cell.value)[required(cell.value_type)]
      values[key] = Array.isArray(value) ? value.map(text).filter(Boolean).join('、') : value
    }
    return {
      ...item(values, space, config),
      description: text(values.description),
      roles: config.roles.filter((role) => roles.has(role))
    }
  })
  return { items, next }
}

export async function brief(
  read: ReadProject,
  space: Space,
  config: Schema,
  id: string,
  fields?: string[]
) {
  const result = record(
    await read('workitem get', {
      project_key: space.key,
      work_item_id: id,
      ...(fields ? { fields } : {})
    })
  )
  const nested =
    result.work_item_attribute ?? result.work_item ?? result.workitem ?? result.work_item_info
  const data = flatten(nested ? { ...result, ...record(nested) } : result)
  if (data.owned_project && record(data.owned_project).key !== space.key) {
    throw malformed()
  }
  const summary = item(data, space, config)
  const type = data.work_item_type_key ?? data.type_key ?? data.work_item_type
  const key = type && typeof type === 'object' ? (record(type).key ?? record(type).type_key) : type
  if (summary.id !== id || required(key) !== config.type) {
    throw malformed()
  }
  return { data, summary }
}
