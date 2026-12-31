import type { AgentActivity, BotWorkspaceReport } from '../../../../shared/meegle'
import { SectionTime } from './MeegleTesting'

const states = {
  blocked: '需要处理',
  waiting: '等待输入',
  working: '工作中',
  monitoring: '监控中',
  done: '本轮结束',
  idle: '空闲'
}
export type Progress = {
  rows: AgentActivity[]
  note?: string
  bot: { report?: BotWorkspaceReport; error?: string; refresh: () => void; updated?: number }
}

export function progressFor(local: AgentActivity[], bot: Progress['bot']): Progress {
  const { report, error } = bot
  const remote = error
    ? []
    : (report?.rows.flatMap((w) =>
        (w.agents ?? []).map((a) => ({ ...a, name: `${w.bot} · ${a.name}` }))
      ) ?? [])
  const rows = [...local, ...remote].sort(
    (a, b) => Object.keys(states).indexOf(a.state) - Object.keys(states).indexOf(b.state)
  )
  const note = error
    ? 'Bot 状态暂无法核实'
    : report?.incomplete
      ? '部分 Bot 活动无法核实'
      : report?.tracking && !remote.length
        ? report.rows.length
          ? 'Bot 工作区暂无 Agent 状态'
          : '等待工作区回传'
        : undefined
  return { rows, note, bot }
}

export function AgentSummary({ progress }: { progress?: Progress }) {
  const first = progress?.rows[0]
  if (!first) {
    return progress?.note ? (
      <span className="text-xs text-muted-foreground">{progress.note}</span>
    ) : null
  }
  return (
    <span className="line-clamp-2 break-words text-xs text-callout-note">
      {first.name} · {states[first.state]}
      {progress && progress.rows.length > 1 ? ` +${progress.rows.length - 1}` : ''}
      {first.task && ` · ${first.task}`}
    </span>
  )
}

export function AgentDetails({ progress }: { progress: Progress }) {
  return (
    <section className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium">关联工作区的 Agent</h3>
        {progress.bot.report?.tracking && (
          <span>
            Bot <SectionTime section={progress.bot} />
          </span>
        )}
      </div>
      {progress.rows.map((a) => (
        <div key={a.key} className="space-y-1 rounded-md border bg-card p-3">
          <p className="break-all">
            {a.name} · {states[a.state]} · {a.branch}
          </p>
          {a.task && <p className="break-words text-muted-foreground">{a.task}</p>}
        </div>
      ))}
      {progress.note && <p className="text-muted-foreground">{progress.note}</p>}
      {!progress.rows.length && !progress.note && (
        <p className="text-muted-foreground">
          暂无可确认的 Agent 活动。关联独立开发分支或移交给 Bot 后自动跟踪。
        </p>
      )}
    </section>
  )
}
