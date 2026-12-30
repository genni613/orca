import { FeishuAssistantSetup } from './FeishuAssistantSetup'
import { MeeglePromptSettings } from './MeeglePromptSettings'
import { Send } from 'lucide-react'
import { IntegrationCardShell, IntegrationCardDetails } from './integration-card-shell'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem
} from '@/components/ui/select'
import { translate as t } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { runMeegle, useMeegleState, useMeegleConnection } from '../use-meegle-connection'
import { TaskSourceStepRow } from './TaskSourceStepRow'
import { TaskSourceShowInTasksStep } from './TaskSourceShowInTasksStep'
import { MeegleTasks } from '../task-page/MeegleTasks'
import type { Connection } from '../../../../shared/meegle'

export function meegleName() {
  return t('meegle.name', 'Feishu Project')
}
export function localDescription() {
  return navigator.userAgent.includes('Mac')
    ? t('meegle.mac', 'Local Mac · Read-only requirements, schedules and PRDs')
    : t('meegle.local', 'Local device · Read-only requirements, schedules and PRDs')
}
function status(info?: Connection): string {
  switch (info?.state) {
    case 'connected':
      return t('meegle.user', 'Connected as {{name}}', { name: info.name })
    case 'disconnected':
      return t('meegle.off', 'Disconnected in Orca. Local authorization removed.')
    case 'unavailable':
      return t('meegle.unavailable', 'Restart the local Orca desktop app to use this provider.')
    case 'login':
      return t('meegle.login', 'Sign in to Feishu Project or renew your expired session.')
    case 'access':
      return t('meegle.denied', 'Ask a space administrator for access, then check again.')
    case 'missing':
      return t('meegle.missing', 'Unlock system secure storage and try again.')
    case 'changed':
      return t('meegle.changed', 'Account or space changed. Check again or sign in.')
    case 'cancelled':
      return t('meegle.cancelled', 'Authorization cancelled or timed out. Check again or retry.')
    case 'error':
      return t('meegle.error', 'Check your connection and retry.')
    default:
      return t('meegle.checking', 'Checking local account…')
  }
}
export function SpacePicker() {
  const { info, pending } = useMeegleState()
  if (info?.state !== 'connected') {
    return null
  }
  if (!info.spaces.length) {
    return <span>{t('meegle.empty', 'No accessible spaces. Check your permissions.')}</span>
  }
  if (info.spaces.length === 1) {
    return <span>{info.current?.name}</span>
  }
  return (
    <Select
      disabled={!!pending}
      value={info.current?.key ?? ''}
      onValueChange={(key) => void runMeegle('select', key)}
    >
      <SelectTrigger aria-label={t('meegle.space', 'Choose a space')}>
        <SelectValue placeholder={t('meegle.space', 'Choose a space')} />
      </SelectTrigger>
      <SelectContent>
        {info.spaces.map((s) => (
          <SelectItem key={s.key} value={s.key}>
            {s.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
export function MeegleSetup(props: {
  visible: boolean
  canHide: boolean
  onToggleVisible: () => void
}) {
  const { info, pending } = useMeegleState()
  const connected = info?.state === 'connected'
  return (
    <ol className="divide-y divide-border/50">
      <TaskSourceStepRow
        index={1}
        state={pending ? 'in-progress' : connected ? 'done' : 'pending'}
        title={t('meegle.account', 'Feishu Project account · MCP')}
        description={
          pending === 'login' || pending === 'reconnect'
            ? t('meegle.browser', 'Finish authorization in your browser.')
            : status(info)
        }
      >
        <AccountActions />
      </TaskSourceStepRow>
      <TaskSourceShowInTasksStep {...props} index={2} providerLabel={meegleName()} />
      <li className="py-3">
        <FeishuAssistantSetup />
      </li>
      <MeeglePromptSettings />
    </ol>
  )
}
export function MeegleSource() {
  const { info, pending } = useMeegleConnection()
  const api = window.api.meegle
  if (api && info?.state === 'connected' && info.current) {
    return (
      <MeegleTasks
        key={info.account + info.current.key}
        account={info.account}
        api={api}
        space={info.current.key}
        picker={<SpacePicker />}
      />
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-3 py-5 text-sm">
      <span>{status(info)}</span>
      <SpacePicker />
      <Button size="sm" variant="outline" disabled={!!pending} onClick={() => void runMeegle()}>
        {t('meegle.recheck', 'Check again')}
      </Button>
      <MeegleSettingsButton />
    </div>
  )
}

function MeegleSettingsButton() {
  const open = useAppStore((s) => s.openSettingsPage)
  const target = useAppStore((s) => s.openSettingsTarget)
  return (
    <Button
      size="sm"
      onClick={() => {
        open()
        target({ pane: 'tasks', repoId: null, sectionId: 'tasks-meegle' })
      }}
    >
      {t('meegle.settings', 'Feishu Project settings')}
    </Button>
  )
}

function AccountActions() {
  const { info, pending } = useMeegleState()
  const connected = info?.state === 'connected'
  const authorizing = pending === 'login' || pending === 'reconnect'
  return (
    <div className="flex flex-wrap items-center gap-2 pt-2 text-xs">
      <SpacePicker />
      {authorizing ? (
        <Button size="sm" variant="outline" onClick={() => void runMeegle('cancel')}>
          {t('meegle.cancel', 'Cancel')}
        </Button>
      ) : (
        <>
          {connected && (
            <Button
              size="sm"
              variant="ghost"
              disabled={!!pending}
              onClick={() => void runMeegle('disconnect')}
            >
              {t('meegle.disconnect', 'Disconnect in Orca only')}
            </Button>
          )}
          {info?.state === 'disconnected' ? (
            <Button size="sm" onClick={() => void runMeegle('reconnect')}>
              {t('meegle.reconnect', 'Reconnect')}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={!!pending}
              onClick={() => void runMeegle()}
            >
              {t('meegle.recheck', 'Check again')}
            </Button>
          )}
          {(info?.state === 'login' ||
            info?.state === 'cancelled' ||
            info?.state === 'changed') && (
            <Button size="sm" onClick={() => void runMeegle('login')}>
              {t('meegle.authorize', 'Authorize in browser')}
            </Button>
          )}
        </>
      )}
    </div>
  )
}

export function MeegleIntegrationCard() {
  const { info, pending } = useMeegleConnection()
  const connected = info?.state === 'connected'
  return (
    <IntegrationCardShell
      settingsSectionId="integrations-meegle"
      icon={<Send className="size-5" />}
      name={meegleName()}
      description={localDescription()}
      checking={!!pending || !info}
      statusLabel={
        connected
          ? t(
              'auto.components.settings.task.tracker.integration.cards.statusConnected',
              'Connected'
            )
          : t(
              'auto.components.settings.task.tracker.integration.cards.statusNotConnected',
              'Not connected'
            )
      }
      statusTone={connected ? 'connected' : 'attention'}
      actions={<MeegleSettingsButton />}
    >
      <IntegrationCardDetails>
        <p className="text-xs text-muted-foreground">
          {pending === 'login' || pending === 'reconnect'
            ? t('meegle.browser', 'Finish authorization in your browser.')
            : status(info)}
        </p>
        <AccountActions />
        <FeishuAssistantSetup />
      </IntegrationCardDetails>
    </IntegrationCardShell>
  )
}
