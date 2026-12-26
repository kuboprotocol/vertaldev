// Vertal Chat · extensão — página de conexão (/extension/connect). A pessoa já está logada no vertal.dev; com UM clique
// ela autoriza a extensão. O servidor gera um código de uso único (sem e-mail) e a extensão troca esse código por uma
// sessão PRÓPRIA. Nada de senha passa por aqui. Front desligado sem VITE_VERTAL_CHAT_EXTENSION; servidor decide quem pode.
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import { functionUrl } from '@/lib/vertalCodeAi/client'
import { useAuth } from '@/hooks/useAuth'
import { CONNECT_TEXT, connectLang, EXT_MSG, readNonce } from '@/lib/vertalChatExtension/config'

type Phase = 'checking' | 'not_allowed' | 'ready' | 'working' | 'done' | 'failed'

async function callExt(op: string): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, status: 401, data: {} }
  try {
    const r = await fetch(functionUrl(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'chat_extension', op }),
    })
    const d = (await r.json().catch(() => ({}))) as Record<string, unknown>
    return { ok: r.ok, status: r.status, data: d }
  } catch {
    return { ok: false, status: 0, data: {} }
  }
}

export default function VertalChatExtensionConnectPage() {
  const { user } = useAuth()
  const t = CONNECT_TEXT[connectLang(typeof navigator !== 'undefined' ? navigator.language : 'pt')]
  const nonce = useMemo(() => readNonce(typeof window !== 'undefined' ? window.location.search : ''), [])
  const [phase, setPhase] = useState<Phase>('checking')
  const [extensionSeen, setExtensionSeen] = useState(false)
  const [searched, setSearched] = useState(false)
  const pending = useRef(false)

  useEffect(() => {
    document.title = `${t.title} · Vertal`
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex'
    document.head.appendChild(meta)
    return () => { meta.remove() }
  }, [t.title])

  useEffect(() => {
    void callExt('status').then((r) => setPhase(r.ok ? 'ready' : 'not_allowed'))
  }, [])

  useEffect(() => {
    if (!nonce) return
    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== window || ev.origin !== window.location.origin) return
      const d = ev.data as { source?: string; type?: string; nonce?: string; ok?: boolean } | null
      if (!d || d.source !== 'vertal-chat-extension' || d.nonce !== nonce) return
      if (d.type === EXT_MSG.hello) setExtensionSeen(true)
      if (d.type === EXT_MSG.paired && pending.current) {
        pending.current = false
        setPhase(d.ok ? 'done' : 'failed')
      }
    }
    window.addEventListener('message', onMsg)
    window.postMessage({ source: 'vertal-dev', type: EXT_MSG.ping, nonce }, window.location.origin)
    const again = window.setTimeout(() => window.postMessage({ source: 'vertal-dev', type: EXT_MSG.ping, nonce }, window.location.origin), 1200)
    const giveUp = window.setTimeout(() => setSearched(true), 3500)
    return () => { window.removeEventListener('message', onMsg); window.clearTimeout(again); window.clearTimeout(giveUp) }
  }, [nonce])

  const connect = async () => {
    if (!nonce || !extensionSeen) return
    setPhase('working')
    const r = await callExt('pair')
    const tokenHash = String(r.data.tokenHash ?? '')
    if (!r.ok || !tokenHash) { setPhase(r.status === 404 ? 'not_allowed' : 'failed'); return }
    pending.current = true
    window.postMessage({ source: 'vertal-dev', type: EXT_MSG.pair, nonce, tokenHash }, window.location.origin)
    window.setTimeout(() => { if (pending.current) { pending.current = false; setPhase('failed') } }, 20_000)
  }

  const body = (() => {
    if (phase === 'checking') return <p className="text-sm text-neutral-400">{t.waiting}</p>
    if (phase === 'not_allowed') return <p className="text-sm text-neutral-300">{t.notAllowed}</p>
    if (!nonce || (!extensionSeen && phase === 'ready')) return <p className="text-sm text-neutral-300" data-testid="ext-missing">{nonce && !searched ? t.waiting : t.noExtension}</p>
    if (phase === 'done') return <p className="text-sm text-emerald-300" data-testid="ext-done">{t.done}</p>
    if (phase === 'failed') return <p className="text-sm text-rose-300">{t.failed}</p>
    return (
      <div className="flex flex-col gap-3 sm:flex-row">
        <button type="button" onClick={() => void connect()} disabled={phase === 'working'} data-testid="ext-connect"
          className="rounded-full bg-white px-5 py-2.5 text-sm font-medium text-neutral-950 transition hover:bg-neutral-200 disabled:opacity-60">
          {phase === 'working' ? t.working : t.connect}
        </button>
        <button type="button" onClick={() => window.close()} className="rounded-full px-5 py-2.5 text-sm text-neutral-300 hover:text-white">
          {t.cancel}
        </button>
      </div>
    )
  })()

  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-950 px-6 text-neutral-100">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.03] p-8 shadow-2xl">
        <img src="/vertal-dev-logo-square.webp" alt="" className="mb-6 h-10 w-10 rounded-xl" />
        <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-neutral-400">{t.lead}</p>
        {user?.email && <p className="mt-5 text-xs uppercase tracking-wider text-neutral-500">{t.account}</p>}
        {user?.email && <p className="text-sm text-neutral-200">{user.email}</p>}
        <div className="mt-7">{body}</div>
        <p className="mt-8 text-xs text-neutral-500">{t.revoke}</p>
      </section>
    </main>
  )
}
