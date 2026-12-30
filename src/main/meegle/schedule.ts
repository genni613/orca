import { malformed, Notice, record, type ReadProject } from './mcp'
import type { Week, Plan } from '../../shared/meegle'
export function shift(date: string, n: number) {
  return new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10)
}
export function calendar(offset: number, now = Date.now()) {
  const today = new Date(now + 28800000).toISOString().slice(0, 10)
  const monday = shift(today, offset * 7 - ((new Date(today).getUTCDay() + 6) % 7))
  return { today, monday }
}
export async function personalTasks(
  read: ReadProject,
  space: string,
  user: string,
  start: string,
  end: string,
  type?: string
) {
  const result = record(
    await read('workhour list-schedule', {
      project_key: space,
      ...(type ? { work_item_type_keys: [type] } : {}),
      user_keys: [user],
      start_time: start,
      end_time: end
    })
  )
  const people = result.user_workload_list
  if (
    !Array.isArray(people) ||
    people.length !== 1 ||
    record(record(people[0]).user_info).userKey !== user
  ) {
    throw malformed()
  }
  const tasks = record(people[0]).tasks
  if (!Array.isArray(tasks) && tasks !== null) {
    throw malformed()
  }
  if (record(result.pagination).has_more !== false) {
    throw new Notice('排期结果不完整，请在飞书项目核对。')
  }

  return (tasks ?? []).map(record).filter((t) => !t.page_context_only)
}
export async function statusNames(read: ReadProject, space: string, type: string) {
  const fields = record(
    await read('workitem meta-fields', {
      project_key: space,
      work_item_type: type,
      field_keys: ['work_item_status'],
      page_num: 1
    })
  ).list
  const options = Array.isArray(fields)
    ? fields.map(record).find((f) => f.field_key === 'work_item_status')?.option
    : null
  const names = new Map<string, string>()
  if (Array.isArray(options)) {
    for (const o of options.map(record)) {
      if (typeof o.option_name === 'string') {
        names.set(String(o.option_id), o.option_name)
      }
    }
  }

  return names
}
export async function weekFor(
  read: ReadProject,
  space: string,
  user: string,
  type: string,
  offset: number,
  loadNames = () => statusNames(read, space, type)
): Promise<Week> {
  const dates = calendar(offset)
  const tasks = await personalTasks(
    read,
    space,
    user,
    shift(dates.monday, -7),
    shift(dates.monday, 13),
    type
  )
  const rows: Plan[] = []
  if (!tasks.length) {
    return { ...dates, rows }
  }
  const names = await loadNames()
  for (const t of tasks) {
    const item = record(t.work_item_info),
      state = record(t.state),
      time = record(t.time)
    const id = String(item.id),
      title = item.name,
      stage = item.work_item_status,
      node = state.state_name
    const { passed, reached } = state
    if (
      !/^\d+$/.test(id) ||
      typeof title !== 'string' ||
      typeof stage !== 'string' ||
      typeof node !== 'string' ||
      typeof passed !== 'boolean' ||
      typeof reached !== 'boolean' ||
      typeof time.start !== 'string' ||
      typeof time.end !== 'string'
    ) {
      throw malformed()
    }
    const start = time.start.slice(0, 10),
      end = time.end.slice(0, 10)
    if (
      ![start, end].every(
        (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && shift(d, 0) === d
      ) ||
      end < start
    ) {
      throw malformed()
    }
    rows.push({
      id,
      title,
      stage: names.get(stage) ?? '阶段未知',
      node,
      start,
      end,
      passed,
      reached
    })
  }
  return {
    ...dates,
    rows: rows.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))
  }
}
