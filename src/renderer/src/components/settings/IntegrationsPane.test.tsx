// @vitest-environment happy-dom
import { renderToStaticMarkup } from 'react-dom/server'
import { it, expect, vi } from 'vitest'
import { IntegrationsPane } from './IntegrationsPane'

vi.mock('./source-control-integration-cards', () => ({
  GitHubIntegrationCard: () => null,
  GitLabIntegrationCard: () => null,
  BitbucketIntegrationCard: () => null,
  AzureDevOpsIntegrationCard: () => null,
  GiteaIntegrationCard: () => <p>Gitea</p>
}))
vi.mock('./task-tracker-integration-cards', () => ({
  LinearIntegrationCard: () => <p>Linear</p>,
  JiraIntegrationCard: () => <p>Jira</p>
}))
vi.mock('./use-integration-provider-status-refresh', () => ({
  useIntegrationProviderStatusRefresh: vi.fn()
}))
vi.mock('@/store', () => ({ useAppStore: () => undefined }))
vi.mock('../task-page/MeegleTasks', () => ({ MeegleTasks: () => null }))

it('places Feishu Project after Jira in the integrations task provider group', () => {
  const pane = document.createElement('div')
  pane.innerHTML = renderToStaticMarkup(<IntegrationsPane />)
  expect(pane.textContent).toMatch(/Gitea.*Task providers.*Linear.*Jira.*Feishu Project/)
  expect(pane.querySelector('section:last-child')?.textContent).toContain('Feishu Project settings')
})
