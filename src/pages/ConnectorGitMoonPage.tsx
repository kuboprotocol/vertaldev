// Conectores > GitMoon. Automatic connector: the Vertal account already works on GitMoon (Vertal ID) and
// every saved app is committed there by the gitmoon-sync function. This page shows the account, the free
// tokens, the synced repositories, and lets the person pause automatic sync or sync now.
// Only for accounts the server allows (vertal_ecosystem_config 'gitmoon_connector'). Docs: docs/GITMOON-CONECTOR.md
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import AppShell, { AppTopBar, PanelHeader } from '@/components/site/AppShell'
import { primaryButton, secondaryButton, surface, type as siteType } from '@/components/site/siteUi'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import {
  fetchGitMoonStatus,
  gitmoonSyncNow,
  setGitMoonAutoSync,
  type GitMoonConnectorStatus,
} from '@/lib/gitmoonConnector/client'
import type { GitMoonRepoView } from '../../supabase/functions/_shared/gitmoonConnector'

type Load = { state: 'loading' } | { state: 'hidden' } | { state: 'ready'; status: GitMoonConnectorStatus }

export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return 'not yet'
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return 'not yet'
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

const STATE_LABEL: Record<GitMoonRepoView['state'], string> = {
  synced: 'Synced',
  error: 'Needs attention',
  pending: 'Waiting',
}

function StatePill({ state }: { state: GitMoonRepoView['state'] }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md border px-2 py-0.5 text-[12px] font-medium',
        state === 'synced' && 'border-emerald-500/30 text-emerald-400',
        state === 'error' && 'border-amber-500/40 text-amber-400',
        state === 'pending' && 'border-foreground/20 text-muted-foreground',
      )}
    >
      {STATE_LABEL[state]}
    </span>
  )
}

