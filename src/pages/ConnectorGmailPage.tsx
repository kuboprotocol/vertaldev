import { syncFluxosConnection } from '@/lib/automatisch/fluxosSync'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '@/integrations/supabase/client'
import { useAuth } from '@/hooks/useAuth'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { SITE_FONT, siteRoot, surface } from '@/components/site/siteUi'
import { ArrowLeft, Mail, Plus, RefreshCw, Send, Trash2, Inbox, Search, ChevronLeft, ChevronRight, X, Reply, Forward, MessageSquare, MailOpen, Download, ChevronDown, ChevronUp } from 'lucide-react'

interface GmailAccount {
  id: string
  email: string
  display_name: string | null
  avatar_url: string | null
  last_synced_at: string | null
  created_at: string
}

interface GmailMessage {
  id: string
  threadId?: string
  from: string
  subject: string
  snippet: string
  date: string
  labelIds?: string[]
}

interface ThreadMessage {
  id: string
  threadId: string
  snippet: string
  from: string
  to: string
  cc: string
  subject: string
  date: string
  messageIdHeader: string
  references: string
  labelIds: string[]
  bodyText: string
  bodyHtml: string
}

export default function ConnectorGmailPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const [accounts, setAccounts] = useState<GmailAccount[]>([])
  const [loading, setLoading] = useState(true)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<GmailMessage[]>([])
  const [loadingMsgs, setLoadingMsgs] = useState(false)
  const [composeOpen, setComposeOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [composeData, setComposeData] = useState({ to: '', subject: '', body: '' })

  // Busca + paginação
  const PAGE_SIZE = 15
  const [searchQ, setSearchQ] = useState('')
  const [filterFrom, setFilterFrom] = useState('')
  const [filterSubject, setFilterSubject] = useState('')
  const [appliedFilters, setAppliedFilters] = useState<{ q: string; from: string; subject: string }>({ q: '', from: '', subject: '' })
  const [pageTokens, setPageTokens] = useState<string[]>([])
  const [currentToken, setCurrentToken] = useState<string | null>(null)
  const [nextToken, setNextToken] = useState<string | null>(null)
  const [resultEstimate, setResultEstimate] = useState<number>(0)

  // Thread view
  const [threadOpen, setThreadOpen] = useState(false)
  const [threadLoading, setThreadLoading] = useState(false)
  const [threadId, setThreadId] = useState<string | null>(null)
  const [threadMessages, setThreadMessages] = useState<ThreadMessage[]>([])
  const [focusedMsgId, setFocusedMsgId] = useState<string | null>(null)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const [replyMode, setReplyMode] = useState<'reply' | 'forward' | null>(null)
  const [replyDraft, setReplyDraft] = useState({ to: '', subject: '', body: '' })
  const [replying, setReplying] = useState(false)


  useEffect(() => {
    const err = params.get('error')
    const gmail = params.get('gmail')
    const email = params.get('email')
    if (err) toast.error(`We could not connect Gmail: ${err}`)
    if (gmail === 'connected' && email) toast.success(`${email} is connected`)
    if (gmail === 'connected') void syncFluxosConnection('gmail')
    if (err || gmail) {
      const next = new URLSearchParams(params); next.delete('error'); next.delete('gmail'); next.delete('email')
      setParams(next, { replace: true })
    }
  }, [params, setParams])

  const fetchAccounts = async () => {
    if (!user) return
    setLoading(true)
    const { data, error } = await supabase
      .from('gmail_accounts')
      .select('id, email, display_name, avatar_url, last_synced_at, created_at')
      .order('created_at', { ascending: false })
    if (error) toast.error(error.message)
    else {
      setAccounts(data ?? [])
      if (!activeId && data && data.length > 0) setActiveId(data[0].id)
    }
    setLoading(false)
  }

  useEffect(() => { fetchAccounts() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [user])

  const handleConnect = async () => {
    const { data, error } = await supabase.functions.invoke('gmail-oauth-start', {
      body: { returnUrl: '/connectors/gmail', origin: window.location.origin },
    })
    if (error || !data?.url) {
      // Mostra o motivo real que a função devolveu (ex.: credenciais Google não configuradas).
      let code = ''
      try { code = (await (error as { context?: Response })?.context?.json())?.error ?? '' } catch { /* corpo sem JSON */ }
      toast.error(
        code === 'gmail_oauth_not_configured'
          ? 'Gmail connection is not available: Google sign-in is not set up on the server yet.'
          : 'We could not start the Gmail connection. Please try again in a moment.',
      )
      return
    }
    window.location.href = data.url as string
  }

  const fetchMessages = async (
    accountId: string,
    opts: { pageToken?: string | null; filters?: { q: string; from: string; subject: string }; resetPagination?: boolean } = {},
  ) => {
    const filters = opts.filters ?? appliedFilters
    setLoadingMsgs(true); setMessages([])
    const { data, error } = await supabase.functions.invoke('gmail-list-messages', {
      body: {
        accountId, maxResults: PAGE_SIZE,
        q: filters.q || undefined, from: filters.from || undefined, subject: filters.subject || undefined,
        pageToken: opts.pageToken || undefined,
      },
    })
    if (error) {
      toast.error(error.message); setNextToken(null); setResultEstimate(0)
    } else {
      const d = data as { messages?: GmailMessage[]; nextPageToken?: string | null; resultSizeEstimate?: number }
      setMessages(d?.messages ?? [])
      setNextToken(d?.nextPageToken ?? null)
      setResultEstimate(d?.resultSizeEstimate ?? 0)
      if (opts.resetPagination) { setPageTokens([]); setCurrentToken(null) }
    }
    setLoadingMsgs(false)
  }

  // Chave de persistência por usuário+conta — isola filtros entre contas/contextos
  const filtersStorageKey = (accId: string) => `gmail:filters:${user?.id ?? 'anon'}:${accId}`

  const loadStoredFilters = (accId: string): { q: string; from: string; subject: string } => {
    try {
      const raw = localStorage.getItem(filtersStorageKey(accId))
      if (!raw) return { q: '', from: '', subject: '' }
      const parsed = JSON.parse(raw)
      return {
        q: typeof parsed.q === 'string' ? parsed.q : '',
        from: typeof parsed.from === 'string' ? parsed.from : '',
        subject: typeof parsed.subject === 'string' ? parsed.subject : '',
      }
    } catch { return { q: '', from: '', subject: '' } }
  }

  const persistFilters = (accId: string, f: { q: string; from: string; subject: string }) => {
    try {
      if (!f.q && !f.from && !f.subject) localStorage.removeItem(filtersStorageKey(accId))
      else localStorage.setItem(filtersStorageKey(accId), JSON.stringify(f))
    } catch { /* storage indisponível — silencioso */ }
  }

  useEffect(() => {
    if (!activeId) return
    const stored = loadStoredFilters(activeId)
    setSearchQ(stored.q); setFilterFrom(stored.from); setFilterSubject(stored.subject)
    setAppliedFilters(stored)
    setPageTokens([]); setCurrentToken(null)
    fetchMessages(activeId, { pageToken: null, filters: stored, resetPagination: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, user?.id])

  const applyFilters = () => {
    if (!activeId) return
    const next = { q: searchQ.trim(), from: filterFrom.trim(), subject: filterSubject.trim() }
    setAppliedFilters(next)
    persistFilters(activeId, next)
    setPageTokens([]); setCurrentToken(null)
    fetchMessages(activeId, { pageToken: null, filters: next, resetPagination: true })
  }

  const clearFilters = () => {
    setSearchQ(''); setFilterFrom(''); setFilterSubject('')
    const empty = { q: '', from: '', subject: '' }
    setAppliedFilters(empty)
    if (activeId) {
      persistFilters(activeId, empty)
      setPageTokens([]); setCurrentToken(null)
      fetchMessages(activeId, { pageToken: null, filters: empty, resetPagination: true })
    }
  }

  const goNextPage = () => {
    if (!activeId || !nextToken) return
    setPageTokens(prev => [...prev, currentToken ?? ''])
    setCurrentToken(nextToken)
    fetchMessages(activeId, { pageToken: nextToken })
  }

  const goPrevPage = () => {
    if (!activeId || pageTokens.length === 0) return
    const prev = [...pageTokens]
    const target = prev.pop() ?? ''
    setPageTokens(prev)
    const token = target || null
    setCurrentToken(token)
    fetchMessages(activeId, { pageToken: token })
  }

  const hasActiveFilters = appliedFilters.q || appliedFilters.from || appliedFilters.subject
  const pageNumber = pageTokens.length + 1

  // Abre a conversa (thread)
  const openThread = async (msg: GmailMessage) => {
    if (!activeId) return
    const tid = msg.threadId || msg.id
    setThreadId(tid); setThreadOpen(true); setThreadLoading(true); setThreadMessages([])
    setFocusedMsgId(msg.id); setExpandedIds(new Set([msg.id]))
    setReplyMode(null); setReplyDraft({ to: '', subject: '', body: '' })
    const { data, error } = await supabase.functions.invoke('gmail-get-thread', {
      body: { accountId: activeId, threadId: tid },
    })
    if (error) toast.error(error.message)
    else {
      const d = data as { messages?: ThreadMessage[]; threadId?: string }
      setThreadMessages(d?.messages ?? [])
    }
    setThreadLoading(false)
  }

  // Ordena thread por data (asc) — antes/depois claros no painel
  const sortedThread = useMemo(() => {
    const parse = (s: string) => { const t = Date.parse(s); return Number.isFinite(t) ? t : 0 }
    return [...threadMessages].sort((a, b) => parse(a.date) - parse(b.date))
  }, [threadMessages])

  const lastMsg = useMemo(() => sortedThread[sortedThread.length - 1], [sortedThread])

  const toggleExpand = (id: string) => {
    setExpandedIds(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  const expandAll = () => setExpandedIds(new Set(sortedThread.map(m => m.id)))
  const collapseAll = () => setExpandedIds(new Set(focusedMsgId ? [focusedMsgId] : []))

  // ----- Exportação -----
  const downloadBlob = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const csvEscape = (v: string) => `"${(v ?? '').replace(/"/g, '""')}"`

  const exportInboxCsv = () => {
    if (messages.length === 0) { toast.error('Nothing to export'); return }
    const header = ['date', 'from', 'subject', 'snippet', 'unread', 'id', 'threadId']
    const rows = messages.map(m => [
      m.date, m.from, m.subject, m.snippet,
      (m.labelIds ?? []).includes('UNREAD') ? 'true' : 'false',
      m.id, m.threadId ?? '',
    ].map(csvEscape).join(','))
    downloadBlob(`gmail-inbox-${Date.now()}.csv`, [header.join(','), ...rows].join('\n'), 'text/csv;charset=utf-8')
    toast.success(`${messages.length} messages exported`)
  }

  const exportThread = (fmt: 'json' | 'txt') => {
    if (sortedThread.length === 0) return
    const subj = sortedThread[0]?.subject || 'thread'
    const safe = subj.replace(/[^\w.-]+/g, '_').slice(0, 60) || 'thread'
    if (fmt === 'json') {
      downloadBlob(`gmail-${safe}-${Date.now()}.json`,
        JSON.stringify({ threadId, messages: sortedThread }, null, 2), 'application/json')
    } else {
      const txt = sortedThread.map(m => (
        `From: ${m.from}\nTo: ${m.to}${m.cc ? `\nCc: ${m.cc}` : ''}\nDate: ${m.date}\nSubject: ${m.subject}\n\n${m.bodyText || m.snippet}\n\n${'='.repeat(60)}\n`
      )).join('\n')
      downloadBlob(`gmail-${safe}-${Date.now()}.txt`, txt, 'text/plain;charset=utf-8')
    }
    toast.success('Conversation exported')
  }


  const startReply = () => {
    if (!lastMsg) return
    const fromMatch = lastMsg.from.match(/<([^>]+)>/)
    const to = fromMatch ? fromMatch[1] : lastMsg.from
    const subj = lastMsg.subject.startsWith('Re:') ? lastMsg.subject : `Re: ${lastMsg.subject}`
    const quote = `\n\nOn ${lastMsg.date}, ${lastMsg.from} wrote:\n> ${(lastMsg.bodyText || lastMsg.snippet).split('\n').join('\n> ')}`
    setReplyDraft({ to, subject: subj, body: quote })
    setReplyMode('reply')
  }

  const startForward = () => {
    if (!lastMsg) return
    const subj = lastMsg.subject.startsWith('Fwd:') ? lastMsg.subject : `Fwd: ${lastMsg.subject}`
    const fwd = `\n\n---------- Forwarded message ----------\nFrom: ${lastMsg.from}\nDate: ${lastMsg.date}\nSubject: ${lastMsg.subject}\nTo: ${lastMsg.to}\n\n${lastMsg.bodyText || lastMsg.snippet}`
    setReplyDraft({ to: '', subject: subj, body: fwd })
    setReplyMode('forward')
  }

  const submitReply = async () => {
    if (!activeId || !threadId || !lastMsg) return
    setReplying(true)
    const payload: Record<string, unknown> = {
      accountId: activeId, to: replyDraft.to, subject: replyDraft.subject, body: replyDraft.body,
    }
    if (replyMode === 'reply') {
      payload.threadId = threadId
      if (lastMsg.messageIdHeader) payload.inReplyTo = lastMsg.messageIdHeader
      const refs = [lastMsg.references, lastMsg.messageIdHeader].filter(Boolean).join(' ').trim()
      if (refs) payload.references = refs
    }
    const { error } = await supabase.functions.invoke('gmail-send-message', { body: payload })
    setReplying(false)
    if (error) { toast.error(error.message); return }
    toast.success(replyMode === 'forward' ? 'Email forwarded' : 'Reply sent')
    setReplyMode(null); setReplyDraft({ to: '', subject: '', body: '' })
    // Recarrega thread e inbox
    await Promise.all([
      (async () => { const { data } = await supabase.functions.invoke('gmail-get-thread', { body: { accountId: activeId, threadId } }); setThreadMessages((data as { messages?: ThreadMessage[] })?.messages ?? []) })(),
      fetchMessages(activeId, { pageToken: currentToken, filters: appliedFilters }),
    ])
  }

  const handleDisconnect = async (id: string) => {
    if (!confirm('Disconnect this Gmail account?')) return
    const { error } = await supabase.functions.invoke('gmail-disconnect', { body: { accountId: id } })
    if (error) toast.error(error.message)
    else { toast.success('Account disconnected'); if (activeId === id) { setActiveId(null); setMessages([]) } fetchAccounts() }
  }

  const handleSend = async () => {
    if (!activeId) return
    setSending(true)
    const { error } = await supabase.functions.invoke('gmail-send-message', {
      body: { accountId: activeId, ...composeData },
    })
    setSending(false)
    if (error) { toast.error(error.message); return }
    toast.success('Email sent')
    setComposeOpen(false)
    setComposeData({ to: '', subject: '', body: '' })
    fetchMessages(activeId, { pageToken: currentToken, filters: appliedFilters })
  }

  const [togglingId, setTogglingId] = useState<string | null>(null)
  const isUnread = (m: GmailMessage) => (m.labelIds ?? []).includes('UNREAD')

  const toggleRead = async (m: GmailMessage, e?: { stopPropagation: () => void }) => {
    e?.stopPropagation()
    if (!activeId) return
    const markAs = isUnread(m) ? 'read' : 'unread'
    // Optimistic update
    setMessages(prev => prev.map(x => x.id === m.id
      ? { ...x, labelIds: markAs === 'read' ? (x.labelIds ?? []).filter(l => l !== 'UNREAD') : Array.from(new Set([...(x.labelIds ?? []), 'UNREAD'])) }
      : x))
    setTogglingId(m.id)
    const { data, error } = await supabase.functions.invoke('gmail-modify-message', {
      body: { accountId: activeId, messageId: m.id, markAs },
    })
    setTogglingId(null)
    if (error) {
      toast.error(error.message)
      // Revert
      setMessages(prev => prev.map(x => x.id === m.id ? m : x))
      return
    }
    const labels = (data as { labelIds?: string[] })?.labelIds
    if (labels) setMessages(prev => prev.map(x => x.id === m.id ? { ...x, labelIds: labels } : x))
    toast.success(markAs === 'read' ? 'Marked as read' : 'Marked as unread')
  }

  const active = accounts.find(a => a.id === activeId)

  return (
    <div className={cn("min-h-screen", siteRoot)} style={SITE_FONT}>
      <header className={cn("border-b sticky top-0 z-10", surface.bar)}>
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => navigate('/connectors')} aria-label="Back">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="flex-1">
            <h1 className="text-xl font-semibold tracking-[-0.01em] flex items-center gap-2">
              <img src="/connectors/gmail.png" alt="" className="h-5 w-5 object-contain" draggable={false} /> Gmail
            </h1>
            <p className="text-sm text-muted-foreground">Connect your Gmail accounts so the AI can read and send email.</p>
          </div>
          <Button onClick={handleConnect} className="gap-2" data-testid="gmail-connect-btn">
            <Plus className="h-4 w-4" /> Connect account
          </Button>
        </div>
      </header>

      {/* Vertal Webmail: Gmail direto do navegador (client-side, sem servidor da Vertal). Aberto para todos. */}
      <div className="max-w-6xl mx-auto px-4 pt-5">
        <a href="/webmail/" data-testid="gmail-webmail-link" className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm hover:bg-white/[0.06] transition-colors">
          <Mail className="h-4 w-4 shrink-0" />
          <span className="flex-1"><b className="font-semibold">Vertal Webmail</b> · seu Gmail direto do navegador — os e-mails vão do Google para o seu aparelho, sem passar pelos servidores da Vertal.</span>
          <span className="font-medium whitespace-nowrap">Abrir →</span>
        </a>
      </div>

      <main className="max-w-6xl mx-auto px-4 py-6 grid md:grid-cols-[280px_1fr] gap-6">
        <aside className="space-y-2">
          <h2 className="text-[13px] font-medium text-muted-foreground mb-2">Connected accounts</h2>
          {loading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {!loading && accounts.length === 0 && (
            <Card className="border-dashed">
              <CardContent className="py-6 text-center text-sm text-muted-foreground">
                No accounts connected yet. Click "Connect account".
              </CardContent>
            </Card>
          )}
          {accounts.map(a => (
            <button
              key={a.id}
              onClick={() => setActiveId(a.id)}
              data-testid="gmail-account-row"
              className={`w-full text-left p-3 rounded-lg border transition ${activeId === a.id ? 'border-[#C9941A] bg-[#C9941A]/10' : 'border-border hover:border-[#C9941A]/40'}`}
            >
              <div className="flex items-center gap-2">
                {a.avatar_url ? (
                  <img src={a.avatar_url} alt="" className="h-8 w-8 rounded-full" />
                ) : (
                  <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center text-xs font-semibold">
                    {a.email[0]?.toUpperCase()}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{a.display_name ?? a.email}</p>
                  <p className="text-xs text-muted-foreground truncate">{a.email}</p>
                </div>
              </div>
            </button>
          ))}
        </aside>

        <section>
          {!active ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">Choose an account or connect a new one.</CardContent></Card>
          ) : (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Inbox className="h-4 w-4" /> {active.email}
                  <Badge variant="outline" className="ml-2">Google OAuth</Badge>
                </CardTitle>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => fetchMessages(active.id, { pageToken: currentToken, filters: appliedFilters })} disabled={loadingMsgs} className="gap-1">
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingMsgs ? 'animate-spin' : ''}`} /> Refresh
                  </Button>
                  <Button variant="outline" size="sm" onClick={exportInboxCsv} disabled={messages.length === 0} className="gap-1" data-testid="gmail-export-csv" title="Export results as CSV">
                    <Download className="h-3.5 w-3.5" /> CSV
                  </Button>
                  <Dialog open={composeOpen} onOpenChange={setComposeOpen}>
                    <DialogTrigger asChild>
                      <Button size="sm" className="gap-1" data-testid="gmail-compose-btn"><Send className="h-3.5 w-3.5" /> New</Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader><DialogTitle>Send email from {active.email}</DialogTitle></DialogHeader>
                      <div className="space-y-3">
                        <div><Label htmlFor="to">To</Label><Input id="to" type="email" value={composeData.to} onChange={e => setComposeData(d => ({ ...d, to: e.target.value }))} placeholder="name@example.com" /></div>
                        <div><Label htmlFor="subject">Subject</Label><Input id="subject" value={composeData.subject} onChange={e => setComposeData(d => ({ ...d, subject: e.target.value }))} /></div>
                        <div><Label htmlFor="body">Message</Label><Textarea id="body" rows={8} value={composeData.body} onChange={e => setComposeData(d => ({ ...d, body: e.target.value }))} /></div>
                      </div>
                      <DialogFooter>
                        <Button variant="outline" onClick={() => setComposeOpen(false)}>Cancel</Button>
                        <Button onClick={handleSend} disabled={sending || !composeData.to || !composeData.subject || !composeData.body}>{sending ? 'Sending…' : 'Send'}</Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                  <Button variant="ghost" size="sm" onClick={() => handleDisconnect(active.id)} className="gap-1 text-destructive"><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="px-4 py-3 border-b border-border bg-muted/30 space-y-2">
                  <form onSubmit={(e) => { e.preventDefault(); applyFilters() }} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto] gap-2">
                    <div className="relative">
                      <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                      <Input value={searchQ} onChange={e => setSearchQ(e.target.value)} placeholder="Search (Gmail syntax)" className="pl-8 h-9 text-sm" aria-label="Search" />
                    </div>
                    <Input value={filterFrom} onChange={e => setFilterFrom(e.target.value)} placeholder="From" className="h-9 text-sm" aria-label="Filter by sender" />
                    <Input value={filterSubject} onChange={e => setFilterSubject(e.target.value)} placeholder="Subject" className="h-9 text-sm" aria-label="Filter by subject" />
                    <div className="flex gap-1">
                      <Button type="submit" size="sm" className="h-9">Apply</Button>
                      {hasActiveFilters && <Button type="button" variant="ghost" size="sm" className="h-9 px-2" onClick={clearFilters} aria-label="Clear filters"><X className="h-3.5 w-3.5" /></Button>}
                    </div>
                  </form>
                  {hasActiveFilters && (
                    <p className="text-xs text-muted-foreground">
                      Filtros ativos: {[
                        appliedFilters.from && `de "${appliedFilters.from}"`,
                        appliedFilters.subject && `assunto "${appliedFilters.subject}"`,
                        appliedFilters.q && `"${appliedFilters.q}"`,
                      ].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>

                {loadingMsgs ? (
                  <div className="p-8 text-center text-muted-foreground text-sm">Loading emails…</div>
                ) : messages.length === 0 ? (
                  <div className="p-8 text-center text-muted-foreground text-sm">{hasActiveFilters ? 'No emails match these filters.' : 'Your inbox is empty.'}</div>
                ) : (
                  <ul className="divide-y divide-border">
                    {messages.map(m => {
                      const unread = isUnread(m)
                      return (
                        <li key={m.id} className={unread ? 'bg-[#C9941A]/5' : ''}>
                          <div className="flex items-stretch">
                            <button
                              type="button"
                              data-testid="gmail-message-row"
                              onClick={() => openThread(m)}
                              className="flex-1 text-left px-4 py-3 hover:bg-accent/30 transition min-w-0"
                            >
                              <div className="flex items-center justify-between gap-3 mb-1">
                                <p className={`text-sm truncate flex-1 ${unread ? 'font-bold' : 'font-medium'}`}>
                                  {unread && <span className="inline-block w-2 h-2 rounded-full bg-[#C9941A] mr-2 align-middle" aria-label="Unread" />}
                                  {m.from || '(no sender)'}
                                </p>
                                <span className="text-xs text-muted-foreground whitespace-nowrap">{m.date ? new Date(m.date).toLocaleString() : ''}</span>
                              </div>
                              <p className={`text-sm truncate ${unread ? 'font-semibold' : ''}`}>{m.subject || '(no subject)'}</p>
                              <p className="text-xs text-muted-foreground truncate mt-0.5">{m.snippet}</p>
                            </button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-auto self-stretch rounded-none px-3 text-muted-foreground hover:text-[#C9941A]"
                              onClick={(e) => toggleRead(m, e)}
                              disabled={togglingId === m.id}
                              data-testid="gmail-toggle-read"
                              aria-label={unread ? 'Mark as read' : 'Mark as unread'}
                              title={unread ? 'Mark as read' : 'Mark as unread'}
                            >
                              {unread ? <MailOpen className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
                            </Button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}

                {(messages.length > 0 || pageTokens.length > 0) && (
                  <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-muted/20">
                    <p className="text-xs text-muted-foreground">Page {pageNumber} · {messages.length} of about {resultEstimate} {hasActiveFilters ? '(filtered)' : ''}</p>
                    <div className="flex gap-1">
                      <Button variant="outline" size="sm" onClick={goPrevPage} disabled={loadingMsgs || pageTokens.length === 0} className="gap-1 h-8"><ChevronLeft className="h-3.5 w-3.5" /> Previous</Button>
                      <Button variant="outline" size="sm" onClick={goNextPage} disabled={loadingMsgs || !nextToken} className="gap-1 h-8">Next <ChevronRight className="h-3.5 w-3.5" /></Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </section>
      </main>

      {/* Thread dialog */}
      <Dialog open={threadOpen} onOpenChange={(o) => { setThreadOpen(o); if (!o) { setReplyMode(null); setThreadMessages([]); setThreadId(null); setFocusedMsgId(null); setExpandedIds(new Set()) } }}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto" data-testid="gmail-thread-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 flex-wrap">
              <MessageSquare className="h-4 w-4" /> {sortedThread[0]?.subject || 'Conversation'}
              <Badge variant="outline">{sortedThread.length} {sortedThread.length === 1 ? 'message' : 'messages'}</Badge>
              <div className="ml-auto flex items-center gap-1">
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={expandAll} disabled={sortedThread.length === 0}>Expand all</Button>
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={collapseAll} disabled={sortedThread.length === 0}>Collapse all</Button>
                <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={() => exportThread('json')} disabled={sortedThread.length === 0} data-testid="gmail-thread-export-json">
                  <Download className="h-3 w-3" /> JSON
                </Button>
                <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={() => exportThread('txt')} disabled={sortedThread.length === 0} data-testid="gmail-thread-export-txt">
                  <Download className="h-3 w-3" /> TXT
                </Button>
              </div>
            </DialogTitle>
          </DialogHeader>
          {threadLoading ? (
            <div className="py-10 text-center text-muted-foreground text-sm">Loading conversation…</div>
          ) : (
            <div className="space-y-3">
              {sortedThread.length > 1 && (
                <p className="text-xs text-muted-foreground">Sorted by date (oldest first)</p>
              )}
              {sortedThread.map((m, idx) => {
                const isFocused = m.id === focusedMsgId
                const isExpanded = expandedIds.has(m.id)
                const focusedIdx = sortedThread.findIndex(x => x.id === focusedMsgId)
                const position = focusedIdx >= 0
                  ? (idx < focusedIdx ? 'before' : idx > focusedIdx ? 'after' : 'selected')
                  : null
                return (
                  <Card
                    key={m.id}
                    data-testid="gmail-thread-message"
                    className={isFocused ? 'border-[#C9941A] ring-1 ring-[#C9941A]/30' : (idx === sortedThread.length - 1 ? 'border-[#C9941A]/40' : '')}
                  >
                    <button
                      type="button"
                      onClick={() => toggleExpand(m.id)}
                      className="w-full text-left"
                      aria-expanded={isExpanded}
                    >
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs text-muted-foreground tabular-nums">#{idx + 1}</span>
                            {position && (
                              <Badge variant={position === 'selected' ? 'default' : 'outline'} className="text-[11px]">{position}</Badge>
                            )}
                            <p className="text-sm font-medium truncate">{m.from}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs text-muted-foreground whitespace-nowrap">{m.date ? new Date(m.date).toLocaleString() : ''}</span>
                            {isExpanded ? <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground truncate">To: {m.to}{m.cc ? ` · Cc: ${m.cc}` : ''}</p>
                        {!isExpanded && <p className="text-xs text-muted-foreground truncate mt-1">{m.snippet}</p>}
                      </CardHeader>
                    </button>
                    {isExpanded && (
                      <CardContent>
                        <pre className="text-sm whitespace-pre-wrap font-sans">{m.bodyText || m.snippet}</pre>
                      </CardContent>
                    )}
                  </Card>
                )
              })}


              {replyMode === null ? (
                <div className="flex gap-2 pt-2">
                  <Button onClick={startReply} className="gap-1" data-testid="gmail-thread-reply"><Reply className="h-3.5 w-3.5" /> Reply</Button>
                  <Button variant="outline" onClick={startForward} className="gap-1" data-testid="gmail-thread-forward"><Forward className="h-3.5 w-3.5" /> Forward</Button>
                </div>
              ) : (
                <Card data-testid="gmail-reply-form">
                  <CardHeader className="pb-2"><CardTitle className="text-sm">{replyMode === 'reply' ? 'Reply' : 'Forward'}</CardTitle></CardHeader>
                  <CardContent className="space-y-2">
                    <div><Label htmlFor="rto">To</Label><Input id="rto" type="email" value={replyDraft.to} onChange={e => setReplyDraft(d => ({ ...d, to: e.target.value }))} /></div>
                    <div><Label htmlFor="rsubj">Subject</Label><Input id="rsubj" value={replyDraft.subject} onChange={e => setReplyDraft(d => ({ ...d, subject: e.target.value }))} /></div>
                    <div><Label htmlFor="rbody">Message</Label><Textarea id="rbody" rows={8} value={replyDraft.body} onChange={e => setReplyDraft(d => ({ ...d, body: e.target.value }))} /></div>
                    <div className="flex gap-2 justify-end pt-1">
                      <Button variant="outline" onClick={() => { setReplyMode(null); setReplyDraft({ to: '', subject: '', body: '' }) }}>Cancel</Button>
                      <Button onClick={submitReply} disabled={replying || !replyDraft.to || !replyDraft.subject || !replyDraft.body} data-testid="gmail-reply-submit">
                        {replying ? 'Sending…' : (replyMode === 'forward' ? 'Forward' : 'Send reply')}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
