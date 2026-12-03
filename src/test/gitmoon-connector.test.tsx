import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  buildRepoViews,
  friendlySyncError,
  gitmoonOpenUrl,
  gitmoonRepoUrl,
  parseGitMoonStatus,
  repoDisplayName,
} from '../../supabase/functions/_shared/gitmoonConnector'
import { gitmoonConnector, withGitMoonConnector } from '@/lib/gitmoonConnector/config'

const status = vi.fn()
vi.mock('@/lib/gitmoonConnector/client', () => ({
  fetchGitMoonStatus: () => status(),
  setGitMoonAutoSync: vi.fn(async () => true),
  gitmoonSyncNow: vi.fn(async () => ({ ok: true, committed: 1, unchanged: 0, failed: 0 })),
  useGitMoonConnectorAccess: () => 'allowed',
}))

describe('GitMoon connector card gate', () => {
  const list = [{ slug: 'github' }, { slug: 'gmail' }]
  it('pins the card only when the server allows it', () => {
    expect(withGitMoonConnector(list, { slug: 'gitmoon' }, 'allowed').map((c) => c.slug)).toEqual(['gitmoon', 'github', 'gmail'])
    expect(withGitMoonConnector(list, { slug: 'gitmoon' }, 'checking')).toEqual(list)
    expect(withGitMoonConnector(list, { slug: 'gitmoon' }, 'hidden')).toEqual(list)
  })
  it('never duplicates the card', () => {
    expect(withGitMoonConnector([{ slug: 'gitmoon' }, ...list], { slug: 'gitmoon' }, 'allowed')).toHaveLength(3)
  })
  it('opens its own page and shows as automatic', () => {
    expect(gitmoonConnector.internalRoute).toBe('/connectors/gitmoon')
    expect(gitmoonConnector.badge).toMatch(/automatic/i)
    expect(gitmoonConnector.logoUrl).toBe('/connectors/gitmoon.png')
  })
})

describe('GitMoon helpers', () => {
  it('builds Vertal ID links with internal paths only', () => {
    const base = 'https://gitmoon.dev/api/auth/vertal/start?next=/dashboard'
    expect(gitmoonRepoUrl(base, 'abc')).toBe('https://gitmoon.dev/api/auth/vertal/start?next=%2Fdashboard%2Frepositories%2Fabc')
    expect(gitmoonOpenUrl(base, '//evil.com')).toContain('next=%2Fdashboard')
    expect(gitmoonOpenUrl('not a url')).toContain('gitmoon.dev')
  })
  it('hides the tenant prefix and raw errors', () => {
    expect(repoDisplayName('vd_123/sunkai-f2344742', null)).toBe('sunkai-f2344742')
    expect(friendlySyncError('gitmoon POST /repositories/x/commits -> 401 unauthorized')).toMatch(/key/)
    expect(friendlySyncError('gitmoon POST /tenants -> 503 ')).toMatch(/not reachable/)
    expect(friendlySyncError(null)).toBeNull()
  })
  it('sorts repos by last sync and marks state', () => {
    const views = buildRepoViews([
      { project_id: 'p1', repository_id: 'r1', repository_slug: 'a', repository_full_name: null, head_sha: 'abc', file_count: 1, last_synced_at: '2026-12-01T00:00:00Z', last_error: null },
      { project_id: 'p2', repository_id: 'r2', repository_slug: 'b', repository_full_name: null, head_sha: 'def', file_count: 1, last_synced_at: '2026-12-02T00:00:00Z', last_error: 'x -> 500' },
      { project_id: 'p3', repository_id: null, repository_slug: null, repository_full_name: null, head_sha: null, file_count: null, last_synced_at: null, last_error: null },
    ], new Map([['p1', 'One']]), null)
    expect(views.map((v) => v.projectId)).toEqual(['p2', 'p1', 'p3'])
    expect(views.map((v) => v.state)).toEqual(['error', 'synced', 'pending'])
    expect(views[1].projectTitle).toBe('One')
    expect(views[2].url).toBeNull()
  })
  it('parses status fail-closed', () => {
    expect(parseGitMoonStatus({ enabled: false })).toBeNull()
    expect(parseGitMoonStatus(null)).toBeNull()
    const s = parseGitMoonStatus({ enabled: true, connected: true, autoSync: false, tokens: { remaining: 2500 } })
    expect(s?.autoSync).toBe(false)
    expect(s?.tokens).toEqual({ remaining: 2500, grant: 2500 })
  })
})

describe('ConnectorGitMoonPage', () => {
  beforeEach(() => status.mockReset())

  it('shows account, tokens, repos and controls', async () => {
    status.mockResolvedValue(parseGitMoonStatus({
      enabled: true, connected: true, autoSync: true,
      account: { email: 'owner@example.com', name: 'Owner', plan: 'STARTER' },
      tokens: { remaining: 2500, grant: 2500 },
      repos: buildRepoViews([{ project_id: 'p1', repository_id: 'r1', repository_slug: 'sunkai-f2344742', repository_full_name: null, head_sha: '8f88bab6b70e', file_count: 1, last_synced_at: new Date().toISOString(), last_error: null }], new Map([['p1', 'SunkAI']]), null),
      appsWithCode: 1, notSynced: 0,
      gitmoonUrl: 'https://gitmoon.dev/api/auth/vertal/start?next=/dashboard',
    }))
    const { default: Page } = await import('@/pages/ConnectorGitMoonPage')
    render(<MemoryRouter><Page /></MemoryRouter>)
    await waitFor(() => expect(screen.getByTestId('gitmoon-account').textContent).toContain('owner@example.com'))
    expect(screen.getByTestId('gitmoon-tokens').textContent).toBe('2,500')
    expect(screen.getByText('SunkAI')).toBeTruthy()
    expect(screen.getByText('8f88bab')).toBeTruthy()
    expect(screen.getByTestId('gitmoon-open').getAttribute('href')).toContain('gitmoon.dev')
    expect(screen.getByTestId('gitmoon-auto-sync').getAttribute('aria-checked')).toBe('true')
    expect(screen.getByTestId('gitmoon-sync-now')).toBeTruthy()
  })

  it('shows "not available" when the server says no', async () => {
    status.mockResolvedValue(null)
    const { default: Page } = await import('@/pages/ConnectorGitMoonPage')
    render(<MemoryRouter><Page /></MemoryRouter>)
    await waitFor(() => expect(screen.getByText(/not available for this account/)).toBeTruthy())
  })
})
