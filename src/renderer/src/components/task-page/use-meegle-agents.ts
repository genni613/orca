import { useState } from 'react'
import { useAppStore } from '@/store'
import { useLiveDashboardSnapshot } from '../dashboard/useLiveDashboardSnapshot'
import {
  dashboardCardDisplayState,
  type DashboardCard
} from '../../../../shared/dashboard-snapshot'
import type { Board, MeegleApi, ProjectLink, AgentActivity } from '../../../../shared/meegle'
import { localGitRepos, projectKey } from './meegle-project-links'
import { useMeegleSection } from './use-meegle-section'
import { progressFor } from './MeegleAgents'

type Card = Pick<
  DashboardCard,
  | 'paneKey'
  | 'worktreeId'
  | 'repoId'
  | 'executionHostId'
  | 'hostKind'
  | 'agentType'
  | 'task'
  | 'dotState'
  | 'workingMode'
  | 'unseen'
>
type Trees = Record<string, readonly { id: string; branch: string }[]>
export function linkedAgents(
  links: ProjectLink[],
  all: ProjectLink[],
  repos: Set<string>,
  trees: Trees,
  cards: Card[]
): AgentActivity[] {
  return links.flatMap((link) => {
    if (
      !link.branch ||
      !repos.has(link.repoId) ||
      all.some((l) => l !== link && l.repoId === link.repoId && l.branch === link.branch)
    ) {
      return []
    }
    const matches = trees[link.repoId]?.filter(
      (w) => w.branch.replace(/^refs\/heads\//, '') === link.branch
    )
    if (matches?.length !== 1) {
      return []
    }
    return cards
      .filter(
        (c) =>
          c.executionHostId === 'local' &&
          c.hostKind === 'local' &&
          c.repoId === link.repoId &&
          c.worktreeId === matches[0].id
      )
      .map((c) => ({
        key: c.paneKey,
        state: dashboardCardDisplayState(c),
        name: `本机 · ${c.agentType}`,
        task: c.task.slice(0, 160),
        branch: link.branch
      }))
  })
}

export function useMeegleAgents(
  account: string,
  space: string,
  board: Board | undefined,
  api: MeegleApi
) {
  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision((n) => n + 1)
  const bots = useMeegleSection(
    board?.partial ? undefined : board?.scope,
    api.agentReports,
    45000,
    (board?.items.length ?? 0) + revision
  )
  const { cards } = useLiveDashboardSnapshot()
  const links = useAppStore((s) => s.settings?.meegleProjectLinks)
  const repos = useAppStore((s) => s.repos)
  const runtime = useAppStore((s) => s.settings?.activeRuntimeEnvironmentId)
  const trees = useAppStore((s) => s.worktreesByRepo)
  const available = new Set(localGitRepos(repos, runtime).map((repo) => repo.id))
  const all = Object.values(links ?? {}).flat()
  return new Map(
    board?.items.map(({ id }) => {
      const local = linkedAgents(
        links?.[projectKey(account, space, id)] ?? [],
        all,
        available,
        trees,
        cards
      )
      return [
        id,
        progressFor(local, {
          report: bots.data?.[id],
          error: bots.error,
          updated: bots.updated,
          refresh
        })
      ]
    })
  )
}
