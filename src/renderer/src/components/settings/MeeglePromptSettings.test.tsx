// @vitest-environment happy-dom
import { fireEvent, render, cleanup } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_MEEGLE_PROMPT } from '../meegle-prompt'
import { MeegleHandoff } from '../task-page/MeegleHandoff'
import { MeeglePromptSettings } from './MeeglePromptSettings'

const store = vi.hoisted(() => ({
  settings: { meegleHandoffPrompt: '' },
  updateSettingsOrThrow: vi.fn(async (patch: { meegleHandoffPrompt: string }) => {
    Object.assign(store.settings, patch)
  })
}))
vi.mock('@/store', () => ({ useAppStore: (select: (s: typeof store) => unknown) => select(store) }))
afterEach(() => {
  cleanup()
  store.settings.meegleHandoffPrompt = ''
})
it('persists instructions, adds task context to new drafts, and restores defaults', async () => {
  const ui = render(<MeeglePromptSettings />)
  const prompt = 'Check the API.\nVerify branches.'
  expect(ui.getByDisplayValue(DEFAULT_MEEGLE_PROMPT)).toBeTruthy()
  fireEvent.change(ui.getByRole('textbox'), { target: { value: prompt } })
  fireEvent.click(ui.getAllByRole('button')[0])
  await ui.findByRole('status')
  ui.rerender(
    <MeegleHandoff
      item={{
        id: '42',
        url: 'https://project.feishu.cn/demo/story/detail/42',
        title: 'Feature',
        status: 'Open',
        nodes: [],
        roles: [],
        stateFlow: false,
        nodeWarning: '',
        summary: ''
      }}
      board={{ items: [], more: false, scope: 'session', spaces: [] }}
    />
  )
  fireEvent.click(ui.getByRole('button'))
  expect(ui.getByRole('textbox').getAttribute('aria-label')).toBe('交接内容')
  const box = ui.container.querySelector('textarea')
  expect(box?.value).toContain(`${prompt}\n\n#42`)
  fireEvent.change(ui.getByRole('textbox'), { target: { value: 'one time' } })
  ui.rerender(<MeeglePromptSettings />)
  expect(ui.container.querySelector('textarea')?.value).toBe(prompt)
  fireEvent.click(ui.getAllByRole('button')[1])
  await ui.findByRole('status')
  expect(ui.getByDisplayValue(DEFAULT_MEEGLE_PROMPT)).toBeTruthy()
})
it('keeps edits on failure and rejects whitespace', async () => {
  store.updateSettingsOrThrow.mockRejectedValueOnce(new Error('disk'))
  const ui = render(<MeeglePromptSettings />)
  fireEvent.change(ui.getByRole('textbox'), { target: { value: '   ' } })
  expect(ui.getAllByRole('button')[0].hasAttribute('disabled')).toBe(true)
  fireEvent.change(ui.getByRole('textbox'), { target: { value: 'retry' } })
  fireEvent.click(ui.getAllByRole('button')[0])
  await ui.findByRole('alert')
  expect(ui.getByDisplayValue('retry')).toBeTruthy()
})
