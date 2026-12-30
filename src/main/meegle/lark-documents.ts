import { createHash } from 'node:crypto'
import { runProcess } from '../../shared/child-process/run-process'
async function run(
  program: string,
  args: string[],
  options: { timeout: number; maxBuffer?: number }
) {
  const result = await runProcess({
    program,
    args,
    timeoutMs: options.timeout,
    maxOutputBytes: options.maxBuffer,
    killOnOutputLimit: true
  })
  if (result.code !== 0 || result.outputTruncated || result.timedOut) {
    throw result
  }
  return result
}
export function documentUrl(raw: string) {
  try {
    const u = new URL(raw)
    if (
      !/^https:\/\/[a-z0-9-]+\.(?:feishu\.cn|larksuite\.com)\/(?:docx|wiki)\/[a-zA-Z0-9]{10,64}(?:[?#].*)?$/.test(
        raw
      )
    ) {
      return
    }
    return u.origin + u.pathname
  } catch {
    return undefined
  }
}
export const digest = (s: string) => createHash('sha256').update(s).digest('hex')
export async function larkAccount() {
  const { stdout } = await run('lark-cli', ['auth', 'status', '--json'], { timeout: 4000 })
  const x = JSON.parse(stdout)
  const user = x.identities?.user
  if (!user?.available || !user.openId) {
    throw new Error('飞书文档不可用')
  }
  return digest(JSON.stringify([x.appId, user.openId]))
}
export class Denied extends Error {}
export const noDocumentAccess = async (_url: string): Promise<string> => {
  throw new Denied()
}
export async function fetchDoc(url: string) {
  if (documentUrl(url) !== url) {
    throw new Error('飞书文档不可用')
  }
  const { stdout } = await run(
    'lark-cli',
    [
      'docs',
      '+fetch',
      '--api-version',
      'v2',
      '--as',
      'user',
      '--doc',
      url,
      '--doc-format',
      'markdown'
    ],
    { timeout: 12000, maxBuffer: 1024 * 1024 }
  ).catch((e) => {
    if (
      /permission|unauthenticated|forbidden|no access|未授权|没有权限|权限不足|999916|403/.test(
        String(e?.stdout) + String(e?.stderr)
      )
    ) {
      throw new Denied()
    }
    throw new Error('飞书文档不可用')
  })
  const x = JSON.parse(stdout)
  const text = x.data?.document?.content
  if (!x.ok || x.identity !== 'user' || typeof text !== 'string' || !text.trim()) {
    throw new Error('飞书文档不可用')
  }
  return text.trim()
}

// Resolve card labels in one metadata request. Bodies are read only on selection.
export async function documentTitles(urls: string[]): Promise<Record<string, string>> {
  const tokens = new Map<string, string>()
  for (const url of urls) {
    if (documentUrl(url) !== url) {
      continue
    }
    const [, kind, token] = new URL(url).pathname.split('/')
    tokens.set(token, kind)
  }
  if (!tokens.size) {
    return {}
  }
  const request_docs = Array.from(tokens, ([doc_token, doc_type]) => ({ doc_token, doc_type }))
  const { stdout } = await run(
    'lark-cli',
    ['drive', 'metas', 'batch_query', '--as', 'user', '--data', JSON.stringify({ request_docs })],
    { timeout: 7000, maxBuffer: 524288 }
  )
  const result = JSON.parse(stdout)
  const titles: Record<string, string> = {}
  if (result.ok && result.identity === 'user' && Array.isArray(result.data?.metas)) {
    for (const m of result.data.metas) {
      if (typeof m.title === 'string' && tokens.has(m.doc_token)) {
        titles[m.doc_token] = m.title.slice(0, 120)
      }
    }
  }
  return Object.fromEntries(
    urls
      .map((url) => [digest(url), titles[new URL(url).pathname.split('/')[2]]])
      .filter(([, title]) => !!title)
  )
}
