// LOUCA · Crazy Woman Chat (rota /louca). Rota só existe com VITE_VERTAL_LOUCA; a tela só abre se o servidor liberar
// o usuário (ação "louca"). Reaproveita: modelos da Vertal AI (cadeia do VERTAL Code AI), voz do Vertal Chat (botão
// Ouvir, mesma voz e mesmo preço de sempre), saldo e recarga existentes (/pricing) e o pixel da Vertal (só nome de evento).
// A LOUCA não cobra nada nesta fase: só lê o saldo para o Modo Créditos Baixos.
// LOUCA → Vibe Code (VERTAL_LOUCA_VIBECODE_*, desligado; só a conta do Laércio): pedido de construir app/site/jogo/código
// (ou o botão "Vibe Code") → ela responde na voz dela e o Vibe Code de sempre constrói (créditos de sempre, projeto novo).
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Code2, ExternalLink, Loader2, Mic, RotateCcw, Send } from 'lucide-react'
import { AppShell, AppTopBar, PanelHeader, secondaryButton, smallButton, surface } from '@/components/site'
import { LowCreditBanner, PersonaAvatar, PersonaModePicker, ToneSlider } from '@/components/persona-kit/PersonaKit'
import { ChatVoiceReplyButton } from '@/components/vertal-chat/voice/ChatVoice'
import { useAuth } from '@/hooks/useAuth'
import { useDictation } from '@/lib/voice/useDictation'
import { vtrackCustom } from '@/lib/vertalPixel'
import { cn } from '@/lib/utils'
import {
  callLouca, historyForServer, loadChat, loadSettings, type LoucaChatMsg, type LoucaCredit, loucaErrorText, type LoucaReply,
  saveChat, saveSettings, useLoucaAccess, type LoucaHandoff, type LoucaVibeCard,
} from '@/lib/louca/client'
import { loucaBuildInVibeCode, loucaVibeHref } from '@/lib/louca/vibe'
import { loucaBuildGame } from '@/lib/louca/game' // GAME_AGENTS
import {
  loucaVibeBusyLine, loucaVibeDoneLine, loucaVibeFailLine, loucaVibeRunningLine, loucaVibeUi,
} from '../../supabase/functions/_shared/louca/vibe'
import {
  LOUCA_CLOSING, LOUCA_COVER, LOUCA_MODE_UI, LOUCA_MODES, LOUCA_MOODS, LOUCA_TAGLINE, type LoucaSettings, modeFromSearch,
} from '@/lib/louca/config'
import { LoucaMediaButton, LoucaMediaStudio, LoucaMessageImage, useLoucaMediaOn } from '@/components/louca/LoucaMediaStudio' // MEDIA_V2
import { LoucaFilesButton, LoucaFilesChips, useLoucaDrop } from '@/components/louca/LoucaFilesBar' // LOUCA_FILES
import { ChatFilesChips } from '@/components/vertal-chat/files/ChatFilesUserMessage' // LOUCA_FILES
import { loucaDefaultFilePrompt, loucaFileIdsForSend, loucaFilesStore, useLoucaFilesOn } from '@/lib/louca/files' // LOUCA_FILES
import type { ChatFileRef } from '../../supabase/functions/_shared/chatFiles/prompt' // LOUCA_FILES
import { VibeNavigatorCard } from '@/components/vibe-code/VibeNavigatorCard' // LOUCA_NAVIGATOR: o mesmo cartão ao vivo do Vibe Code
import { loucaRunNavigator } from '@/lib/louca/navigator' // LOUCA_NAVIGATOR
import type { NavigatorCardData } from '@/lib/navigator/vibeCard' // LOUCA_NAVIGATOR
import type { LoucaNavRequest } from '@/lib/louca/client' // LOUCA_NAVIGATOR

const browserLang = () => (typeof navigator !== 'undefined' ? navigator.language : 'pt-BR')
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)

const GREETING = 'Oi, dono. Sou a LOUCA: um anjo com personalidade de diaba. Eu faço tudo o que você pedir… reclamando, mas faço. Manda.'

