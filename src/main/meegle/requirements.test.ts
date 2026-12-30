import { describe, it, expect, vi } from 'vitest'
import { identity } from './spaces'
import { list, query, brief } from './requirements'
import { descriptionCards, extract } from './prd'
import { personalTasks, calendar } from './schedule'
import { parseJson } from './mcp'

const space = { key: 'demo', name: '测试' }
const config = { type: 'story', roles: ['研发', '测试'], statusKey: 'work_item_status' }
const url = 'https://example.feishu.cn/docx/abcdef123456'
describe('Meegle Tasks', () => {
  it.each([{ users: [] }, { users: [{ user_key: 'a' }, { user_key: 'b' }] }])(
    'stops before business reads for %o',
    async (status) => {
      const read = vi.fn().mockResolvedValue(status)
      await expect(identity(read)).rejects.toThrow()
      expect(read).toHaveBeenCalledTimes(1)
    }
  )
  it('preserves numeric identifiers', () => {
    expect(parseJson('{"user_key":9876543210123456789}')).toEqual({
      user_key: '9876543210123456789'
    })
  })
  it('limits ID search to my roles', () => {
    const sql = query(space, config, '#123')
    expect(sql.match(/current_login_user/g)).toHaveLength(2)
    expect(sql).toContain(') AND `work_item_id` = 123')
    expect(() => query(space, config, "' OR 1")).toThrow()
  })
  it('rejects a mismatched space before rendering', async () => {
    await expect(
      brief(
        async () => ({
          owned_project: { key: 'other' },
          work_item_id: '1',
          name: 'demo',
          type_key: 'story'
        }),
        space,
        config,
        '1'
      )
    ).rejects.toThrow()
  })
  it('checks schedule owner and Shanghai day boundary', async () => {
    expect(calendar(0, Date.parse('2026-12-27T16:01:00Z')).monday).toBe('2026-12-28')
    await expect(
      personalTasks(
        async () => ({
          user_workload_list: [{ user_info: { userKey: 'other' }, tasks: [] }],
          pagination: { has_more: false }
        }),
        'demo',
        'me',
        '2026-12-28',
        '2026-12-29'
      )
    ).rejects.toThrow()
  })
  it('deduplicates preview and dedicated field, ignores unrelated links', async () => {
    const value = `[${url}](${url})<!-- linkPreview -->`
    expect(descriptionCards(value).summaryDoc).toBeTruthy()
    const fetch = vi.fn().mockResolvedValue('<title>验收</title>\n正文')
    const result = await extract(
      '',
      [
        { source: '描述', field: '描述', value },
        { source: '字段', field: 'PRD链接', value: url },
        { source: '设计', field: '设计稿', value: `${url}b` }
      ],
      fetch
    )
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(result.docs).toMatchObject([
      { title: '验收', source: '描述、字段', url, body: expect.stringContaining('正文') }
    ])
  })
  it('never reads unlinked documents', async () => {
    const fetch = vi.fn()
    const result = await extract('', [{ source: '描述', field: '描述', value: '暂无文档' }], fetch)
    expect(result.docs).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })
})

it('projects all role columns and returns only the current user’s verified roles', async () => {
  const read = vi.fn().mockResolvedValue({
    list: [{ count: 1, group_infos: [{ group_id: 'g' }] }],
    data: {
      g: [
        {
          moql_field_list: [
            { key: 'work_item_id', value_type: 'long_value', value: { long_value: 42 } },
            { key: 'name', value_type: 'text', value: { text: 'Sample' } },
            {
              key: '__role_a',
              name: '__研发',
              value_type: 'user_value_list',
              value: { user_value_list: [{ user_key: 'my-key' }] }
            },
            {
              key: '__role_b',
              name: '__测试',
              value_type: 'user_value_list',
              value: { user_value_list: [{ user_key: 'other' }] }
            },
            { key: '__role_c', name: '__产品', value_type: '', value: null }
          ]
        }
      ]
    }
  })
  const page = await list(read, space, config, 'my-key', '')
  expect(read.mock.calls[0][1].mql.split(' FROM ')[0]).toContain('`__研发`')
  expect(page.items[0]?.roles).toEqual(['研发'])
  expect(JSON.stringify(page)).not.toContain('other')
})
