import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAssistant, assistantRequest } from '../use-feishu-assistant'
import { useAppStore } from '@/store'

export function MeegleGroup({
  id,
  scope,
  account,
  space
}: {
  id: string
  scope: string
  account: string
  space: string
}) {
  const [chat, setChat] = useState('')
  const { state, pending, error } = useAssistant()
  const open = useAppStore((s) => s.openSettingsPage)
  const target = useAppStore((s) => s.openSettingsTarget)
  const matches = state?.account === account && state.space === space
  const links = matches ? state.links.filter((link) => link.id === id) : []
  const alerts = matches ? state.activity.filter((a) => a.id === id) : []
  const valid = /^oc_[a-zA-Z0-9]{16,64}$/.test(chat.trim())
  return (
    <section className="space-y-2 rounded-md border bg-card p-3 text-xs" data-meegle-group="">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium">需求群动态</h3>
        <span className="text-muted-foreground">
          {state?.phase === 'online' ? (links.length ? '监听中' : '未绑定') : '未连接'}
        </span>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            open()
            target({ pane: 'tasks', repoId: null, sectionId: 'tasks-meegle' })
          }}
        >
          智能体设置
        </Button>
      </div>
      {links.map((link) => (
        <div className="flex flex-wrap items-center gap-2" key={link.chat}>
          <span className="break-all">{link.chat}</span>
          <Button
            size="xs"
            variant="outline"
            disabled={pending}
            onClick={() => void assistantRequest({ type: 'unbind', scope, id, chat: link.chat })}
          >
            解绑
          </Button>
        </div>
      ))}
      {state?.configured && matches ? (
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault()
            if (
              !pending &&
              valid &&
              (await assistantRequest({ type: 'bind', scope, id, chat: chat.trim() }))
            ) {
              setChat('')
            }
          }}
        >
          <Input
            value={chat}
            maxLength={67}
            onChange={(e) => setChat(e.target.value)}
            placeholder="粘贴指定群 ID（oc_…）"
            aria-label="指定群 ID"
          />
          <Button type="submit" size="sm" disabled={!valid || pending}>
            绑定群
          </Button>
        </form>
      ) : (
        <p>请先在设置中连接需求群智能体。</p>
      )}
      {error && <p role="alert">{error}</p>}
      <p className="text-muted-foreground">
        需先由群成员邀请智能体入群。{' '}
        {matches && state.identified ? '仅提醒 @我 或 @所有人。' : '本人未确认，仅提醒 @所有人。'}
        新动态仅在本次会话内保留。
      </p>
      {alerts.slice(0, 10).map((a, i) => (
        <div key={i}>
          {new Date(a.at).toLocaleString()} · {a.reason}
        </div>
      ))}
    </section>
  )
}

export function GroupActivityList({
  account,
  space,
  onSelect
}: {
  account: string
  space: string
  onSelect: (id: string) => void
}) {
  const state = useAssistant((s) => s.state)
  if (state?.account !== account || state.space !== space || !state.activity.length) {
    return null
  }
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted-foreground">
        需求群动态 · {state.activity.length} 条 · 最近 #{state.activity[0].id}{' '}
        {state.activity[0].reason}
      </summary>
      <div className="max-h-32 scrollbar-sleek overflow-y-auto">
        {state.activity.map((a, i) => (
          <div key={i}>
            <Button size="xs" variant="ghost" onClick={() => onSelect(a.id)}>
              {new Date(a.at).toLocaleString()} · #{a.id} · {a.reason}
            </Button>
          </div>
        ))}
      </div>
    </details>
  )
}
