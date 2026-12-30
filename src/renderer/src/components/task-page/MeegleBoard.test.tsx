// @vitest-environment happy-dom
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { MeegleBoard, filterParticipation } from './MeegleBoard'
const items = [
  { id: '1', title: 'A', status: '开始', roles: ['需求提出人'] },
  { id: '2', title: 'B', status: '测试中', roles: ['后端', '测试'] },
  { id: '3', title: 'C', status: '已完成', roles: ['后端'] },
  { id: '4', title: 'D', status: '研发中', roles: ['需求提出人', '开发'] },
  { id: '5', title: 'E', status: '待联调', roles: [] }
]
it('keeps active responsibilities, including mixed roles, separate from requester-only matches', () => {
  expect(filterParticipation(items, 'active').map((i) => i.id)).toEqual(['2', '3', '4'])
  expect(filterParticipation(items, '后端').map((i) => i.id)).toEqual(['2', '3'])
  expect(filterParticipation(items, '需求提出人').map((i) => i.id)).toEqual(['1', '4'])
  expect(filterParticipation(items, 'all')).toHaveLength(5)
})
it('uses original workflow stages, puts engineering first and keeps closed issues searchable', () => {
  const render = (searching: boolean) =>
    renderToStaticMarkup(
      <MeegleBoard
        board={{ scope: 'one', spaces: [], items, more: false }}
        searching={searching}
        selected=""
        busy=""
        select={vi.fn()}
        more={null}
      />
    )
  const active = render(false)
  expect(active).toMatch(/data-meegle-stage="研发中".*data-meegle-stage="测试中"/)
  expect(active).not.toContain('data-meegle-item="1"')
  expect(active).not.toContain('data-meegle-item="3"')
  expect(render(true)).toContain('data-meegle-item="3"')
})
