// @vitest-environment happy-dom
import { fireEvent, render } from '@testing-library/react'
import { workGroup } from './meegle-work'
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
it('starts with personal work and retains original stages and ended stories in search', () => {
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
  expect(active).toContain('data-meegle-stage="提测与测试"')
  expect(render(true)).toMatch(/data-meegle-stage="研发中".*data-meegle-stage="测试中"/)
  expect(active).not.toContain('data-meegle-item="1"')
  expect(active).not.toContain('data-meegle-item="3"')
  expect(render(true)).toContain('data-meegle-item="3"')
})

const bug = {
  id: '9',
  title: 'Bug',
  status: 'OPEN',
  mine: true,
  stories: ['4'],
  owners: [],
  description: ''
}
const rejected = { id: '8', title: 'Test', status: '测试驳回', stories: ['4'] }
const progress = {
  bot: { refresh: vi.fn() },
  rows: [{ key: 'p', branch: 'topic', task: '测试', name: 'Codex', state: 'waiting' as const }]
}
it('prioritizes action on one card and switches to the original stage without losing signals', () => {
  const ui = render(
    <MeegleBoard
      board={{ scope: 'one', spaces: [], items: [...items, items[3]], more: false }}
      agents={new Map([['4', progress]])}
      checks={{ data: [rejected] }}
      defects={{ data: [bug] }}
      searching={false}
      selected=""
      busy=""
      select={vi.fn()}
      more={null}
    />
  )
  const cards = () => ui.container.querySelectorAll('[data-meegle-item="4"]')
  expect(cards()).toHaveLength(1)
  expect(cards()[0].closest('section')?.dataset.meegleStage).toBe('Agent 等我处理')
  fireEvent.click(ui.getByText('飞书阶段'))
  expect(cards()[0].closest('section')?.dataset.meegleStage).toBe('研发中')
  expect(cards()[0].textContent).toContain('测试驳回')
  expect(cards()[0].textContent).toContain('待解决 Bug 1')
  ui.unmount()
})
it('ignores stale sections, other owners and completed nodes when choosing my next step', () => {
  const story = items[3]
  const tests = { data: [rejected, { ...rejected, id: '11', status: '已提测' }] }
  const dev = {
    id: story.id,
    title: 'D',
    stage: '研发中',
    node: '后端开发',
    passed: false,
    reached: true,
    start: '2026-01-01',
    end: '2026-01-05'
  }
  const stale = { data: [bug], error: 'offline' }
  expect(workGroup(story, [], undefined, { data: [bug] }, tests)).toBe('待修 Bug')
  expect(workGroup(story, [], undefined, { data: [{ ...bug, mine: false }] }, tests)).toBe(
    '提测驳回'
  )
  expect(workGroup(story, [dev], undefined, stale, { ...tests, error: 'offline' })).toBe('待我开发')
  expect(workGroup(story, [{ ...dev, reached: false }])).toBe('待进入开发')
  expect(workGroup(story, [{ ...dev, passed: true }])).toBe('其他进行中')
  expect(workGroup(items[2], [], progress)).toBe('已结束')
})
