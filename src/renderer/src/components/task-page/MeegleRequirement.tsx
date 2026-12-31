import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { AgentSummary, AgentDetails, type Progress } from './MeegleAgents'
import { openIssues, DefectList, type Defects } from './MeegleDefects'
import { checkStatus, Checklists, type Checks } from './MeegleTesting'
import { MeegleGroup } from './MeegleGroup'
import { useEffect, useRef, useState } from 'react'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu'
import { MeegleProjects, useMeegleProjects } from './MeegleProjects'
import { MeegleHandoff } from './MeegleHandoff'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { FileText, ExternalLink, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Board, Detail, Prds } from '../../../../shared/meegle'
import { useAppStore } from '@/store'

function ReadableText({ text }: { text: string }) {
  return (
    <div className="space-y-2 overflow-x-auto text-sm leading-relaxed break-words [&_th]:border [&_td]:border [&_td]:p-1 [&_th]:p-1 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5 [&_h2]:font-semibold [&_h3]:font-semibold">
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          img: ({ alt }) => <span>{alt || '图片请查看原文'}</span>,
          a: ({ children }) => <span>{children}</span>
        }}
      >
        {text.replace(/<!--\s*linkPreview\s*-->/gi, '').replace(/^<title>.*?<\/title>/, '')}
      </Markdown>
    </div>
  )
}

