import { takeStart } from './board-start'
import { beforeEach, it, expect, vi } from 'vitest'
import { connection, assertConnected, canWarm } from './connection'
import { Notice } from './mcp'
const mocks = vi.hoisted(() => ({ read: vi.fn(), run: vi.fn(), file: '' }))
vi.mock('../../shared/app-environment', () => ({
  getAppEnvironment: () => ({ getPath: () => '/test' })
}))
vi.mock('node:fs', () => ({
  existsSync: () => !!mocks.file,
  readFileSync: () => mocks.file,
  writeFileSync: (_: string, value: string) => {
    mocks.file = value
  }
}))
vi.mock('./oauth', () => ({ authorize: mocks.run, disconnect: vi.fn() }))
vi.mock('./mcp', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  readMcp: mocks.read
}))
let user = 'first'
let keys = ['a', 'b']
let authenticated = true
beforeEach(() => {
  mocks.file = ''
  mocks.run.mockReset()
  user = 'first'
  keys = ['a', 'b']
  authenticated = true
  mocks.read.mockReset().mockImplementation(async (command: string) => {
    if (!authenticated) {
      throw new Notice('expired', 'login')
    }
    if (command === 'user me') {
      return [{ user_key: user, name_cn: 'Test' }]
    }
    if (command === 'workitem meta-types') {
      return [{ type_key: 'story' }]
    }
    if (command === 'project search') {
      return keys.map((key) => ({ key, name: key }))
    }
    throw new Error('unexpected operation')
  })
})
it('remembers only accessible selections for this account', async () => {
  await connection('check')
  await connection('select', 'b')
  expect(await connection('check')).toMatchObject({ current: { key: 'b' } })
  expect(mocks.file).not.toContain('first')
  user = 'second'
  expect(await connection('check')).toMatchObject({ current: undefined })
  await connection('select', 'b')
  keys = ['a', 'c']
  expect(await connection('check')).toMatchObject({ current: undefined })
  keys = ['a']
  expect(await connection('check')).toMatchObject({ current: { key: 'a' } })
})
it('disconnects locally and blocks further reads until reconnected', async () => {
  await connection('disconnect')
  expect(await connection('check')).toEqual({ state: 'disconnected' })
  expect(mocks.read).not.toHaveBeenCalled()
  expect(() => assertConnected('first')).toThrow()
  mocks.run.mockResolvedValue(true)
  expect(await connection('reconnect', undefined, vi.fn())).toMatchObject({ state: 'connected' })
  expect(mocks.run).toHaveBeenCalledOnce()
})
it('only starts browser login on demand and verifies the result', async () => {
  authenticated = false
  expect(await connection('check')).toEqual({ state: 'login' })
  expect(mocks.run).not.toHaveBeenCalled()
  mocks.run.mockImplementation(async () => {
    authenticated = true
    return true
  })
  expect(await connection('login', undefined, vi.fn())).toMatchObject({ state: 'connected' })
  expect(mocks.run).toHaveBeenCalledOnce()
})
it('cancels login without persisting credentials', async () => {
  authenticated = false
  mocks.run.mockImplementation(
    (signal: AbortSignal) =>
      new Promise((resolve) => signal.addEventListener('abort', () => resolve({ code: 1 })))
  )
  const pending = connection('login', undefined, vi.fn())
  await vi.waitFor(() => expect(mocks.run).toHaveBeenCalled())
  await connection('cancel')
  expect(await pending).toEqual({ state: 'cancelled' })
  expect(mocks.file).toBe('')
})
it.each(['missing', 'login', 'access'] as const)(
  'reports %s without leaking MCP output',
  async (reason) => {
    mocks.read.mockRejectedValueOnce(new Notice('redacted', reason))
    expect(await connection('check')).toEqual({ state: reason })
  }
)

it('allows renewal when the local session exists but the server rejects it', async () => {
  mocks.read.mockRejectedValueOnce(new Notice('expired', 'login'))
  expect(await connection('check')).toEqual({ state: 'login' })
  mocks.run.mockResolvedValue(true)
  expect(await connection('login', undefined, vi.fn())).toMatchObject({ state: 'connected' })
  expect(mocks.run).toHaveBeenCalledOnce()
})
it('restores only an enabled saved account and space without writing or authenticating', async () => {
  expect(canWarm()).toBe(false)
  await connection('restore')
  expect(mocks.read).not.toHaveBeenCalled()
  await connection('check')
  await connection('select', 'b')
  const old = mocks.file
  expect(canWarm()).toBe(true)
  expect(await connection('restore')).toMatchObject({ current: { key: 'b' } })
  user = 'second'
  expect(await connection('restore')).toEqual({ state: 'changed' })
  expect(mocks.file).toBe(old)
  await connection('disconnect')
  expect(canWarm()).toBe(false)
  expect(mocks.run).not.toHaveBeenCalled()
})
it('keeps the immediate board preflight in main for one use and one space only', async () => {
  keys = ['a']
  await connection('check')
  const result = await connection('restore')
  if (result.state !== 'connected') {
    throw new Error('not connected')
  }
  expect(JSON.stringify(result)).not.toContain('first')
  const start = takeStart(result, 'a')
  expect(start?.owner.user).toBe('first')
  expect(await start?.type).toMatchObject({ story: 'story' })
  expect(takeStart(result, 'a')).toBeUndefined()
  const other = await connection('restore')
  if (other.state !== 'connected') {
    throw new Error('not connected')
  }
  expect(takeStart(other, 'b')).toBeUndefined()
  expect(takeStart(other, 'a')).toBeUndefined()
  const late = await connection('restore')
  if (late.state !== 'connected') {
    throw new Error('not connected')
  }
  const clock = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 1001)
  try {
    expect(takeStart(late, 'a')).toBeUndefined()
  } finally {
    clock.mockRestore()
  }
})
