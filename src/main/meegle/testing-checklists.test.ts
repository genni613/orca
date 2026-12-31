import { expect, it, vi } from 'vitest'
import { checklists } from './testing-checklists'
const space = { name: 'Example', key: 'x', slug: 'team' }
const types = { story: 'story', checklist: 'type_1' }
function entry(id: number, status: string, stories: string[] = []) {
  return {
    moql_field_list: [
      ['work_item_id', id],
      ['name', 'Title'],
      ['work_item_status', [{ label: status }]],
      ['提测需求', stories.map((key) => ({ key }))]
    ].map(([name, v], i) => ({
      key: i === 3 ? 'field_x' : name,
      name,
      value_type: 'v',
      value: { v }
    }))
  }
}
const response = (items: ReturnType<typeof entry>[], count = items.length) => ({
  session_id: 'session',
  list: [{ count, group_infos: [{ group_id: 'g' }] }],
  data: { g: items }
})
it('preserves distinct active rounds, merges duplicate links and excludes closed requirements', async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce(
      response([entry(5, '测试驳回', ['10', '10', '11']), entry(6, '已提测', ['10'])])
    )
    .mockResolvedValueOnce(response([entry(10, '测试中'), entry(11, '已上线')]))
  expect(await checklists(read, space, types)).toMatchObject([
    { id: '5', stories: ['10'], url: 'https://project.feishu.cn/team/type_1/detail/5' },
    { id: '6', stories: ['10'] }
  ])
  expect(read.mock.calls[0][1].mql).toContain('current_login_user()')
  expect(read.mock.calls[1][1].mql).toContain('IN (10,11)')
})
it('continues an MQL session without resending the initial query', async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce(
      response(
        Array.from({ length: 50 }, (_, i) => entry(i + 1, '已提测')),
        51
      )
    )
    .mockResolvedValueOnce({ data: { g: [entry(51, '测试中', ['3'])] } })
    .mockResolvedValueOnce(response([entry(3, '测试中')]))
  expect(await checklists(read, space, types)).toMatchObject([{ id: '51' }])
  expect(read.mock.calls[1][1]).toEqual({
    project_key: 'x',
    session_id: 'session',
    group_pagination_list: [{ group_id: 'g', page_num: 2 }]
  })
})
it('does not turn incomplete pages or malformed relations into zero results', async () => {
  await expect(
    checklists(vi.fn().mockResolvedValue(response([entry(1, '已提测')], 2)), space, types)
  ).rejects.toThrow('不完整')
  const read = vi.fn().mockResolvedValue(response([entry(1, '已提测', ['1 OR 1'])]))
  await expect(checklists(read, space, types)).rejects.toThrow()
  expect(read).toHaveBeenCalledTimes(1)
})
