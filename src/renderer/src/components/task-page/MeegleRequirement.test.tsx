// @vitest-environment happy-dom
import { cleanup, render, fireEvent } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Requirement } from './MeegleRequirement'
vi.mock('@/store', () => ({
  useAppStore: (select: (store: unknown) => unknown) => select({ repos: [], settings: {} })
}))
vi.mock('../use-feishu-assistant', () => ({ useAssistant: () => ({}) }))
vi.mock('@/runtime/runtime-repo-client', () => ({}))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const bug = {
  id: '17',
  title: '金额不对',
  stories: ['1'],
  status: 'OPEN',
  owners: [],
  mine: true,
  description: '详情页'
}
const item = {
  id: '1',
  title: '订单',
  status: '测试中',
  summary: '需求内容',
  roles: ['开发'],
  nodes: [],
  url: '',
  nodeWarning: ''
}
const board = { scope: 'demo', items: [item], spaces: [], more: false }
const props = {
  board,
  account: 'demo',
  space: 'main',
  docs: { docs: [{ key: 'test', source: '飞书', title: '订单 PRD', body: '文档内容' }], note: '' },
  checks: { data: [] },
  defects: { data: [bug] },
  progress: { rows: [], bot: { refresh: vi.fn() } }
}
it('keeps the draft across tabs but clears it when switching stories', async () => {
  const handoff = vi.fn()
  vi.stubGlobal('api', { meegle: { bots: async () => ({ value: [] }), handoff } })
  const ui = render(<Requirement key="1" {...props} item={item} />)
  const tab = (name: string) => ui.getByRole('tab', { name })
  expect(tab('概览').getAttribute('aria-selected')).toBe('true')
  expect(ui.getByText('待解决 Bug 1 · 我的 1')).toBeTruthy()
  fireEvent.mouseDown(tab('需求与 PRD'), { button: 0, ctrlKey: false })
  expect(await ui.findByText('文档内容')).toBeTruthy()
  fireEvent.mouseDown(tab('测试与缺陷'), { button: 0, ctrlKey: false })
  fireEvent.click(ui.getByText(/金额不对/))
  fireEvent.click(ui.getByText('移交缺陷给 Bot'))
  fireEvent.change(await ui.findByLabelText('交接内容'), { target: { value: '保留草稿' } })
  fireEvent.mouseDown(tab('研发进度'), { button: 0, ctrlKey: false })
  expect(tab('研发进度').getAttribute('aria-selected')).toBe('true')
  fireEvent.mouseDown(tab('测试与缺陷'), { button: 0, ctrlKey: false })
  expect(ui.getByDisplayValue('保留草稿')).toBeTruthy()
  ui.rerender(<Requirement key="2" {...props} item={{ ...item, id: '2' }} />)
  expect(tab('概览').getAttribute('aria-selected')).toBe('true')
  expect(ui.queryByDisplayValue('保留草稿')).toBeNull()
  expect(ui.queryByText(/金额不对/)).toBeNull()
  expect(handoff).not.toHaveBeenCalled()
})
