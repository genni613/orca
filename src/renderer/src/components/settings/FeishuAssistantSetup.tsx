import { useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { assistantRequest, useAssistant } from '../use-feishu-assistant'
const phases = {
  off: '已停用',
  connecting: '连接中…',
  online: '长连接已建立',
  reconnecting: '断线重连中…',
  failed: '连接失败，请核对应用凭证、长连接配置及网络。'
}
export function FeishuAssistantSetup() {
  const { state, pending, error } = useAssistant()
  const [draft, setDraft] = useState<string>()
  const password = useRef<HTMLInputElement>(null)
  const appId = (draft ?? state?.appId ?? '').trim()
  const saved = state?.configured && state.appId === appId
  return (
    <div className="space-y-2 border-t pt-3 text-xs" data-feishu-assistant="">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">需求群智能体</span>
        <span role="status" className="text-muted-foreground">
          {state ? phases[state.phase] : '等待主进程…'}
        </span>
      </div>
      <p className="text-muted-foreground">
        群提醒单独授权，仅在本机处理当前账号和空间已绑定群的新消息。不读取历史，不发消息。
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label>
          App ID
          <Input
            autoComplete="off"
            disabled={pending}
            value={draft ?? state?.appId ?? ''}
            onChange={(e) => {
              setDraft(e.target.value)
              if (password.current) {
                password.current.value = ''
              }
            }}
            placeholder="cli_…"
          />
        </label>
        <label>
          App Secret
          <Input
            ref={password}
            type="password"
            maxLength={512}
            disabled={pending}
            autoComplete="new-password"
            placeholder={saved ? '已加密保存，留空沿用' : '仅通过系统钥匙串加密保存'}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="xs"
          disabled={pending || !appId}
          onClick={() => {
            const secret = password.current?.value
            if (password.current) {
              password.current.value = ''
            }
            void assistantRequest({ type: 'start', appId, secret })
          }}
        >
          {state?.enabled ? '重新连接' : '保存并连接'}
        </Button>
        {state?.enabled && (
          <Button
            size="xs"
            variant="outline"
            disabled={pending}
            onClick={() => void assistantRequest({ type: 'stop' })}
          >
            停用
          </Button>
        )}
        {state?.configured && (
          <Button
            size="xs"
            variant="ghost"
            disabled={pending}
            onClick={() => void assistantRequest({ type: 'forget' })}
          >
            清除凭证
          </Button>
        )}
        <span>
          {state?.links.length ? `当前空间绑定 ${state.links.length} 项` : '当前无监听群'}
        </span>
      </div>
      <p role="status">
        {state?.identified
          ? '本人已在本机确认，仅提醒 @我 或 @所有人（全体成员）。'
          : '本人未确认，仅提醒 @所有人（全体成员）。'}
      </p>
      {saved && state.account ? (
        <MentionIdentity
          key={JSON.stringify([state.account, appId])}
          account={state.account}
          appId={appId}
          identified={state.identified}
          pending={pending}
        />
      ) : (
        <p className="text-muted-foreground">
          连接飞书项目账号并保存智能体应用后，可设置 @我 提醒。
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

function MentionIdentity({
  account,
  appId,
  identified,
  pending
}: {
  account: string
  appId: string
  identified: boolean
  pending: boolean
}) {
  const [draft, setDraft] = useState('')
  const save = async (openId: string) => {
    if (await assistantRequest({ type: 'identify', account, appId, openId })) {
      setDraft('')
    }
  }
  if (identified) {
    return (
      <Button size="xs" variant="outline" disabled={pending} onClick={() => void save('')}>
        清除本人标识
      </Button>
    )
  }
  return (
    <div className="space-y-2">
      <p className="text-muted-foreground">
        在飞书 API 调试台选择上方智能体应用和当前企业，复制你自己的 Open
        ID。请勿使用机器人或其他应用的 ID。本机仅保存摘要，无法核实归属。
        <Button
          variant="link"
          size="xs"
          onClick={() =>
            void window.api.shell.openUrl(
              'https://open.feishu.cn/document/faq/trouble-shooting/how-to-obtain-openid'
            )
          }
        >
          如何获取
        </Button>
      </p>
      <div className="flex items-center gap-2">
        <Input
          autoComplete="off"
          aria-label="本人 Open ID"
          placeholder="本人 Open ID（ou_…）"
          value={draft}
          disabled={pending}
          onChange={(e) => setDraft(e.target.value)}
        />
        <Button
          size="xs"
          variant="outline"
          disabled={pending || !draft.trim()}
          onClick={() => void save(draft.trim())}
        >
          确认是我
        </Button>
      </div>
    </div>
  )
}
