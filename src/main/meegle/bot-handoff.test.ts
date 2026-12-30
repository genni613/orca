import { expect, it, vi } from 'vitest'
import { localBots, sendHandoff } from './bot-handoff'
vi.mock('../../shared/app-environment', () => ({
  getAppEnvironment: () => ({ getAppPath: () => '/demo/clam' })
}))
const run = vi.hoisted(() => vi.fn())
vi.mock('../../shared/child-process/run-process', () => ({ runProcess: run }))
it.skipIf(process.platform !== 'darwin')(
  'only exposes active local targets and keeps handoff text off argv',
  async () => {
    const bot = { id: 'bot-1', name: 'Review' }
    const reply = (result: unknown) => ({ code: 0, stdout: JSON.stringify({ ok: true, result }) })
    run.mockResolvedValueOnce(
      reply({
        bots: [
          { ...bot, paused: false, chats: ['private'] },
          { ...bot, paused: true },
          { ...bot, paused: false, on: 'remote' }
        ]
      })
    )
    expect(await localBots()).toEqual([bot])
    expect(run).toHaveBeenCalledTimes(1)
    run.mockResolvedValueOnce(reply({ terminal: { handle: 'term_sender' } }))
    run.mockResolvedValueOnce(reply({ messageId: 'receipt' }))
    run.mockResolvedValueOnce(reply({ close: true }))
    expect(await sendHandoff(bot, '42', 'private draft', async () => {})).toBe('sent')
    expect(run.mock.calls[1][0].args).toEqual([
      'terminal',
      'create',
      '--worktree',
      'path:/demo/clam',
      '--title',
      '飞书项目移交 #42',
      '--environment',
      'local',
      '--json'
    ])
    expect(run.mock.calls[3][0].args).toEqual([
      'terminal',
      'close',
      '--terminal',
      'term_sender',
      '--environment',
      'local',
      '--json'
    ])
    const request = run.mock.calls[2][0]
    expect(request.args).toEqual([
      'orchestration',
      'send',
      '--from',
      'term_sender',
      '--to',
      'bot:bot-1',
      '--type',
      'handoff',
      '--chat',
      'new',
      '--subject',
      '飞书项目 #42',
      '--body-file',
      '-',
      '--json'
    ])
    expect(request.input).toBe('private draft')
    expect(request.env.ORCA_DEV_USER_DATA_PATH).toBeUndefined()
  }
)

it.skipIf(process.platform !== 'darwin')(
  'closes its own sender without sending if the session has changed',
  async () => {
    run.mockReset()
    run.mockResolvedValueOnce({
      code: 0,
      stdout: JSON.stringify({ ok: true, result: { terminal: { handle: 'term_own' } } })
    })
    run.mockResolvedValueOnce({ code: 0, stdout: JSON.stringify({ ok: true, result: {} }) })
    await expect(
      sendHandoff({ id: 'demo', name: 'demo' }, '1', 'draft', async () => {
        throw new Error('changed')
      })
    ).rejects.toThrow('changed')
    expect(run).toHaveBeenCalledTimes(2)
    expect(run.mock.calls[1][0].args).toEqual([
      'terminal',
      'close',
      '--terminal',
      'term_own',
      '--environment',
      'local',
      '--json'
    ])
  }
)
