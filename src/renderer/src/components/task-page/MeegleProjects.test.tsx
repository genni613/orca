// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ProjectLink } from '../../../../shared/meegle'
import { MeegleProjects, useMeegleProjects } from './MeegleProjects'
import { MeegleHandoff } from './MeegleHandoff'
import {
  projectKey,
  localGitRepos,
  projectContext,
  validBranch,
  validBase
} from './meegle-project-links'

const store = vi.hoisted(() => ({
  settings: { meegleProjectLinks: {} as Record<string, ProjectLink[]> },
  repos: [{ id: 'api', displayName: 'API', path: '/api', badgeColor: '', addedAt: 1 }],
  worktreesByRepo: { api: [{ branch: 'refs/heads/topic/42', path: '/work/42' }] },
  updateSettingsOrThrow: vi.fn(async (patch: unknown) => {
    Object.assign(store.settings, patch)
  }),
  search: vi.fn(async () => [{ refName: 'refs/heads/topic/42', localBranchName: 'topic/42' }])
}))
vi.mock('@/store', () => ({
  useAppStore: Object.assign((select: (s: typeof store) => unknown) => select(store), {
    getState: () => store
  })
}))
vi.mock('@/runtime/runtime-repo-client', () => ({ searchRuntimeRepoBaseRefDetails: store.search }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  store.settings.meegleProjectLinks = {}
  vi.clearAllMocks()
})
function Demo({ account = 'a' }: { account?: string }) {
  const projects = useMeegleProjects(account, 'space', '42', account)
  return (
    <>
      <MeegleProjects projects={projects} />
      <MeegleHandoff
        projects={projects.context}
        item={{
          id: '42',
          title: 'Task',
          url: 'https://example.com',
          status: 'Open',
          roles: [],
          nodes: [],
          nodeWarning: '',
          summary: ''
        }}
        board={{ items: [], spaces: [], more: false, scope: 'scope' }}
      />
    </>
  )
}
it('saves a selected local branch, checks Git on demand and isolates accounts', async () => {
  const ui = render(<Demo />)
  expect(store.search).not.toHaveBeenCalled()
  fireEvent.click(ui.getByText('添加项目'))
  fireEvent.change(ui.getByLabelText('基线分支'), { target: { value: 'origin/main' } })
  fireEvent.change(ui.getByLabelText('开发分支'), { target: { value: 'topic/42' } })
  fireEvent.click(await ui.findByText('refs/heads/topic/42'))
  fireEvent.click(ui.getByText('保存关联'))
  await waitFor(() => expect(ui.queryByText('保存关联')).toBeNull())
  ui.rerender(<Demo />)
  expect(ui.getByText(/工作区 · \/work\/42/)).toBeTruthy()
  fireEvent.click(ui.getByText('核对分支'))
  await ui.findByText('已查到本地分支')
  expect(store.search).toHaveBeenCalledWith(null, 'api', 'topic/42', 30, 'local')
  ui.rerender(<Demo account="b" />)
  expect(ui.queryByText('核对分支')).toBeNull()
  ui.rerender(<Demo account="a" />)
  fireEvent.click(ui.getByText('解除关联'))
  await waitFor(() => expect(store.settings.meegleProjectLinks).toEqual({}))
})
it('distinguishes plans and remote sources, omits unknown repos and rejects invalid refs', () => {
  const repo = store.repos[0]
  const repos = localGitRepos([
    repo,
    { ...repo, id: 'web', displayName: 'Web', path: '/web' },
    { ...repo, id: 'ssh', connectionId: 'remote' },
    { ...repo, id: 'folder', kind: 'folder' },
    { ...repo, id: 'remote', executionHostId: 'runtime:remote' }
  ])
  expect(repos.map((r) => r.id)).toEqual(['api', 'web'])
  expect(projectKey('a', 'one', '42')).not.toBe(projectKey('a', 'two', '42'))
  const context = projectContext(
    [
      { repoId: 'web', base: 'main', branch: 'feat/ui', source: '' },
      { repoId: 'api', base: 'dev', branch: 'topic', source: 'origin/topic' },
      { repoId: 'ssh', base: 'private', branch: '', source: '' }
    ],
    repos
  )
  expect(context).toContain('feat/ui（计划新建）')
  expect(context).toContain('来源：origin/topic')
  expect(context).not.toContain('private')
  expect(validBase('refs/heads/team/main')).toBe(true)
  for (const branch of ['bad name', '--flag', 'a//b', '../x', 't.lock', 'HEAD']) {
    expect(validBranch(branch)).toBe(false)
  }
})
it('passes the displayed branch context to the handoff API without replacing edits', async () => {
  const handoff = vi.fn(async () => 'cancelled')
  vi.stubGlobal('api', {
    meegle: { bots: async () => ({ value: [{ id: 'bot', name: 'Test' }] }), handoff }
  })
  const ui = render(<Demo />)
  fireEvent.click(ui.getByText('移交给 Bot'))
  fireEvent.change(ui.getByLabelText('交接内容'), { target: { value: 'review' } })
  store.settings.meegleProjectLinks[projectKey('a', 'space', '42')] = [
    { repoId: 'api', base: 'main', branch: 'topic/42', source: '' }
  ]
  ui.rerender(<Demo />)
  const context = ui.getByText(/关联项目（本机 Git/).textContent
  const picker = ui.getByLabelText('接收需求的 Bot')
  await waitFor(() => expect(picker.hasAttribute('disabled')).toBe(false))
  fireEvent.keyDown(picker, { key: 'Enter' })
  fireEvent.click(await ui.findByRole('option'))
  fireEvent.click(ui.getByText('确认移交…'))
  await waitFor(() =>
    expect(handoff).toHaveBeenCalledWith('scope', '42', 'bot', `review\n\n${context}`)
  )
})
it('updates from the actual bot workspace, flags drift and includes it on the next handoff', async () => {
  const botWorkspaces = vi
    .fn()
    .mockResolvedValueOnce({ value: { tracking: true, rows: [] } })
    .mockResolvedValue({
      value: {
        tracking: true,
        rows: [
          { bot: 'bot', repo: 'API', root: '/api', path: '/w', branch: 'topic-2', base: 'main' }
        ]
      }
    })
  vi.stubGlobal('api', { meegle: { botWorkspaces, bots: async () => ({ value: [] }) } })
  store.settings.meegleProjectLinks[projectKey('a', 'space', '42')] = [
    { repoId: 'api', base: 'main', branch: 'topic', source: '' }
  ]
  const ui = render(<Demo />)
  fireEvent.click(await ui.findByText('刷新分支'))
  await ui.findByText('API · topic-2')
  expect(ui.getByText(/与计划分支 topic 不同/)).toBeTruthy()
  fireEvent.click(ui.getByText('移交给 Bot'))
  expect(ui.getByText(/Bot 实际工作区（与计划不同/).textContent).toContain('topic-2 · /w')
  expect(store.updateSettingsOrThrow).not.toHaveBeenCalled()
})

it('polls only a tracked detail and stops on close', async () => {
  vi.useFakeTimers()
  try {
    const botWorkspaces = vi
      .fn()
      .mockResolvedValueOnce({ value: { tracking: true, rows: [] } })
      .mockResolvedValue({
        value: {
          tracking: true,
          rows: [{ bot: 'bot', repo: 'API', root: '/api', path: '/w', branch: 'topic-3' }]
        }
      })
    vi.stubGlobal('api', { meegle: { botWorkspaces } })
    const ui = render(<Demo />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(botWorkspaces).toHaveBeenCalledTimes(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(45000)
    })
    expect(ui.getByText('API · topic-3')).toBeTruthy()
    ui.unmount()
    await vi.advanceTimersByTimeAsync(90000)
    expect(botWorkspaces).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})
