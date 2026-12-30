import { expect, it, vi } from 'vitest'
import { createMeegleReads } from './meegle-reads'

it('shares pending reads, expires at one minute and never retains errors', async () => {
  let now = 0
  const cache = createMeegleReads(() => now)
  const read = vi.fn(async () => ({ value: { docs: [], note: '' } }))
  await Promise.all([cache.docs('session', '1', read), cache.docs('session', '1', read)])
  now = 59999
  await cache.docs('session', '1', read)
  expect(read).toHaveBeenCalledTimes(1)
  now++
  await cache.docs('session', '1', read)
  await cache.docs('another', '1', read)
  expect(read).toHaveBeenCalledTimes(3)
  await cache.docs('session', '2', async () => ({ error: 'denied', reset: true }))
  await cache.docs('session', '2', read)
  expect(read).toHaveBeenCalledTimes(4)
})
it('ignores late responses after invalidation and retries incomplete PRDs', async () => {
  const cache = createMeegleReads()
  const read = vi.fn(async () => ({ value: { docs: [], note: '' } }))
  const previous = cache.docs('a', '1', read)
  cache.clear()
  await previous
  await cache.docs('a', '1', read)
  await cache.docs('a', '2', async () => ({ value: { docs: [], note: '', retry: true } }))
  await cache.docs('a', '2', read)
  expect(read).toHaveBeenCalledTimes(3)
})

it('isolates boards by account and space and bypasses cached results after refresh', async () => {
  const cache = createMeegleReads()
  const load = vi.fn(async () => ({ value: { scope: 'a', spaces: [], items: [], more: false } }))
  await cache.home('one', 'x', { board: load })
  await cache.home('one', 'x', { board: load })
  await cache.home('two', 'x', { board: load })
  await cache.home('two', 'y', { board: load })
  expect(load).toHaveBeenCalledTimes(3)
  cache.clear()
  await cache.home('two', 'y', { board: load })
  expect(load).toHaveBeenCalledTimes(4)
})
it('shares startup with an open page and discards late previews across midnight or reset', async () => {
  let now = Date.parse('2026-12-31T15:59:59Z')
  const cache = createMeegleReads(() => now)
  const value = { scope: 'one', spaces: [], items: [], more: false }
  const listen = vi.fn()
  const off = cache.subscribe('one', 'x', listen)
  let release!: () => void
  const delay = new Promise<void>((resolve) => {
    release = resolve
  })
  const board = vi.fn(async (_k?: string, _q?: string, preview?: (b: typeof value) => void) => {
    const first = { ...value, partial: true }
    preview?.(first)
    await delay
    preview?.(first)
    return { value }
  })
  const warm = cache.home('one', 'x', { board })
  expect(cache.home('one', 'x', { board })).toBe(warm)
  expect(cache.snapshot('one', 'x')?.partial).toBe(true)
  expect(cache.snapshot('two', 'x')).toBeUndefined()
  now += 1000
  expect(cache.snapshot('one', 'x')).toBeUndefined()
  release()
  expect(await warm).toMatchObject({ reset: true })
  expect(listen).toHaveBeenCalledOnce()
  off()
  await cache.home('one', 'x', { board })
  expect(cache.snapshot('one', 'x')).toBe(value)
  cache.invalidate('one', 'y', '1')
  expect(cache.snapshot('one', 'x')).toBe(value)
  cache.invalidate('one', 'x', '1')
  expect(cache.snapshot('one', 'x')).toBeUndefined()
  const next = cache.home('one', 'x', { board })
  cache.clear()
  expect(await next).toMatchObject({ reset: true })
  expect(cache.snapshot('one', 'x')).toBeUndefined()
})
it('only shows a stale snapshot during refresh after same-space membership verification', async () => {
  let now = 0
  const cache = createMeegleReads(() => now)
  const value = { scope: 'old', spaces: [], items: [], more: true }
  await cache.home('a', 'b', { board: async () => ({ value }) })
  now = 61000
  expect(cache.snapshot('a', 'b')).toBeUndefined()
  const listen = vi.fn()
  cache.subscribe('a', 'b', listen)
  const loading = cache.home('a', 'b', {
    board: async () => ({ value: { ...value, scope: 'new' } })
  })
  cache.revalidated('a', 'other')
  expect(listen).not.toHaveBeenCalled()
  cache.revalidated('a', 'b')
  expect(listen).toHaveBeenCalledWith(
    expect.objectContaining({ scope: 'old', more: false, warning: expect.any(String) })
  )
  await loading
  expect(cache.snapshot('a', 'b')?.scope).toBe('new')
})
it('notifies an open preview of revoked access even after navigating into a card', async () => {
  const cache = createMeegleReads()
  const fail = vi.fn()
  const off = cache.subscribe('a', 'space', vi.fn(), fail)
  await cache.home('a', 'space', {
    board: async (_key, _search, preview) => {
      preview?.({ scope: 'one', items: [], spaces: [], more: false, partial: true })
      return { error: 'denied', reset: true }
    }
  })
  expect(fail).toHaveBeenCalledWith('denied', true)
  expect(cache.snapshot('a', 'space')).toBeUndefined()
  off()
})
