import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { z } from 'zod'
import { getSecretStore } from '../../shared/secret-store'
import { getAppEnvironment } from '../../shared/app-environment'
import { writeSecureFile } from '../../shared/secure-file'
import { expired, Notice, origin, post, record } from './protocol'

const credential = z.object({
  client: z.string().min(1),
  access: z.string().min(1),
  refresh: z.string().optional(),
  expires: z.number().positive()
})
type Credential = z.infer<typeof credential>
const file = () => join(getAppEnvironment().getPath('userData'), 'meegle-mcp.enc')
async function store() {
  const secrets = getSecretStore()
  const keychain = secrets.asyncKeychain ?? secrets
  if (
    !(await keychain.isEncryptionAvailable()) ||
    (!secrets.asyncKeychain && secrets.describeProtectionGap())
  ) {
    throw new Notice('系统安全存储不可用。', 'missing')
  }
  return keychain
}
let current: Credential | undefined
let renewing: Promise<Credential> | undefined
let generation = 0
async function restore() {
  const version = generation
  if (!existsSync(file())) {
    throw expired()
  }
  const secrets = await store()
  const cipher = Buffer.from(readFileSync(file(), 'utf8'), 'base64')
  const plain = await Promise.resolve()
    .then(() => secrets.decryptString(cipher))
    .catch(() => {
      throw new Notice('系统安全存储不可用。', 'missing')
    })
  if (version !== generation) {
    throw expired()
  }
  try {
    current = credential.parse(JSON.parse(plain))
  } catch {
    throw expired()
  }
  return current
}
async function install(next: Credential, signal?: AbortSignal) {
  const version = generation
  const secrets = await store()
  const cipher = await secrets.encryptString(JSON.stringify(next))
  signal?.throwIfAborted()
  if (generation !== version) {
    throw expired()
  }
  writeSecureFile(file(), cipher.toString('base64'), { durable: true })
  generation++
  current = next
}
export function disconnect() {
  generation++
  current = undefined
  renewing = undefined
  if (existsSync(file())) {
    unlinkSync(file())
  }
}
export function isCurrent(session: Credential) {
  return current === session
}
const endpoint = '/mcp_server/oauth/token'
async function exchange(path: string, params: Record<string, string>, signal?: AbortSignal) {
  const response = await post(path, new URLSearchParams(params), undefined, signal)
  return response.data ? record(response.data) : response
}
function unpack(client: string, response: Record<string, unknown>, previous?: string) {
  const seconds = Number(response.expires_in)
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw expired()
  }
  return credential.parse({
    client,
    access: response.access_token,
    refresh: response.refresh_token || previous,
    expires: Date.now() + seconds * 1000
  })
}
async function renew(old: Credential) {
  if (!old.refresh) {
    throw expired()
  }
  const data = await exchange(endpoint, {
    client_id: old.client,
    grant_type: 'refresh_token',
    refresh_token: old.refresh
  })
  if (!isCurrent(old)) {
    throw expired()
  }
  if (data.error) {
    throw expired()
  }
  const next = unpack(old.client, data, old.refresh)
  await install(next)
  return next
}
async function ready() {
  const value = current ?? (await restore())
  if (value.expires > Date.now() + 60000) {
    return value
  }
  return renew(value)
}
export async function session() {
  if (!renewing) {
    const pending = ready().finally(() => {
      if (renewing === pending) {
        renewing = undefined
      }
    })
    renewing = pending
  }
  return renewing
}
export function rejectSession(value: Credential) {
  if (isCurrent(value)) {
    disconnect()
  }
}
export async function authorize(signal: AbortSignal, open: (url: string) => Promise<void>) {
  await store()
  const grant = 'urn:ietf:params:oauth:grant-type:device_code'
  const registration = await post(
    '/mcp_server/oauth/register',
    {
      client_name: 'Orca Native Meegle',
      grant_types: [grant, 'refresh_token'],
      token_endpoint_auth_method: 'none'
    },
    undefined,
    signal
  )
  const client = z
    .string()
    .min(1)
    .parse(record(registration.data ?? registration).client_id)
  const device = await exchange(
    '/goapi/v5/mcp_server/oauth/device_code',
    { client_id: client },
    signal
  )
  const code = z
    .string()
    .regex(/^[a-zA-Z0-9-]{4,32}$/)
    .parse(device.user_code)
  const secret = z.string().min(1).parse(device.device_code)
  const url = new URL('/b/auth/mcp', origin)
  url.searchParams.set('mode', 'device')
  url.searchParams.set('usercode', code)
  signal.throwIfAborted()
  await open(url.href)
  const end = Date.now() + Math.min(600, Number(device.expires_in) || 600) * 1000
  let interval = Math.max(5, Number(device.interval) || 5)
  while (Date.now() + interval * 1000 < end) {
    await wait(interval * 1000, undefined, { signal })
    const data = await exchange(
      endpoint,
      { grant_type: grant, device_code: secret, client_id: client },
      signal
    )
    if (data.error === 'authorization_pending') {
      continue
    }
    if (data.error === 'slow_down') {
      interval += 5
      continue
    }
    if (data.error === 'access_denied' || data.error === 'expired_token') {
      return false
    }
    signal.throwIfAborted()
    await install(unpack(client, data), signal)
    return true
  }
  return false
}
