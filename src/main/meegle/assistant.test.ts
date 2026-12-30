import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FeishuAssistant } from './assistant'
import type { Incoming } from './assistant-socket'
import type { AssistantPhase } from '../../shared/feishu-assistant'

const appId = 'cli_test00000000'
const target = { account: 'account', space: 'space' }
const bind = { type: 'bind', scope: 'session', id: '42', chat: 'oc_abcdefghijklmnop' } as const
let directory: string
const state = vi.hoisted(() => ({
  socket: vi.fn(),
  available: true
}))
vi.mock('../../shared/app-environment', () => ({
  getAppEnvironment: () => ({ getPath: () => directory })
}))
vi.mock('../../shared/secret-store', () => ({
  getSecretStore: () => ({
    isEncryptionAvailable: () => state.available,
    describeProtectionGap: () => null,
    encryptString: () => Buffer.from('opaque'),
    decryptString: () => JSON.stringify([appId, 'fixture'])
  })
}))
vi.mock('./assistant-socket', () => ({ socket: state.socket }))
const start = { type: 'start', appId, secret: 'fixture' } as const
const mine = 'ou_0123456789abcdef0123456789abcdef'
const tenant = 'sampleTenant'
const self = {
  key: '@_user_1',
  mentioned_type: 'user',
  id: { open_id: mine },
  tenant_key: tenant,
  name: 'Demo'
}
const all = { key: '@_all', name: '全体成员', id: {} }
const confirm = { type: 'identify', account: target.account, appId, openId: mine } as const
function incoming(
  text: string,
  id = 'message',
  mentions: Incoming['message']['mentions'] = [all]
): Incoming {
  return {
    app_id: appId,
    tenant_key: tenant,
    sender: { sender_type: 'user' },
    message: {
      chat_type: 'group',
      mentions,
      chat_id: bind.chat,
      message_id: id,
      message_type: 'text',
      content: JSON.stringify({
        text: [...mentions.map((m) => m.key), text].join(' ')
      }),
      create_time: String(Date.now())
    }
  }
}
const clients: {
  phase: (status: AssistantPhase) => void
  receive: (event: Incoming) => void
  close: ReturnType<typeof vi.fn>
}[] = []
let assistant: FeishuAssistant
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'orca-assistant-test-'))
  clients.length = 0
  state.available = true
  state.socket.mockReset().mockImplementation(async (_app, _key, phase, receive) => {
    const client = { phase, receive, close: vi.fn(), start: vi.fn() }
    clients.push(client)
    return client
  })
  assistant = new FeishuAssistant(vi.fn())
  assistant.select(target)
})
afterEach(() => {
  assistant.close()
  rmSync(directory, { recursive: true, force: true })
})
it('fails closed without secure storage and never exposes a credential or message in status or on disk', async () => {
  state.available = false
  expect(assistant.apply(start).error).toBeTruthy()
  expect(state.socket).not.toHaveBeenCalled()
  state.available = true
  expect(assistant.apply(start).phase).toBe('connecting')
  await Promise.resolve()
  clients[0].phase('online')
  assistant.apply(bind, target)
  clients[0].receive(incoming('需求变更 sensitive sample'))
  expect(assistant.state().activity).toHaveLength(1)
  const saved = readFileSync(join(directory, 'feishu-assistant.json'), 'utf8')
  expect(saved + JSON.stringify(assistant.state())).not.toMatch(/fixture|sensitive sample/)
  expect(assistant.apply({ type: 'forget' }).configured).toBe(false)
})
it('subscribes once, ignores stale clients after reconnect and stops delivery on disable', async () => {
  assistant.apply(start)
  await Promise.resolve()
  const first = clients[0]
  expect(assistant.state().phase).toBe('connecting')
  first.phase('online')
  expect(assistant.state().phase).toBe('online')
  assistant.apply(bind, target)
  first.phase('reconnecting')
  expect(assistant.state().phase).toBe('reconnecting')
  first.receive(incoming('接口调整'))
  expect(assistant.state().activity).toHaveLength(0)
  first.phase('online')
  first.receive(incoming('接口调整'))
  first.receive(incoming('接口调整'))
  expect(assistant.state().activity).toHaveLength(1)
  assistant.apply({ type: 'start', appId })
  await Promise.resolve()
  expect(first.close).toHaveBeenCalledOnce()
  first.phase('online')
  expect(assistant.state().phase).toBe('connecting')
  const second = clients[1]
  second.phase('online')
  first.receive(incoming('提测', 'late'))
  assistant.apply({ type: 'stop' })
  expect(second.close).toHaveBeenCalledOnce()
  second.phase('online')
  second.receive(incoming('提测', 'after-stop'))
  expect(assistant.state()).toMatchObject({ phase: 'off', enabled: false })
  expect(assistant.state().activity).toHaveLength(1)
})
it('rejects private, bot, old, off-list and wrong-app events before reading content and isolates users and spaces', () => {
  assistant.apply(start)
  const c = clients[0]
  c.phase('online')
  const other = incoming('提测')
  const getter = vi.fn(() => '{"text":"提测"}')
  Object.defineProperty(other.message, 'content', { get: getter })
  c.receive(other)
  expect(assistant.apply({ ...bind, chat: 'wrong' }, target).error).toBeTruthy()
  assistant.apply(bind, target)
  assistant.apply(bind, target)
  expect(assistant.state().links).toHaveLength(1)
  other.message.chat_id = 'oc_others'
  c.receive(other)
  expect(getter).not.toHaveBeenCalled()
  for (const fields of [
    { chat_type: 'p2p' },
    { create_time: '1' },
    { message_type: 'system' },
    { content: 'malformed' }
  ]) {
    const m = incoming('提测')
    Object.assign(m.message, fields)
    c.receive(m)
  }
  c.receive({ ...incoming('提测'), app_id: 'other' })
  c.receive({ ...incoming('提测'), sender: { sender_type: 'app' } })
  c.receive(incoming('午饭一起吗', 'chat', []))
  expect(assistant.state().activity).toHaveLength(0)
  c.receive(incoming('Bug', 'bug'))
  expect(assistant.state().activity).toHaveLength(1)
  for (const change of [{ account: 'other' }, { space: 'other' }]) {
    assistant.select({ ...target, ...change })
    c.receive(incoming('提测'))
    expect(assistant.state()).toMatchObject({ activity: [], links: [] })
  }
  assistant.select(target)
  assistant.apply({ ...bind, type: 'unbind' }, target)
  c.receive(incoming('需求调整'))
  expect(assistant.state()).toMatchObject({ activity: [], links: [] })
})
it('exposes a real failure and never treats start() resolution as online', async () => {
  assistant.apply(start)
  await Promise.resolve()
  expect(assistant.state().phase).toBe('connecting')
  clients[0].phase('failed')
  expect(assistant.state().phase).toBe('failed')
  expect(clients[0].close).toHaveBeenCalledOnce()
})

