import { getAppEnvironment } from '../../shared/app-environment'
import { runProcess } from '../../shared/child-process/run-process'
import type { LocalBot } from '../../shared/meegle'

export async function orcaCli(args: string[], input?: string) {
  if (process.platform !== 'darwin') {
    throw new Error('Local Mac only')
  }
  const { HOME, USER, TMPDIR, LANG } = process.env
  const result = await runProcess({
    program: '/Applications/Orca.app/Contents/Resources/bin/orca',
    args: [...args, '--json'],
    env: { HOME, USER, TMPDIR, LANG, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
    input,
    timeoutMs: 15000,
    maxOutputBytes: 1048576,
    killOnOutputLimit: true
  })
  if (result.code !== 0 || result.timedOut || result.outputTruncated) {
    throw new Error('Orca CLI unavailable')
  }
  const data = JSON.parse(result.stdout)
  if (!data.ok) {
    throw new Error('Orca rejected the request')
  }
  return data.result
}
export async function localBots(): Promise<LocalBot[]> {
  const result = await orcaCli(['bot', 'list', '--environment', 'local'])
  const bots: LocalBot[] = []
  for (const b of result.bots) {
    if (
      typeof b.id === 'string' &&
      /^[a-zA-Z0-9_-]+$/.test(b.id) &&
      typeof b.name === 'string' &&
      b.paused === false &&
      !b.on &&
      !b.onClient &&
      !b.server &&
      !b.client
    ) {
      bots.push({ id: b.id, name: b.name })
    }
  }
  return bots
}

export async function sendHandoff(
  bot: LocalBot,
  id: string,
  body: string,
  beforeSend: () => Promise<void>
) {
  // The desktop has no caller mailbox. Only the sender created for this request may be closed.
  const { terminal } = await orcaCli([
    'terminal',
    'create',
    '--worktree',
    `path:${getAppEnvironment().getAppPath()}`,
    '--title',
    `飞书项目移交 #${id}`,
    '--environment',
    'local'
  ])
  const handle = terminal?.handle
  if (typeof handle !== 'string' || !handle.startsWith('term_')) {
    throw new Error('No sender for handoff')
  }
  try {
    await beforeSend()
    try {
      const result = await orcaCli(
        [
          'orchestration',
          'send',
          '--from',
          handle,
          '--to',
          `bot:${bot.id}`,
          '--type',
          'handoff',
          '--chat',
          'new',
          '--subject',
          `飞书项目 #${id}`,
          '--body-file',
          '-'
        ],
        body
      )
      return result?.messageId ? 'sent' : 'unknown'
    } catch {
      return 'unknown'
    }
  } finally {
    await orcaCli(['terminal', 'close', '--terminal', handle, '--environment', 'local']).catch(
      () => {
        console.warn('[meegle] Could not close the temporary handoff terminal.')
      }
    )
  }
}
