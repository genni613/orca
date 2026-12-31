import { finished, workGroup, workOrder } from './meegle-work'
import { AgentSummary, type Progress } from './MeegleAgents'
import { DefectCount, type Defects } from './MeegleDefects'
import { checkStatus, type Checks } from './MeegleTesting'
import { useMeegleTitles } from './use-meegle-titles'
import { useState } from 'react'
import {
  CalendarDays,
  CheckCircle2,
  Code2,
  FlaskConical,
  FileText,
  Flag,
  Layers,
  PencilRuler
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import type { Board, Item, Plan } from '../../../../shared/meegle'

const observer = /^(需求提出人|提出人|关注人|抄送人|观察者)$/
const phases = [
  {
    match: /^(Agent 等我处理|待修 Bug|提测驳回)$/,
    icon: Flag,
    color: 'text-status-warning',
    tint: 'bg-status-warning-background'
  },
  {
    match: /研发中|开发中|实现中|Agent 工作中|待我开发/,
    icon: Code2,
    color: 'text-callout-note',
    tint: 'bg-callout-note/10'
  },
  {
    match: /测试|验收|联调/,
    icon: FlaskConical,
    color: 'text-callout-important',
    tint: 'bg-callout-important/10'
  },
  {
    match: /排期|待开发|待研发|待进入开发/,
    icon: CalendarDays,
    color: 'text-status-warning',
    tint: 'bg-status-warning-background'
  },
  {
    match: /设计|评审/,
    icon: PencilRuler,
    color: 'text-status-success',
    tint: 'bg-status-success-background'
  },
  { match: /开始|待处理|待办/, icon: Flag, color: 'text-muted-foreground', tint: 'bg-muted' },
  {
    match: /^(已结束)$/,
    color: 'text-muted-foreground',
    tint: 'bg-muted',
    icon: CheckCircle2
  },
  {
    match: finished,
    icon: CheckCircle2,
    color: 'text-status-success',
    tint: 'bg-status-success-background'
  },
  { match: /.*/, icon: Layers, color: 'text-muted-foreground', tint: 'bg-muted' }
]
function phase(status: string) {
  return phases.findIndex((p) => p.match.test(status))
}
export function filterParticipation(items: Item[], role: string) {
  return items.filter(
    (i) =>
      role === 'all' ||
      (role === 'active' ? i.roles?.some((r) => !observer.test(r)) : i.roles?.includes(role))
  )
}
function schedule(item: Item, board: Board) {
  const today = board.week?.today ?? ''
  const plans = board.week?.rows.filter((p) => p.id === item.id) ?? []
  const current = (p: Plan) => !p.passed && p.start <= today && today <= p.end
  const rank = (p: Plan) => (current(p) ? 0 : p.passed ? 3 : p.start > today ? 1 : 2)
  const plan = plans.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      Number(/研发|开发/.test(b.node)) - Number(/研发|开发/.test(a.node)) ||
      a.start.localeCompare(b.start)
  )[0]
  return { item, plans, plan, today: !!plan && current(plan) }
}
export function MeegleBoard({
  agents,
  defects,
  checks,
  board,
  searching,
  selected,
  select,
  busy,
  more
}: {
  agents?: Map<string, Progress>
  defects?: Defects
  checks?: Checks
  board: Board
  searching: boolean
  selected: string
  select: (id: string) => void
  busy: string
  more: React.ReactNode
}) {
  const [role, setRole] = useState(
    searching || board.items.some((i) => !i.roles) ? 'all' : 'active'
  )
  const [mode, setMode] = useState('我的工作')
  const personal = !searching && mode === '我的工作'
  const [view, setView] = useState(searching ? '全部' : '进行中')
  const items = [...new Map(board.items.map((i) => [i.id, i])).values()]
  const roles = [...new Set(items.flatMap((i) => i.roles ?? []))]
  const mine = filterParticipation(items, role).map((i) => schedule(i, board))
  const current = mine.filter((r) => !finished.test(r.item.status))
  const views = [
    { label: '进行中', rows: current },
    { label: '今天', rows: current.filter((r) => r.today) },
    { label: '已结束', rows: mine.filter((r) => finished.test(r.item.status)) },
    { label: '全部', rows: mine }
  ]
  const rows = (views.find((v) => v.label === view)?.rows ?? []).map((row) => ({
    ...row,
    group: personal
      ? workGroup(row.item, row.plans, agents?.get(row.item.id), defects, checks)
      : row.item.status,
    testing: checkStatus(checks, row.item.id)
  }))
  const titles = useMeegleTitles(
    board.scope,
    board.partial ? [] : rows.flatMap((r) => (r.item.prdTitle ? [] : (r.item.prdKeys ?? [])))
  )
  const groups = [...new Set(rows.map((r) => r.group))].sort((a, b) =>
    personal ? workOrder.indexOf(a) - workOrder.indexOf(b) : phase(a) - phase(b)
  )
  const compact = !!selected
  const grid = !compact && groups.length === 1 && rows.length > 1
  const todayDate = board.week?.today ?? ''
  const missingToday =
    !searching &&
    board.week?.rows.some(
      (p) =>
        !p.passed && p.start <= todayDate && todayDate <= p.end && !items.some((i) => i.id === p.id)
    )

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      {!compact && (
        <div className="flex flex-wrap items-center gap-2">
          {!searching && (
            <div className="flex items-center gap-1" role="group" aria-label="看板分组">
              {['我的工作', '飞书阶段'].map((label) => (
                <Button
                  type="button"
                  size="sm"
                  key={label}
                  variant={mode === label ? 'secondary' : 'ghost'}
                  aria-pressed={mode === label}
                  onClick={() => setMode(label)}
                >
                  {label}
                </Button>
              ))}
            </div>
          )}
          <Select value={role} onValueChange={setRole}>
            <SelectTrigger aria-label="我的角色">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="active">我参与执行</SelectItem>
              <SelectItem value="all">我的全部角色</SelectItem>
              {roles.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-1">
            {views.map((v) => (
              <Button
                key={v.label}
                size="sm"
                variant={v.label === view ? 'secondary' : 'ghost'}
                aria-pressed={v.label === view}
                disabled={v.label === '今天' && !board.week}
                onClick={() => setView(v.label)}
              >
                {v.label}{' '}
                <span className="tabular-nums text-muted-foreground">
                  {v.label === '今天' && !board.week ? '—' : v.rows.length}
                </span>
              </Button>
            ))}
          </div>
          <span className="ml-auto text-xs text-muted-foreground">
            {board.more ? '仅统计已加载的' : '共'} {items.length} 条
          </span>
          {more}
        </div>
      )}
      {!compact && (checks?.error || defects?.error) && (
        <p className="text-xs text-status-warning" role="status">
          {[checks?.error && '提测清单', defects?.error && '关联缺陷'].filter(Boolean).join('、')}
          读取异常，旧数据不参与分组。
        </p>
      )}
      {missingToday && (
        <p className="text-xs text-muted-foreground">
          今天还有排期未匹配到已加载的需求，请加载更多或核对角色。
        </p>
      )}
      {items.some((i) => !i.roles?.length) && (
        <p className="text-xs text-status-warning">
          部分需求未返回具体角色，可切换到「我的全部角色」查看。
        </p>
      )}
      {!rows.length ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          当前筛选下暂无需求{board.more ? '，可加载更多或调整筛选' : ''}
        </p>
      ) : (
        <div
          className={cn(
            'min-h-0 flex-1 scrollbar-sleek overflow-auto pb-3',
            compact ? 'space-y-3' : 'flex gap-3'
          )}
        >
          {groups.map((status) => {
            const { icon: Icon, color, tint } = phases[phase(status)]
            const cards = rows
              .filter((r) => r.group === status)
              .sort(
                (a, b) =>
                  Number(b.today) - Number(a.today) ||
                  (a.plan?.start ?? 'z').localeCompare(b.plan?.start ?? 'z')
              )
            return (
              <section
                data-meegle-stage={status}
                key={status}
                className={cn(
                  'rounded-xl bg-muted/40 p-2',
                  grid ? 'flex-1' : !compact && 'min-w-56 max-w-sm flex-1'
                )}
              >
                <h3
                  className={cn(
                    'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold',
                    color,
                    tint
                  )}
                >
                  <Icon className="size-4" />
                  {status || '状态未知'}
                  <span className="ml-auto tabular-nums">{cards.length}</span>
                </h3>
                <div
                  className={cn(
                    grid && 'grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-x-2'
                  )}
                >
                  {cards.map(({ item, plan, today, testing }) => (
                    <button
                      type="button"
                      key={item.id}
                      data-meegle-item={item.id}
                      aria-pressed={selected === item.id}
                      disabled={busy === '正在读取下一页…' || (selected === item.id && !!busy)}
                      onClick={() => select(item.id)}
                      className={cn(
                        'mt-2 flex w-full flex-col gap-2 rounded-lg border bg-card p-3 text-left shadow-xs transition-colors hover:border-foreground/30 aria-pressed:bg-accent',
                        today
                          ? 'border-status-warning/60 bg-status-warning-background'
                          : 'border-border'
                      )}
                    >
                      <span className="flex w-full items-center gap-1.5 text-xs text-muted-foreground">
                        <span className={cn('size-2 rounded-full bg-current', color)} />#{item.id}
                        {personal && <span className="truncate">{item.status || '状态未知'}</span>}
                        {today && (
                          <span className="ml-auto rounded-md bg-status-warning-background px-1.5 py-0.5 font-semibold text-status-warning">
                            今日排期
                          </span>
                        )}
                      </span>
                      <span className="line-clamp-3 break-words text-sm font-medium">
                        {item.title}
                      </span>
                      {item.prdKeys?.length ? (
                        <span
                          data-meegle-card-prd=""
                          className="flex w-full min-w-0 items-start gap-1.5 rounded-md bg-callout-note/10 px-2 py-1.5 text-xs text-callout-note"
                        >
                          <FileText className="size-4 shrink-0" />
                          <span className="line-clamp-2 break-words">
                            PRD · {item.prdTitle ?? titles[item.prdKeys[0]] ?? '飞书文档'}
                          </span>
                          {item.prdKeys.length > 1 && <span>+{item.prdKeys.length - 1}</span>}
                        </span>
                      ) : null}
                      <span className="flex flex-wrap gap-1">
                        {item.roles?.map((r) => (
                          <span
                            key={r}
                            className="rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"
                          >
                            {r}
                          </span>
                        ))}
                      </span>
                      <AgentSummary progress={agents?.get(item.id)} />
                      {testing && (
                        <span className="text-xs text-callout-important">
                          提测 · {testing}
                          {checks?.error ? '（上次）' : ''}
                        </span>
                      )}
                      {defects && <DefectCount section={defects} id={item.id} />}
                      {plan && (
                        <span
                          className={cn(
                            'flex flex-wrap items-center gap-1 text-xs',
                            today ? 'text-status-warning' : 'text-muted-foreground'
                          )}
                        >
                          <CalendarDays className="size-3" />
                          {plan.node} · {plan.start.slice(5)}
                          {plan.start === plan.end ? '' : ` – ${plan.end.slice(5)}`}
                          {plan.passed ? ' · 已完成' : ''}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