/** Cartão do build no Vibe Code: andamento, arquivos e "Abrir no Vibe Code" na mesma aba (WebView do APK, sem pop-up). */
export function LoucaVibeCardView({ card }: { card: LoucaVibeCard }) {
  const ui = loucaVibeUi(card.lang)
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm" data-testid="louca-vibe-card">
      {card.status === 'running'
        ? <span className="flex min-w-0 items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden /><span className="truncate">{card.progress || ui.building}</span></span>
        : <span className="flex min-w-0 items-center gap-2 text-muted-foreground"><Code2 className="h-4 w-4 shrink-0" aria-hidden /><span className="truncate">{card.title || 'Vibe Code'}{card.files ? ` · ${ui.files(card.files)}` : ''}</span></span>}
      {(card.conversationId || card.status !== 'running') && (
        <Link to={loucaVibeHref(card.conversationId)} className={cn(smallButton, 'ml-auto')} data-testid="louca-vibe-open">
          <ExternalLink className="h-3.5 w-3.5" aria-hidden /> {ui.open}
        </Link>
      )}
    </div>
  )
}

/** Aviso do Modo Créditos Baixos: ela larga o teatro e fala direto, com um toque para recarregar (Persona Kit). */
export function LoucaCreditBanner({ credit }: { credit: LoucaCredit | null | undefined }) {
  return <LowCreditBanner credit={credit} testId="louca-low-credit" onTopUp={() => vtrackCustom('LoucaTopUpClick')} />
}

const MODE_OPTIONS = LOUCA_MODES.map((m) => ({ id: m, label: LOUCA_MODE_UI[m].label, hint: LOUCA_MODE_UI[m].hint, img: LOUCA_MODE_UI[m].img }))

