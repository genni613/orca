type Command =
  | 'user me'
  | 'project search'
  | 'workitem meta-types'
  | 'workitem meta-fields'
  | 'workitem meta-roles'
  | 'workitem query'
  | 'workitem get'
  | 'workflow get-node'
  | 'workhour list-schedule'
export type ReadProject = (command: Command, params?: Record<string, unknown>) => Promise<unknown>

export class Notice extends Error {
  constructor(
    message: string,
    readonly reason: 'missing' | 'login' | 'access' | 'changed' | 'query' | 'other' = 'other'
  ) {
    super(message)
  }
}

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw malformed()
  }
  return Object.fromEntries(Object.entries(value))
}
export function malformed() {
  return new Notice('无法识别飞书项目返回，请核对字段配置。')
}

export function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw, (_key: string, value: unknown, context?: { source?: string }) =>
      typeof value === 'number' && !Number.isSafeInteger(value) && context?.source?.match(/^\d+$/)
        ? context.source
        : value
    )
  } catch {
    throw malformed()
  }
}
export const origin = 'https://project.feishu.cn'
export const expired = () => new Notice('飞书项目登录已失效，请重新授权。', 'login')
export const denied = () => new Notice('访问被拒，请检查当前空间或需求的权限。', 'access')
export async function post(
  path: string,
  data: URLSearchParams | Record<string, unknown>,
  token?: string,
  signal?: AbortSignal
) {
  const timeout = AbortSignal.timeout(12000)
  const form = data instanceof URLSearchParams
  const response = await fetch(origin + path, {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: {
      'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: form ? data : JSON.stringify(data)
  })
  if (response.status === 401) {
    throw expired()
  }
  if (response.status === 403) {
    throw denied()
  }
  if (!response.ok && !(form && response.status === 400)) {
    throw new Notice('飞书项目服务不可用，请稍后重试。')
  }
  const reader = response.body?.getReader()
  if (!reader) {
    throw malformed()
  }
  const decoder = new TextDecoder()
  let size = 0,
    raw = ''
  while (true) {
    const part = await reader.read()
    if (part.done) {
      break
    }
    size += part.value.length
    if (size > 4194304) {
      await reader.cancel()
      throw new Notice('结果过大，请缩小查询范围。')
    }
    raw += decoder.decode(part.value, { stream: true })
  }
  return record(parseJson(raw + decoder.decode()))
}
