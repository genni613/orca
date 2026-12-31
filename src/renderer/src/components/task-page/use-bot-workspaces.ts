import type { Progress } from './MeegleAgents'
import { useEffect, useState } from 'react'
import type { BotWorkspaceReport } from '../../../../shared/meegle'

type Snapshot = { key: string; report?: BotWorkspaceReport; error?: string }

export function useBotWorkspaces(scope: string, id: string, shared?: Progress['bot']) {
  const key = JSON.stringify([scope, id])
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision((n) => n + 1)
  const provided = !!shared
  useEffect(() => {
    const getWorkspaces = window.api?.meegle?.botWorkspaces
    if (provided || !getWorkspaces) {
      return
    }
    let stopped = false
    let running = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      if (stopped || running || document.hidden) {
        return
      }
      clearTimeout(timer)
      running = true
      try {
        const result = await getWorkspaces(scope, id)
        if (stopped) {
          return
        }
        if ('error' in result) {
          setSnapshot({ key, error: result.error })
          return
        }
        setSnapshot({ key, report: result.value })
        if (result.value.tracking) {
          timer = setTimeout(() => void read(), 45000)
        } else {
          document.removeEventListener('visibilitychange', visible)
        }
      } catch {
        if (!stopped) {
          setSnapshot({ key, error: '无法读取 Bot 工作区，请重试。' })
        }
      } finally {
        running = false
      }
    }
    function visible() {
      if (!document.hidden) {
        void read()
      }
    }
    document.addEventListener('visibilitychange', visible)
    void read()
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [key, scope, id, revision, provided])
  const current = shared ?? (snapshot?.key === key ? snapshot : undefined)
  const rows = current?.error ? [] : (current?.report?.rows ?? [])
  const context = rows.length
    ? [
        'Bot 实际工作区（与计划不同请先确认，勿自行切换分支）：',
        ...rows.map((row) => `- ${row.repo}（${row.root}） · ${row.branch} · ${row.path}`)
      ].join('\n')
    : ''
  return {
    rows,
    context,
    refresh: shared?.refresh ?? refresh,
    tracking: current?.report?.tracking,
    error: current?.error,
    incomplete: current?.report?.incomplete
  }
}
