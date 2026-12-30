import { record } from '../meegle/mcp'
import { beforeEach, expect, it, vi } from 'vitest'
import { registerMeegleHandlers } from './meegle'

type Handler = (event: { sender: object }, ...args: unknown[]) => Promise<unknown>
const { channels, read, titles, send } = vi.hoisted(() => ({
  channels: new Map<string, Handler>(),
  titles: vi.fn().mockResolvedValue({}),
  send: vi.fn(),
  read: vi.fn()
}))
vi.mock('../meegle/bot-handoff', () => ({
  localBots: vi.fn().mockResolvedValue([]),
  sendHandoff: send
}))
vi.mock('../meegle/connection', () => ({
  assertEnabled: vi.fn(),
  assertConnected: vi.fn(),
  connection: async () => ({
    state: 'connected',
    account: 'a',
    current: { key: 'test', name: 'Demo' },
    spaces: [{ key: 'test', name: 'Demo' }]
  })
}))
vi.mock('../meegle/lark-documents', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  documentTitles: titles,
  larkAccount: vi.fn().mockResolvedValue('local')
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (key: string, handler: Handler) => channels.set(key, handler) }
}))
vi.mock('../meegle/mcp', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  readMcp: read
}))

let user = 'first'
const sender = {}
beforeEach(() => {
  registerMeegleHandlers()
  user = 'first'
  read.mockReset().mockImplementation(async (command: string) => {
    switch (command) {
      case 'user me':
        return { user_key: user }
      case 'project search':
        return [{ key: 'test', name: 'Demo' }]
      case 'workitem meta-types':
        return [{ type_key: 'story' }]
      case 'workitem meta-roles':
        return [{ role_name: '研发' }]
      case 'workhour list-schedule':
        return {
          user_workload_list: [{ user_info: { userKey: user }, tasks: [] }],
          pagination: { has_more: false }
        }
      case 'workitem query':
        return {
          list: [{ count: 1, group_infos: [{ group_id: 'g' }] }],
          data: {
            g: [
              {
                moql_field_list: [
                  { key: 'work_item_id', value_type: 'number', value: { number: 1 } },
                  {
                    key: 'description',
                    value_type: 'string_value',
                    value: { string_value: '[PRD](https://example.feishu.cn/docx/abcdef123456)' }
                  },
                  { key: 'name', value_type: 'text', value: { text: 'Demo' } }
                ]
              }
            ]
          }
        }
      default:
        throw new Error('Unexpected MCP operation')
    }
  })
})

it('auto-selects a single space and rejects off-list, cross-window and cross-account reads', async () => {
  await channels.get('meegle:connection')?.({ sender }, 'check')
  const response = await channels.get('meegle:board')?.({ sender }, 'test')
  expect(response).toMatchObject({ value: { current: { key: 'test' }, items: [{ id: '1' }] } })
  const scope = record(record(response).value).scope
  if (typeof scope !== 'string') {
    throw new Error('Missing scope')
  }
  const detail = channels.get('meegle:detail')
  await expect(detail?.({ sender }, scope, '2')).resolves.toMatchObject({ reset: true })
  await expect(detail?.({ sender: {} }, scope, '1')).resolves.toMatchObject({ reset: true })
  user = 'second'
  await expect(detail?.({ sender }, scope, '1')).resolves.toMatchObject({ reset: true })
  expect(read.mock.calls.map((call) => call[0])).not.toContain('workitem get')
})

it('reuses metadata for searches but reloads it on an explicit board refresh', async () => {
  const sender = {}
  await channels.get('meegle:connection')?.({ sender }, 'check')
  const board = channels.get('meegle:board')
  await board?.({ sender }, 'test')
  await board?.({ sender }, 'test', 'Demo')
  const count = () => read.mock.calls.filter(([name]) => name === 'workitem meta-roles').length
  expect(count()).toBe(1)
  await board?.({ sender }, 'test')
  expect(count()).toBe(2)
})

it('shares one work item read for concurrent detail and document requests', async () => {
  const sender = {}
  await channels.get('meegle:connection')?.({ sender }, 'check')
  const response = await channels.get('meegle:board')?.({ sender }, 'test')
  const scope = record(record(response).value).scope
  if (typeof scope !== 'string') {
    throw new Error('missing scope')
  }
  const original = read.getMockImplementation()
  read.mockImplementation(async (command: string, ...args: unknown[]) => {
    if (command === 'workitem get') {
      return {
        work_item_attribute: {
          work_item_id: '1',
          work_item_name: 'Demo',
          work_item_type: { key: 'story' },
          role_members: []
        },
        work_item_current_node: [],
        work_item_fields: [{ key: 'description', value: 'Text' }]
      }
    }
    return original?.(command, ...args)
  })
  const [item, docs] = await Promise.all(
    ['detail', 'documents'].map((name) => channels.get(`meegle:${name}`)?.({ sender }, scope, '1'))
  )
  expect(item).toMatchObject({ value: { summary: 'Text' } })
  expect(docs).toMatchObject({ value: { docs: [] } })
  expect(read.mock.calls.filter(([c]) => c === 'workitem get')).toHaveLength(1)
})

