import type { Space } from '../../shared/meegle'
import { malformed, Notice, record, type ReadProject } from './mcp'
import { field, mqlPage, required, rows, type Cursor, type Row } from './requirements'

export function numericId(value: unknown) {
  const id = required(value)
  if (!/^\d+$/.test(id)) {
    throw malformed()
  }
  return id
}

export function itemLink(space: Space, type: string, id: string) {
  return space.slug && /^[\w-]+$/.test(space.slug) && /^[\w-]+$/.test(type)
    ? `https://project.feishu.cn/${space.slug}/${type}/detail/${id}`
    : undefined
}

export function value(cells: Row[], key: string) {
  const cell = cells.find((c) => c.key === key || c.name === key)
  if (!cell) {
    throw malformed()
  }
  if (cell.value === null) {
    return null
  }
  return record(cell.value)[required(cell.value_type)]
}

export function relations(cells: Row[], key: string) {
  const v = value(cells, key)
  if (v === null) {
    return []
  }
  return (Array.isArray(v) ? v : [v]).map((x) => numericId(record(x).key))
}

export async function relatedItems(
  read: ReadProject,
  space: Space,
  type: string,
  fields: string[],
  where: string
) {
  const columns = ['work_item_id', 'name', 'work_item_status', ...fields].map(field)
  const mql = `SELECT ${columns.join(', ')} FROM ${field(space.name)}.${field(type)} WHERE ${where}`
  const result: { cells: Row[]; id: string; title: string; status: string }[] = []
  let cursor: Cursor | undefined
  do {
    const page = await mqlPage(read, space, mql, cursor)
    for (const row of page.records) {
      const cells = rows(row, 'moql_field_list')
      const status = value(cells, 'work_item_status')
      result.push({
        cells,
        id: numericId(value(cells, 'work_item_id')),
        title: required(value(cells, 'name')),
        status: required(Array.isArray(status) ? status.map(required).join('、') : status)
      })
    }
    cursor = page.next
    if ((!cursor && result.length !== page.count) || (cursor && cursor.page > 20)) {
      throw new Notice('关联工作项分页不完整。')
    }
  } while (cursor)
  if (new Set(result.map((r) => r.id)).size !== result.length) {
    throw malformed()
  }
  return result
}
