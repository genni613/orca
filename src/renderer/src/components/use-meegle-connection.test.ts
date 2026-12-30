// @vitest-environment happy-dom
import { it, expect, vi } from 'vitest'
import { runMeegle, warmMeegle, useMeegleState } from './use-meegle-connection'
import { meegleReads } from './meegle-reads'
it('warms once after restore, joins on open and switches on authorization', async () => {
  const canWarm = vi.fn().mockResolvedValue(false)
  const board = vi
    .fn()
    .mockResolvedValue({ value: { scope: 'one', items: [], spaces: [], more: false } })
  const connection = vi.fn(async (action: string, key?: string) =>
    action === 'disconnect'
      ? { state: 'disconnected' }
      : { state: 'connected', account: 'a', current: { key: key ?? 'first' } }
  )
  const api = { canWarm, board, connection }
  vi.stubGlobal('window', { api: { meegle: api } })
  try {
    await warmMeegle()
    expect(connection).not.toHaveBeenCalled()
    canWarm.mockResolvedValue(true)
    await Promise.all([warmMeegle(), warmMeegle()])
    await meegleReads.home('a', 'first', api)
    expect(connection).toHaveBeenCalledOnce()
    expect(board).toHaveBeenCalledOnce()
    await runMeegle('select', 'second')
    expect(meegleReads.snapshot('a', 'first')).toBeUndefined()
    expect(board).toHaveBeenCalledTimes(2)
    await runMeegle('disconnect')
    expect(meegleReads.snapshot('a', 'second')).toBeUndefined()
    await runMeegle('login')
    expect(board).toHaveBeenCalledTimes(3)
  } finally {
    useMeegleState.setState({ info: undefined })
    meegleReads.clear()
    vi.unstubAllGlobals()
  }
})