it('restricts metadata to the selected session and never sends from the background', async () => {
  const sender = {}
  await channels.get('meegle:connection')?.({ sender }, 'check')
  const board = record(record(await channels.get('meegle:board')?.({ sender }, 'test')).value)
  const scope = board.scope
  if (!Array.isArray(board.items)) {
    throw new Error('missing items')
  }
  const keys = record(board.items[0]).prdKeys
  expect(keys).toHaveLength(1)
  expect(JSON.stringify(board)).not.toContain('abcdef123456')
  const workspaces = channels.get('meegle:bot-workspaces')
  await expect(workspaces?.({ sender: {} }, scope, '1')).resolves.toMatchObject({ reset: true })
  await expect(workspaces?.({ sender }, scope, 'outside')).resolves.toMatchObject({ reset: true })
  const get = channels.get('meegle:titles')
  await expect(get?.({ sender }, scope, ['bogus'])).resolves.toMatchObject({ reset: true })
  expect(titles).not.toHaveBeenCalled()
  await get?.({ sender }, scope, keys)
  expect(titles).toHaveBeenCalledWith(['https://example.feishu.cn/docx/abcdef123456'])
  vi.stubEnv('ORCA_BACKGROUND_LAUNCH', '1')
  try {
    await expect(
      channels.get('meegle:handoff')?.({ sender }, scope, '1', 'bot-1', 'draft')
    ).resolves.toBe('blocked')
    expect(send).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllEnvs()
  }
})
vi.mock('./ui', () => ({ isTrustedUIRenderer: () => true }))
it('publishes verified cards before a slow schedule with the same scope', async () => {
  const sender = { send: vi.fn(), isDestroyed: () => false }
  const original = read.getMockImplementation()
  let release!: () => void
  const delay = new Promise<void>((resolve) => {
    release = resolve
  })
  read.mockImplementation(async (cmd, ...args) => {
    if (cmd === 'workhour list-schedule') {
      await delay
    }
    return original?.(cmd, ...args)
  })
  await channels.get('meegle:connection')?.({ sender }, 'check')
  const full = channels.get('meegle:board')?.(
    { sender },
    'test',
    '',
    '11111111-1111-1111-1111-111111111111'
  )
  try {
    await vi.waitFor(() => expect(sender.send).toHaveBeenCalledOnce())
  } finally {
    release()
  }
  const part = sender.send.mock.calls[0][1]
  expect(part).toMatchObject({ partial: true, items: [{ id: '1' }] })
  expect(await full).toMatchObject({ value: { scope: part.scope, week: { rows: [] } } })
})

it('reuses verified metadata for automatic board reads but never skips the final identity check', async () => {
  const sender = {}
  const token = '11111111-1111-1111-1111-111111111111'
  const home = () => channels.get('meegle:board')?.({ sender }, 'test', '', token, false)
  await channels.get('meegle:connection')?.({ sender }, 'check')
  await home()
  await home()
  expect(read.mock.calls.filter(([cmd]) => cmd === 'workitem meta-types')).toHaveLength(1)
  expect(read.mock.calls.filter(([cmd]) => cmd === 'workitem meta-roles')).toHaveLength(1)
  expect(read.mock.calls.filter(([cmd]) => cmd === 'workitem query')).toHaveLength(2)
  const original = read.getMockImplementation()
  read.mockImplementation(async (cmd, ...args) => {
    if (cmd === 'workitem query') {
      user = 'changed'
    }
    return original?.(cmd, ...args)
  })
  expect(await home()).toMatchObject({ reset: true })
})

it('expires type, role and status metadata together and refreshes them on demand', async () => {
  const sender = {}
  await channels.get('meegle:connection')?.({ sender }, 'check')
  const original = read.getMockImplementation()
  read.mockImplementation(async (cmd, ...args) => {
    if (cmd === 'workhour list-schedule') {
      return {
        user_workload_list: [
          {
            user_info: { userKey: user },
            tasks: [
              {
                work_item_info: { id: 1, name: 'demo', work_item_status: '1' },
                state: { state_name: 'demo', passed: false, reached: true },
                time: { start: '2026-01-01', end: '2026-01-02' }
              }
            ]
          }
        ],
        pagination: { has_more: false }
      }
    }
    if (cmd === 'workitem meta-fields') {
      return {
        list: [{ field_key: 'work_item_status', option: [{ option_id: 1, option_name: 'Demo' }] }]
      }
    }
    return original?.(cmd, ...args)
  })
  const home = async (force = false) => {
    const result = await channels.get('meegle:board')?.({ sender }, 'test', '', undefined, force)
    expect(result).toMatchObject({ value: { week: { rows: [{ stage: 'Demo' }] } } })
  }
  const count = () => read.mock.calls.filter(([cmd]) => cmd.startsWith('workitem meta-')).length
  const clock = vi.spyOn(performance, 'now').mockReturnValue(10)
  try {
    await home()
    clock.mockReturnValue(30 * 60000)
    await home()
    expect(count()).toBe(3)
    clock.mockReturnValue(30 * 60000 + 10)
    await home()
    expect(count()).toBe(6)
    await home(true)
    expect(count()).toBe(9)
  } finally {
    clock.mockRestore()
  }
})
