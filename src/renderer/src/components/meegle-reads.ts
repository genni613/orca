import type { Board, Detail, Prds, Result, MeegleApi } from '../../../shared/meegle'

type Load<T> = () => Promise<Result<T>>
function reads<T>(now: () => number, usable: (value: T) => boolean) {
  const entries = new Map<string, { promise: Promise<Result<T>>; expires: number }>()
  function get(key: string, load: Load<T>) {
    const cached = entries.get(key)
    if (cached && cached.expires > now()) {
      return cached.promise
    }
    entries.delete(key)
    if (entries.size >= 24) {
      const first = entries.keys().next()
      if (!first.done) {
        entries.delete(first.value)
      }
    }
    const promise = load()
    const entry = { promise, expires: Infinity }
    entries.set(key, entry)
    const discard = () => {
      if (entries.get(key) === entry) {
        entries.delete(key)
      }
    }
    void promise.then((result) => {
      if ('error' in result || !usable(result.value)) {
        discard()
      } else {
        entry.expires = now() + 60000
      }
    }, discard)
    return promise
  }
  return { get, drop: (key: string) => entries.delete(key), clear: () => entries.clear() }
}

export function createMeegleReads(now = Date.now) {
  const boards = reads<Board>(now, (b) => !b.warning)
  const details = reads<Detail>(now, (d) => !d.nodeWarning)
  const documents = reads<Prds>(now, (d) => !d.retry)
  const boardKey = (account: string, space: string) =>
    JSON.stringify([account, space, new Date(now() + 28800000).toISOString().slice(0, 10)])
  type Entry = { key: string; value?: Board; at: number; previous?: { value: Board; at: number } }
  let latest: Entry | undefined
  const failures = new Set<(key: string, error: string, reset: boolean) => void>()
  const listeners = new Set<(key: string, value: Board) => void>()
  function clear() {
    latest = undefined
    boards.clear()
    details.clear()
    documents.clear()
  }
  return {
    clear,
    snapshot(account: string, space: string) {
      if (latest?.key === boardKey(account, space) && now() - latest.at < 60000) {
        return latest.value
      }
      return undefined
    },
    // Only a fresh space membership check can release an expired snapshot.
    revalidated(account: string, space: string) {
      const key = boardKey(account, space)
      if (latest?.key !== key || latest.value || !latest.previous) {
        return
      }
      const { at, value } = latest.previous
      latest.previous = undefined
      if (now() - at >= 300000) {
        return
      }
      const time = new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
      listeners.forEach((listener) =>
        listener(key, { ...value, more: false, warning: `上次更新 ${time}，显示的是缓存数据。` })
      )
    },
    subscribe(
      account: string,
      space: string,
      listener: (value: Board) => void,
      onFailure?: (error: string, reset: boolean) => void
    ) {
      const receive = (key: string, value: Board) => {
        if (key === boardKey(account, space)) {
          listener(value)
        }
      }
      const fail = (key: string, error: string, reset: boolean) => {
        if (key === boardKey(account, space)) {
          onFailure?.(error, reset)
        }
      }
      failures.add(fail)
      listeners.add(receive)
      return () => {
        failures.delete(fail)
        listeners.delete(receive)
      }
    },
    invalidate(account: string, space: string, id: string) {
      const key = boardKey(account, space)
      if (latest?.key !== key) {
        return
      }
      const scope = latest.value?.scope
      if (scope) {
        details.drop(`${scope}:${id}`)
        documents.drop(`${scope}:${id}`)
      }
      if (latest.value && !latest.value.partial) {
        latest = undefined
        boards.drop(key)
      }
    },
    home(account: string, space: string, api: Pick<MeegleApi, 'board'>, force = false) {
      const key = boardKey(account, space)
      return boards.get(key, async () => {
        const entry: Entry = { key, at: now() }
        if (latest?.key === key && latest.value && !latest.value.partial) {
          entry.previous = { value: latest.value, at: latest.at }
        }
        latest = entry
        function publish(value: Board) {
          if (latest !== entry || key !== boardKey(account, space)) {
            return
          }
          entry.previous = undefined
          entry.value = value
          entry.at = now()
          listeners.forEach((listener) => listener(key, value))
        }
        try {
          const result = await api.board(space, '', publish, force)
          if (latest !== entry || key !== boardKey(account, space)) {
            return { error: '连接或查询已更新，请刷新。', reset: true }
          }
          if ('value' in result) {
            publish(result.value)
          }
          if ('error' in result) {
            failures.forEach((fail) => fail(key, result.error, result.reset))
          }
          if ('error' in result || result.value.warning) {
            latest = undefined
          }
          return result
        } catch (error) {
          if (latest === entry) {
            failures.forEach((fail) => fail(key, '连接失败，请重试。', false))
            latest = undefined
          }
          throw error
        }
      })
    },
    detail: (scope: string, id: string, load: Load<Detail>) => details.get(`${scope}:${id}`, load),
    docs: (scope: string, id: string, load: Load<Prds>) => documents.get(`${scope}:${id}`, load)
  }
}
export const meegleReads = createMeegleReads()
