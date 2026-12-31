import type { Progress } from './MeegleAgents'
import { useBotWorkspaces } from './use-bot-workspaces'
import { useState, useEffect } from 'react'
import { GitBranch, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useAppStore } from '@/store'
import { searchRuntimeRepoBaseRefDetails } from '@/runtime/runtime-repo-client'
import type { ProjectLink } from '../../../../shared/meegle'
import type { BaseRefSearchResult, Repo } from '../../../../shared/repo-types'
import {
  branchLabel,
  isLocalBranch,
  localGitRepos,
  projectContext,
  projectKey,
  validBase,
  validBranch
} from './meegle-project-links'

const empty: ProjectLink[] = []
export function useMeegleProjects(
  account: string,
  space: string,
  id: string,
  scope: string,
  shared?: Progress['bot']
) {
  const bot = useBotWorkspaces(scope, id, shared)
  const key = projectKey(account, space, id)
  const links = useAppStore((s) => s.settings?.meegleProjectLinks?.[key] ?? empty)
  const repos = useAppStore((s) => s.repos)
  const runtime = useAppStore((s) => s.settings?.activeRuntimeEnvironmentId)
  const available = localGitRepos(repos, runtime)
  return {
    key,
    links,
    available,
    bot,
    context: [projectContext(links, available), bot.context].filter(Boolean).join('\n\n')
  }
}

function refs(repoId: string, query: string) {
  return searchRuntimeRepoBaseRefDetails(null, repoId, query, 30, 'local')
}

