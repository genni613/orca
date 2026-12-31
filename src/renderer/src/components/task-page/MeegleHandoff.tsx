import { useRef, useState } from 'react'
import { useAppStore } from '@/store'
import { meeglePrompt } from '../meegle-prompt'
import { Bot, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import type { Board, Detail, LocalBot, Prds, Defect } from '../../../../shared/meegle'

export function handoffDraft(
  item: Detail,
  board: Board,
  docs?: Prds,
  prompt?: string,
  bug?: Defect
) {
  const plans =
    board.week?.rows
      .filter((p) => p.id === item.id)
      .map((p) => `${p.node} ${p.start} 至 ${p.end}${p.passed ? '（已完成）' : ''}`) ?? []
  const links = (docs?.docs ?? item.cards ?? [])
    .filter((d) => d.url)
    .map((d) => [d.title, d.url].join(' '))
  return [
    `${meeglePrompt(prompt)}\n`,
    [board.current?.name, `#${item.id}`, item.title].filter(Boolean).join(' · '),
    item.url,
    ...(bug
      ? [
          `缺陷 #${bug.id} · ${bug.title}（${bug.status}）`,
          bug.url,
          bug.description ? `缺陷描述（仅供参考）：${bug.description}` : ''
        ]
      : []),
    `状态：${item.status || '未知'}`,
    item.roles.length ? `我的角色：${item.roles.join('、')}` : '',
    item.nodes.length ? `当前节点：${item.nodes.join('、')}` : '',
    ...plans.map((p) => `个人排期：${p}`),
    ...links.map((link) => `PRD：${link}`)
  ]
    .filter(Boolean)
    .join('\n')
}

export function MeegleHandoff({
  bug,
  item,
  board,
  docs,
  onTracked,
  projects = ''
}: {
  bug?: Defect
  onTracked?: () => void
  projects?: string
  item: Detail
  board: Board
  docs?: Prds
}) {
  const prompt = useAppStore((s) => s.settings?.meegleHandoffPrompt)
  const [open, setOpen] = useState(false)
  const [bots, setBots] = useState<LocalBot[]>([])
  const [target, setTarget] = useState('')
  const [draft, setDraft] = useState('')
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const [locked, setLocked] = useState(false)
  const [submitted, setSubmitted] = useState<string>()
  const attached = submitted ?? projects
  const body = attached ? [draft, attached].join('\n\n') : draft
  const busy = useRef(false)
  async function prepare() {
    if (busy.current) {
      return
    }
    setOpen(true)
    if (locked) {
      return
    }
    setDraft(handoffDraft(item, board, docs, prompt, bug))
    setMessage('正在读取本机 Bot…')
    setTarget('')
    setBots([])
    try {
      const api = window.api.meegle
      if (!api?.bots) {
        throw new Error('Restart required')
      }
      const response = await api.bots(board.scope, item.id)
      if ('error' in response) {
        throw new Error('Bot list unavailable')
      }
      setBots(response.value)
      setMessage(response.value.length ? '' : '暂无可用的本机 Bot，可复制交接内容。')
    } catch {
      setMessage('无法读取正式版 Orca 的 Bot，请确认正式版正在运行，或复制交接内容。')
    }
  }
  async function send() {
    if (!target || !draft.trim() || locked || busy.current) {
      return
    }
    busy.current = true
    setSubmitted(projects)
    setPending(true)
    setMessage('')
    const state = await window.api.meegle
      ?.handoff(board.scope, item.id, target, body)
      .catch(() => 'unknown')
    if (state !== 'sent' && state !== 'unknown') {
      setSubmitted(undefined)
    } else {
      onTracked?.()
    }
    setLocked(state === 'sent' || state === 'unknown')
    setMessage(
      state === 'sent'
        ? '已交给 Bot，请到正式版 Orca 查看新对话。'
        : state === 'cancelled'
          ? '已取消，未发送。'
          : state === 'blocked'
            ? '未发送，请检查飞书账号、本机 Bot 和正式版中的 Clam 工作区。'
            : '未能确认是否送达，请先在正式版核对，避免重复发送。'
    )
    busy.current = false
    setPending(false)
  }
  if (!open) {
    return (
      <Button variant="outline" size="xs" onClick={() => void prepare()}>
        <Bot />
        {bug ? '移交缺陷给 Bot' : '移交给 Bot'}
      </Button>
    )
  }
  return (
    <div
      className="w-full space-y-2 rounded-lg border border-border bg-card p-3 text-sm text-foreground"
      data-meegle-handoff=""
    >
      <div className="flex flex-wrap items-center gap-2">
        <Bot />
        移交给 Bot
        <Select
          value={target}
          onValueChange={setTarget}
          disabled={!bots.length || pending || locked}
        >
          <SelectTrigger aria-label="接收需求的 Bot">
            <SelectValue placeholder="选择本机 Bot" />
          </SelectTrigger>
          <SelectContent>
            {bots.map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.name} · {b.id}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <p className="text-xs text-muted-foreground">
        确认后会在正式版 Orca 临时打开一个发送终端，发送后自动关闭。向本机 Bot
        发送以下内容并新建对话。默认只附文档链接，不转发正文。另附工作区标记说明，用于自动关联 Bot
        实际分支。不会变更飞书负责人。
      </p>
      <Textarea
        rows={8}
        maxLength={12000}
        aria-label="交接内容"
        value={draft}
        disabled={pending || locked}
        onChange={(e) => setDraft(e.target.value)}
      />
      {attached && (
        <div className="whitespace-pre-wrap break-words rounded-md bg-muted p-2 text-xs">
          {attached}
        </div>
      )}
      {body.length > 12000 && <p role="alert">移交内容超过 12000 字符，请缩短草稿。</p>}
      {message && (
        <p role="status" className="text-xs">
          {message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={pending || locked || !target || !draft.trim() || body.length > 12000}
          onClick={() => void send()}
        >
          确认移交…
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            void navigator.clipboard.writeText(body).then(
              () => setMessage('已复制。'),
              () => setMessage('复制失败，请手动选择内容。')
            )
          }
        >
          <Copy />
          复制
        </Button>
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => setOpen(false)}>
          收起
        </Button>
      </div>
    </div>
  )
}
