import { unresolved, type Defect, type Space } from '../../shared/meegle'
import { malformed, record, type ReadProject } from './mcp'
import { itemLink, numericId, relatedItems, relations, value } from './related-items'
import { text } from './requirements'

async function issues(
  read: ReadProject,
  space: Space,
  user: string,
  where: string
): Promise<Defect[]> {
  const result = await relatedItems(
    read,
    space,
    'issue',
    ['_field_linked_story', '__经办人', 'description'],
    where
  )
  return result.map(({ cells, id, title, status }) => {
    const people = value(cells, '__经办人') ?? []
    if (!Array.isArray(people)) {
      throw malformed()
    }
    const owners = people.map(record)
    const description = text(value(cells, 'description'))
    return {
      id,
      title,
      status,
      stories: relations(cells, '_field_linked_story'),
      url: itemLink(space, 'issue', id),
      mine: owners.some((o) => text(o.user_key) === user),
      owners: owners.map((o) => text(o.name_cn) || text(o.name_en)).filter(Boolean),
      description:
        description.length > 4000 ? `${description.slice(0, 4000)}…（请查看缺陷原文）` : description
    }
  })
}

export async function assignedDefects(read: ReadProject, space: Space, user: string) {
  const mine = await issues(
    read,
    space,
    user,
    "array_contains(`__经办人`, current_login_user()) AND `work_item_status` NOT IN ('关闭','已拒绝','已修复','已验证','已终止')"
  )
  if (mine.some((b) => !b.mine)) {
    throw malformed()
  }
  return mine.filter(unresolved)
}

export async function linkedDefects(read: ReadProject, space: Space, user: string, ids: string[]) {
  const bugs = new Map<string, Defect>()
  for (let start = 0; start < ids.length; start += 50) {
    const batch = ids.slice(start, start + 50).map(numericId)
    const result = await issues(
      read,
      space,
      user,
      `any_relation_match(\`_field_linked_story\`, x -> x.\`工作项ID<target:all>\` IN (${batch.join(',')}))`
    )
    for (const bug of result) {
      if (!bug.stories.some((id) => batch.includes(id))) {
        throw malformed()
      }
      bugs.set(bug.id, bug)
    }
  }
  return [...bugs.values()]
}
