import { connectorSetupPath } from '@/lib/connectorSetupPath'
import { connectorConnectAction } from '@/lib/connectorConnectAction'
import { supabase } from '@/integrations/supabase/client'
import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { getConnectorBySlug } from '@/lib/connectorsConfig'
import { localizeConnector } from '@/lib/connectorsCopyEn'
import { SITE_FONT, siteRoot, surface } from '@/components/site/siteUi'
import { ConnectorIcon } from '@/components/connectors/ConnectorIcon'
import { useGitHubConnection } from '@/hooks/useGitHubConnection'
import { useAuth } from '@/hooks/useAuth'
import {
  ArrowLeft, CheckCircle, XCircle, ExternalLink, Copy, Check,
  RefreshCw, Unplug, Loader2, Clock, Activity, Trash2, Share2, RotateCcw,
} from 'lucide-react'
import GitHubReposList from '@/components/connectors/GitHubReposList'
import { LogSimulator } from '@/components/connectors/LogSimulator'
import { useConnectorLogs, logConnectorEvent } from '@/hooks/useConnectorLogs'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { formatDistanceToNow } from 'date-fns'

type StatusFilter = 'all' | 'success' | 'error' | 'info' | 'warning'

export default function ConnectorDetailPage() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const connector = localizeConnector(getConnectorBySlug(slug || ''))
  const { user, isAdmin } = useAuth()

  // Real GitHub OAuth hook
  const github = useGitHubConnection()
  const { logs, loading: logsLoading, clearLogs } = useConnectorLogs(slug || '')
  const [searchParams, setSearchParams] = useSearchParams()
  const runFilter = searchParams.get('run')
  const statusFromUrl = (searchParams.get('status') as StatusFilter | null) ?? 'all'
  const [statusFilter, setStatusFilterState] = useState<StatusFilter>(statusFromUrl)
  const [clearing, setClearing] = useState(false)

  // Keep status filter in sync with URL when it changes externally (back/forward, paste)
  useEffect(() => {
    if (statusFromUrl !== statusFilter) setStatusFilterState(statusFromUrl)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFromUrl])

  const setStatusFilter = (next: StatusFilter) => {
    setStatusFilterState(next)
    setSearchParams(prev => {
      const sp = new URLSearchParams(prev)
      if (next === 'all') sp.delete('status'); else sp.set('status', next)
      return sp
    }, { replace: true })
  }

  const setRunFilter = useCallback((next: string | null) => {
    setSearchParams(prev => {
      const sp = new URLSearchParams(prev)
      if (!next) sp.delete('run'); else sp.set('run', next)
      return sp
    }, { replace: true })
  }, [setSearchParams])

  const dbRunsActive = searchParams.get('runs') === 'db'
  const setDbRunsActive = useCallback((active: boolean) => {
    setSearchParams(prev => {
      const sp = new URLSearchParams(prev)
      if (active) sp.set('runs', 'db'); else sp.delete('runs')
      return sp
    }, { replace: true })
  }, [setSearchParams])

  const hasActiveSlice = Boolean(runFilter) || statusFilter !== 'all' || dbRunsActive

  const buildShareUrl = useCallback(() => {
    const sp = new URLSearchParams()
    if (runFilter) sp.set('run', runFilter)
    if (statusFilter !== 'all') sp.set('status', statusFilter)
    if (dbRunsActive) sp.set('runs', 'db')
    const qs = sp.toString()
    return `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ''}`
  }, [runFilter, statusFilter, dbRunsActive])

  const [shareOpen, setShareOpen] = useState(false)
  const [justCopied, setJustCopied] = useState(false)
  const pasteStorageKey = `connector-paste-state:${slug ?? 'unknown'}`
  const PASTE_TTL_MS = 10 * 60 * 1000 // 10 minutes

  type PersistedPaste = { state: 'verified' | 'unverified'; expiresAt: number } | null

  const readPersistedPasteRaw = useCallback((): { state: 'verified' | 'unverified'; expiresAt: number; expired: boolean } | null => {
    if (typeof window === 'undefined') return null
    try {
      const raw = window.sessionStorage.getItem(pasteStorageKey)
      if (!raw) return null
      // Backward-compat: previously stored just the state string, or {state, ts}.
      if (raw === 'verified' || raw === 'unverified') {
        return { state: raw, expiresAt: Date.now() + PASTE_TTL_MS, expired: false }
      }
      const parsed = JSON.parse(raw) as { state?: string; ts?: number; expiresAt?: number }
      if (!parsed?.state) return null
      const expiresAt = typeof parsed.expiresAt === 'number'
        ? parsed.expiresAt
        : (typeof parsed.ts === 'number' ? parsed.ts + PASTE_TTL_MS : 0)
      const state = parsed.state === 'verified' ? 'verified' : 'unverified'
      return { state, expiresAt, expired: Date.now() >= expiresAt }
    } catch { return null }
  }, [pasteStorageKey])

  const readPersistedPaste = useCallback((): PersistedPaste => {
    const raw = readPersistedPasteRaw()
    if (!raw) return null
    if (raw.expired) {
      try { window.sessionStorage.removeItem(pasteStorageKey) } catch { /* noop */ }
      return null
    }
    return { state: raw.state, expiresAt: raw.expiresAt }
  }, [readPersistedPasteRaw, pasteStorageKey])

  const initialPersisted = useMemo(() => readPersistedPaste(), [readPersistedPaste])
  const [pasteState, setPasteState] = useState<'idle' | 'verified' | 'unverified' | 'expired'>(initialPersisted?.state ?? 'idle')
  const [pasteExpiresAt, setPasteExpiresAt] = useState<number | null>(initialPersisted?.expiresAt ?? null)
  const [pasteSecondsLeft, setPasteSecondsLeft] = useState<number>(() =>
    initialPersisted ? Math.max(0, Math.ceil((initialPersisted.expiresAt - Date.now()) / 1000)) : 0
  )

  // On mount: if a persisted paste state was already expired by the time the
  // page loaded (e.g. user reloads after 11 min), surface a brief "expired"
  // badge + toast instead of silently dropping it.
  useEffect(() => {
    const raw = readPersistedPasteRaw()
    if (raw && raw.expired) {
      try { window.sessionStorage.removeItem(pasteStorageKey) } catch { /* noop */ }
      setPasteState('expired')
      setPasteExpiresAt(null)
      toast.info('Copy check expired', {
        description: 'The 10-minute check ended while the page was closed.',
        duration: 3500,
      })
      const timer = window.setTimeout(() => {
        setPasteState(prev => (prev === 'expired' ? 'idle' : prev))
      }, 4000)
      return () => window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Whenever pasteState changes (new copy attempt), set a fresh TTL.
  const setPasteStateWithTTL = useCallback((next: 'idle' | 'verified' | 'unverified' | 'expired') => {
    setPasteState(next)
    if (next === 'idle' || next === 'expired') setPasteExpiresAt(null)
    else setPasteExpiresAt(Date.now() + PASTE_TTL_MS)
  }, [])

  // Persist {state, expiresAt} for cross-reopen survival.
  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      if (pasteState === 'idle' || pasteState === 'expired' || !pasteExpiresAt) {
        window.sessionStorage.removeItem(pasteStorageKey)
      } else {
        window.sessionStorage.setItem(pasteStorageKey, JSON.stringify({ state: pasteState, expiresAt: pasteExpiresAt }))
      }
    } catch { /* ignore quota / privacy mode */ }
  }, [pasteState, pasteExpiresAt, pasteStorageKey])

  // Live countdown for the paste badge — ticks every second so persisted
  // state expires correctly even without reopening the modal.
  useEffect(() => {
    if (!pasteExpiresAt || pasteState === 'idle' || pasteState === 'expired') {
      setPasteSecondsLeft(0)
      return
    }
    const compute = () => Math.max(0, Math.ceil((pasteExpiresAt - Date.now()) / 1000))
    setPasteSecondsLeft(compute())
    const tick = setInterval(() => {
      const remaining = compute()
      setPasteSecondsLeft(remaining)
      if (remaining <= 0) {
        // Show "expired" status briefly, then vanish completely.
        setPasteState('expired')
        setPasteExpiresAt(null)
        clearInterval(tick)
        // Notify user (only meaningful while modal is visible).
        if (shareOpen) {
          toast.info('Copy check expired', {
            description: 'Copy the URL again to check it (valid for 10 minutes).',
            duration: 3500,
          })
        }
        // Auto-clear expired badge after 4s.
        window.setTimeout(() => {
          setPasteState(prev => (prev === 'expired' ? 'idle' : prev))
        }, 4000)
      }
    }, 1000)
    return () => clearInterval(tick)
  }, [pasteExpiresAt, pasteState, shareOpen])

  // Re-check persisted state and refresh TTL when the share modal opens.
  useEffect(() => {
    if (!shareOpen) return
    const fresh = readPersistedPaste()
    if (!fresh) {
      setPasteState('idle')
      setPasteExpiresAt(null)
      return
    }
    // "Restaurar expiração ao [re]abrir": reset the 10-minute window each time
    // the user opens the modal while the badge is still active.
    const refreshed = Date.now() + PASTE_TTL_MS
    setPasteState(fresh.state)
    setPasteExpiresAt(refreshed)
  }, [shareOpen, readPersistedPaste])

  const formatPasteCountdown = useCallback((seconds: number) => {
    const m = Math.floor(seconds / 60)
    const s = seconds % 60
    return `${m}:${s.toString().padStart(2, '0')}`
  }, [])

  const activeFilterChips = useMemo(() => ([
    runFilter ? { key: 'run', label: 'run', value: `${runFilter.slice(0, 8)}…` } : null,
    statusFilter !== 'all' ? { key: 'status', label: 'status', value: statusFilter } : null,
    dbRunsActive ? { key: 'runs', label: 'runs', value: 'db' } : null,
  ].filter(Boolean) as { key: string; label: string; value: string }[]), [runFilter, statusFilter, dbRunsActive])

  const handleOpenShare = useCallback(() => {
    setJustCopied(false)
    // Keep last pasteState so the badge persists across reopens.
    setShareOpen(true)
  }, [])

  const copyShareUrl = useCallback(async (opts: { keepOpen: boolean }) => {
    const url = buildShareUrl()
    const count = activeFilterChips.length
    try {
      await navigator.clipboard.writeText(url)

      // Verify clipboard actually received the value (when API is available).
      let pasteConfirmed = false
      try {
        if (navigator.clipboard.readText) {
          const readBack = await navigator.clipboard.readText()
          pasteConfirmed = readBack === url
        }
      } catch {
        // readText may be blocked (no permission / focus) — fall back silently.
        pasteConfirmed = false
      }
      setPasteStateWithTTL(pasteConfirmed ? 'verified' : 'unverified')

      const baseTitle = count === 0
        ? 'Link copied (no filters)'
        : `Filtered link copied · ${count} filter${count === 1 ? '' : 's'}`
      const title = pasteConfirmed ? `${baseTitle} · paste checked` : baseTitle

      if (opts.keepOpen) {
        toast.success(title, {
          description: (
            <div className="space-y-1.5">
              <div className="font-mono text-[11px] break-all text-foreground/80">{url}</div>
              <div className="text-[11px] text-muted-foreground">
                The dialog stays open. Use <span className="font-medium text-foreground">"Copy and close"</span> to leave.
              </div>
            </div>
          ),
          duration: 2500,
          action: {
            label: 'Copy and close',
            onClick: () => {
              setShareOpen(false)
            },
          },
        })
        setJustCopied(true)
        setTimeout(() => setJustCopied(false), 2000)
      } else {
        toast.success(title, {
          description: (
            <div className="font-mono text-[11px] break-all text-foreground/80">{url}</div>
          ),
          duration: 4000,
        })
        setShareOpen(false)
      }
    } catch {
      toast.error('We could not copy the link')
    }
  }, [buildShareUrl, activeFilterChips, setPasteStateWithTTL])

  const handleConfirmCopy = useCallback(() => copyShareUrl({ keepOpen: false }), [copyShareUrl])
  const handleCopyOnly = useCallback(() => copyShareUrl({ keepOpen: true }), [copyShareUrl])

  // Quick re-validation: extends the 10-minute TTL without forcing the user
  // to copy the URL again. Persists the refreshed deadline to sessionStorage
  // so a page reload keeps the badge alive.
  const renewPasteTTL = useCallback(() => {
    if (pasteState === 'idle') return
    const refreshed = Date.now() + PASTE_TTL_MS
    // If the badge had expired, treat the renewal as an "unverified" revalidation
    // (we cannot re-confirm the clipboard contents without a fresh copy).
    const nextState = pasteState === 'expired' ? 'unverified' : pasteState
    setPasteState(nextState)
    setPasteExpiresAt(refreshed)
    try {
      window.sessionStorage.setItem(
        pasteStorageKey,
        JSON.stringify({ state: nextState, expiresAt: refreshed }),
      )
    } catch { /* storage may be unavailable */ }
    logConnectorEvent({
      connectorSlug: slug ?? 'unknown',
      eventType: 'filters_paste_ttl_renewed',
      status: 'info',
      message: 'Copy check renewed by hand, without a new copy',
      metadata: { state: nextState, expiresAt: refreshed },
    }).catch(() => { /* non-blocking */ })
    toast.success('TTL renovado', {
      description: 'Copy check renewed for 10 more minutes.',
      duration: 2200,
    })
  }, [pasteState, pasteStorageKey, PASTE_TTL_MS, slug])

  // Keyboard shortcut: Ctrl/Cmd+Shift+R renews the paste-state TTL without
  // moving focus away from whatever the user is interacting with (works even
  // while the share dialog is open, since the badge lives inside it).
  // Skips when the badge is idle or when typing inside an editable field, so
  // it never collides with form input. preventDefault stops the browser's
  // hard-reload binding from firing.
  useEffect(() => {
    if (pasteState === 'idle') return
    const handler = (e: KeyboardEvent) => {
      const isCombo = (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && (e.key === 'r' || e.key === 'R')
      if (!isCombo) return
      const target = e.target as HTMLElement | null
      if (target && target instanceof HTMLElement) {
        const tag = target.tagName
        const role = target.getAttribute('role')
        const editable = (
          tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' ||
          target.isContentEditable ||
          role === 'textbox' || role === 'combobox' || role === 'searchbox' ||
          target.closest('[contenteditable="true"], [role="textbox"]') !== null
        )
        if (editable) return
      }
      e.preventDefault()
      e.stopPropagation()
      renewPasteTTL()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [pasteState, renewPasteTTL])

  const canResetFilters = Boolean(runFilter) || dbRunsActive
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false)
  const [dismissConfirmOpen, setDismissConfirmOpen] = useState(false)
  const UNDO_DURATION_MS = 15000
  const undoStorageKey = `connector-undo:${slug ?? 'unknown'}`

  // Hydrate snapshot + deadline from localStorage so the undo banner
  // survives full browser restarts and is shared across tabs (the storage
  // event listener below keeps tabs in sync in real time).
  const hydrated = useMemo(() => {
    if (typeof window === 'undefined') return { snapshot: null as null | { run: string | null; runsDb: boolean; removed: string[] }, deadline: null as number | null }
    try {
      const raw = window.localStorage.getItem(undoStorageKey)
      if (!raw) return { snapshot: null, deadline: null }
      const parsed = JSON.parse(raw) as { snapshot: { run: string | null; runsDb: boolean; removed: string[] }; deadline: number }
      if (!parsed?.snapshot || typeof parsed.deadline !== 'number') return { snapshot: null, deadline: null }
      if (parsed.deadline <= Date.now()) {
        window.localStorage.removeItem(undoStorageKey)
        return { snapshot: null, deadline: null }
      }
      return { snapshot: parsed.snapshot, deadline: parsed.deadline }
    } catch {
      return { snapshot: null, deadline: null }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [undoSnapshot, setUndoSnapshot] = useState<{ run: string | null; runsDb: boolean; removed: string[] } | null>(hydrated.snapshot)
  const [undoSecondsLeft, setUndoSecondsLeft] = useState(
    hydrated.deadline ? Math.max(0, Math.ceil((hydrated.deadline - Date.now()) / 1000)) : 0,
  )

  const handleRequestReset = useCallback(() => {
    if (!canResetFilters) return
    setResetConfirmOpen(true)
  }, [canResetFilters])

  const handleRestoreSnapshot = useCallback((snapshot: { run: string | null; runsDb: boolean; removed: string[] }) => {
    setSearchParams(prev => {
      const sp = new URLSearchParams(prev)
      if (snapshot.run) sp.set('run', snapshot.run)
      if (snapshot.runsDb) sp.set('runs', 'db')
      return sp
    }, { replace: true })
    setUndoSnapshot(null)
    setUndoSecondsLeft(0)
    toast.success('Filtros restaurados', {
      description: snapshot.removed.join(' e ') + ' reaplicado' + (snapshot.removed.length === 1 ? '' : 's'),
      duration: 2500,
    })
  }, [setSearchParams])

  const handleConfirmReset = useCallback(() => {
    if (!canResetFilters) return
    const snapshot = {
      run: runFilter || null,
      runsDb: dbRunsActive,
      removed: [
        runFilter ? '?run=' : null,
        dbRunsActive ? '?runs=db' : null,
      ].filter(Boolean) as string[],
    }

    setSearchParams(prev => {
      const sp = new URLSearchParams(prev)
      sp.delete('run')
      sp.delete('runs')
      return sp
    }, { replace: true })

    setResetConfirmOpen(false)
    setUndoSnapshot(snapshot)
    setUndoSecondsLeft(Math.round(UNDO_DURATION_MS / 1000))

    toast(`Filtros resetados · ${snapshot.removed.join(' e ')} removido${snapshot.removed.length === 1 ? '' : 's'}`, {
      description: statusFilter !== 'all'
        ? `Default filter restored. Kept: ?status=${statusFilter}. You can undo this below.`
        : 'Default filter restored. You can undo this below.',
      duration: 4000,
      action: {
        label: 'Restore',
        onClick: () => {
          logConnectorEvent({
            connectorSlug: slug ?? 'unknown',
            eventType: 'filters_reset_undone',
            status: 'success',
            message: 'Filter reset undone from the toast',
            metadata: { source: 'toast', restored: snapshot.removed },
          }).catch(() => { /* non-blocking */ })
          handleRestoreSnapshot(snapshot)
        },
      },
    })
  }, [canResetFilters, runFilter, dbRunsActive, statusFilter, setSearchParams, handleRestoreSnapshot, slug])

  // Banner persists across share modal open/close — only the reset confirm
  // dialog (which can re-trigger reset) hides it. The countdown keeps ticking
  // while the share modal is open so the user doesn't lose context.
  const anyDialogOpen = shareOpen || resetConfirmOpen || dismissConfirmOpen
  const undoBannerVisible = Boolean(undoSnapshot) && !resetConfirmOpen

  // Absolute deadline (epoch ms) so manual "Renovar" can simply move it forward
  // without restarting the interval. Pauses by capturing remaining ms when
  // `resetConfirmOpen` flips on, and rebuilds a deadline on flip off.

  const [undoDeadline, setUndoDeadline] = useState<number | null>(hydrated.deadline)
  const [undoPausedMs, setUndoPausedMs] = useState<number | null>(null)

  // Persist snapshot + active deadline so a page reload (and other open tabs)
  // can restore the banner exactly where the user left it. Writes are skipped
  // when the value is sourced from another tab to avoid storage echo loops.
  const skipNextWriteRef = useRef(false)
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (skipNextWriteRef.current) {
      skipNextWriteRef.current = false
      return
    }
    try {
      if (undoSnapshot && undoDeadline !== null) {
        window.localStorage.setItem(undoStorageKey, JSON.stringify({ snapshot: undoSnapshot, deadline: undoDeadline }))
      } else if (!undoSnapshot) {
        window.localStorage.removeItem(undoStorageKey)
      }
    } catch { /* ignore quota errors */ }
  }, [undoSnapshot, undoDeadline, undoStorageKey])

  // Cross-tab sync: react to localStorage changes from other tabs/windows.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onStorage = (e: StorageEvent) => {
      if (e.key !== undoStorageKey || e.storageArea !== window.localStorage) return
      skipNextWriteRef.current = true
      if (!e.newValue) {
        // Cleared in another tab → dismiss locally.
        setUndoSnapshot(null)
        setUndoDeadline(null)
        setUndoPausedMs(null)
        setUndoSecondsLeft(0)
        return
      }
      try {
        const parsed = JSON.parse(e.newValue) as { snapshot: { run: string | null; runsDb: boolean; removed: string[] }; deadline: number }
        if (!parsed?.snapshot || typeof parsed.deadline !== 'number') return
        if (parsed.deadline <= Date.now()) {
          setUndoSnapshot(null)
          setUndoDeadline(null)
          setUndoPausedMs(null)
          setUndoSecondsLeft(0)
          return
        }
        setUndoSnapshot(parsed.snapshot)
        setUndoDeadline(parsed.deadline)
        setUndoPausedMs(null)
        setUndoSecondsLeft(Math.max(0, Math.ceil((parsed.deadline - Date.now()) / 1000)))
      } catch { /* ignore malformed payloads */ }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [undoStorageKey])

  // (Re)build the deadline whenever a new snapshot arrives.
  useEffect(() => {
    if (!undoSnapshot) {
      setUndoDeadline(null)
      setUndoPausedMs(null)
      return
    }
    if (undoDeadline === null && undoPausedMs === null) {
      setUndoDeadline(Date.now() + UNDO_DURATION_MS)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undoSnapshot])

  // Pause when reset-confirm OR dismiss-confirm opens; resume when both close.
  const pauseTTL = resetConfirmOpen || dismissConfirmOpen
  useEffect(() => {
    if (!undoSnapshot) return
    if (pauseTTL) {
      // Capture remaining ms then clear deadline.
      if (undoDeadline !== null) {
        setUndoPausedMs(Math.max(0, undoDeadline - Date.now()))
        setUndoDeadline(null)
      }
    } else if (undoPausedMs !== null) {
      setUndoDeadline(Date.now() + undoPausedMs)
      setUndoPausedMs(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pauseTTL, undoSnapshot])

  // Tick — single interval driven by deadline.
  useEffect(() => {
    if (!undoSnapshot || undoDeadline === null) return
    const compute = () => Math.max(0, Math.ceil((undoDeadline - Date.now()) / 1000))
    setUndoSecondsLeft(compute())
    const tick = setInterval(() => {
      const remaining = compute()
      setUndoSecondsLeft(remaining)
      if (remaining <= 0) {
        clearInterval(tick)
        dismissUndoBanner('expired')
      }
    }, 250)
    return () => clearInterval(tick)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undoSnapshot, undoDeadline])

  // Manual TTL reset — extend deadline back to full duration.
  const resetUndoTTL = useCallback(() => {
    if (!undoSnapshot) return
    if (resetConfirmOpen) {
      setUndoPausedMs(UNDO_DURATION_MS)
    } else {
      setUndoDeadline(Date.now() + UNDO_DURATION_MS)
    }
    setUndoSecondsLeft(Math.round(UNDO_DURATION_MS / 1000))
    logConnectorEvent({
      connectorSlug: slug ?? 'unknown',
      eventType: 'filters_undo_banner_renewed',
      status: 'info',
      message: 'Undo banner timer restarted by hand',
      metadata: { removed: undoSnapshot.removed },
    }).catch(() => { /* non-blocking */ })
    toast.success('Contador reiniciado', {
      description: `You have ${Math.round(UNDO_DURATION_MS / 1000)} more seconds to restore.`,
      duration: 1800,
    })
  }, [undoSnapshot, resetConfirmOpen, slug])

  // Cancel undo if user manually re-applies any of the removed filters.
  useEffect(() => {
    if (!undoSnapshot) return
    if ((undoSnapshot.run && runFilter === undoSnapshot.run) || (undoSnapshot.runsDb && dbRunsActive)) {
      setUndoSnapshot(null)
      setUndoSecondsLeft(0)
    }
  }, [runFilter, dbRunsActive, undoSnapshot])

  // Analytics: track dismiss-confirmation modal lifecycle.
  const logDismissModal = useCallback(
    (phase: 'opened' | 'confirmed' | 'cancelled', source: 'button' | 'shortcut' | 'esc' | 'overlay' | 'shortcut-direct') => {
      logConnectorEvent({
        connectorSlug: slug ?? 'unknown',
        eventType: `filters_undo_dismiss_modal_${phase}`,
        status: 'info',
        message: `Dismiss dialog ${phase} (${source})`,
        metadata: { phase, source, removed: undoSnapshot?.removed ?? [] },
      }).catch(() => { /* non-blocking */ })
    },
    [slug, undoSnapshot],
  )

  const openDismissModal = useCallback((source: 'button' | 'shortcut' | 'esc') => {
    logDismissModal('opened', source)
    setDismissConfirmOpen(true)
  }, [logDismissModal])

  // Centralized dismiss + audit logging helpers.
  const dismissUndoBanner = useCallback((reason: 'manual' | 'esc' | 'expired' | 'restored' | 'reapplied' | 'shortcut-direct') => {
    if (undoSnapshot) {
      logConnectorEvent({
        connectorSlug: slug ?? 'unknown',
        eventType: 'filters_undo_banner_dismissed',
        status: 'info',
        message: `Undo banner dismissed (${reason})`,
        metadata: { reason, removed: undoSnapshot.removed },
      }).catch(() => { /* non-blocking */ })
    }
    setUndoSnapshot(null)
    setUndoSecondsLeft(0)
  }, [undoSnapshot, slug])

  const handleRestoreWithLog = useCallback((snapshot: { run: string | null; runsDb: boolean; removed: string[] }, source: 'button' | 'shortcut' | 'toast') => {
    logConnectorEvent({
      connectorSlug: slug ?? 'unknown',
      eventType: 'filters_reset_undone',
      status: 'success',
      message: `Filter reset undone from ${source}`,
      metadata: { source, restored: snapshot.removed },
    }).catch(() => { /* non-blocking */ })
    handleRestoreSnapshot(snapshot)
  }, [handleRestoreSnapshot, slug])


  // Keyboard shortcuts:
  //  - Ctrl/Cmd+Z → restore snapshot while undo banner is visible
  //  - Esc        → dismiss the undo banner (only when NO modal is open, so
  //                 it never steals Esc from share / reset confirm dialogs)
  useEffect(() => {
    if (!undoBannerVisible || !undoSnapshot) return
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const isEditableTarget = (() => {
        if (!target) return false
        const tag = target.tagName
        const role = target.getAttribute('role')
        return (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable ||
          role === 'textbox' ||
          role === 'combobox' ||
          role === 'searchbox' ||
          target.closest('[contenteditable="true"], [role="textbox"]') !== null
        )
      })()

      // If any modal is open, do not intercept keys — let the dialog own focus/Esc.
      const modalOpen = document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]') !== null
      if (modalOpen) return

      const isUndo = (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')
      if (isUndo) {
        if (isEditableTarget) return
        e.preventDefault()
        handleRestoreWithLog(undoSnapshot, 'shortcut')
        return
      }

      // Shift+Esc → dismiss IMMEDIATELY (power-user shortcut, no modal).
      if (e.key === 'Escape' && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (isEditableTarget) return
        e.preventDefault()
        dismissUndoBanner('shortcut-direct')
        return
      }

      if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (isEditableTarget) return
        e.preventDefault()
        openDismissModal('esc')
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [undoBannerVisible, undoSnapshot, handleRestoreWithLog, dismissUndoBanner])

  const filteredLogs = useMemo(() => {
    let out = logs
    if (statusFilter !== 'all') out = out.filter(l => l.status === statusFilter)
    if (runFilter) {
      out = out.filter(l => {
        const meta = l.metadata as { runId?: string } | null
        return meta?.runId === runFilter
      })
    }
    return out
  }, [logs, statusFilter, runFilter])

  const handleClearLogs = async () => {
    setClearing(true)
    const { error } = await clearLogs()
    setClearing(false)
    if (error) {
      toast.error('We could not clear the history')
    } else {
      toast.success('History cleared')
    }
  }

  // Non-GitHub connectors: real status from the saved (encrypted) key, read via api_credentials_safe.
  // Before, a fake 2 s "connect" showed "connected" that vanished on reload.
  const [savedCredential, setSavedCredential] = useState<{ masked_hint: string | null } | null>(null)
  const credentialSlug = connector && connector.slug !== 'github' ? connector.slug : null
  useEffect(() => {
    if (!user || !credentialSlug) { setSavedCredential(null); return }
    let cancelled = false
    supabase
      .from('api_credentials_safe')
      .select('masked_hint')
      .eq('connector_slug', credentialSlug)
      .maybeSingle()
      .then(({ data }) => { if (!cancelled) setSavedCredential(data ?? null) })
    return () => { cancelled = true }
  }, [user, credentialSlug])

  if (!connector) {
    return (
      <div className={cn("min-h-screen flex items-center justify-center", siteRoot)} style={SITE_FONT}>
        <div className="text-center space-y-4">
          <p className="text-xl font-semibold text-foreground">Connector not found</p>
          <Button onClick={() => navigate('/connectors')}>Back to connectors</Button>
        </div>
      </div>
    )
  }

  const isGitHub = connector.slug === 'github'
  const isStripe = connector.slug === 'stripe'
  const isConnected = isGitHub ? github.isConnected : savedCredential !== null
  const connecting = isGitHub ? github.connecting : false

  const handleConnect = async () => {
    switch (connectorConnectAction(connector)) {
      case 'coming_soon':
        toast.info(`${connector.name} is coming soon.`)
        return
      case 'github':
        github.connect()
        return
      case 'setup':
        // Key-based and Vertal Fluxos apps connect for real on the setup page (provider sign-in or key).
        navigate(connectorSetupPath(connector))
        return
      case 'stripe':
        navigate('/connect')
        return
      default:
        toast.info(`${connector.name} can't be connected from here yet.`)
    }
  }

  const handleDisconnect = async () => {
    if (isGitHub) {
      github.disconnect()
      return
    }
    if (!user) return
    const { error } = await supabase
      .from('api_credentials')
      .delete()
      .eq('user_id', user.id)
      .eq('connector_slug', connector.slug)
    if (error) {
      toast.error(`We could not disconnect ${connector.name}`)
      return
    }
    setSavedCredential(null)
    toast.info(`${connector.name} is disconnected.`)
    logConnectorEvent({
      connectorSlug: connector.slug,
      eventType: 'disconnected',
      message: `${connector.name} disconnected`,
      status: 'info',
    })
  }

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text)
    toast.success('Copied')
  }

  const authLabel: Record<string, string> = {
    oauth: 'OAuth 2.0', api_key: 'API key', webhook: 'Webhook', manual: 'Manual setup',
  }

  const githubProfileUrl = github.connection?.github_username
    ? `https://github.com/${github.connection.github_username}`
    : ''

  return (
    <div className={cn("min-h-screen", siteRoot)} style={SITE_FONT}>
      {/* Header */}
      <div className={cn("border-b sticky top-0 z-10", surface.bar)}>
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => navigate('/connectors')}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div
            className="flex items-center justify-center h-10 w-10 rounded-xl"
            style={{ backgroundColor: `${connector.color}15` }}
          >
            <ConnectorIcon connector={connector} className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <h1 className="text-xl font-semibold tracking-[-0.01em]">{connector.name}</h1>
            <p className="text-xs text-muted-foreground">{authLabel[connector.authType]}</p>
          </div>
          <Badge
            variant={isConnected ? 'default' : 'secondary'}
            className={cn(
              'gap-1.5',
              isConnected && 'bg-primary/15 text-primary border-primary/30'
            )}
          >
            {isConnected ? (
              <><CheckCircle className="h-3 w-3" /> Connected</>
            ) : (
              <><XCircle className="h-3 w-3" /> Not connected</>
            )}
          </Badge>
        </div>
      </div>

      <motion.div
        className="max-w-4xl mx-auto px-4 py-8 space-y-6"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
      >
        {/* Overview */}
        <Card>
          <CardHeader><CardTitle className="text-lg">Overview</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p className="text-muted-foreground">{connector.longDescription}</p>
            <div>
              <h4 className="text-sm font-semibold mb-2 text-foreground">Features</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {connector.features.map(feature => (
                  <div key={feature} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle className="h-3.5 w-3.5 text-primary shrink-0" />
                    {feature}
                  </div>
                ))}
              </div>
            </div>
            {connector.docsUrl && (
              <a href={connector.docsUrl} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
                <ExternalLink className="h-3.5 w-3.5" /> See the docs
              </a>
            )}
          </CardContent>
        </Card>

        {/* Action */}
        <Card>
          <CardHeader><CardTitle className="text-lg">Connection</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {!isConnected && isGitHub && (
              <p className="text-xs text-muted-foreground">
                You sign in with your GitHub account and allow Vertal to read and create repositories for you.
                Prefer to paste a token?{' '}
                <button
                  type="button"
                  className="text-primary hover:underline"
                  onClick={() => navigate('/connectors/github/setup')}
                  data-testid="github-use-token"
                >
                  Advanced: use a token
                </button>
              </p>
            )}
            {!isConnected ? (
              <Button variant="hero" size="lg" onClick={handleConnect} disabled={connecting} className="w-full sm:w-auto">
                {connecting ? (
                  <><Loader2 className="h-4 w-4 animate-spin" /> Connecting…</>
                ) : connector.status === 'coming_soon' ? (
                  <><Clock className="h-4 w-4" /> Coming soon</>
                ) : isGitHub ? (
                  <>Sign in with GitHub</>
                ) : (
                  <>Connect {connector.name}</>
                )}
              </Button>
            ) : (
              <div className="space-y-4">
                {/* GitHub connected info */}
                {isGitHub && github.connection && (
                  <div className="p-4 rounded-xl bg-secondary/50 border border-border space-y-3">
                    <div className="flex items-center gap-3">
                      {github.connection.github_avatar_url && (
                        <img src={github.connection.github_avatar_url} alt="" className="h-10 w-10 rounded-full" />
                      )}
                      <div className="flex-1">
                        <p className="text-sm font-semibold text-foreground">
                          @{github.connection.github_username}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Connected on {new Date(github.connection.connected_at).toLocaleDateString()}
                        </p>
                      </div>
                      <Badge variant="secondary" className="text-[10px]">{github.connection.scope === 'pat' ? 'Token' : 'OAuth'}</Badge>
                    </div>
                    {githubProfileUrl && (
                      <div className="flex items-center gap-2">
                        <code className="flex-1 text-xs bg-background px-3 py-2 rounded-lg border border-border font-mono truncate">
                          {githubProfileUrl}
                        </code>
                        <Button variant="ghost" size="icon" onClick={() => copyToClipboard(githubProfileUrl)}>
                          <Copy className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                <Separator />

                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={handleConnect} disabled={connecting}>
                    <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                    {connecting ? 'Reconnecting…' : 'Reconnect'}
                  </Button>
                  <Button variant="destructive" size="sm" onClick={handleDisconnect}>
                    <Unplug className="h-3.5 w-3.5 mr-1.5" /> Disconnect
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* GitHub Repos */}
        {isGitHub && isConnected && <GitHubReposList />}

        {/* Log Simulator (admin only) */}
        {isAdmin && slug && (
          <LogSimulator
            connectorSlug={slug}
            onRunFilterChange={setRunFilter}
            initialRunId={runFilter}
            dbRunsActive={dbRunsActive}
            onDbRunsActiveChange={setDbRunsActive}
          />
        )}

        {/* Undo banner — persists after toast expires; hidden only by reset confirm dialog. */}
        {undoBannerVisible && undoSnapshot && (() => {
          const totalSeconds = Math.round(UNDO_DURATION_MS / 1000)
          const progressPct = Math.max(0, Math.min(100, (undoSecondsLeft / totalSeconds) * 100))
          const isUrgent = undoSecondsLeft > 0 && undoSecondsLeft <= 5
          const isPaused = resetConfirmOpen || dismissConfirmOpen
          return (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className={cn(
                'rounded-lg border p-3 flex items-center justify-between gap-3 flex-wrap relative overflow-hidden transition-colors',
                isUrgent
                  ? 'border-destructive/40 bg-destructive/5'
                  : 'border-primary/30 bg-primary/5'
              )}
              role="status"
              aria-live="polite"
              data-testid="undo-banner"
              data-paused={isPaused ? 'true' : 'false'}
              data-urgent={isUrgent ? 'true' : 'false'}
              data-seconds-left={undoSecondsLeft}
            >
              {/* Progress bar (TTL visualization) */}
              <div
                className={cn(
                  'absolute bottom-0 left-0 h-0.5',
                  isUrgent ? 'bg-destructive' : 'bg-primary'
                )}
                style={{ width: `${progressPct}%` }}
                aria-hidden
                data-testid="undo-progress-bar"
                data-progress-pct={progressPct}
              />

              <div className="flex items-start gap-2 text-sm flex-1 min-w-0">
                <RotateCcw className={cn('h-4 w-4 mt-0.5 shrink-0', isUrgent ? 'text-destructive' : 'text-primary')} />
                <div className="min-w-0">
                  <div className="font-medium text-foreground flex items-center gap-1.5 flex-wrap">
                    Filters reset. You can undo this.
                    <span
                      className={cn(
                        'font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded border',
                        isUrgent
                          ? 'bg-destructive/10 text-destructive border-destructive/30 animate-pulse'
                          : 'bg-background text-foreground border-border'
                      )}
                      aria-label={`Ends in ${undoSecondsLeft} seconds`}
                      data-testid="undo-counter"
                    >
                      {isPaused ? 'paused' : `${undoSecondsLeft}s`}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span>Removed:</span>
                    {undoSnapshot.run && (
                      <code className="font-mono px-1 py-0.5 rounded bg-destructive/10 text-destructive text-[10px]">
                        ?run={undoSnapshot.run.slice(0, 8)}…
                      </code>
                    )}
                    {undoSnapshot.runsDb && (
                      <code className="font-mono px-1 py-0.5 rounded bg-destructive/10 text-destructive text-[10px]">
                        ?runs=db
                      </code>
                    )}
                    {shareOpen && (
                      <span className="text-[10px] italic text-muted-foreground/70">(still counting while the dialog is open)</span>
                    )}
                    <span className="hidden sm:inline">
                      · shortcuts <kbd className="px-1 py-0.5 rounded border bg-background text-[10px] font-mono">Ctrl/Cmd+Z</kbd>
                      {' '}restore · <kbd className="px-1 py-0.5 rounded border bg-background text-[10px] font-mono">Esc</kbd> dismiss
                      {anyDialogOpen && <span className="ml-1 italic text-muted-foreground/70">· shortcuts paused</span>}
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={resetUndoTTL}
                  className="h-8 text-xs"
                  title={`Restart the timer at ${totalSeconds}s`}
                  data-testid="undo-renew-button"
                  id="undo-renew-button"
                  aria-label="Renew the undo banner timer"
                  aria-keyshortcuts="Control+R"
                >
                  <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                  Renew
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openDismissModal('button')}
                  className="h-8 text-xs"
                  data-testid="undo-dismiss-button"
                  id="undo-dismiss-button"
                  aria-label="Dismiss the undo banner (Esc asks first, Shift+Esc dismisses right away)"
                  aria-keyshortcuts="Escape Shift+Escape"
                  title="Dismiss (Esc asks first, Shift+Esc dismisses right away)"
                >
                  Dismiss
                </Button>
                <Button
                  size="sm"
                  onClick={() => handleRestoreWithLog(undoSnapshot, 'button')}
                  className="h-8 text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                  Restore
                </Button>
              </div>
            </motion.div>
          )
        })()}

        {/* Activity — sempre que houver logs */}
        {(isConnected || logs.length > 0) && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-lg flex items-center gap-2">
                <Activity className="h-4 w-4 text-primary" /> Recent activity
              </CardTitle>
              <div className="flex items-center gap-1">
                {canResetFilters && (() => {
                  const removableCount = (runFilter ? 1 : 0) + (dbRunsActive ? 1 : 0)
                  return (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleRequestReset}
                      className="h-8 text-xs text-muted-foreground hover:text-foreground gap-1.5"
                      title={`Removes ${removableCount} filter${removableCount === 1 ? '' : 's'}: ${[runFilter && '?run=', dbRunsActive && '?runs=db'].filter(Boolean).join(' and ')} (keeps ?status=)`}
                      data-testid="reset-filters-trigger"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset filters
                      <Badge
                        variant="secondary"
                        className="h-4 min-w-4 px-1 text-[10px] leading-none rounded-full bg-primary/15 text-primary border-primary/20"
                      >
                        {removableCount}
                      </Badge>
                    </Button>
                  )
                })()}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleOpenShare}
                  className={cn(
                    'h-8 text-xs',
                    hasActiveSlice ? 'text-primary hover:text-primary' : 'text-muted-foreground'
                  )}
                  title={hasActiveSlice ? 'Copy the URL with the current filters' : 'Copy the page URL (no filters)'}
                >
                  <Share2 className="h-3.5 w-3.5 mr-1.5" />
                  Share filtered view
                  {hasActiveSlice && (
                    <Badge variant="secondary" className="ml-1.5 h-4 px-1 text-[9px] bg-primary/15 text-primary border-primary/30">
                      {[runFilter && 'run', statusFilter !== 'all' && 'status', dbRunsActive && 'database'].filter(Boolean).length}
                    </Badge>
                  )}
                </Button>
                {logs.length > 0 && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive h-8">
                        <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Clear
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Clear the activity log?</AlertDialogTitle>
                        <AlertDialogDescription>
                          All {logs.length} activity entries for <strong>{connector.name}</strong> will be deleted. You cannot undo this.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel disabled={clearing}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={handleClearLogs}
                          disabled={clearing}
                          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                          {clearing ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Trash2 className="h-3.5 w-3.5 mr-1.5" />}
                          Clear all
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {runFilter && (
                <div className="mb-3 flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">Filtrando run:</span>
                  <code className="font-mono text-foreground">{runFilter.slice(0, 8)}…</code>
                  <span className="text-muted-foreground ml-1">({filteredLogs.length} log{filteredLogs.length === 1 ? '' : 's'})</span>
                  <Button
                    variant="ghost" size="sm" className="ml-auto h-6 px-2 text-[11px]"
                    onClick={handleOpenShare}
                  >
                    <Copy className="h-3 w-3 mr-1" /> Copy link
                  </Button>
                  <Button
                    variant="ghost" size="sm" className="h-6 px-2 text-[11px]"
                    onClick={() => setRunFilter(null)}
                  >
                    Clear filter
                  </Button>
                </div>
              )}
              {/* Filter chips */}
              {logs.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-4">
                  {([
                    { value: 'all', label: 'All', count: logs.length },
                    { value: 'success', label: 'Success', count: logs.filter(l => l.status === 'success').length },
                    { value: 'error', label: 'Errors', count: logs.filter(l => l.status === 'error').length },
                    { value: 'warning', label: 'Warnings', count: logs.filter(l => l.status === 'warning').length },
                    { value: 'info', label: 'Info', count: logs.filter(l => l.status === 'info').length },
                  ] as { value: StatusFilter; label: string; count: number }[]).map(f => (
                    <button
                      key={f.value}
                      onClick={() => setStatusFilter(f.value)}
                      className={cn(
                        'px-2.5 py-1 rounded-full text-xs font-medium transition-colors border',
                        statusFilter === f.value
                          ? 'bg-primary/15 text-primary border-primary/30'
                          : 'bg-secondary/50 text-muted-foreground border-border hover:bg-secondary',
                        f.count === 0 && 'opacity-40'
                      )}
                      disabled={f.count === 0 && f.value !== 'all'}
                    >
                      {f.label} <span className="ml-1 opacity-70">{f.count}</span>
                    </button>
                  ))}
                </div>
              )}

              {logsLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading activity…
                </div>
              ) : filteredLogs.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {logs.length === 0 ? 'No activity yet.' : 'No activity for this filter.'}
                </p>
              ) : (
                <div className="space-y-3">
                  {filteredLogs.map((log) => (
                    <div key={log.id} className="flex items-center gap-3 text-sm">
                      <div className={cn(
                        'h-2 w-2 rounded-full shrink-0',
                        log.status === 'success' && 'bg-primary',
                        log.status === 'error' && 'bg-destructive',
                        log.status === 'warning' && 'bg-accent',
                        log.status === 'info' && 'bg-muted-foreground/60',
                      )} />
                      <span className="text-foreground flex-1 truncate">{log.message}</span>
                      <span className="text-xs text-muted-foreground/60 shrink-0">
                        {formatDistanceToNow(new Date(log.created_at), { addSuffix: true })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </motion.div>

      {/* Share preview dialog */}
      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Share2 className="h-4 w-4 text-primary" />
              Share filtered view
            </DialogTitle>
            <DialogDescription>
              Check the filters in the link before you copy it.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Filter chips */}
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-2">
                Filters in the link ({activeFilterChips.length})
              </p>
              {activeFilterChips.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">
                  No filters. The link opens the default connector page.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {activeFilterChips.map(chip => {
                    const removable = chip.key === 'run' || chip.key === 'runs'
                    return (
                      <Badge
                        key={chip.key}
                        variant="secondary"
                        className={cn(
                          'font-mono text-[11px] gap-1',
                          removable
                            ? 'bg-destructive/10 text-destructive border-destructive/30'
                            : 'bg-primary/10 text-primary border-primary/30'
                        )}
                        title={
                          removable
                            ? `Removed by "Reset filters" (?${chip.key}=${chip.value})`
                            : 'Kept after "Reset filters"'
                        }
                      >
                        <span className="opacity-70">{chip.label}=</span>
                        <span>{chip.value}</span>
                        {removable && <RotateCcw className="h-2.5 w-2.5 ml-0.5" />}
                      </Badge>
                    )
                  })}
                </div>
              )}

              {/* Reset filters legend */}
              {canResetFilters && (
                <div className="mt-3 rounded-md border border-destructive/30 bg-destructive/5 p-2.5">
                  <div className="flex items-start gap-2">
                    <RotateCcw className="h-3.5 w-3.5 text-destructive mt-0.5 shrink-0" />
                    <div className="text-[11px] text-foreground/80 leading-relaxed">
                      <span className="font-medium text-destructive">
                        "Reset filters" removes:
                      </span>{' '}
                      {[
                        runFilter && (
                          <code key="run" className="font-mono px-1 py-0.5 rounded bg-destructive/10 text-destructive mx-0.5">
                            ?run={runFilter.slice(0, 8)}…
                          </code>
                        ),
                        dbRunsActive && (
                          <code key="runs" className="font-mono px-1 py-0.5 rounded bg-destructive/10 text-destructive mx-0.5">
                            ?runs=db
                          </code>
                        ),
                      ].filter(Boolean).reduce((acc: any[], el, i, arr) => {
                        acc.push(el)
                        if (i < arr.length - 1) acc.push(<span key={`sep-${i}`}> and </span>)
                        return acc
                      }, [])}
                      {statusFilter !== 'all' && (
                        <>
                          {' '}
                          <span className="text-muted-foreground">
                            · keeps{' '}
                            <code className="font-mono px-1 py-0.5 rounded bg-primary/10 text-primary">
                              ?status={statusFilter}
                            </code>
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* URL preview */}
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-2">
                URL preview
              </p>
              <div className="rounded-md border border-border bg-secondary/40 p-3 font-mono text-[11px] text-foreground break-all">
                {buildShareUrl()}
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2 sm:justify-between items-center">
            <div className="flex items-center gap-2 min-h-[1.5rem] flex-wrap">
              {pasteState !== 'idle' && (
                <Badge
                  variant="secondary"
                  className={cn(
                    'gap-1 text-[11px]',
                    pasteState === 'verified' && 'bg-primary/10 text-primary border-primary/30',
                    pasteState === 'unverified' && 'bg-muted text-muted-foreground border-border',
                    pasteState === 'expired' && 'bg-destructive/10 text-destructive border-destructive/30'
                  )}
                  title={
                    pasteState === 'verified'
                      ? 'Clipboard content checked'
                      : pasteState === 'expired'
                        ? 'The copy check expired. Copy again to check it.'
                        : 'We could not read the clipboard back (permission or focus)'
                  }
                >
                  {pasteState === 'verified' && (<><Check className="h-3 w-3" /> Paste checked</>)}
                  {pasteState === 'unverified' && (<><Copy className="h-3 w-3" /> Copied (not checked)</>)}
                  {pasteState === 'expired' && (<><Clock className="h-3 w-3" /> Check expired</>)}
                </Badge>
              )}
              {pasteState !== 'idle' && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={renewPasteTTL}
                  data-testid="renew-paste-ttl"
                  className="h-6 px-2 text-[10px] gap-1 text-muted-foreground hover:text-foreground"
                  title="Renew the 10-minute check without copying the URL again (Ctrl/Cmd+Shift+R)"
                  aria-keyshortcuts="Control+Shift+R Meta+Shift+R"
                  aria-label="Renew the copy check (Ctrl or Cmd + Shift + R)"
                >
                  <RefreshCw className="h-3 w-3" />
                  Renew
                </Button>
              )}
              {pasteState !== 'idle' && pasteState !== 'expired' && pasteSecondsLeft > 0 && (
                <span
                  className="text-[10px] font-mono text-muted-foreground tabular-nums"
                  title="Time left on the copy check (use Renew to extend it)"
                  aria-label={`Copy check ends in ${formatPasteCountdown(pasteSecondsLeft)}`}
                >
                  ends in {formatPasteCountdown(pasteSecondsLeft)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap justify-end">
            <Button variant="ghost" onClick={() => setShareOpen(false)}>
              Cancel
            </Button>
            <TooltipProvider delayDuration={150}>
              <Tooltip open={justCopied ? false : undefined}>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    onClick={handleCopyOnly}
                  >
                    {justCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 mr-1.5 text-primary" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 mr-1.5" />
                        Copy URL
                      </>
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent
                  side="top"
                  align="center"
                  sideOffset={6}
                  collisionPadding={12}
                  className="max-w-[min(20rem,calc(100vw-2rem))] text-xs leading-snug whitespace-normal break-words"
                >
                  Copies the URL and keeps this dialog open, so you can check it before sharing. Use "Copy and close" to leave.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <Button onClick={handleConfirmCopy}>
              <Copy className="h-3.5 w-3.5 mr-1.5" />
              Copy and close
            </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reset filters confirmation */}
      <AlertDialog open={resetConfirmOpen} onOpenChange={setResetConfirmOpen}>
        <AlertDialogContent data-testid="reset-filters-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <RotateCcw className="h-4 w-4 text-destructive" />
              Reset filters?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm">
                <p>These parameters will be removed from the URL:</p>
                <div className="flex flex-wrap gap-1.5">
                  {runFilter && (
                    <Badge
                      variant="secondary"
                      className="font-mono text-[11px] gap-1 bg-destructive/10 text-destructive border-destructive/30"
                    >
                      <span className="opacity-70">?run=</span>
                      <span>{runFilter.slice(0, 8)}…</span>
                    </Badge>
                  )}
                  {dbRunsActive && (
                    <Badge
                      variant="secondary"
                      className="font-mono text-[11px] gap-1 bg-destructive/10 text-destructive border-destructive/30"
                    >
                      <span>?runs=db</span>
                    </Badge>
                  )}
                </div>
                {statusFilter !== 'all' && (
                  <p className="text-xs text-muted-foreground">
                    Kept:{' '}
                    <code className="font-mono px-1 py-0.5 rounded bg-primary/10 text-primary">
                      ?status={statusFilter}
                    </code>
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  You can undo this with the "Restore" button in the message that shows after you confirm.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="reset-filters-cancel">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmReset} data-testid="reset-filters-confirm">
              <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
              Reset
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Undo banner dismiss confirmation — prevents accidental dismiss.
          TTL is paused while this dialog is open (see pauseTTL effect). */}
      <AlertDialog
        open={dismissConfirmOpen}
        onOpenChange={(next) => {
          // If closing without confirm-button (esc/overlay) → log cancel.
          if (!next && dismissConfirmOpen) {
            logDismissModal('cancelled', 'overlay')
          }
          setDismissConfirmOpen(next)
        }}
      >
        <AlertDialogContent data-testid="undo-dismiss-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <XCircle className="h-4 w-4 text-destructive" />
              Dismiss the undo banner?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>
                  You will no longer be able to restore the removed filters.
                  You cannot undo this.
                </p>
                {undoSnapshot && (
                  <div className="flex flex-wrap gap-1.5">
                    {undoSnapshot.run && (
                      <Badge variant="secondary" className="font-mono text-[11px] gap-1 bg-destructive/10 text-destructive border-destructive/30">
                        <span className="opacity-70">?run=</span>
                        <span>{undoSnapshot.run.slice(0, 8)}…</span>
                      </Badge>
                    )}
                    {undoSnapshot.runsDb && (
                      <Badge variant="secondary" className="font-mono text-[11px] gap-1 bg-destructive/10 text-destructive border-destructive/30">
                        <span>?runs=db</span>
                      </Badge>
                    )}
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  Tip: the timer stays paused. Use <kbd className="px-1 py-0.5 rounded border bg-background text-[10px] font-mono">Shift+Esc</kbd> to dismiss right away without this message.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              data-testid="undo-dismiss-cancel"
              onClick={() => logDismissModal('cancelled', 'button')}
            >
              Keep banner
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="undo-dismiss-confirm-button"
              onClick={() => {
                logDismissModal('confirmed', 'button')
                dismissUndoBanner('manual')
                setDismissConfirmOpen(false)
              }}
            >
              <XCircle className="h-3.5 w-3.5 mr-1.5" />
              Dismiss anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