export default function ConnectorGitMoonPage() {
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [saving, setSaving] = useState(false)
  const [syncing, setSyncing] = useState(false)

  const refresh = useCallback(async () => {
    const status = await fetchGitMoonStatus().catch(() => null)
    setLoad(status ? { state: 'ready', status } : { state: 'hidden' })
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  const toggleAuto = async (enabled: boolean) => {
    if (load.state !== 'ready') return
    setSaving(true)
    setLoad({ state: 'ready', status: { ...load.status, autoSync: enabled } })
    const ok = await setGitMoonAutoSync(enabled)
    setSaving(false)
    if (!ok) {
      toast.error('We could not save this change. Please try again.')
      setLoad({ state: 'ready', status: { ...load.status } })
      return
    }
    toast.success(enabled ? 'Automatic sync is on' : 'Automatic sync is paused')
  }

  const syncNow = async () => {
    setSyncing(true)
    const r = await gitmoonSyncNow()
    setSyncing(false)
    if (!r) {
      toast.error('GitMoon did not answer. Please try again in a moment.')
      return
    }
    if (r.failed > 0) toast.error(`${r.failed} app${r.failed === 1 ? '' : 's'} could not be sent. The rest is up to date.`)
    else if (r.committed > 0) toast.success(`${r.committed} app${r.committed === 1 ? '' : 's'} sent to GitMoon`)
    else toast.success('Everything is already on GitMoon')
    await refresh()
  }

  const topBar = <AppTopBar back={{ to: '/connectors', label: 'Connectors' }} />

  if (load.state === 'loading') {
    return (
      <AppShell topBar={topBar} width="narrow">
        <div className="py-16 text-sm text-muted-foreground" role="status">Loading GitMoon…</div>
      </AppShell>
    )
  }

  if (load.state === 'hidden') {
    return (
      <AppShell topBar={topBar} width="narrow">
        <PanelHeader title="GitMoon" description="GitMoon is not available for this account yet." />
        <Link to="/connectors" className={secondaryButton}>Back to Connectors</Link>
      </AppShell>
    )
  }

  const s = load.status
  const tokens = s.tokens.remaining

  return (
    <AppShell topBar={topBar} width="narrow">
      <PanelHeader
        icon={<img src="/connectors/gitmoon.png" alt="" width={40} height={40} className="h-10 w-10 rounded-lg" />}
        title={<span translate="no">GitMoon</span>}
        description="Every app you save in Vertal Dev is kept on GitMoon as a private repository. Same Vertal account, nothing to set up."
        actions={
          <a href={s.gitmoonUrl} className={primaryButton} data-testid="gitmoon-open">
            Open GitMoon
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
        }
      />

      <div className="space-y-6 pb-16">
        {/* Connection */}
        <section aria-label="Connection" className={cn(surface.panel, 'divide-y divide-[color:var(--hm-hair,rgb(255_255_255/0.06))]')}>
          <div className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div>
              <p className="text-[15px] font-medium">
                {s.connected ? 'Connected' : 'Getting ready'}
                <span className="ml-2 text-muted-foreground">· automatic</span>
              </p>
              <p className={cn(siteType.caption, 'mt-1')} data-testid="gitmoon-account">
                {s.account?.email
                  ? <>Your GitMoon account: <span className="text-foreground">{s.account.email}</span></>
                  : s.connected
                    ? 'Your GitMoon space is ready. Open GitMoon once to see these repositories in your own dashboard.'
                    : 'GitMoon did not answer. Your apps stay safe in Vertal Dev and are sent on the next save.'}
              </p>
            </div>
            <div className="text-right">
              <p className={cn(siteType.measured, 'text-[15px]')} data-testid="gitmoon-tokens">
                {tokens === null ? '—' : tokens.toLocaleString('en-US')}
              </p>
              <p className={siteType.caption}>free tokens of {s.tokens.grant.toLocaleString('en-US')}</p>
            </div>
          </div>

          <div className="flex items-start justify-between gap-4 p-5">
            <div>
              <label htmlFor="gitmoon-auto" className="text-[15px] font-medium">Send every saved app to GitMoon</label>
              <p className={cn(siteType.caption, 'mt-1')}>
                {s.autoSync
                  ? 'On. Each save becomes a commit within a few seconds. Unchanged apps are skipped.'
                  : 'Paused. New saves stay in Vertal Dev only. Sync now still works.'}
              </p>
            </div>
            <Switch
              id="gitmoon-auto"
              checked={s.autoSync}
              disabled={saving}
              onCheckedChange={(v) => void toggleAuto(v)}
              data-testid="gitmoon-auto-sync"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-5">
            <p className={siteType.caption}>
              {s.appsWithCode === 0
                ? 'You have no apps with code yet.'
                : s.notSynced === 0
                  ? `All ${s.appsWithCode} app${s.appsWithCode === 1 ? '' : 's'} are on GitMoon.`
                  : `${s.notSynced} of ${s.appsWithCode} app${s.appsWithCode === 1 ? '' : 's'} are not on GitMoon yet.`}
            </p>
            <button
              type="button"
              onClick={() => void syncNow()}
              disabled={syncing || s.appsWithCode === 0}
              className={secondaryButton}
              data-testid="gitmoon-sync-now"
            >
              <RefreshCw className={cn('h-4 w-4', syncing && 'animate-spin')} aria-hidden="true" />
              {syncing ? 'Syncing…' : 'Sync now'}
            </button>
          </div>
        </section>

        {/* Repositories */}
        <section aria-labelledby="gitmoon-repos">
          <h2 id="gitmoon-repos" className={cn(siteType.heading, 'mb-3')}>Repositories</h2>
          {s.repos.length === 0 ? (
            <div className={cn(surface.panel, 'p-5', siteType.caption)}>
              No apps on GitMoon yet. Save an app in Vertal Dev and it shows up here a few seconds later.
            </div>
          ) : (
            <ul className={cn(surface.panel, 'divide-y divide-[color:var(--hm-hair,rgb(255_255_255/0.06))]')} data-testid="gitmoon-repos">
              {s.repos.map((r) => (
                <li key={r.projectId} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium">{r.projectTitle}</p>
                    <p className={cn(siteType.caption, 'truncate')}>
                      <span className="font-mono text-[12px]">{r.name ?? 'creating…'}</span>
                      {r.headSha && <> · <span className="font-mono text-[12px]">{r.headSha.slice(0, 7)}</span></>}
                      {' · '}{timeAgo(r.lastSyncedAt)}
                    </p>
                    {r.lastError && <p className="mt-1 text-[13px] text-amber-400">{r.lastError}</p>}
                  </div>
                  <StatePill state={r.state} />
                  {r.url && (
                    <a href={r.url} className="inline-flex items-center gap-1 text-[13px] font-medium text-foreground/80 hover:text-foreground">
                      Open <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <p className={siteType.caption}>
          GitHub stays optional. If you also want a copy there, <Link to="/connectors/github" className="underline underline-offset-2 hover:text-foreground">connect GitHub</Link>.
        </p>
      </div>
    </AppShell>
  )
}
