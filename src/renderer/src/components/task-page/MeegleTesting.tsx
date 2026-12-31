import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { TestingChecklist } from '../../../../shared/meegle'
import type { Section } from './use-meegle-section'

export type Checks = Section<TestingChecklist[]>
export function checkStatus(checks: Checks | undefined, id: string) {
  return [
    ...new Set(checks?.data?.filter((c) => c.stories.includes(id)).map((c) => c.status))
  ].join('、')
}
export function Checklists({ checks, id }: { checks: Checks; id?: string }) {
  const list = checks.data?.filter((c) => !id || c.stories.includes(id))
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <h3 className="font-medium">我的提测清单</h3>
        {list && <span className="text-xs tabular-nums text-muted-foreground">{list.length}</span>}
        <SectionTime section={checks} />
      </div>
      {list?.length === 0 && <p className="text-xs text-muted-foreground">没有进行中的提测单</p>}
      {list?.map((c) => (
        <div key={c.id} className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={c.status === '测试驳回' ? 'text-status-warning' : 'text-muted-foreground'}
          >
            {c.status}
          </span>
          <span className="min-w-0 flex-1 break-words">
            #{c.id} · {c.title}
          </span>
          {c.url && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                if (c.url) {
                  void window.api.shell.openUrl(c.url)
                }
              }}
            >
              提测原文
              <ExternalLink />
            </Button>
          )}
        </div>
      ))}
    </section>
  )
}

export function SectionTime({ section }: { section: Section<unknown> }) {
  return (
    <span className="text-xs text-muted-foreground" role="status">
      {section.error && <span className="text-status-warning">{section.error} </span>}
      {section.updated
        ? (section.error ? '上次成功 ' : '更新于 ') +
          new Date(section.updated).toLocaleTimeString('zh-CN', {
            hour: '2-digit',
            minute: '2-digit'
          })
        : !section.error
          ? '正在读取…'
          : ''}
    </span>
  )
}
