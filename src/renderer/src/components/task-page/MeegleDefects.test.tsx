// @vitest-environment happy-dom
import { render, fireEvent, cleanup } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DefectList, MyDefects } from './MeegleDefects'
vi.mock('@/store', () => ({ useAppStore: () => undefined }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const bug = {
  id: '8',
  title: '错位',
  stories: ['1'],
  status: '挂起',
  owners: ['测试'],
  mine: true,
  description: '打开页面'
}
it('filters history, and previews the chosen defect before sending', async () => {
  const handoff = vi.fn()
  vi.stubGlobal('api', { meegle: { bots: async () => ({ value: [] }), handoff } })
  const view = render(
    <DefectList
      item={{
        id: '1',
        title: '会员',
        status: '测试中',
        summary: '',
        roles: [],
        nodes: [],
        url: '',
        nodeWarning: ''
      }}
      board={{ scope: 'demo', items: [], spaces: [], more: false }}
      projects=""
      onTracked={vi.fn()}
      defects={{ data: [bug, { ...bug, id: '9', title: '历史', status: '已修复' }], updated: 1 }}
    />
  )
  expect(view.getByText(/历史/)).toBeTruthy()
  fireEvent.click(view.getByText('我的 1'))
  expect(view.queryByText(/历史/)).toBeNull()
  fireEvent.click(view.getByText(/错位/))
  fireEvent.click(view.getByText('移交缺陷给 Bot'))
  const draft = await view.findByLabelText('交接内容')
  expect(draft.getAttribute('aria-label')).toBe('交接内容')
  expect(draft instanceof HTMLTextAreaElement && draft.value).toContain('缺陷 #8')
  expect(handoff).not.toHaveBeenCalled()
})
it('keeps unrelated assigned issues visible and distinguishes failures from zero', () => {
  const v = render(<MyDefects assigned={{ data: [{ ...bug, stories: [] }] }} onSelect={vi.fn()} />)
  expect(v.getByText('未关联需求')).toBeTruthy()
  v.rerender(<MyDefects assigned={{ error: '权限不足' }} onSelect={vi.fn()} />)
  expect(v.getByText(/读取异常/)).toBeTruthy()
})
