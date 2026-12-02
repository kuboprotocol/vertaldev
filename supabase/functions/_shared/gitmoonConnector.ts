// GitMoon connector (Conectores > GitMoon): pure helpers shared by the gitmoon-sync edge function and
// the app (tests import this file too, so no Deno/npm imports here). Docs: docs/GITMOON-CONECTOR.md

export const GITMOON_CONNECTOR_SLUG = 'gitmoon'
export const GITMOON_FREE_TOKENS = 2500
export const GITMOON_DEFAULT_URL = 'https://gitmoon.dev/api/auth/vertal/start?next=/dashboard'

/** Vertal ID entry with a GitMoon path after sign-in (only internal paths). */
export function gitmoonOpenUrl(baseStartUrl: string | null | undefined, next = '/dashboard'): string {
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard'
  try {
    const u = new URL(baseStartUrl || GITMOON_DEFAULT_URL)
    u.searchParams.set('next', safeNext)
    return u.toString()
  } catch {
    const u = new URL(GITMOON_DEFAULT_URL)
    u.searchParams.set('next', safeNext)
    return u.toString()
  }
}

/** GitMoon repository page (opened through Vertal ID so the person lands signed in). */
export function gitmoonRepoUrl(baseStartUrl: string | null | undefined, repositoryId: string): string {
  return gitmoonOpenUrl(baseStartUrl, `/dashboard/repositories/${encodeURIComponent(repositoryId)}`)
}

export type GitMoonRepoState = 'synced' | 'error' | 'pending'

export interface GitMoonRepoView {
  projectId: string
  projectTitle: string
  repositoryId: string | null
  name: string | null
  headSha: string | null
  fileCount: number | null
  lastSyncedAt: string | null
  lastError: string | null
  state: GitMoonRepoState
  url: string | null
}

export interface GitMoonConnectorStatus {
  enabled: true
  connected: boolean
  mode: 'automatic'
  autoSync: boolean
  account: { email: string | null; name: string | null; plan: string | null } | null
  tokens: { remaining: number | null; grant: number }
  repos: GitMoonRepoView[]
  appsWithCode: number
  notSynced: number
  gitmoonUrl: string
  syncNowLimit: number
}

export function repoState(row: { head_sha?: string | null; last_error?: string | null }): GitMoonRepoState {
  if (row.last_error) return 'error'
  if (row.head_sha) return 'synced'
  return 'pending'
}

/** Short, human error for the card (never the raw API detail). */
export function friendlySyncError(raw: string | null | undefined): string | null {
  if (!raw) return null
  if (/->\s*401/.test(raw)) return 'GitMoon refused the Vertal Dev key.'
  if (/->\s*413/.test(raw)) return 'This app is too large for one GitMoon commit.'
  if (/->\s*404/.test(raw)) return 'GitMoon could not find this repository.'
  if (/->\s*5\d\d/.test(raw)) return 'GitMoon was not reachable. It will try again on the next save.'
  return 'The last sync did not finish. It will try again on the next save.'
}

/** "<repo>" from "vd_<id>/<repo>" (the hidden tenant prefix means nothing to the person). */
export function repoDisplayName(fullName: string | null | undefined, slug: string | null | undefined): string | null {
  if (slug) return slug
  if (!fullName) return null
  const i = fullName.lastIndexOf('/')
  return i >= 0 ? fullName.slice(i + 1) : fullName
}

export function buildRepoViews(
  rows: Array<{
    project_id: string
    repository_id: string | null
    repository_slug: string | null
    repository_full_name: string | null
    head_sha: string | null
    file_count: number | null
    last_synced_at: string | null
    last_error: string | null
  }>,
  titles: Map<string, string>,
  baseStartUrl: string | null | undefined,
): GitMoonRepoView[] {
  return rows
    .map((r) => ({
      projectId: r.project_id,
      projectTitle: titles.get(r.project_id) || 'Untitled app',
      repositoryId: r.repository_id,
      name: repoDisplayName(r.repository_full_name, r.repository_slug),
      headSha: r.head_sha,
      fileCount: r.file_count,
      lastSyncedAt: r.last_synced_at,
      lastError: friendlySyncError(r.last_error),
      state: repoState(r),
      url: r.repository_id ? gitmoonRepoUrl(baseStartUrl, r.repository_id) : null,
    }))
    .sort((a, b) => String(b.lastSyncedAt ?? '').localeCompare(String(a.lastSyncedAt ?? '')))
}

/** Parses the status the function returns; anything unexpected = null (the page shows "not available"). */
export function parseGitMoonStatus(j: unknown): GitMoonConnectorStatus | null {
  if (!j || typeof j !== 'object') return null
  const d = j as Record<string, unknown>
  if (d.enabled !== true) return null
  const tokens = (d.tokens ?? {}) as Record<string, unknown>
  const account = d.account && typeof d.account === 'object' ? (d.account as Record<string, unknown>) : null
  return {
    enabled: true,
    connected: d.connected === true,
    mode: 'automatic',
    autoSync: d.autoSync !== false,
    account: account
      ? {
          email: typeof account.email === 'string' ? account.email : null,
          name: typeof account.name === 'string' ? account.name : null,
          plan: typeof account.plan === 'string' ? account.plan : null,
        }
      : null,
    tokens: {
      remaining: typeof tokens.remaining === 'number' ? tokens.remaining : null,
      grant: typeof tokens.grant === 'number' ? tokens.grant : GITMOON_FREE_TOKENS,
    },
    repos: Array.isArray(d.repos) ? (d.repos as GitMoonRepoView[]) : [],
    appsWithCode: typeof d.appsWithCode === 'number' ? d.appsWithCode : 0,
    notSynced: typeof d.notSynced === 'number' ? d.notSynced : 0,
    gitmoonUrl: typeof d.gitmoonUrl === 'string' ? d.gitmoonUrl : GITMOON_DEFAULT_URL,
    syncNowLimit: typeof d.syncNowLimit === 'number' ? d.syncNowLimit : 25,
  }
}
