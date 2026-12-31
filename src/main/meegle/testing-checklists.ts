import type { Space, TestingChecklist } from '../../shared/meegle'
import { Notice, type ReadProject } from './mcp'
import { itemLink, relatedItems, relations } from './related-items'
import type { BoardConfig } from './board-start'

export async function checklists(
  read: ReadProject,
  space: Space,
  types: BoardConfig['types']
): Promise<TestingChecklist[]> {
  const type = types.checklist
  if (!type) {
    throw new Notice('当前空间未识别到提测清单。')
  }
  const lists = await relatedItems(
    read,
    space,
    '提测清单',
    ['提测需求'],
    "array_contains(`__开发人员`, current_login_user()) AND `work_item_status` IN ('已提测','测试中','测试驳回')"
  )
  const checks = lists.map(({ cells, id, title, status }) => ({
    id,
    title,
    status,
    url: itemLink(space, type, id),
    stories: [...new Set(relations(cells, '提测需求'))]
  }))
  const ids = [...new Set(checks.flatMap((c) => c.stories))]
  const active = new Set<string>()
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50)
    const stories = await relatedItems(
      read,
      space,
      types.story,
      [],
      `\`work_item_id\` IN (${batch.join(',')})`
    )
    if (stories.length !== batch.length || stories.some((s) => !batch.includes(s.id))) {
      throw new Notice('关联需求读取不完整。')
    }
    for (const story of stories) {
      if (!['已完成', '已关闭', '已终止', '已取消', '已上线'].includes(story.status)) {
        active.add(story.id)
      }
    }
  }
  return checks
    .map((c) => ({ ...c, stories: c.stories.filter((id) => active.has(id)) }))
    .filter((c) => c.stories.length)
}
