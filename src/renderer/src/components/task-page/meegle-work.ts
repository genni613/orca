import type { Item, Plan } from '../../../../shared/meegle'
import type { Progress } from './MeegleAgents'
import { openIssues, type Defects } from './MeegleDefects'
import type { Checks } from './MeegleTesting'

export const finished = /^(已完成|完成|已关闭|已取消|已终止|已废弃|已上线|已归档)$/
export const workOrder = [
  'Agent 等我处理',
  '待修 Bug',
  '提测驳回',
  'Agent 工作中',
  '提测与测试',
  '待我开发',
  '待进入开发',
  '其他进行中',
  '已结束'
]
export function workGroup(
  item: Item,
  plans: Plan[],
  progress?: Progress,
  defects?: Defects,
  checks?: Checks
) {
  if (finished.test(item.status)) {
    return '已结束'
  }
  const active = progress?.rows
  if (active?.some((a) => a.state === 'blocked' || a.state === 'waiting')) {
    return 'Agent 等我处理'
  }
  if (!defects?.error && openIssues(defects, item.id)?.some((b) => b.mine)) {
    return '待修 Bug'
  }
  const tests = checks?.error ? undefined : checks?.data?.filter((c) => c.stories.includes(item.id))
  if (tests?.some((c) => c.status === '测试驳回')) {
    return '提测驳回'
  }
  if (active?.some((a) => a.state === 'working')) {
    return 'Agent 工作中'
  }
  if (tests?.length || /^(测试中|已提测|回归测试中)$/.test(item.status)) {
    return '提测与测试'
  }
  const dev = plans.filter((p) => !p.passed && /研发|开发/.test(p.node))
  if (dev.some((p) => p.reached)) {
    return '待我开发'
  }
  return dev.length ? '待进入开发' : '其他进行中'
}
