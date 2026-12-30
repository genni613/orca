import { documentUrl, digest, Denied, fetchDoc } from './lark-documents'
import { record, malformed } from './mcp'
import type { brief } from './requirements'
import type { Detail, Prd, Prds } from '../../shared/meegle'
const marker = /^(?:PRD|需求文档|产品需求文档|产品需求说明书)(?:链接|地址|正文|附件|文档)?$/i
const unrelated = /设计稿|提测清单|测试用例|技术方案|接口文档|原型图/
const urls = /https?:\/\/[^\s<>"'()[\]，。；）]+/gi
function plain(raw: unknown): string {
  if (!raw) {
    return ''
  }
  if (Array.isArray(raw)) {
    return raw.map(plain).join('\n')
  }
  if (typeof raw === 'object') {
    const r = record(raw)
    if (r.doc) {
      return plain(r.doc)
    }
    if (r['0']) {
      return plain(r['0'])
    }
    if (r.attributes && typeof r.attributes === 'object' && 'url' in r.attributes) {
      return plain(r.attributes.url)
    }
    return [
      'url',
      'link',
      'href',
      'text',
      'content',
      'ops',
      'insert',
      'value',
      'elements',
      'attributes'
    ]
      .map((k) => plain(r[k]))
      .filter(Boolean)
      .join('\n')
  }
  if (typeof raw !== 'string') {
    return ''
  }
  if (/^[{[]/.test(raw.trim())) {
    try {
      return plain(JSON.parse(raw))
    } catch {
      return raw.trim()
    }
  }
  return raw.trim()
}
export type Source = { source: string; field: string; value: unknown; attachment?: boolean }
// Meegle serializes a document card as [URL](URL)<!-- linkPreview -->.
// Only the destination is authoritative. Ignore image embeds and unrelated link labels.
function documentLinks(text: string, dedicated: boolean) {
  const found = new Set<string>()
  for (const line of text.split('\n')) {
    const markdown = /(!?)\[([^\]\n]*)\]\(<?(https?:\/\/[^\s<>)]*)>?(?:\s+"[^"]*")?\)/gi
    for (const m of line.matchAll(markdown)) {
      if (
        m[1] ||
        unrelated.test(m[2]) ||
        unrelated.test(line.slice(0, m.index).split(')').at(-1)!)
      ) {
        continue
      }
      const url = documentUrl(m[3])
      if (url) {
        found.add(url)
      }
    }
    const rest = line.replace(markdown, ' ').trim()
    if (unrelated.test(rest)) {
      continue
    }
    const raw = rest.replace(/^(?:PRD|产品需求文档|需求文档)\s*[:：]\s*/i, '')
    if (!dedicated && raw.replace(urls, '').replace(/[\s<>、，,；;。]/g, '') !== '') {
      continue
    }
    for (const link of raw.match(urls) ?? []) {
      const url = documentUrl(link)
      if (url) {
        found.add(url)
      }
    }
  }
  return [...found]
}
// Preview links already visible in the detail while the dedicated fields and bodies load.
export function descriptionCards(summary: string): Pick<Detail, 'cards' | 'summaryDoc'> {
  const text = summary.replace(/<!--\s*linkPreview\s*-->/gi, '').trim()
  const cards = documentLinks(text, false).map((url) => ({
    key: digest(url),
    title: '飞书文档',
    source: '基本信息 · 描述',
    url
  }))
  if (!cards.length) {
    return {}
  }
  const link = text.match(/^\[(https?:\/\/[^\]]+)\]\((https?:\/\/[^)]+)\)$/)
  const only = link && documentUrl(link[1]) === documentUrl(link[2]) ? link[2] : text
  return {
    cards,
    ...(!/[\s<>[\]()]/.test(only) && documentUrl(only) === cards[0].url
      ? { summaryDoc: cards[0].key }
      : {})
  }
}

export async function extract(_title: string, sources: Source[], fetch = fetchDoc): Promise<Prds> {
  const map = new Map<string, Prd>()
  const warnings = new Set<string>()
  const add = (d: Prd) => {
    const prior = map.get(d.key)
    if (!prior) {
      map.set(d.key, d)
    } else if (!prior.source.split('、').includes(d.source)) {
      prior.source += `、${d.source}`
    }
  }
  for (const s of sources) {
    if (!s.value) {
      continue
    }
    const named = marker.test(s.field)
    if (!named && s.field !== '描述') {
      continue
    }
    if (s.attachment || s.field.includes('附件')) {
      if (!['[]', 'null'].includes(String(s.value))) {
        warnings.add('有需求文档附件，请在飞书项目原需求内查看。')
      }
      continue
    }
    const text = plain(s.value)
      .replace(/<!--[^>]*-->/g, '')
      .trim()
    const links = documentLinks(text, named)
    if (!named) {
      for (const url of links) {
        add({ key: digest(url), title: '飞书文档', source: s.source, url })
      }
      continue
    }
    if (
      !links.length &&
      text &&
      !/https?:|链接|地址/.test(text + s.field) &&
      !unrelated.test(text) &&
      !/^\s*[<[{]/.test(text)
    ) {
      add({
        key: digest(text),
        title: text.split('\n')[0].slice(0, 60),
        source: s.source,
        body: text.slice(0, 24000),
        ...(text.length > 24000 ? { note: '仅显示前 24000 字。' } : {})
      })
    } else if (!links.length) {
      warnings.add('发现未支持的文档格式，请到原需求核对。')
    }
    for (const url of links) {
      add({ key: digest(url), title: s.field, source: s.source, url })
    }
  }
  const docs: Prd[] = []
  let retry = false
  let n = 0
  for (const doc of map.values()) {
    if (!doc.url) {
      docs.push(doc)
      continue
    }
    if (++n > 5) {
      doc.note = '本次仅读取前五份正文，请查看原文。'
      docs.push(doc)
      continue
    }
    try {
      const body = await fetch(doc.url)
      const first = body.split('\n')[0].trim()
      const heading = first.match(/^<title>(.*?)<\/title>$/)?.[1] ?? first.replace(/^#+\s*/, '')
      doc.title = heading.slice(0, 120) || doc.title
      doc.body = body.slice(0, 24000)
      if (body.length > 24000) {
        doc.note = '仅显示前 24000 字，完整内容请查看原文。'
      }
    } catch (error) {
      retry = true
      doc.note =
        error instanceof Denied
          ? '飞书文档未授权或当前用户无阅读权限。'
          : '正文读取失败，请核对文档类型、阅读权限或网络。'
    }
    docs.push(doc)
  }
  if (!docs.length && !warnings.size) {
    warnings.add('该需求的描述和文档字段中未找到飞书文档')
  }
  return { docs, note: [...warnings].join(' '), retry }
}

export const documentFields = ['description', '需求文档', '需求文档附件', 'PRD链接']
export async function loadPrds(
  { summary, data }: Awaited<ReturnType<typeof brief>>,
  fetch = fetchDoc
) {
  if (!Array.isArray(data.work_item_fields)) {
    throw malformed()
  }
  const sources: Source[] = []
  for (const f of data.work_item_fields.map(record)) {
    const field = f.key === 'description' ? '描述' : f.name
    if (typeof field !== 'string' || (field !== '描述' && !marker.test(field))) {
      continue
    }
    if (field === '描述' && f.key !== 'description') {
      continue
    }
    sources.push({
      field,
      source: field === '描述' ? '基本信息 · 描述' : `需求字段 · ${field}`,
      value: f.value
    })
  }
  return extract(summary.title, sources, fetch)
}