function BranchStatus({ link }: { link: ProjectLink }) {
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const worktrees = useAppStore((s) => s.worktreesByRepo[link.repoId])
  const match = worktrees?.find((w) => w.branch.replace(/^refs\/heads\//, '') === link.branch)
  async function check() {
    setBusy(true)
    try {
      const results = await refs(link.repoId, link.branch)
      const matches = results.filter((r) => r.localBranchName === link.branch)
      setStatus(
        matches.some(isLocalBranch)
          ? '已查到本地分支'
          : matches.length
            ? '查到远端跟踪分支'
            : '未查到同名分支，请核对'
      )
    } catch {
      setStatus('查询失败，请重试')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {match && <span>工作区 · {match.path}</span>}
      <Button size="xs" variant="ghost" disabled={busy} onClick={() => void check()}>
        {busy ? '核对中…' : '核对分支'}
      </Button>
      <span role="status">{status}</span>
    </div>
  )
}

function LinkEditor({
  initial,
  repos,
  busy,
  onSave,
  onCancel
}: {
  initial: ProjectLink
  repos: Repo[]
  busy: boolean
  onSave: (link: ProjectLink) => void
  onCancel: () => void
}) {
  const [link, setLink] = useState(initial)
  const [field, setField] = useState<'base' | 'branch'>()
  const [results, setResults] = useState<BaseRefSearchResult[]>([])
  const [note, setNote] = useState('')
  const query = field ? link[field] : ''
  const invalid =
    (!!link.base && !validBase(link.base)) || (!!link.branch && !validBranch(link.branch))
  useEffect(() => {
    if (!field || !link.repoId) {
      return
    }
    let stale = false
    const timer = setTimeout(() => {
      void refs(link.repoId, query).then(
        (rows) => {
          if (stale) {
            return
          }
          setResults(rows)
          setNote(rows.length ? '' : '未查到匹配分支')
        },
        () => {
          if (!stale) {
            setNote('分支读取失败，请重新选择或输入')
          }
        }
      )
    }, 180)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [field, link.repoId, query])
  function search(next?: 'base' | 'branch') {
    setField(next)
    setResults([])
    setNote(next ? '正在查询…' : '')
  }
  return (
    <fieldset disabled={busy} className="space-y-2 rounded-md border p-3 text-xs">
      <Select
        value={link.repoId}
        disabled={busy || !!initial.repoId}
        onValueChange={(repoId) => {
          setLink({ ...initial, repoId })
          search()
        }}
      >
        <SelectTrigger aria-label="本机 Git 项目">
          <SelectValue placeholder="选择本机 Git 项目" />
        </SelectTrigger>
        <SelectContent>
          {repos.map((repo) => (
            <SelectItem key={repo.id} value={repo.id}>
              {repo.displayName} · {repo.path}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {link.repoId && (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {(['base', 'branch'] as const).map((k) => (
              <label key={k} className="space-y-1">
                <span>{k === 'base' ? '基线分支' : '开发分支'}</span>
                <Input
                  value={link[k]}
                  maxLength={240}
                  placeholder={k === 'base' ? '选择或填写，选填' : '搜索已有分支或填写新分支名'}
                  onFocus={() => {
                    if (field !== k) {
                      search(k)
                    }
                  }}
                  onChange={(e) => {
                    setLink({
                      ...link,
                      [k]: e.target.value,
                      ...(k === 'branch' ? { source: '' } : {})
                    })
                    search(k)
                  }}
                />
              </label>
            ))}
          </div>
          {field && (
            <div className="max-h-32 scrollbar-sleek overflow-y-auto">
              {note ||
                results.map((ref) => (
                  <Button
                    key={ref.refName}
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      setLink(
                        field === 'base'
                          ? { ...link, base: ref.refName }
                          : { ...link, branch: ref.localBranchName, source: ref.refName }
                      )
                      search()
                    }}
                  >
                    {ref.refName}
                  </Button>
                ))}
            </div>
          )}
          <p className="break-words text-muted-foreground">开发分支 · {branchLabel(link)}</p>
          {invalid && <p role="alert">请检查分支名，不能包含空格、连续斜杠或非法 Git 字符。</p>}
        </>
      )}
      <div className="flex gap-2">
        <Button size="xs" disabled={busy || !link.repoId || invalid} onClick={() => onSave(link)}>
          保存关联
        </Button>
        <Button size="xs" variant="ghost" onClick={onCancel}>
          取消
        </Button>
      </div>
    </fieldset>
  )
}

export function MeegleProjects({ projects }: { projects: ReturnType<typeof useMeegleProjects> }) {
  const { key, links, available, bot } = projects
  const openModal = useAppStore((s) => s.openModal)
  const runtime = useAppStore((s) => s.settings?.activeRuntimeEnvironmentId)
  const [editor, setEditor] = useState<ProjectLink>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const choices = available.filter(
    (r) => !links.some((l) => l.repoId === r.id) || editor?.repoId === r.id
  )
  async function save(next: ProjectLink[]) {
    setBusy(true)
    setError('')
    try {
      const store = useAppStore.getState()
      const map = { ...store.settings?.meegleProjectLinks }
      if (next.length) {
        map[key] = next
      } else {
        delete map[key]
      }
      await store.updateSettingsOrThrow({ meegleProjectLinks: map })
      setEditor(undefined)
    } catch {
      setError('保存关联失败，请重试。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="space-y-2 rounded-md border bg-card p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <GitBranch className="size-4" />
        <span className="font-medium">关联项目</span>
        {!editor && choices.length > 0 && (
          <Button
            variant="outline"
            size="xs"
            disabled={busy}
            onClick={() =>
              setEditor({
                repoId: choices.length === 1 ? choices[0].id : '',
                base: '',
                branch: '',
                source: ''
              })
            }
          >
            <Plus />
            添加项目
          </Button>
        )}
        {!editor && !runtime && (
          <Button size="xs" variant="ghost" onClick={() => openModal('add-repo')}>
            添加仓库到 Orca
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {!available.length
          ? runtime
            ? '切换到本机后可关联 Git 项目。'
            : '请先在本机 Orca 添加 Git 项目。'
          : '仅保存关联，不创建或切换分支。移交时附上已保存的本机项目路径和分支。'}
      </p>
      {(bot.tracking || bot.error) && (
        <div className="space-y-2 border-t pt-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Bot 实际工作区</span>
            <Button variant="ghost" size="xs" onClick={bot.refresh}>
              刷新分支
            </Button>
          </div>
          {bot.error ? (
            <p role="alert">{bot.error}</p>
          ) : bot.incomplete ? (
            <p role="status">部分工作区未能核实，仅展示已确认的分支。</p>
          ) : (
            !bot.rows.length && (
              <p className="text-muted-foreground">
                等待 Bot 创建并标记工作区，看板可见时自动检查。
              </p>
            )
          )}
          {bot.rows.map((row) => {
            const plan = links.find((l) =>
              available.some((repo) => repo.id === l.repoId && repo.path === row.root)
            )
            return (
              <div key={row.path} className="space-y-1 break-all">
                <div className="font-medium">
                  {row.repo} · {row.branch}
                </div>
                {plan?.branch && plan.branch !== row.branch && (
                  <div className="text-status-warning">与计划分支 {plan.branch} 不同</div>
                )}
                <div className="text-muted-foreground">
                  {row.bot} · {row.path}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {links.map((link) => {
        const repo = available.find((r) => r.id === link.repoId)
        return (
          <div key={link.repoId} className="space-y-1 border-t pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{repo?.displayName ?? '项目不可用，移交时跳过'}</span>
              {repo && (
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={!!editor || busy}
                  onClick={() => setEditor(link)}
                >
                  编辑
                </Button>
              )}
              <Button
                size="xs"
                variant="ghost"
                disabled={!!editor || busy}
                onClick={() => void save(links.filter((l) => l !== link))}
              >
                解除关联
              </Button>
            </div>
            {repo && (
              <>
                <div className="break-all text-xs text-muted-foreground">{repo.path}</div>
                <div className="break-all text-xs">
                  基线 · {link.base || '待确认'} → 开发 · {branchLabel(link)}
                </div>
                {link.branch && <BranchStatus key={link.branch} link={link} />}
              </>
            )}
          </div>
        )
      })}
      {editor && (
        <LinkEditor
          initial={editor}
          repos={choices}
          busy={busy}
          onSave={(link) => void save([...links.filter((l) => l.repoId !== link.repoId), link])}
          onCancel={() => {
            setEditor(undefined)
            setError('')
          }}
        />
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
