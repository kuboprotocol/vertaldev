// LOUCA · Crazy Woman Chat (rota /louca). Rota só existe com VITE_VERTAL_LOUCA; a tela só abre se o servidor liberar
// o usuário (ação "louca"). Reaproveita: modelos da Vertal AI (cadeia do VERTAL Code AI), voz do Vertal Chat (botão
// Ouvir, mesma voz e mesmo preço de sempre), saldo e recarga existentes (/pricing) e o pixel da Vertal (só nome de evento).
// A LOUCA não cobra nada nesta fase: só lê o saldo para o Modo Créditos Baixos.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Loader2, Mic, RotateCcw, Send } from 'lucide-react'
import { AppShell, AppTopBar, PanelHeader, secondaryButton, smallButton, surface } from '@/components/site'
import { LowCreditBanner, PersonaAvatar, PersonaModePicker, ToneSlider } from '@/components/persona-kit/PersonaKit'
import { ChatVoiceReplyButton } from '@/components/vertal-chat/voice/ChatVoice'
import { useAuth } from '@/hooks/useAuth'
import { useDictation } from '@/lib/voice/useDictation'
import { vtrackCustom } from '@/lib/vertalPixel'
import { cn } from '@/lib/utils'
import {
  callLouca, historyForServer, loadChat, loadSettings, type LoucaChatMsg, type LoucaCredit, loucaErrorText, type LoucaReply,
  saveChat, saveSettings, useLoucaAccess,
} from '@/lib/louca/client'
import {
  LOUCA_CLOSING, LOUCA_COVER, LOUCA_MODE_UI, LOUCA_MODES, LOUCA_MOODS, LOUCA_TAGLINE, type LoucaSettings, modeFromSearch,
} from '@/lib/louca/config'

const browserLang = () => (typeof navigator !== 'undefined' ? navigator.language : 'pt-BR')
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)

const GREETING = 'Oi, dono. Sou a LOUCA: um anjo com personalidade de diaba. Eu faço tudo o que você pedir… reclamando, mas faço. Manda.'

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
  const endRef = useRef<HTMLDivElement>(null)
  const base = useRef('')
  const dict = useDictation({ lang: browserLang(), onText: (t) => setText(base.current ? `${base.current} ${t}` : t) })

  useEffect(() => { if (uid) { setMsgs(loadChat(uid)); setSettings((s) => ({ ...loadSettings(uid), mode: s.mode })) } }, [uid])
  useEffect(() => { if (status?.credit !== undefined) setCredit(status.credit) }, [status])
  useEffect(() => { if (uid) saveSettings(uid, settings) }, [uid, settings])
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs.length, busy])

  const professional = settings.mode === 'professional'
  const mode = LOUCA_MODE_UI[settings.mode]
  const set = (p: Partial<LoucaSettings>) => setSettings((s) => ({ ...s, ...p }))

  const send = async (raw?: string) => {
    const content = (raw ?? text).trim()
    if (!content || busy || !uid) return
    const mine: LoucaChatMsg = { id: newId(), role: 'user', content }
    const next = [...msgs, mine]
    setMsgs(next); setText(''); setBusy(true)
    vtrackCustom('LoucaMessage')
    const r = await callLouca<LoucaReply>('chat', {
      messages: historyForServer(next), mode: settings.mode, mood: settings.mood, humor: settings.humor, sarcasm: settings.sarcasm,
      lang: browserLang(), ownerName: (user?.user_metadata?.full_name as string | undefined)?.split(' ')[0],
    })
    setBusy(false)
    const reply: LoucaChatMsg = r.ok && r.data
      ? { id: newId(), role: 'assistant', content: r.data.reply, mood: r.data.mood, mode: r.data.mode, credit: r.data.credit }
      : { id: newId(), role: 'assistant', content: loucaErrorText(r.error), error: true }
    if (r.ok) setCredit(r.data?.credit ?? null)
    const all = [...next, reply]
    setMsgs(all); saveChat(uid, all)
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

        <section className="flex min-h-[70vh] flex-col" aria-label="Conversa com a LOUCA">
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
              <li key={m.id} className="flex justify-end"><p className="max-w-[85%] whitespace-pre-wrap rounded-lg bg-primary/10 px-4 py-3 text-[15px]">{m.content}</p></li>
            ) : (
              <li key={m.id} className="flex gap-3">
                <PersonaAvatar src={LOUCA_MODE_UI[(m.mode as LoucaSettings['mode']) ?? settings.mode]?.img ?? mode.img} />
                <div className="min-w-0 max-w-[85%] space-y-1">
                  <p className={cn('whitespace-pre-wrap rounded-lg px-4 py-3 text-[15px]', m.error ? 'bg-destructive/10 text-destructive' : 'bg-muted/50')}>{m.content}</p>
                  {!m.error && <ChatVoiceReplyButton messageId={m.id} text={m.content} />}
                </div>
              </li>
            ))}
            {busy && <li className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {professional ? 'Trabalhando…' : 'Ela está revirando os olhos e digitando…'}</li>}
          </ol>
          <div ref={endRef} />
          <form className="sticky bottom-0 mt-4 flex items-end gap-2 bg-background pb-2 pt-2" onSubmit={(e) => { e.preventDefault(); void send() }}>
            <textarea aria-label="Mensagem para a LOUCA" rows={2} value={text} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() } }}
              placeholder={professional ? 'Descreva a tarefa…' : 'Fala comigo, dono…'}
              className="min-h-[52px] w-full resize-y rounded-md border border-border/70 bg-background px-3 py-2 text-[15px] outline-none focus:border-primary/70" />
            <button type="button" aria-label={dict.listening ? 'Parar ditado' : 'Falar'} onClick={() => { if (!dict.listening) base.current = text; dict.toggle() }}
              className={cn(secondaryButton, 'h-[52px] px-3', dict.listening && 'text-primary')}><Mic className="h-4 w-4" /></button>
            <button type="submit" aria-label="Enviar" disabled={busy || !text.trim()} className={cn(secondaryButton, 'h-[52px] px-3')}><Send className="h-4 w-4" /></button>
          </form>
        </section>
      </div>
    </AppShell>
  )
}