function ready() {
  assistant.apply(start)
  assistant.apply(bind, target)
  clients[0].phase('online')
  return clients[0].receive
}
it('rejects keywords, literal names, fake placeholders, bots and other tenants', () => {
  const receive = ready()
  assistant.apply(confirm)
  for (const text of [
    '需求变更',
    '接口新增字段',
    '调整提测排期',
    'Bug',
    '请帮忙确认一下',
    '@所有人 @全体成员 @_all @_user_1',
    '<at user_id="all">所有人</at>'
  ]) {
    receive(incoming(text, text, []))
  }
  for (const [i, mention] of [
    { ...self, mentioned_type: 'bot' },
    { ...self, id: { open_id: 'ou_not_me' } },
    { ...self, tenant_key: 'other' },
    { ...self, tenant_key: undefined },
    { ...self, key: '@_user_2', id: {} }
  ].entries()) {
    receive(incoming('test', String(i), [mention]))
  }
  const spoof = incoming('test', 'bogus', [self])
  spoof.message.content = JSON.stringify({ text: '@_user_10' })
  receive(spoof)
  expect(assistant.state().activity).toEqual([])
})
it('works for everyone before identity is set and emits once for simultaneous mentions', () => {
  const receive = ready()
  receive(incoming('hello', 'before', [self]))
  receive(incoming('hello', 'all'))
  expect(assistant.state().activity.map((a) => a.reason)).toEqual(['@所有人'])
  expect(assistant.apply(confirm).identified).toBe(true)
  receive(incoming('hello', 'me', [self]))
  receive(incoming('hello', 'both', [self, all]))
  receive(incoming('hello', 'both', [self, all]))
  expect(assistant.state().activity.map((a) => a.reason)).toEqual(['@我和所有人', '@我', '@所有人'])
  expect(readFileSync(join(directory, 'feishu-assistant.json'), 'utf8')).not.toContain(mine)
  expect(assistant.apply({ ...confirm, account: 'another' }).error).toBeTruthy()
  expect(assistant.apply({ ...confirm, appId: 'cli_otherapp' }).error).toBeTruthy()
  assistant.select({ ...target, account: 'another' })
  expect(assistant.state().identified).toBe(false)
  assistant.select(target)
  expect(assistant.state().identified).toBe(true)
  expect(assistant.apply({ ...confirm, openId: '' }).identified).toBe(false)
})
it('accepts structural post at elements and rejects text pretending to be an at element', () => {
  const receive = ready()
  assistant.apply(confirm)
  for (const [key, user_id] of ['@_user_1', mine, 'all', 'all_members', '@_all'].entries()) {
    const msg = incoming('', String(key), key < 2 ? [self] : [])
    msg.message.message_type = 'post'
    const body = { content: [[{ tag: 'at', user_id }]] }
    msg.message.content = JSON.stringify(key === 1 ? { zh_cn: body } : body)
    receive(msg)
  }
  const fake = incoming('', 'fake', [])
  fake.message.message_type = 'post'
  fake.message.content = JSON.stringify({
    content: [
      [
        { tag: 'text', text: '@_all' },
        { tag: 'md', text: '<at user_id="all"/>' }
      ]
    ]
  })
  receive(fake)
  expect(assistant.state().activity.map((a) => a.reason)).toEqual([
    '@所有人',
    '@所有人',
    '@我',
    '@我'
  ])
})

it('restores only the confirmed identity for this app and discards it when credentials are cleared', () => {
  ready()
  expect(assistant.apply({ ...confirm, openId: 'meegle-user-key' }).error).toBeTruthy()
  expect(assistant.state().identified).toBe(false)
  assistant.apply(confirm)
  assistant.close()
  assistant = new FeishuAssistant(vi.fn())
  assistant.select(target)
  expect(assistant.state().identified).toBe(true)
  expect(assistant.apply({ type: 'forget' }).identified).toBe(false)
})
