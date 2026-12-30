import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { getAppEnvironment } from '../../shared/app-environment'
import { isSafeGitRefName } from '../../shared/git-status-upstream-ref'
import type { BotWorkspaceReport, BotWorkspace } from '../../shared/meegle'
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

function marked(comment: unknown, marker: string) {
  return (
    typeof comment === 'string' && comment.split(/\r?\n/).some((line) => line.trim() === marker)
  )
}

const local = ['--environment', 'local']
export async function botWorkspaces(
  account: string,
  space: string,
  id: string
): Promise<BotWorkspaceReport> {
  const folder = directory(account, space, id)
  const tokens = await readdir(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') {
      return []
    }
    throw error
  })
  const markers = new Map(tokens.filter((t) => /^[a-f0-9-]{36}$/.test(t)).map((t) => [tag(t), t]))
  if (!markers.size) {
    return { tracking: false, rows: [] }
  }
  const list = await orcaCli(['worktree', 'list', '--limit', '200', ...local])
  const rows: BotWorkspace[] = []
  let incomplete = !!list.truncated
  let catalog: { id: string; path: string; displayName: string }[] | undefined
  for (const candidate of list.worktrees) {
    if (
      candidate.hostId !== 'local' ||
      candidate.isMainWorktree ||
      candidate.isBare ||
      typeof candidate.comment !== 'string'
    ) {
      continue
    }
    const marker = candidate.comment
      .split(/\r?\n/)
      .map((line: string) => line.trim())
      .find((line: string) => markers.has(line))
    const token = markers.get(marker)
    if (!token) {
      continue
    }
    const bot = await readFile(join(folder, token), 'utf8')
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
      !marked(w.comment, marker) ||
      w.isMainWorktree ||
      w.isBare ||
      !isAbsolute(w.path) ||
      !w.branch?.startsWith('refs/heads/') ||
      !isSafeGitRefName(w.branch) ||
      w.git?.branch !== w.branch ||
      w.git.path !== w.path
    ) {
      incomplete = true
      continue
    }
    catalog ??= (await orcaCli(['repo', 'list', ...local])).repos
    const repo = catalog?.find((r) => r.id === w.repoId)
    if (!repo || !isAbsolute(repo.path)) {
      incomplete = true
      continue
    }
    rows.push({
      bot,
      repo: repo.displayName,
      root: repo.path,
      path: w.path,
      branch: w.branch.slice('refs/heads/'.length),
      base: w.baseRef ?? ''
    })
  }
  return { tracking: true, rows, incomplete }
}
