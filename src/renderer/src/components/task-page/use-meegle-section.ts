import { useEffect, useState } from 'react'
import type { Result } from '../../../../shared/meegle'

export type Section<T> = { data?: T; error?: string; updated?: number }
type Snapshot<T> = Section<T> & { scope: string }

export function useMeegleSection<T>(
  scope: string | undefined,
  load: (scope: string) => Promise<Result<T>>,
  interval = 120000,
  revision = 0
): Section<T> {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>()
  useEffect(() => {
    if (!scope) {
      return
    }
    let stopped = false
    let running = false
    let timer: ReturnType<typeof setTimeout> | undefined
    async function refresh() {
      if (!scope || stopped || running || document.hidden) {
        return
      }
      running = true
      clearTimeout(timer)
      try {
        const result = await load(scope)
        if (stopped) {
          return
        }
        if ('error' in result) {
          setSnapshot((old) => ({
            ...(!result.reset && old?.scope === scope ? old : {}),
            scope,
            error: result.error
          }))
        } else {
          setSnapshot({ scope, data: result.value, updated: Date.now() })
        }
      } catch {
        if (!stopped) {
          setSnapshot((old) => ({
            ...(old?.scope === scope ? old : {}),
            scope,
            error: '读取失败，请刷新重试。'
          }))
        }
      } finally {
        running = false
        if (!stopped) {
          timer = setTimeout(() => void refresh(), interval)
        }
      }
    }
    function visible() {
      if (!document.hidden) {
        void refresh()
      }
    }
    document.addEventListener('visibilitychange', visible)
    void refresh()
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [scope, load, interval, revision])
  return snapshot && snapshot.scope === scope ? snapshot : {}
}
