import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { agentReports, botWorkspaces, prepareTracking } from './bot-workspaces'

const cli = vi.hoisted(() => vi.fn())
let root: string
vi.mock('./bot-handoff', () => ({ orcaCli: cli }))
vi.mock('../../shared/app-environment', () => ({
  getAppEnvironment: () => ({ getPath: () => root })
}))
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'orca-meegle-'))
})
afterEach(async () => {
  cli.mockReset()
  await rm(root, { recursive: true, force: true })
})

it('reads nothing from Orca until confirmed and scopes receipts to the account, space and item', async () => {
  const receipt = prepareTracking('a', 's', '1', 'bot')
  expect((await botWorkspaces('a', 's', '1')).tracking).toBe(false)
  await receipt.save()
  expect((await botWorkspaces('other', 's', '1')).tracking).toBe(false)
  expect((await botWorkspaces('a', 'other', '1')).tracking).toBe(false)
  expect((await botWorkspaces('a', 's', '2')).tracking).toBe(false)
  expect(cli).not.toHaveBeenCalled()
})
it('requires the pinned bot, local host and matching Git evidence and keeps the actual suffixed branch', async () => {
  const receipt = prepareTracking('a', 's', '1', 'bot')
  await receipt.save()
  const token = receipt.instructions.match(/\[orca-meegle:[^\]]+\]/)?.[0]
  expect(token).toBeTruthy()
  const worktree = {
    id: 'one',
    repoId: 'repo',
    hostId: 'local',
    path: '/w',
    branch: 'refs/heads/topic-2',
    comment: `other\n${token}`,
    botOwner: { botId: 'bot' },
    git: { branch: 'refs/heads/topic-2', path: '/w' }
  }
  const worktrees = [
    worktree,
    { ...worktree, id: 'other', botOwner: { botId: 'other' } },
    { ...worktree, id: 'ssh', hostId: 'ssh:h' },
    { ...worktree, id: 'unrelated', comment: 'ignore' },
    { ...worktree, id: 'detached', git: { branch: '', path: '/w' } }
  ]
  cli.mockImplementation(async (args: string[]) => {
    expect(args.slice(-2)).toEqual(['--environment', 'local'])
    if (args[0] === 'repo') {
      return { repos: [{ id: 'repo', path: '/repo', displayName: 'Demo' }] }
    }
    if (args[1] === 'list') {
      return { worktrees }
    }
    return { worktree: worktrees.find((w) => args.includes(`id:${w.id}`)) }
  })
  const result = await botWorkspaces('a', 's', '1')
  expect(result.incomplete).toBe(true)
  expect(result.rows).toEqual([
    { repo: 'Demo', root: '/repo', path: '/w', bot: 'bot', branch: 'topic-2', base: '' }
  ])
  expect(cli).toHaveBeenCalledTimes(5)
})

it('lists once per board, scopes agent reads to verified worktrees and drops stale and unrelated activity', async () => {
  const first = prepareTracking('a', 's', '1', 'bot')
  const second = prepareTracking('a', 's', '2', 'bot')
  await first.save()
  await second.save()
  const marker = (s: string) => s.match(/\[orca-meegle:[^\]]+\]/)?.[0]
  const worktree = {
    id: 'one',
    repoId: 'repo',
    hostId: 'local',
    path: '/w',
    branch: 'refs/heads/topic',
    comment: marker(first.instructions),
    botOwner: { botId: 'bot' },
    git: { branch: 'refs/heads/topic', path: '/w' }
  }
  const row = {
    hostId: 'local',
    worktreeId: 'one',
    paneKey: 'p',
    agent: 'codex',
    state: 'working',
    updatedAt: Date.now(),
    title: '检查分支',
    lastAssistantMessage: 'private'
  }
  cli
    .mockResolvedValueOnce({
      worktrees: [
        worktree,
        { ...worktree, id: 'other', comment: `${worktree.comment}\n${marker(second.instructions)}` }
      ]
    })
    .mockResolvedValueOnce({ worktree })
    .mockResolvedValueOnce({ repos: [{ id: 'repo', path: '/repo', displayName: 'API' }] })
    .mockResolvedValueOnce({
      agents: [
        row,
        { ...row, hostId: 'ssh:1' },
        { ...row, worktreeId: 'other' },
        { ...row, updatedAt: 0 }
      ]
    })
  const results = await agentReports('a', 's', ['1', '2', '3'])
  expect(cli).toHaveBeenCalledTimes(4)
  expect(cli).toHaveBeenLastCalledWith([
    'agent',
    'list',
    '--worktree',
    'id:one',
    '--environment',
    'local'
  ])
  expect(results['1'].rows[0].agents).toEqual([
    { key: expect.any(String), name: 'codex', task: '检查分支', branch: 'topic', state: 'working' }
  ])
  expect(results['2']).toMatchObject({ incomplete: true, rows: [] })
  expect(results['3']).toBeUndefined()
})