export default function LoucaPage() {
  const { access, status } = useLoucaAccess()
  const { user } = useAuth()
  const location = useLocation()
  const uid = user?.id ?? ''
  const [settings, setSettings] = useState<LoucaSettings>(() => ({ ...loadSettings(uid), mode: modeFromSearch(location.search) }))
  const [msgs, setMsgs] = useState<LoucaChatMsg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [credit, setCredit] = useState<LoucaCredit | null>(null)
  const [building, setBuilding] = useState(false)
  const mediaOn = useLoucaMediaOn() // MEDIA_V2
  const [mediaOpen, setMediaOpen] = useState(false) // MEDIA_V2
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const vibeOn = status?.vibeCode === true
  const navOn = status?.navigator === true // LOUCA_NAVIGATOR
  const [navBusy, setNavBusy] = useState(false) // LOUCA_NAVIGATOR
  const filesOn = useLoucaFilesOn(status?.files) // LOUCA_FILES
  const attachments = loucaFilesStore.useItems() // LOUCA_FILES
  const [opening, setOpening] = useState(false) // LOUCA_FILES: esperando os anexos ficarem prontos
  const drop = useLoucaDrop(filesOn) // LOUCA_FILES
  const base = useRef('')
  const dict = useDictation({ lang: browserLang(), onText: (t) => setText(base.current ? `${base.current} ${t}` : t) })

  useEffect(() => { if (uid) { setMsgs(loadChat(uid)); setSettings((s) => ({ ...loadSettings(uid), mode: s.mode })) } }, [uid])
  useEffect(() => { if (status?.credit !== undefined) setCredit(status.credit) }, [status])
  useEffect(() => { if (uid) saveSettings(uid, settings) }, [uid, settings])
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs.length, busy])

  const professional = settings.mode === 'professional'
  const mode = LOUCA_MODE_UI[settings.mode]
  const set = (p: Partial<LoucaSettings>) => setSettings((s) => ({ ...s, ...p }))

  /** Acrescenta/atualiza mensagens sem perder o que chegou durante um build longo. */
  const commit = (fn: (prev: LoucaChatMsg[]) => LoucaChatMsg[]) => setMsgs((prev) => { const all = fn(prev); if (uid) saveChat(uid, all); return all })
  const patchVibe = (id: string, p: Partial<LoucaVibeCard>, content?: string) =>
    commit((prev) => prev.map((m) => (m.id === id && m.vibe ? { ...m, ...(content !== undefined ? { content } : {}), vibe: { ...m.vibe, ...p } } : m)))

  const build = async (h: LoucaHandoff, mode: string) => {
    const id = newId()
    commit((prev) => [...prev, { id, role: 'assistant', mode, content: loucaVibeUi(h.lang).building, vibe: { status: 'running', lang: h.lang } }])
    setBuilding(true)
    vtrackCustom('LoucaVibeHandoff')
    try {
      const hooks = {
        onProgress: (label: string) => patchVibe(id, { progress: label }),
        onConversation: (cid: string) => patchVibe(id, { conversationId: cid }),
      }
      // GAME_AGENTS: jogo → agente de jogos (Game Kit + self-test); fora da allowlist cai na passagem de sempre
      let r = h.game ? await loucaBuildGame(h.prompt, h.lang, hooks) : null
      if (!r || (r as { notAllowed?: boolean }).notAllowed) r = await loucaBuildInVibeCode(h.prompt, h.lang, hooks)
      if (r.stillRunning) patchVibe(id, { status: 'interrupted', conversationId: r.conversationId, progress: undefined }, loucaVibeRunningLine(mode, h.lang))
      else if (!r.ok) patchVibe(id, { status: 'error', conversationId: r.conversationId, progress: undefined }, loucaVibeFailLine(mode, h.lang, r.error ?? ''))
      else patchVibe(id, { status: 'done', conversationId: r.conversationId, title: r.title, files: r.files.length, progress: undefined },
        `${loucaVibeDoneLine(mode, h.lang)}${r.summary ? `\n\n${r.summary.slice(0, 600)}` : ''}`)
    } catch {
      patchVibe(id, { status: 'error', progress: undefined }, loucaVibeFailLine(mode, h.lang, ''))
    } finally {
      setBuilding(false)
    }
  }

  /** LOUCA_NAVIGATOR: o cartão do Vertal Navigator fica na mensagem dela (ao vivo e, no fim, resposta + captura + passos). */
  const patchNav = (id: string, nav: NavigatorCardData) => commit((prev) => prev.map((m) => (m.id === id ? { ...m, nav } : m)))
  const browse = async (id: string, req: LoucaNavRequest) => {
    setNavBusy(true)
    vtrackCustom('LoucaNavigator')
    try { await loucaRunNavigator(req, (c) => patchNav(id, c)) } finally { setNavBusy(false) }
  }

  const send = async (raw?: string, opts?: { vibe?: boolean }) => {
    let content = (raw ?? text).trim()
    const withFiles = filesOn && loucaFilesStore.has() // LOUCA_FILES
    if ((!content && !withFiles) || busy || !uid) return
    let refs: ChatFileRef[] = []
    if (withFiles) {
      // Espera envio/leitura (e a descrição das imagens) antes de mandar; o texto some do campo na hora.
      setText(''); setBusy(true); setOpening(true)
      await loucaFilesStore.wait()
      refs = loucaFilesStore.take()
      setOpening(false)
      if (!content) content = loucaDefaultFilePrompt(refs)
      if (!content) { setBusy(false); return }
    }
    const mine: LoucaChatMsg = { id: newId(), role: 'user', content, ...(refs.length ? { files: refs } : {}) }
    const fileIds = filesOn ? loucaFileIdsForSend(refs, msgs) : []
    const next = [...msgs, mine]
    setMsgs(next); setText(''); setBusy(true)
    vtrackCustom('LoucaMessage')
    const r = await callLouca<LoucaReply>('chat', {
      messages: historyForServer(next), mode: settings.mode, mood: settings.mood, humor: settings.humor, sarcasm: settings.sarcasm,
      lang: browserLang(), ownerName: (user?.user_metadata?.full_name as string | undefined)?.split(' ')[0],
      ...(opts?.vibe && vibeOn ? { vibe: true } : {}),
      ...(fileIds.length ? { files: fileIds } : {}), // LOUCA_FILES
      ...(navOn && !navBusy ? { navigator: true } : {}), // LOUCA_NAVIGATOR: esta tela mostra o cartão do navegador
    })
    setBusy(false)
    const reply: LoucaChatMsg = r.ok && r.data
      ? { id: newId(), role: 'assistant', content: r.data.reply, mood: r.data.mood, mode: r.data.mode, credit: r.data.credit }
      : { id: newId(), role: 'assistant', content: loucaErrorText(r.error), error: true }
    if (r.ok) setCredit(r.data?.credit ?? null)
    const handoff = r.ok && vibeOn ? r.data?.handoff : undefined
    if (handoff && building) {
      commit(() => [...next, reply, { id: newId(), role: 'assistant', mode: r.data?.mode, content: loucaVibeBusyLine(handoff.lang) }])
      return
    }
    const navReq = r.ok && navOn ? r.data?.navigator : undefined // LOUCA_NAVIGATOR
    commit(() => [...next, reply])
    if (navReq) { await browse(reply.id, navReq); return }
    if (handoff) await build(handoff, r.data?.mode ?? settings.mode)
  }

  const vibeButton = () => {
    if (text.trim()) { void send(undefined, { vibe: true }); return }
    setText(loucaVibeUi(browserLang()).prefix)
    inputRef.current?.focus()
  }

  const reset = () => { setMsgs([]); if (uid) saveChat(uid, []) }
  const lastAssistant = useMemo(() => [...msgs].reverse().find((m) => m.role === 'assistant' && !m.error), [msgs])

  if (access === 'checking') {
    return <AppShell><div className="flex justify-center py-24"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Carregando" /></div></AppShell>
  }
  if (access === 'denied' || !uid) {
    return (
      <AppShell topBar={<AppTopBar back={{ to: '/dashboard', label: 'Voltar' }} />}>
        <PanelHeader title="LOUCA" description="A LOUCA ainda não está liberada para esta conta." />
      </AppShell>
    )
  }

  return (
    <AppShell width="wide" topBar={<AppTopBar back={{ to: '/builder', label: 'Vertal Chat' }} />}>
      <div className="grid gap-8 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="space-y-5">
          <div className="flex items-center gap-3 lg:block">
            <img src={LOUCA_COVER} alt="LOUCA, metade diaba e metade anjo" width={300} height={400}
              className="h-24 w-[72px] shrink-0 rounded-md object-cover lg:h-auto lg:w-full" />
            <div className="lg:mt-3">
              <h1 className="text-2xl font-semibold tracking-[-0.02em]">LOUCA</h1>
              <p className="text-sm text-muted-foreground">Crazy Woman Chat · {LOUCA_TAGLINE}</p>
            </div>
          </div>
          <PersonaModePicker label="Modo da LOUCA" value={settings.mode} options={MODE_OPTIONS} onChange={(m) => set({ mode: m })} />
          <div className={cn(surface.card, 'space-y-3 p-4')}>
            <ToneSlider id="louca-humor" label="Humor" value={settings.humor} onChange={(n) => set({ humor: n })} disabled={professional} />
            <ToneSlider id="louca-sarcasm" label="Sarcasmo" value={settings.sarcasm} onChange={(n) => set({ sarcasm: n })} disabled={professional} />
            <label className={cn('flex items-center gap-3 text-sm', professional && 'opacity-50')}>
              <span className="w-24 shrink-0 text-muted-foreground">Humor do dia</span>
              <select value={settings.mood ?? ''} disabled={professional} onChange={(e) => set({ mood: e.target.value || null })}
                className="w-full rounded-md border border-border/70 bg-background px-2 py-1.5" data-testid="louca-mood">
                <option value="">Surpresa (ela escolhe)</option>
                {LOUCA_MOODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
            {professional && <p className="text-xs text-muted-foreground">Modo Profissional: sem piada, só a tarefa bem feita.</p>}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Personagem cômica fictícia. Os apelidos não são diagnósticos. Nada de conteúdo sexual, nada de se passar por pessoas
            reais ou autoridades, nada de assédio. {LOUCA_CLOSING}
          </p>
        </aside>

        <section className={cn('flex min-h-[70vh] flex-col rounded-lg', drop.dragging && 'ring-2 ring-primary/50')} aria-label="Conversa com a LOUCA" {...drop.props}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><PersonaAvatar src={mode.img} size={24} />Modo: <span className="text-foreground">{mode.label}</span>{lastAssistant?.mood ? <> · humor: <span className="text-foreground">{lastAssistant.mood}</span></> : null}</p>
            {msgs.length > 0 && <button type="button" className={smallButton} onClick={reset}><RotateCcw className="h-3.5 w-3.5" aria-hidden /> Nova conversa</button>}
          </div>
          <LoucaCreditBanner credit={credit} />
          <ol className="mt-3 flex-1 space-y-4" data-testid="louca-messages">
            {msgs.length === 0 && (
              <li className="flex gap-3">
                <PersonaAvatar src={mode.img} />
                <p className="rounded-lg bg-muted/50 px-4 py-3 text-[15px]">{GREETING}</p>
              </li>
            )}
            {msgs.map((m) => m.role === 'user' ? (
              <li key={m.id} className="flex flex-col items-end gap-2">
                {m.files?.length ? <ChatFilesChips files={m.files} /> : null}{/* LOUCA_FILES */}
                <p className="max-w-[85%] whitespace-pre-wrap rounded-lg bg-primary/10 px-4 py-3 text-[15px]">{m.content}</p>
              </li>
            ) : (
              <li key={m.id} className="flex gap-3">
                <PersonaAvatar src={LOUCA_MODE_UI[(m.mode as LoucaSettings['mode']) ?? settings.mode]?.img ?? mode.img} />
                <div className="min-w-0 max-w-[85%] space-y-1">
                  {m.image && <LoucaMessageImage image={m.image} title={m.image.promptUsed ?? 'LOUCA'} />}{/* MEDIA_V2 */}
                  <p className={cn('whitespace-pre-wrap rounded-lg px-4 py-3 text-[15px]', m.error ? 'bg-destructive/10 text-destructive' : 'bg-muted/50')}>{m.content}</p>
                  {m.vibe && <LoucaVibeCardView card={m.vibe} />}
                  {m.nav && <VibeNavigatorCard card={m.nav} disabled={navBusy} />}{/* LOUCA_NAVIGATOR */}
                  {!m.error && m.vibe?.status !== 'running' && <ChatVoiceReplyButton messageId={m.id} text={m.content} />}
                </div>
              </li>
            ))}
            {busy && <li className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {opening ? (professional ? 'Lendo os anexos…' : 'Ela está abrindo seus arquivos e já reclamando…') : professional ? 'Trabalhando…' : 'Ela está revirando os olhos e digitando…'}</li>}
          </ol>
          <div ref={endRef} />
          {mediaOn && mediaOpen && <LoucaMediaStudio msgs={msgs} settings={settings} lang={browserLang()} ownerName={(user?.user_metadata?.full_name as string | undefined)?.split(' ')[0]} onClose={() => setMediaOpen(false)} onAppend={(added) => commit((prev) => [...prev, ...added])} />}{/* MEDIA_V2 */}
          <div className="sticky bottom-0 mt-4 bg-background pb-2 pt-2">
          {filesOn && <LoucaFilesChips disabled={busy} />}{/* LOUCA_FILES */}
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void send() }}>
            {filesOn && <LoucaFilesButton disabled={busy} />}{/* LOUCA_FILES */}
            <textarea ref={inputRef} aria-label="Mensagem para a LOUCA" rows={2} value={text} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() } }}
              placeholder={professional ? 'Descreva a tarefa…' : 'Fala comigo, dono…'}
              className="min-h-[52px] w-full resize-y rounded-md border border-border/70 bg-background px-3 py-2 text-[15px] outline-none focus:border-primary/70" />
            {mediaOn && <LoucaMediaButton open={mediaOpen} onToggle={() => setMediaOpen((v) => !v)} />}{/* MEDIA_V2 */}
            <button type="button" aria-label={dict.listening ? 'Parar ditado' : 'Falar'} onClick={() => { if (!dict.listening) base.current = text; dict.toggle() }}
              className={cn(secondaryButton, 'h-[52px] px-3', dict.listening && 'text-primary')}><Mic className="h-4 w-4" /></button>
            {vibeOn && (
              <button type="button" aria-label={loucaVibeUi(browserLang()).button} title={loucaVibeUi(browserLang()).button} data-testid="louca-vibe-button"
                disabled={busy || building} onClick={vibeButton} className={cn(secondaryButton, 'h-[52px] px-3')}>
                <Code2 className="h-4 w-4" />
              </button>
            )}
            <button type="submit" aria-label="Enviar" disabled={busy || (!text.trim() && !(filesOn && attachments.length > 0))} className={cn(secondaryButton, 'h-[52px] px-3')}><Send className="h-4 w-4" /></button>
          </form>
          </div>
        </section>
      </div>
    </AppShell>
  )
}
