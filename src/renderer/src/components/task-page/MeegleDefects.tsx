import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  unresolved,
  type Board,
  type Detail,
  type Defect,
  type Prds
} from '../../../../shared/meegle'
import { SectionTime } from './MeegleTesting'
import type { Section } from './use-meegle-section'
import { MeegleHandoff } from './MeegleHandoff'

export type Defects = Section<Defect[]>
export function openIssues(section: Defects | undefined, id: string) {
  return section?.data?.filter((b) => b.stories.includes(id) && unresolved(b))
}
export function DefectCount({ section, id }: { section: Defects; id: string }) {
  const bugs = openIssues(section, id)
  if (!bugs) {
    return section.error ? <span className="text-xs text-status-warning">Bug 数不可用</span> : null
  }
  if (!bugs.length && !section.error) {
    return null
  }
  const mine = bugs.filter((b) => b.mine).length
  return (
    <span className={mine ? 'text-xs text-status-warning' : 'text-xs text-muted-foreground'}>
      待解决 Bug {bugs.length}
      {mine ? ` · 我的 ${mine}` : ''}
      {section.error ? '（上次）' : ''}
    </span>
  )
}

function Issue({ bug, children }: { bug: Defect; children?: React.ReactNode }) {
  const url = bug.url
  return (
    <details className="rounded-md border border-border p-2 text-xs">
      <summary className="cursor-pointer break-words">
        <span className="text-muted-foreground">
          #{bug.id} · {bug.status}
        </span>{' '}
        {bug.title} {bug.mine ? '· 我经办' : ''}
      </summary>
      <div className="mt-2 space-y-2">
        <p className="text-muted-foreground">
          经办人 · {bug.owners.join('、') || (bug.mine ? '我' : '未标明')}
        </p>
        {bug.description && <p className="whitespace-pre-wrap break-words">{bug.description}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {url && (
            <Button variant="ghost" size="xs" onClick={() => void window.api.shell.openUrl(url)}>
              缺陷原文
              <ExternalLink />
            </Button>
          )}
          {children}
        </div>
      </div>
    </details>
  )
}

export function MyDefects({
  assigned,
  onSelect
}: {
  assigned: Defects
  onSelect: (id: string) => void
}) {
  return (
    <details className="text-xs">
      <summary className="cursor-pointer">
        我的 Bug · {assigned.error ? '读取异常' : (assigned.data?.length ?? '读取中')}
      </summary>
      <div className="max-h-52 space-y-2 scrollbar-sleek overflow-y-auto py-2">
        <SectionTime section={assigned} />
        {assigned.data?.length === 0 && <p>暂无我经办的待解决缺陷</p>}
        {assigned.data?.map((b) => (
          <Issue key={b.id} bug={b}>
            {b.stories.map((id) => (
              <Button key={id} variant="outline" size="xs" onClick={() => onSelect(id)}>
                关联需求 #{id}
              </Button>
            ))}
            {!b.stories.length && <span className="text-muted-foreground">未关联需求</span>}
          </Issue>
        ))}
      </div>
    </details>
  )
}
export function DefectList({
  defects,
  item,
  board,
  docs,
  projects,
  onTracked
}: {
  defects: Defects
  item: Detail
  board: Board
  docs?: Prds
  projects: string
  onTracked: () => void
}) {
  const [filter, setFilter] = useState('全部')
  const all = defects.data?.filter((b) => b.stories.includes(item.id))
  const open = all?.filter(unresolved)
  const groups = [
    { name: '全部', bugs: all },
    { name: '待解决', bugs: open },
    { name: '我的', bugs: open?.filter((b) => b.mine) }
  ]
  const current = groups.find((g) => g.name === filter)?.bugs
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <h3 className="font-medium">关联缺陷</h3>
        <SectionTime section={defects} />
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {groups.map(({ name, bugs }) => (
          <Button
            key={name}
            size="xs"
            variant={filter === name ? 'secondary' : 'ghost'}
            aria-pressed={filter === name}
            onClick={() => setFilter(name)}
          >
            {name} {bugs?.length ?? '—'}
          </Button>
        ))}
      </div>
      {current?.length === 0 && <p className="text-xs text-muted-foreground">当前筛选下没有缺陷</p>}
      {current?.map((b) => (
        <Issue key={b.id} bug={b}>
          <MeegleHandoff
            bug={b}
            item={item}
            board={board}
            docs={docs}
            projects={projects}
            onTracked={onTracked}
          />
        </Issue>
      ))}
    </section>
  )
}
