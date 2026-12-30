// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { handoffDraft } from './MeegleHandoff'

it('previews a link and the user’s context without copying document content or raw descriptions', () => {
  const draft = handoffDraft(
    {
      id: '42',
      title: 'Feature',
      url: 'https://project.feishu.cn/demo/story/detail/42',
      status: '研发中',
      nodes: ['开发'],
      roles: ['后端'],
      stateFlow: false,
      nodeWarning: '',
      summary: 'raw description'
    },
    { items: [], more: false, scope: 'session', spaces: [] },
    {
      docs: [
        {
          key: 'key',
          title: 'Feature PRD',
          source: '描述',
          body: 'private body',
          url: 'https://example.feishu.cn/docx/abcdef123456'
        }
      ],
      note: ''
    }
  )
  expect(draft).toContain('Feature PRD https://example.feishu.cn/docx/abcdef123456')
  expect(draft).toContain('我的角色：后端')
  expect(draft).toContain('#42')
  expect(draft).not.toContain('private body')
  expect(draft).not.toContain('raw description')
})