function DocumentBody({ text }: { text: string }) {
  const root = useRef<HTMLDivElement>(null)
  const [headings, setHeadings] = useState<HTMLElement[]>([])
  useEffect(() => {
    setHeadings(Array.from(root.current?.querySelectorAll<HTMLElement>('h1,h2,h3,h4') ?? []))
  }, [text])
  return (
    <div className="mx-auto max-w-prose border-t border-border pt-3 text-sm leading-relaxed">
      {headings.length > 1 && (
        <div className="sticky top-0 z-10 mb-3 flex items-center justify-between bg-card py-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="xs" variant="outline">
                文档目录 · {headings.length}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {headings.map((heading, index) => (
                <DropdownMenuItem
                  key={index}
                  onSelect={() => heading.scrollIntoView({ block: 'start' })}
                >
                  {heading.textContent}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => root.current?.closest('section')?.scrollIntoView()}
          >
            回到文档开头
          </Button>
        </div>
      )}
      <div
        ref={root}
        className="[&_h1]:font-semibold [&_h2]:mt-4 [&_h3]:mt-3 [&_h4]:font-medium [&_h1]:scroll-mt-12 [&_h2]:scroll-mt-12 [&_h3]:scroll-mt-12 [&_h4]:scroll-mt-12"
      >
        <ReadableText text={text} />
      </div>
    </div>
  )
}

export function Requirement({
  progress,
  defects,
  checks,
  account,
  space,
  item,
  docs,
  board
}: {
  progress?: Progress
  defects?: Defects
  checks?: Checks
  account: string
  space: string
  item: Detail
  docs?: Prds
  board: Board
}) {
  const [tab, setTab] = useState('概览')
  const bugs = openIssues(defects, item.id)
  const testing = checkStatus(checks, item.id)
  const projects = useMeegleProjects(account, space, item.id, board.scope, progress?.bot)
  const openModal = useAppStore((s) => s.openModal)
  const plans = board.week?.rows.filter((p) => p.id === item.id)
  return (
    <article className="space-y-4" data-meegle-detail={item.id}>
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          #{item.id}
          {item.url && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => void window.api.shell.openUrl(item.url)}
            >
              需求原文
              <ExternalLink />
            </Button>
          )}
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              openModal('new-workspace-composer', {
                prefilledName: `feishu-${item.id} ${item.title}`,
                telemetrySource: 'sidebar'
              })
            }
          >
            <Plus />
            创建工作区
          </Button>
          <MeegleHandoff
            onTracked={projects.bot.refresh}
            projects={projects.context}
            item={item}
            board={board}
            docs={docs}
          />
        </div>
        <h2 className="text-base font-semibold">{item.title}</h2>
      </header>
      <Tabs value={tab} onValueChange={setTab}>
        <div className="scrollbar-sleek overflow-x-auto">
          <TabsList aria-label="需求详情">
            {['概览', '需求与 PRD', '研发进度', '测试与缺陷'].map((label) => (
              <TabsTrigger key={label} value={label}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="概览" forceMount className="data-[state=inactive]:hidden">
          <div className="space-y-3">
            <div className="grid gap-2 text-xs sm:grid-cols-2">
              {[
                ['状态', item.status || '未知'],
                ['我的角色', item.roles.join('、') || '未标明'],
                [
                  '当前节点',
                  item.stateFlow
                    ? '状态流'
                    : item.nodes.join('、') || item.nodeWarning || '无活跃节点'
                ],
                [
                  '我的排期 · 上周至下周',
                  plans
                    ?.map(
                      (p) =>
                        `${p.node} · ${p.start.slice(5)} 至 ${p.end.slice(
                          5
                        )}${p.passed ? ' · 已完成' : ''}`
                    )
                    .join('\n') ||
                    board.warning ||
                    '暂无排期'
                ]
              ].map(([label, value]) => (
                <div key={label} className="rounded-md border bg-card p-3">
                  <div className="mb-1 text-muted-foreground">{label}</div>
                  <div className="whitespace-pre-line font-medium">{value}</div>
                </div>
              ))}
            </div>
            <div className="space-y-2 rounded-md border bg-card p-3 text-xs">
              <div className="flex items-center gap-2">
                <Button variant="outline" size="xs" onClick={() => setTab('研发进度')}>
                  研发进度
                </Button>
                {progress?.rows.length || progress?.note ? (
                  <AgentSummary progress={progress} />
                ) : (
                  <span className="text-muted-foreground">暂无可确认的 Agent 活动</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="xs" onClick={() => setTab('测试与缺陷')}>
                  测试与缺陷
                </Button>
                <span>
                  {checks?.error
                    ? '提测读取异常'
                    : checks?.data
                      ? testing || '暂无进行中的提测单'
                      : '提测读取中…'}
                </span>
                <span>
                  {defects?.error
                    ? '缺陷读取异常'
                    : bugs
                      ? `待解决 Bug ${bugs.length} · 我的 ${bugs.filter((b) => b.mine).length}`
                      : '缺陷读取中…'}
                </span>
              </div>
            </div>
            <MeegleGroup account={account} space={space} scope={board.scope} id={item.id} />
          </div>
        </TabsContent>
        <TabsContent value="研发进度" forceMount className="data-[state=inactive]:hidden">
          <div className="space-y-4">
            {progress && <AgentDetails progress={progress} />}
            <MeegleProjects projects={projects} />
          </div>
        </TabsContent>
        <TabsContent value="测试与缺陷" forceMount className="data-[state=inactive]:hidden">
          <div className="space-y-4">
            {checks && <Checklists checks={checks} id={item.id} />}
            {defects && (
              <DefectList
                defects={defects}
                item={item}
                board={board}
                docs={docs}
                projects={projects.context}
                onTracked={projects.bot.refresh}
              />
            )}
          </div>
        </TabsContent>
        <TabsContent value="需求与 PRD">
          <div className="space-y-4">
            {!item.summaryDoc && (
              <>
                <h3 className="text-sm font-semibold">需求描述</h3>
                <ReadableText text={item.summary || '暂无描述'} />
              </>
            )}
            {(docs?.docs ?? item.cards ?? []).map((doc) => (
              <section
                key={doc.key}
                data-meegle-prd=""
                className="space-y-3 rounded-lg border border-border bg-card p-4"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5 font-medium text-callout-note">
                    <FileText className="size-4" />
                    PRD · {doc.source}
                  </span>
                  {doc.url && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        if (doc.url) {
                          void window.api.shell.openUrl(doc.url)
                        }
                      }}
                    >
                      原文
                      <ExternalLink />
                    </Button>
                  )}
                </div>
                <details open className="group space-y-3">
                  <summary className="cursor-pointer text-base font-semibold">{doc.title}</summary>
                  {doc.note && <p className="text-xs text-muted-foreground">{doc.note}</p>}
                  {doc.body && <DocumentBody text={doc.body.replace(/^#\s+[^\n]+\n/, '')} />}
                </details>
              </section>
            ))}
            {docs?.note && <p className="text-xs text-muted-foreground">{docs.note}</p>}
          </div>
        </TabsContent>
      </Tabs>
    </article>
  )
}
