import { expect, it, vi } from 'vitest'
import { assignedDefects, linkedDefects } from './defects'

const space = { key: 'team', name: 'Team', slug: 'test' }
function issue(id: number, parent: string | null, status = 'OPEN', owner = 'self') {
  const cells: Record<string, unknown> = {
    work_item_id: id,
    name: 'Bug',
    description: 'repro',
    work_item_status: [{ label: status }],
    _field_linked_story: parent ? { key: parent } : null,
    __经办人: [{ name_cn: 'Owner', user_key: owner, email: 'private' }]
  }
  return {
    moql_field_list: Object.entries(cells).map(([name, v]) => ({
      key: name === '__经办人' ? '__role_a' : name,
      name,
      value_type: 'x',
      value: v === null ? null : { x: v }
    }))
  }
}
function page(...items: ReturnType<typeof issue>[]) {
  return { list: [{ count: items.length, group_infos: [{ group_id: 'g' }] }], data: { g: items } }
}
it('includes assigned issues without a story and excludes resolved issues', async () => {
  const read = vi.fn().mockResolvedValue(page(issue(1, null), issue(2, '11', '已验证')))
  const bugs = await assignedDefects(read, space, 'self')
  expect(bugs).toMatchObject([
    {
      id: '1',
      stories: [],
      mine: true,
      description: 'repro',
      url: 'https://project.feishu.cn/test/issue/detail/1'
    }
  ])
  expect(JSON.stringify(bugs)).not.toContain('private')
  expect(read.mock.calls[0][1].mql).toContain('current_login_user()')
})
it('batches story IDs, keeps history and does not conflate other owners', async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce(page(issue(1, '1', '关闭'), issue(2, '3', 'OPEN', 'someone')))
    .mockResolvedValueOnce(page(issue(3, '51')))
  const bugs = await linkedDefects(
    read,
    space,
    'self',
    Array.from({ length: 51 }, (_, i) => String(i + 1))
  )
  expect(bugs).toMatchObject([{ status: '关闭' }, { mine: false }, { mine: true }])
  expect(read).toHaveBeenCalledTimes(2)
  expect(read.mock.calls[1][1].mql).toContain('IN (51)')
})
it('refuses unrelated issues and missing access', async () => {
  const read = vi.fn().mockResolvedValue(page(issue(1, '2')))
  await expect(linkedDefects(read, space, 'self', ['1'])).rejects.toThrow()
  await expect(assignedDefects(read, space, 'other')).rejects.toThrow()
})
