// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { linkedAgents } from './use-meegle-agents'
import { progressFor } from './MeegleAgents'
vi.mock('@/store', () => ({}))
vi.mock('../dashboard/useLiveDashboardSnapshot', () => ({}))
const link = { repoId: 'r', branch: 'dev', base: 'main', source: '' }
const card = {
  paneKey: 'p',
  repoId: 'r',
  worktreeId: 'w',
  agentType: 'codex',
  task: '写测试',
  executionHostId: 'local',
  hostKind: 'local',
  dotState: 'working',
  unseen: true
} as const
const match = (links = [link], branch = 'refs/heads/dev') =>
  linkedAgents([link], links, new Set(['r']), { r: [{ id: 'w', branch }] }, [
    card,
    { ...card, hostKind: 'ssh' },
    { ...card, repoId: 'other' }
  ])
it('requires an unambiguous local worktree for the exact repo and branch', () => {
  expect(match()).toMatchObject([{ task: '写测试', state: 'working' }])
  expect(match([link, { ...link }])).toEqual([])
  expect(match([link], 'refs/heads/dev-2')).toEqual([])
})
it('prioritizes input requests and removes stale Bot activity without losing local signals', () => {
  const bot = {
    refresh: vi.fn(),
    report: {
      tracking: true,
      rows: [
        {
          repo: 'api',
          root: '/api',
          bot: 'agent',
          path: '/w',
          branch: 'dev',
          base: '',
          agents: [
            { key: 'k', name: 'codex', task: '等待确认', branch: 'dev', state: 'waiting' as const }
          ]
        }
      ]
    }
  }
  expect(progressFor(match(), bot).rows[0].state).toBe('waiting')
  const offline = progressFor(match(), { ...bot, error: 'offline' })
  expect(offline.rows).toEqual(match())
  expect(offline.note).toContain('无法核实')
  expect(progressFor([], { ...bot, report: { tracking: true, rows: [] } }).note).toContain(
    '等待工作区'
  )
})
