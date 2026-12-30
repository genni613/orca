import { isSafeGitRefName } from '../../../../shared/git-status-upstream-ref'
import { getRepoExecutionHostId } from '../../../../shared/execution-host'
import type { ProjectLink } from '../../../../shared/meegle'
import type { Repo, BaseRefSearchResult } from '../../../../shared/repo-types'

export function projectKey(account: string, space: string, id: string) {
  return JSON.stringify([account, space, id])
}

export function localGitRepos(repos: readonly Repo[], runtime?: string | null) {
  return repos.filter(
    (r) =>
      r.kind !== 'folder' &&
      !r.connectionId &&
      getRepoExecutionHostId(r) === 'local' &&
      (!runtime || r.executionHostId === 'local')
  )
}

export function validBranch(value: string) {
  return (
    !!value &&
    value !== 'HEAD' &&
    value !== '@' &&
    !value.startsWith('refs/') &&
    !value.startsWith('-') &&
    isSafeGitRefName(`refs/heads/${value}`)
  )
}

export function validBase(value: string) {
  return value.startsWith('refs/heads/') || value.startsWith('refs/remotes/')
    ? isSafeGitRefName(value)
    : validBranch(value)
}

export function isLocalBranch(ref: BaseRefSearchResult) {
  return ref.refName === ref.localBranchName || ref.refName === `refs/heads/${ref.localBranchName}`
}

export function branchLabel(link: ProjectLink) {
  if (!link.branch) {
    return '待确认'
  }
  if (!link.source) {
    return `${link.branch}（计划新建）`
  }
  return isLocalBranch({ refName: link.source, localBranchName: link.branch })
    ? `${link.branch}（已选本地分支）`
    : `${link.branch}（来源：${link.source}）`
}

export function projectContext(links: ProjectLink[], repos: Repo[]) {
  const lines = links.flatMap((link) => {
    const repo = repos.find((r) => r.id === link.repoId)
    return repo
      ? [
          `- ${repo.displayName}（${repo.path}） · 基线：${link.base || '待确认'} · 开发分支：${branchLabel(link)}`
        ]
      : []
  })
  return lines.length
    ? [
        '关联项目（本机 Git，请先核实分支，未指定的先询问我）：',
        ...lines,
        '如获准开发，请回报实际使用的仓库、工作区路径及分支；变更分支前先征得我确认。'
      ].join('\n')
    : ''
}
