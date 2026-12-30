import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getAppEnvironment } from '../../shared/app-environment'
import { getSecretStore } from '../../shared/secret-store'
import { writeSecureFile } from '../../shared/secure-file'
import type { GroupLink } from '../../shared/feishu-assistant'
import { z } from 'zod'

export const chatId = /^oc_[a-zA-Z0-9]{16,64}$/
export const applicationId = /^cli_[a-zA-Z0-9]{8,48}$/
export type Target = { account: string; space: string }
export type Binding = Target & GroupLink & { since: number }
export type AssistantConfig = {
  appId: string
  enabled: boolean
  sealed?: string
  identities?: Record<string, string>
  links: Binding[]
}
const file = () => join(getAppEnvironment().getPath('userData'), 'feishu-assistant.json')
export function loadConfig(): AssistantConfig {
  if (!existsSync(file())) {
    return { appId: '', enabled: false, links: [] }
  }
  return z
    .object({
      appId: z.string().regex(applicationId),
      enabled: z.boolean(),
      identities: z.record(z.string(), z.string()).optional(),
      sealed: z.string().optional(),
      links: z.array(
        z.object({
          account: z.string(),
          space: z.string(),
          id: z.string(),
          chat: z.string().regex(chatId),
          since: z.number()
        })
      )
    })
    .parse(JSON.parse(readFileSync(file(), 'utf8')))
}
export function saveConfig(value: AssistantConfig) {
  writeSecureFile(file(), JSON.stringify(value), { durable: true })
}
function keychain() {
  const store = getSecretStore()
  if (!store.isEncryptionAvailable() || store.describeProtectionGap()) {
    throw new Error('keychain unavailable')
  }
  return store
}
export function seal(appId: string, secret: string) {
  return keychain()
    .encryptString(JSON.stringify([appId, secret]))
    .toString('base64')
}
export function unseal(appId: string, cipher: string) {
  const [owner, secret] = JSON.parse(keychain().decryptString(Buffer.from(cipher, 'base64')))
  if (owner !== appId || typeof secret !== 'string' || !secret) {
    throw new Error('invalid credential')
  }
  return secret
}
