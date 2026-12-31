import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { getAppEnvironment } from '../../shared/app-environment'
import { isSafeGitRefName } from '../../shared/git-status-upstream-ref'
import { isFreshNonDoneAgentStatus } from '../../shared/agent-status-freshness'
import type {
  BotWorkspaceReport,
  BotReports,
  AgentActivity,
  BotWorkspace
} from '../../shared/meegle'
import { digest } from './lark-documents'
import { orcaCli } from './bot-handoff'

function directory(account: string, space: string, id: string) {
  return join(
    getAppEnvironment().getPath('userData'),
    'meegle-handoffs',
    digest(JSON.stringify([account, space, id]))
  )
}

function tag(token: string) {
  return `[orca-meegle:${token}]`
}

export function prepareTracking(account: string, space: string, id: string, bot: string) {
  const folder = directory(account, space, id)
  const token = randomUUID()
  return {
    instructions: `\n\n分支回传（不代表授权开发）：仅在获准开发后，用本机 Orca 管理本需求的独立工作区。执行 orca worktree create 时加 --comment "${tag(token)}"。如复用你自己为本需求创建的工作区，请用 orca worktree set 将同一标记单独追加一行到原备注，保留已有内容。每个涉及的仓库都要标记，并回报实际工作区路径和分支。`,
    async save() {
      await mkdir(folder, { recursive: true, mode: 0o700 })
      await writeFile(join(folder, token), bot, { mode: 0o600, flag: 'wx' })
    }
  }
}

const local = ['--environment', 'local']
const lines = (comment: string) =>
  comment
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^\[orca-meegle:[a-f0-9-]{36}\]$/.test(line))

async function activities(id: string, branch: string): Promise<AgentActivity[]> {
  const result = await orcaCli(['agent', 'list', '--worktree', `id:${id}`, ...local])
  if (result.truncated || result.hostScope?.omittedHostIds?.length) {
    throw new Error('Incomplete agent list')
  }
  const rows: AgentActivity[] = []
  for (const row of result.agents) {
    if (row.worktreeId !== id || row.hostId !== 'local' || typeof row.paneKey !== 'string') {
      continue
    }
    const { state, updatedAt } = row
    if (
      state !== 'done' &&
      (!['working', 'waiting', 'blocked'].includes(state) ||
        !Number.isFinite(updatedAt) ||
        !isFreshNonDoneAgentStatus({ state, updatedAt }))
    ) {
      continue
    }
    rows.push({
      key: digest(JSON.stringify([id, row.paneKey])),
      state: state === 'working' && row.workingMode === 'monitoring' ? 'monitoring' : state,
      name: typeof row.agent === 'string' ? row.agent : 'Agent',
      task: typeof row.title === 'string' ? row.title.slice(0, 160) : '',
      branch
    })
  }
  return rows
}

export async function botWorkspaces(
  account: string,
  space: string,
  id: string
): Promise<BotWorkspaceReport> {
  return (await agentReports(account, space, [id], false))[id] ?? { tracking: false, rows: [] }
}

export async function agentReports(
  account: string,
  space: string,
  ids: string[],
  withAgents = true
): Promise<BotReports> {
  const reports: BotReports = {}
  const markers = new Map<string, { id: string; file: string }>()
  for (const id of ids) {
    const folder = directory(account, space, id)
    const tokens = await readdir(folder).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return []
      }
      throw error
    })
    for (const token of tokens) {
      if (/^[a-f0-9-]{36}$/.test(token)) {
        markers.set(tag(token), { id, file: join(folder, token) })
        reports[id] = { tracking: true, rows: [], incomplete: false }
      }
    }
  }
  if (!markers.size) {
    return reports
  }
  const list = await orcaCli(['worktree', 'list', '--limit', '200', ...local])
  if (list.truncated) {
    for (const report of Object.values(reports)) {
      report.incomplete = true
    }
  }
  let catalog: { id: string; path: string; displayName: string }[] | undefined
  for (const candidate of list.worktrees) {
    if (
      candidate.hostId !== 'local' ||
      candidate.isMainWorktree ||
      candidate.isBare ||
      typeof candidate.comment !== 'string' ||
      typeof candidate.id !== 'string'
    ) {
      continue
    }
    const tags = lines(candidate.comment)
    const match = tags.map((t) => markers.get(t)).find(Boolean)
    if (!match) {
      continue
    }
    // A workspace tagged for another story (even outside this page) has ambiguous ownership.
    if (tags.some((t) => markers.get(t)?.id !== match.id)) {
      for (const t of tags) {
        const receipt = markers.get(t)
        if (receipt) {
          reports[receipt.id].incomplete = true
        }
      }
      continue
    }
    const report = reports[match.id]
    try {
      const bot = await readFile(match.file, 'utf8')
      const { worktree: w } = await orcaCli([
        'worktree',
        'show',
        '--worktree',
        `id:${candidate.id}`,
        ...local
      ])
      if (
        !w ||
        w.hostId !== 'local' ||
        w.id !== candidate.id ||
        w.botOwner?.botId !== bot ||
        w.comment !== candidate.comment ||
        w.isMainWorktree ||
        w.isBare ||
        !isAbsolute(w.path) ||
        !w.branch?.startsWith('refs/heads/') ||
        !isSafeGitRefName(w.branch) ||
        w.git?.branch !== w.branch ||
        w.git.path !== w.path
      ) {
        report.incomplete = true
        continue
      }
      catalog ??= (await orcaCli(['repo', 'list', ...local])).repos
      const repo = catalog?.find((r) => r.id === w.repoId)
      if (!repo || !isAbsolute(repo.path)) {
        report.incomplete = true
        continue
      }
      const branch = w.branch.slice('refs/heads/'.length)
      const row: BotWorkspace = {
        bot,
        repo: repo.displayName,
        root: repo.path,
        path: w.path,
        branch,
        base: w.baseRef ?? ''
      }
      report.rows.push(row)
      if (withAgents) {
        row.agents = await activities(w.id, branch)
      }
    } catch {
      report.incomplete = true
    }
  }
  return reports
}
