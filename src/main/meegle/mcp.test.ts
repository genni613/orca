import { beforeEach, afterEach, vi, it, expect } from 'vitest'
import { authorize, disconnect, session } from './oauth'
import { readMcp } from './mcp'
vi.mock('node:timers/promises', () => ({
  setTimeout: (ms: number, _: unknown, { signal }: { signal: AbortSignal }) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, ms)
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer)
          reject(signal.reason)
        },
        { once: true }
      )
    })
}))
const local = vi.hoisted(() => ({ file: '', safe: true }))
vi.mock('../../shared/app-environment', () => ({
  getAppEnvironment: () => ({ getPath: () => '/test' })
}))
vi.mock('../../shared/secret-store', () => ({
  getSecretStore: () => ({
    isEncryptionAvailable: () => local.safe,
    describeProtectionGap: () => null,
    encryptString: () => Buffer.from('sealed')
  })
}))
vi.mock('../../shared/secure-file', () => ({
  writeSecureFile: (_path: string, value: string) => {
    local.file = value
    return true
  }
}))
vi.mock('node:fs', () => ({
  existsSync: () => !!local.file,
  unlinkSync: () => {
    local.file = ''
  },
  readFileSync: () => local.file
}))
const fetcher = vi.fn()
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })
beforeEach(() => {
  vi.useFakeTimers()
  local.safe = true
  disconnect()
  fetcher.mockReset()
  vi.stubGlobal('fetch', fetcher)
})
afterEach(() => {
  disconnect()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
function begin() {
  fetcher.mockResolvedValueOnce(json({ client_id: 'client' })).mockResolvedValueOnce(
    json({
      data: { user_code: 'AAAA-BBBB', device_code: 'private', interval: 5, expires_in: 300 }
    })
  )
  const open = vi.fn().mockResolvedValue(undefined)
  const controller = new AbortController()
  const pending = authorize(controller.signal, open)
  return { pending, controller, open }
}
async function login(seconds = 3600) {
  const { open, pending } = begin()
  fetcher
    .mockResolvedValueOnce(json({ error: 'authorization_pending' }, 400))
    .mockResolvedValueOnce(
      json({ access_token: 'secret', refresh_token: 'renew', expires_in: seconds })
    )
  await vi.advanceTimersByTimeAsync(10001)
  expect(await pending).toBe(true)
  expect(open).toHaveBeenCalledWith(
    'https://project.feishu.cn/b/auth/mcp?mode=device&usercode=AAAA-BBBB'
  )
  expect(local.file).toBe(Buffer.from('sealed').toString('base64'))
  fetcher.mockReset()
}
it('refuses weak encryption and never opens a browser during a background read', async () => {
  local.safe = false
  await expect(authorize(new AbortController().signal, vi.fn())).rejects.toMatchObject({
    reason: 'missing'
  })
  await expect(readMcp('user me')).rejects.toMatchObject({ reason: 'login' })
  expect(fetcher).not.toHaveBeenCalled()
})
it('cancels device polling without saving a token', async () => {
  const { pending, controller } = begin()
  await vi.advanceTimersByTimeAsync(100)
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(local.file).toBe('')
})
it('uses only the current user, coalesces lookups and drops old calls on disconnect', async () => {
  await login()
  fetcher.mockImplementation(async (_url, options) => {
    const req = JSON.parse(options.body)
    expect(req.params).toEqual({
      name: 'search_user_info',
      arguments: { user_keys: ['current_login_user()'] }
    })
    expect(options.redirect).toBe('error')
    return json({
      id: req.id,
      result: {
        content: [
          { type: 'text', text: 'log_id:trace' },
          { type: 'text', text: '{"user_key":9876543210123456789}' }
        ]
      }
    })
  })
  const values = await Promise.all([readMcp('user me'), readMcp('user me')])
  expect(values[0]).toEqual({ user_key: '9876543210123456789' })
  expect(fetcher).toHaveBeenCalledOnce()
  await readMcp('user me', { fresh: true })
  expect(fetcher).toHaveBeenCalledTimes(2)
  let release!: () => void
  fetcher.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve(json({ id: 3, result: {} }))
      })
  )
  const previous = readMcp('project search')
  await vi.advanceTimersByTimeAsync(1)
  disconnect()
  release()
  await expect(previous).rejects.toMatchObject({ reason: 'login' })
  expect(local.file).toBe('')
})
it('refreshes once across parallel calls and refuses a late renewal after disconnect', async () => {
  await login(61)
  await vi.advanceTimersByTimeAsync(1100)
  fetcher.mockResolvedValueOnce(json({ access_token: 'renewed', expires_in: 61 }))
  await Promise.all([session(), session()])
  expect(fetcher).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(1100)
  fetcher.mockImplementationOnce(async () => {
    disconnect()
    return json({ access_token: 'late', expires_in: 300 })
  })
  await expect(session()).rejects.toMatchObject({ reason: 'login' })
  expect(local.file).toBe('')
})
it('distinguishes access denial from expired credentials and never echoes server text', async () => {
  await login()
  fetcher.mockResolvedValueOnce(json({ error: 'sensitive' }, 403))
  await expect(readMcp('project search')).rejects.toMatchObject({ reason: 'access' })
  expect(local.file).not.toBe('')
  fetcher.mockResolvedValueOnce(json({}, 401))
  await expect(readMcp('project search')).rejects.toMatchObject({ reason: 'login' })
  expect(local.file).toBe('')
})
