// Picucho · agente pessoal na nuvem + Vibe Design, dentro do Vertal Code (rota /picucho e /vertal-code-ai/picucho).
// Rota só existe com VITE_VERTAL_PICUCHO; a tela só abre se o servidor liberar o usuário (ação "picucho").
// Nada aqui cobra, envia ou compra: Vigílias só pesquisam e relatam; o resto pede aprovação.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Download, Loader2, Mic, Monitor, Smartphone, Trash2 } from 'lucide-react'
import { AppShell, AppTopBar, PanelHeader, primaryButton, secondaryButton, smallButton, surface, type } from '@/components/site'
import { ChoiceCards, PICUCHO_APP_URL, PicuchoLogo, SwarmBoardView } from '@/components/picucho/PicuchoParts'
import { useAuth } from '@/hooks/useAuth'
import { useDictation } from '@/lib/voice/useDictation'
import { cn } from '@/lib/utils'
import { callPicucho, generateVertalImage, picuchoErrorText, usePicuchoAccess } from '@/lib/picucho/client'
import { PICUCHO_TAB_LABEL, PICUCHO_TABS, type PicuchoTab, tabFromSearch, vibeHandoffFromHash } from '@/lib/picucho/config'
import {
  designToVibePrompt, elementByPid, exportZip, fillImages, GOTO_MESSAGE, imagePrompts, PICK_MESSAGE, type PicuchoDesign,
  replaceByPid, screenDocument, tagPids,
} from '@/lib/picucho/designDoc'
import { deleteDesign, deleteSpace, listDesigns, listSpaces, newId, type PicuchoSpace, saveDesign, saveSpace, spaceWithData } from '@/lib/picucho/store'
import { runSwarm, type SwarmBoard } from '@/lib/picucho/swarm'
import { sendToVibeCode } from '@/lib/picucho/vibe'
import { createVigilia, listVigilias, previewVigilia, VIGILIA_PREFIX, VIGILIA_TEMPLATES } from '@/lib/picucho/vigilias'
import { callScheduler, type SchedulerTaskView } from '@/lib/chatScheduler/client'
import { fluxosConnectors } from '@/lib/fluxosConnectors'

const field = 'w-full rounded-md border border-border/70 bg-background px-3 py-2 text-[15px] outline-none focus:border-primary/70'
const browserLang = () => (typeof navigator !== 'undefined' ? navigator.language : 'pt-BR')

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

/** Caixa de pedido com microfone (ditado do navegador). */
function PromptBox({ value, onChange, placeholder, rows = 3, label }: { value: string; onChange: (v: string) => void; placeholder: string; rows?: number; label: string }) {
  const base = useRef('')
  const d = useDictation({
    lang: browserLang(),
    onText: (t) => onChange(base.current ? `${base.current} ${t}` : t),
  })
  return (
    <div className="relative">
      <textarea aria-label={label} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={cn(field, 'resize-y pr-11')} />
      <button
        type="button"
        aria-label={d.listening ? 'Parar ditado' : 'Falar o pedido'}
        onClick={() => { if (!d.listening) base.current = value; d.toggle() }}
        className={cn('absolute right-2 top-2 rounded-md p-1.5', d.listening ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}
      >
        <Mic className="h-4 w-4" />
      </button>
    </div>
  )
}

function Notice({ text, tone = 'muted' }: { text: string; tone?: 'muted' | 'error' }) {
  if (!text) return null
  return <p role={tone === 'error' ? 'alert' : 'status'} className={cn('text-sm', tone === 'error' ? 'text-destructive' : 'text-muted-foreground')}>{text}</p>
}

// ─── Agente ─────────────────────────────────────────────────────────────────

interface Plan { kind: 'vigilia' | 'space' | 'design' | 'answer'; title: string; when: string; prompt: string; reply: string; questions: Array<{ q: string; options: string[]; recommended: number }> }

function AgentTab({ go }: { go: (tab: PicuchoTab, prefill?: string) => void }) {
  const [prompt, setPrompt] = useState('')
  const [plan, setPlan] = useState<Plan | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [vig, setVig] = useState<{ title: string; when: string; prompt: string } | null>(null)
  const [preview, setPreview] = useState<string[] | null>(null)
  const [created, setCreated] = useState('')

  const ask = async (text: string) => {
    setBusy(true); setMsg(''); setPlan(null); setPreview(null); setCreated('')
    const r = await callPicucho<{ plan: Plan }>('plan', { prompt: text, lang: browserLang() })
    setBusy(false)
    if (!r.ok || !r.data) return setMsg(picuchoErrorText(r.error))
    setPlan(r.data.plan)
    if (r.data.plan.kind === 'vigilia') setVig({ title: r.data.plan.title, when: r.data.plan.when, prompt: r.data.plan.prompt })
  }

  const review = async () => {
    if (!vig) return
    setBusy(true); setMsg('')
    const r = await previewVigilia({ ...vig, lang: browserLang() })
    setBusy(false)
    if (!r.ok) return setMsg(r.message)
    setPreview([...(r.data.summary ?? []), ...(r.data.warnings ?? [])])
  }
  const create = async () => {
    if (!vig) return
    setBusy(true); setMsg('')
    const r = await createVigilia({ ...vig, lang: browserLang() })
    setBusy(false)
    if (!r.ok) return setMsg(r.message)
    setCreated(`Vigília criada. Ela roda na nuvem mesmo com o app fechado e posta o resultado no Vertal Chat.`)
    setPreview(null)
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <PromptBox label="Pedido para o Picucho" value={prompt} onChange={setPrompt} placeholder="Ex.: me avise todo dia às 8h se o iPhone 16 de 128 GB cair abaixo de R$ 4.500" />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={primaryButton} disabled={busy || !prompt.trim()} onClick={() => ask(prompt)}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Pedir
          </button>
        </div>
        <Notice text={msg} tone="error" />
        {plan && (
          <div className={cn(surface.card, 'space-y-4 p-5')}>
            {plan.reply && <p className="text-[15px] leading-relaxed">{plan.reply}</p>}
            {plan.questions.length > 0 && (
              <ChoiceCards
                disabled={busy}
                cards={plan.questions.map((q) => ({ question: q.q, choices: q.options.map((o, i) => ({ label: o, recommended: i === q.recommended })) }))}
                onPick={(ci, k) => { const next = `${prompt}\n${plan.questions[ci].q} ${plan.questions[ci].options[k]}`; setPrompt(next); void ask(next) }}
              />
            )}
            {plan.kind === 'vigilia' && vig && (
              <div className="space-y-3">
                <p className={type.label}>Vigília proposta</p>
                <input aria-label="Nome da vigília" className={field} value={vig.title} onChange={(e) => setVig({ ...vig, title: e.target.value })} />
                <input aria-label="Quando" className={field} value={vig.when} onChange={(e) => setVig({ ...vig, when: e.target.value })} />
                <textarea aria-label="O que verificar" rows={4} className={field} value={vig.prompt} onChange={(e) => setVig({ ...vig, prompt: e.target.value })} />
                {preview && <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">{preview.map((l, i) => <li key={i}>{l}</li>)}</ul>}
                <div className="flex flex-wrap gap-2">
                  {!preview ? (
                    <button type="button" className={secondaryButton} disabled={busy} onClick={review}>Revisar</button>
                  ) : (
                    <button type="button" className={primaryButton} disabled={busy} onClick={create}>Aprovar e criar vigília</button>
                  )}
                </div>
                <Notice text={created} />
              </div>
            )}
            {plan.kind === 'space' && <button type="button" className={primaryButton} onClick={() => go('spaces', plan.prompt)}>Montar este Space</button>}
            {plan.kind === 'design' && <button type="button" className={primaryButton} onClick={() => go('design', plan.prompt)}>Abrir no Vibe Design</button>}
          </div>
        )}
      </div>
      <aside className={cn(surface.panel, 'h-fit space-y-3 p-5 text-sm')}>
        <p className="font-medium">Como o Picucho trabalha</p>
        <ul className="space-y-2 text-muted-foreground">
          <li>Vigílias rodam na nuvem no horário que você escolher, mesmo com o app fechado.</li>
          <li>Spaces são mini-apps e painéis sobre os seus dados.</li>
          <li>Vibe Design cria telas e protótipos navegáveis.</li>
          <li>Nada é enviado, publicado ou comprado sem a sua aprovação.</li>
        </ul>
      </aside>
    </div>
  )
}

// ─── Vibe Design ────────────────────────────────────────────────────────────

function DesignTab({ uid, prefill }: { uid: string; prefill: string }) {
  const [designs, setDesigns] = useState<PicuchoDesign[]>(() => listDesigns(uid))
  const [current, setCurrent] = useState<PicuchoDesign | null>(() => listDesigns(uid)[0] ?? null)
  const [screen, setScreen] = useState(0)
  const [prompt, setPrompt] = useState(prefill)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState<{ text: string; tone: 'muted' | 'error' }>({ text: '', tone: 'muted' })
  const [picked, setPicked] = useState<{ pid: string; tag: string; text: string } | null>(null)
  const [instruction, setInstruction] = useState('')
  const [mobile, setMobile] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)

  useEffect(() => { if (prefill) setPrompt(prefill) }, [prefill])

  const persist = useCallback((d: PicuchoDesign) => {
    const next = { ...d, updatedAt: Date.now() }
    if (!saveDesign(uid, next)) setMsg({ text: 'O navegador ficou sem espaço; exporte o .zip para não perder.', tone: 'error' })
    setCurrent(next)
    setDesigns(listDesigns(uid))
  }, [uid])

  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return
      const d = e.data as { type?: string; pid?: string; tag?: string; text?: string; screen?: string }
      if (d?.type === PICK_MESSAGE && d.pid) setPicked({ pid: d.pid, tag: d.tag ?? '', text: d.text ?? '' })
      if (d?.type === GOTO_MESSAGE && current) {
        const i = current.screens.findIndex((s) => s.name === d.screen)
        if (i >= 0) { setScreen(i); setPicked(null) }
      }
    }
    window.addEventListener('message', on)
    return () => window.removeEventListener('message', on)
  }, [current])

  const generate = async (rapid: boolean, sameStyle = false) => {
    if (!prompt.trim()) return
    setBusy(rapid ? 'Desenhando a tela…' : 'Desenhando as telas…'); setMsg({ text: '', tone: 'muted' }); setPicked(null)
    const r = await callPicucho<{ design: { style: string; screens: Array<{ name: string; html: string }> } }>('design', {
      prompt, rapid, lang: browserLang(), ...(sameStyle && current ? { style: current.style } : {}),
    })
    setBusy('')
    if (!r.ok || !r.data) return setMsg({ text: picuchoErrorText(r.error), tone: 'error' })
    const screens = r.data.design.screens.map((s) => ({ name: s.name, html: tagPids(s.html) }))
    if (sameStyle && current) {
      const merged = { ...current, screens: [...current.screens, ...screens].slice(0, 12) }
      persist(merged)
      setScreen(current.screens.length)
    } else {
      persist({ id: newId(), title: prompt.slice(0, 60), prompt, style: r.data.design.style, screens, createdAt: Date.now(), updatedAt: Date.now() })
      setScreen(0)
    }
  }

  const applyEdit = async () => {
    if (!current || !picked || !instruction.trim()) return
    const s = current.screens[screen]
    const el = elementByPid(s.html, picked.pid)
    if (!el) return setMsg({ text: 'Esse elemento não existe mais nesta tela.', tone: 'error' })
    setBusy('Mudando o elemento…')
    const r = await callPicucho<{ html: string }>('edit', { element: el, instruction, style: current.style, lang: browserLang() })
    setBusy('')
    if (!r.ok || !r.data) return setMsg({ text: picuchoErrorText(r.error), tone: 'error' })
    const screens = current.screens.map((x, i) => (i === screen ? { ...x, html: replaceByPid(x.html, picked.pid, r.data!.html) } : x))
    persist({ ...current, screens })
    setInstruction('')
  }

  const makeImages = async () => {
    if (!current) return
    const prompts = imagePrompts(current, 3)
    if (!prompts.length) return setMsg({ text: 'Esta tela não tem imagens para gerar.', tone: 'muted' })
    setBusy(`Gerando ${prompts.length} imagem(ns) com o modelo de imagem Vertal…`)
    const map: Record<string, string> = {}
    for (const p of prompts) {
      const img = await generateVertalImage(`${p}. Editorial product photography, natural light, no text.`)
      if (img) map[p] = img
    }
    setBusy('')
    if (!Object.keys(map).length) return setMsg({ text: 'O modelo de imagem não respondeu agora.', tone: 'error' })
    persist({ ...current, screens: current.screens.map((s) => ({ ...s, html: fillImages(s.html, map) })) })
  }

  const toVibe = async () => {
    if (!current) return
    setBusy('Enviando ao Vibe Code (pode levar alguns minutos)…')
    const r = await sendToVibeCode(designToVibePrompt(current), uid, (l) => setBusy(l))
    setBusy('')
    if (!r.ok || !r.href) return setMsg({ text: r.summary || 'O Vibe Code não respondeu agora.', tone: 'error' })
    setMsg({ text: `Virou app no Vibe Code (${r.files.length} arquivo(s)). Projetos salvos também vão para o GitMoon.`, tone: 'muted' })
    window.open(r.href, '_self')
  }

  const s = current?.screens[screen]
  const doc = useMemo(() => (current && s ? screenDocument(current.style, s.html, { editable: true, selected: picked?.pid ?? null, title: s.name }) : ''), [current, s, picked])

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <div className="space-y-4">
        <PromptBox label="Descreva as telas" value={prompt} onChange={setPrompt} rows={5} placeholder="Ex.: app de agendamento para barbearia: início com horários livres, escolha do barbeiro e confirmação" />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={primaryButton} disabled={!!busy || !prompt.trim()} onClick={() => generate(false)}>Gerar telas</button>
          <button type="button" className={secondaryButton} disabled={!!busy || !prompt.trim()} onClick={() => generate(true)} title="Uma tela, o mais rápido possível">Rapid Design</button>
        </div>
        {current && <button type="button" className={cn(secondaryButton, 'w-full')} disabled={!!busy || !prompt.trim()} onClick={() => generate(false, true)}>Nova tela no mesmo estilo</button>}
        {designs.length > 0 && (
          <div>
            <p className={cn(type.label, 'mb-2')}>Seus designs</p>
            <ul className="space-y-1">
              {designs.map((d) => (
                <li key={d.id} className="flex items-center gap-1">
                  <button type="button" onClick={() => { setCurrent(d); setScreen(0); setPicked(null) }} className={cn('min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-left text-sm', current?.id === d.id ? 'bg-muted' : 'hover:bg-muted/60')}>{d.title}</button>
                  <button type="button" aria-label={`Excluir ${d.title}`} onClick={() => { if (confirm(`Excluir "${d.title}"?`)) { deleteDesign(uid, d.id); const rest = listDesigns(uid); setDesigns(rest); if (current?.id === d.id) setCurrent(rest[0] ?? null) } }} className="rounded p-1 text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="min-w-0 space-y-3">
        {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {busy}</p>}
        <Notice text={msg.text} tone={msg.tone} />
        {!current ? (
          <div className={cn(surface.panel, 'p-10 text-center text-muted-foreground')}>Descreva um produto e gere as telas. Clique em qualquer parte de uma tela para pedir uma mudança só nela.</div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {current.screens.map((x, i) => (
                <button key={i} type="button" onClick={() => { setScreen(i); setPicked(null) }} className={cn('rounded-md border px-3 py-1 text-[13px]', i === screen ? 'border-primary/70 text-foreground' : 'border-border/70 text-muted-foreground hover:text-foreground')}>{x.name}</button>
              ))}
              <span className="flex-1" />
              <button type="button" aria-label="Ver no desktop" onClick={() => setMobile(false)} className={cn('rounded p-1.5', !mobile ? 'text-foreground' : 'text-muted-foreground')}><Monitor className="h-4 w-4" /></button>
              <button type="button" aria-label="Ver no celular" onClick={() => setMobile(true)} className={cn('rounded p-1.5', mobile ? 'text-foreground' : 'text-muted-foreground')}><Smartphone className="h-4 w-4" /></button>
            </div>
            <div className={cn('overflow-hidden rounded-[10px] border border-border/70 bg-white', mobile ? 'mx-auto w-[390px] max-w-full' : 'w-full')}>
              <iframe ref={frame} title={`Tela ${s?.name ?? ''}`} sandbox="allow-scripts" srcDoc={doc} className="h-[640px] w-full" />
            </div>
            {picked ? (
              <div className={cn(surface.panel, 'flex flex-col gap-2 p-3 sm:flex-row sm:items-center')}>
                <p className="shrink-0 text-[13px] text-muted-foreground">Selecionado: <span className="hm-measured">&lt;{picked.tag}&gt;</span> {picked.text.slice(0, 40)}</p>
                <input aria-label="Mudança no elemento" className={cn(field, 'flex-1')} value={instruction} onChange={(e) => setInstruction(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && applyEdit()} placeholder="Ex.: deixe este botão maior e escreva 'Agendar agora'" />
                <button type="button" className={smallButton} disabled={!!busy || !instruction.trim()} onClick={applyEdit}>Aplicar</button>
              </div>
            ) : (
              <p className="text-[13px] text-muted-foreground">Clique em um elemento da tela para mudar só ele. Links entre telas funcionam no protótipo.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondaryButton} disabled={!!busy} onClick={makeImages}>Gerar imagens</button>
              <button type="button" className={secondaryButton} disabled={!!busy} onClick={async () => download(`${current.title.replace(/[^\w-]+/g, '-').slice(0, 40) || 'picucho'}.zip`, await exportZip(current))}><Download className="h-4 w-4" aria-hidden /> Exportar .zip</button>
              <button type="button" className={primaryButton} disabled={!!busy} onClick={toVibe}>Transformar em app no Vibe Code</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// ─── Spaces ─────────────────────────────────────────────────────────────────

function SpacesTab({ uid, prefill }: { uid: string; prefill: string }) {
  const [spaces, setSpaces] = useState<PicuchoSpace[]>(() => listSpaces(uid))
  const [current, setCurrent] = useState<PicuchoSpace | null>(() => listSpaces(uid)[0] ?? null)
  const [prompt, setPrompt] = useState(prefill)
  const [data, setData] = useState('')
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState<{ text: string; tone: 'muted' | 'error' }>({ text: '', tone: 'muted' })
  useEffect(() => { if (prefill) setPrompt(prefill) }, [prefill])

  const create = async () => {
    setBusy('Montando o Space…'); setMsg({ text: '', tone: 'muted' })
    const r = await callPicucho<{ html: string }>('space', { prompt, lang: browserLang(), ...(data.trim() ? { data } : url.trim() ? { url } : {}) })
    setBusy('')
    if (!r.ok || !r.data) return setMsg({ text: picuchoErrorText(r.error), tone: 'error' })
    const sp: PicuchoSpace = { id: newId(), title: prompt.slice(0, 60), prompt, html: r.data.html, data, url, createdAt: Date.now(), updatedAt: Date.now() }
    if (!saveSpace(uid, sp)) setMsg({ text: 'O navegador ficou sem espaço; baixe o HTML para não perder.', tone: 'error' })
    setSpaces(listSpaces(uid)); setCurrent(sp)
  }
  const toVibe = async () => {
    if (!current) return
    setBusy('Enviando ao Vibe Code (pode levar alguns minutos)…')
    const r = await sendToVibeCode(`Transforme este Space do Picucho em um app de verdade, mantendo o visual e as funções. Pedido: ${current.prompt}\n\nHTML atual:\n${current.html.slice(0, 12_000)}`, uid, (l) => setBusy(l))
    setBusy('')
    if (!r.ok || !r.href) return setMsg({ text: r.summary || 'O Vibe Code não respondeu agora.', tone: 'error' })
    const next = { ...current, vibeConversationId: r.conversationId, updatedAt: Date.now() }
    saveSpace(uid, next); setCurrent(next); setSpaces(listSpaces(uid))
    window.open(r.href, '_self')
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <div className="space-y-3">
        <PromptBox label="O que o Space deve mostrar" value={prompt} onChange={setPrompt} rows={4} placeholder="Ex.: painel das minhas vendas do mês com total, ticket médio e top 5 produtos" />
        <textarea aria-label="Dados (JSON ou CSV)" rows={4} className={field} value={data} onChange={(e) => setData(e.target.value)} placeholder="Cole aqui os dados (JSON ou CSV). Opcional." />
        <input aria-label="Ou um endereço público com os dados" className={field} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Ou um endereço público (https://…/dados.json)" />
        <button type="button" className={primaryButton} disabled={!!busy || !prompt.trim()} onClick={create}>Criar Space</button>
        <p className="text-[13px] text-muted-foreground">Dados de apps conectados entram pelos Conectores e Vertal Fluxos; nesta versão, cole os dados ou use um endereço público.</p>
        {spaces.length > 0 && (
          <ul className="space-y-1 pt-2">
            {spaces.map((sp) => (
              <li key={sp.id} className="flex items-center gap-1">
                <button type="button" onClick={() => setCurrent(sp)} className={cn('min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-left text-sm', current?.id === sp.id ? 'bg-muted' : 'hover:bg-muted/60')}>{sp.title}</button>
                <button type="button" aria-label={`Excluir ${sp.title}`} onClick={() => { if (confirm(`Excluir "${sp.title}"?`)) { deleteSpace(uid, sp.id); const rest = listSpaces(uid); setSpaces(rest); if (current?.id === sp.id) setCurrent(rest[0] ?? null) } }} className="rounded p-1 text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="min-w-0 space-y-3">
        {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {busy}</p>}
        <Notice text={msg.text} tone={msg.tone} />
        {current ? (
          <>
            <div className="overflow-hidden rounded-[10px] border border-border/70 bg-white">
              <iframe title={`Space ${current.title}`} sandbox="allow-scripts allow-forms" srcDoc={spaceWithData(current.html, current.data)} className="h-[640px] w-full" />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondaryButton} onClick={() => download(`${current.title.replace(/[^\w-]+/g, '-').slice(0, 40) || 'space'}.html`, new Blob([spaceWithData(current.html, current.data)], { type: 'text/html' }))}><Download className="h-4 w-4" aria-hidden /> Baixar HTML</button>
              <button type="button" className={primaryButton} disabled={!!busy} onClick={toVibe}>Tornar app real no Vibe Code</button>
              {current.vibeConversationId && <Link to={`/vibe-code?conversation=${current.vibeConversationId}`} className={secondaryButton}>Abrir no Vibe Code</Link>}
            </div>
          </>
        ) : (
          <div className={cn(surface.panel, 'p-10 text-center text-muted-foreground')}>Um Space é um mini-app ou painel feito na hora sobre os seus dados.</div>
        )}
      </div>
    </div>
  )
}

// ─── Vigílias ───────────────────────────────────────────────────────────────

function VigiliasTab() {
  const [tasks, setTasks] = useState<SchedulerTaskView[]>([])
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState({ title: '', when: 'todo dia às 8h', prompt: '' })
  const [preview, setPreview] = useState<string[] | null>(null)
  const [msg, setMsg] = useState<{ text: string; tone: 'muted' | 'error' }>({ text: '', tone: 'muted' })
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const r = await listVigilias()
    setLoading(false)
    if (!r.ok) setMsg({ text: r.message ?? 'Não consegui ler as vigílias.', tone: 'error' })
    setTasks(r.tasks)
  }, [])
  useEffect(() => { void load() }, [load])

  const review = async () => {
    setBusy(true); setMsg({ text: '', tone: 'muted' })
    const r = await previewVigilia({ ...form, lang: browserLang() })
    setBusy(false)
    if (!r.ok) return setMsg({ text: r.message, tone: 'error' })
    setPreview([...(r.data.summary ?? []), ...(r.data.warnings ?? [])])
  }
  const create = async () => {
    setBusy(true)
    const r = await createVigilia({ ...form, lang: browserLang() })
    setBusy(false)
    if (!r.ok) return setMsg({ text: r.message, tone: 'error' })
    setPreview(null); setForm({ title: '', when: 'todo dia às 8h', prompt: '' })
    setMsg({ text: 'Vigília criada. O resultado aparece no Vertal Chat a cada execução.', tone: 'muted' })
    void load()
  }
  const act = async (t: SchedulerTaskView, what: 'run_now' | 'pause' | 'resume' | 'delete') => {
    if (what === 'delete' && !confirm(`Excluir a vigília "${t.title.replace(VIGILIA_PREFIX, '')}"?`)) return
    setBusy(true)
    const r = what === 'run_now' ? await callScheduler('run_now', { id: t.id })
      : what === 'delete' ? await callScheduler('delete', { id: t.id })
        : await callScheduler('update', { id: t.id, status: what === 'pause' ? 'paused' : 'active' })
    setBusy(false)
    setMsg(r.ok ? { text: what === 'run_now' ? 'Rodando agora; o resultado chega no Vertal Chat.' : 'Feito.', tone: 'muted' } : { text: r.message, tone: 'error' })
    void load()
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
      <div className="space-y-3">
        <p className={type.label}>Modelos</p>
        <div className="flex flex-wrap gap-2">
          {VIGILIA_TEMPLATES.map((t) => (
            <button key={t.label} type="button" onClick={() => { setForm({ title: t.title, when: t.when, prompt: t.prompt }); setPreview(null) }} className="rounded-md border border-border/70 px-3 py-1.5 text-[13px] hover:border-foreground/40">{t.label}</button>
          ))}
        </div>
        <input aria-label="Nome da vigília" className={field} value={form.title} onChange={(e) => { setForm({ ...form, title: e.target.value }); setPreview(null) }} placeholder="Nome (ex.: Preço do iPhone)" />
        <input aria-label="Quando" className={field} value={form.when} onChange={(e) => { setForm({ ...form, when: e.target.value }); setPreview(null) }} placeholder="Quando (ex.: todo dia às 8h)" />
        <PromptBox label="O que verificar" value={form.prompt} onChange={(v) => { setForm({ ...form, prompt: v }); setPreview(null) }} rows={5} placeholder="O que o Picucho deve verificar e relatar" />
        {preview && <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">{preview.map((l, i) => <li key={i}>{l}</li>)}</ul>}
        {!preview ? (
          <button type="button" className={secondaryButton} disabled={busy || !form.title.trim() || !form.prompt.trim()} onClick={review}>Revisar</button>
        ) : (
          <button type="button" className={primaryButton} disabled={busy} onClick={create}>Aprovar e criar vigília</button>
        )}
        <Notice text={msg.text} tone={msg.tone} />
      </div>
      <div className="space-y-3">
        <p className={type.label}>Suas vigílias</p>
        {loading ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Carregando" /> : tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma vigília ainda.</p>
        ) : (
          <ul className="space-y-2">
            {tasks.map((t) => (
              <li key={t.id} className={cn(surface.card, 'p-4')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{t.title.replace(VIGILIA_PREFIX, '')}</p>
                    <p className="text-[13px] text-muted-foreground">{t.when_text}{t.next_run_text ? ` · próxima: ${t.next_run_text}` : ''}</p>
                    {t.last_status && <p className="text-[12px] text-muted-foreground">Última: {t.last_status}{t.last_error ? ` (${t.last_error.slice(0, 80)})` : ''} · {t.run_count} execução(ões)</p>}
                  </div>
                  <span className="hm-measured shrink-0 text-[12px] text-muted-foreground">{t.status === 'active' ? 'ativa' : t.status === 'paused' ? 'pausada' : t.status}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2 text-[13px]">
                  <button type="button" disabled={busy} onClick={() => act(t, 'run_now')} className="rounded-md border border-border/70 px-2.5 py-1 hover:border-foreground/40">Rodar agora</button>
                  <button type="button" disabled={busy} onClick={() => act(t, t.status === 'paused' ? 'resume' : 'pause')} className="rounded-md border border-border/70 px-2.5 py-1 hover:border-foreground/40">{t.status === 'paused' ? 'Retomar' : 'Pausar'}</button>
                  <button type="button" disabled={busy} onClick={() => act(t, 'delete')} className="rounded-md px-2.5 py-1 text-muted-foreground hover:text-destructive">Excluir</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

// ─── Enxame ─────────────────────────────────────────────────────────────────

function SwarmTab() {
  const [task, setTask] = useState('')
  const [board, setBoard] = useState<SwarmBoard | null>(null)
  const running = !!board && board.phase !== 'done' && board.phase !== 'error'
  return (
    <div className="space-y-4">
      <PromptBox label="Tarefa para o enxame" value={task} onChange={setTask} rows={3} placeholder="Ex.: pesquise 5 concorrentes da Vertal Dev e compare preço, público e ponto fraco de cada um" />
      <button type="button" className={primaryButton} disabled={running || !task.trim()} onClick={() => void runSwarm(task, (op, payload) => callPicucho(op, { ...payload, lang: browserLang() }), setBoard)}>Rodar enxame</button>
      <p className="text-[13px] text-muted-foreground">A tarefa é dividida em partes independentes; até 4 agentes trabalham ao mesmo tempo e cada grupo de 2 a 4 tem um verificador. Agente na fila não gasta nada.</p>
      {board && <SwarmBoardView board={board} />}
    </div>
  )
}

// ─── Conectores ─────────────────────────────────────────────────────────────

function ConnectorsTab() {
  const list = fluxosConnectors.slice(0, 60)
  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-[15px] text-muted-foreground">O Picucho usa os mesmos conectores do Vertal Fluxos. Conecte um app uma vez e ele fica disponível para Vigílias, Spaces e o Vertal Chat. Ações que mudam algo sempre pedem a sua aprovação.</p>
      <div className="flex flex-wrap gap-2">
        <Link to="/connectors" className={primaryButton}>Abrir Conectores</Link>
        <Link to="/connectors/gitmoon" className={secondaryButton}>GitMoon</Link>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((c) => (
          <li key={c.slug}>
            <Link to={`/connectors/${c.slug}`} className={cn(surface.cardInteractive, 'block px-4 py-3 text-sm')}>{c.name}</Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ─── Pedido vindo do app Picucho (picucho.vertal.dev) ───────────────────────
// O app próprio não roda o Vibe Code: ele abre esta página com #vibe=<pedido>. Nada roda sozinho; um clique envia.

function VibeHandoff({ uid, text, onDone }: { uid: string; text: string; onDone: () => void }) {
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const send = async () => {
    setBusy('Enviando ao Vibe Code (pode levar alguns minutos)…'); setMsg('')
    const r = await sendToVibeCode(text, uid, (l) => setBusy(l))
    setBusy('')
    if (!r.ok || !r.href) return setMsg(r.summary || 'O Vibe Code não respondeu agora.')
    onDone()
    window.open(r.href, '_self')
  }
  return (
    <div className={cn(surface.card, 'mb-8 space-y-3 p-5')} data-testid="picucho-vibe-handoff">
      <p className="font-medium">O app Picucho mandou um pedido para o Vibe Code</p>
      <p className="line-clamp-3 whitespace-pre-wrap text-sm text-muted-foreground">{text.slice(0, 600)}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={primaryButton} disabled={!!busy} onClick={send}>{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Enviar ao Vibe Code</button>
        <button type="button" className={secondaryButton} disabled={!!busy} onClick={onDone}>Agora não</button>
        {busy && <span className="text-sm text-muted-foreground">{busy}</span>}
      </div>
      <Notice text={msg} tone="error" />
    </div>
  )
}

// ─── Página ─────────────────────────────────────────────────────────────────

export default function PicuchoPage() {
  const access = usePicuchoAccess()
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [tab, setTab] = useState<PicuchoTab>(() => tabFromSearch(location.search))
  const [prefill, setPrefill] = useState<{ design: string; spaces: string }>({ design: '', spaces: '' })
  const [handoff, setHandoff] = useState<string | null>(() => vibeHandoffFromHash(location.hash))
  const clearHandoff = () => { setHandoff(null); navigate({ search: location.search, hash: '' }, { replace: true }) }

  const go = (t: PicuchoTab, text?: string) => {
    if (text && (t === 'design' || t === 'spaces')) setPrefill((p) => ({ ...p, [t]: text }))
    setTab(t)
    navigate({ search: `?tab=${t}` }, { replace: true })
  }

  if (access === 'checking') {
    return <AppShell><div className="flex justify-center py-24"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Carregando" /></div></AppShell>
  }
  if (access === 'denied' || !user?.id) {
    return (
      <AppShell topBar={<AppTopBar back={{ to: '/dashboard', label: 'Voltar' }} />}>
        <PanelHeader title="Picucho" description="O Picucho ainda não está liberado para esta conta." />
      </AppShell>
    )
  }

  return (
    <AppShell width="wide" topBar={<AppTopBar back={{ to: '/vertal-code-ai', label: 'Vertal Code' }} />}>
      <PanelHeader
        title={<span className="sr-only">Picucho</span>}
        icon={<PicuchoLogo size="lg" />}
        description="Seu agente na nuvem: acompanha o que importa, monta painéis sobre os seus dados e desenha telas. Continua trabalhando com o app fechado."
        actions={<a href={PICUCHO_APP_URL} target="_blank" rel="noopener" className={secondaryButton} data-testid="picucho-open-app">Abrir o app Picucho</a>}
      />
      {handoff && <VibeHandoff uid={user.id} text={handoff} onDone={clearHandoff} />}
      <nav aria-label="Seções do Picucho" className="mb-8 flex gap-1 overflow-x-auto border-b border-border/60">
        {PICUCHO_TABS.map((t) => (
          <button key={t} type="button" onClick={() => go(t)} aria-current={tab === t ? 'page' : undefined}
            className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-[15px]', tab === t ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            {PICUCHO_TAB_LABEL[t]}
          </button>
        ))}
      </nav>
      {tab === 'agent' && <AgentTab go={go} />}
      {tab === 'design' && <DesignTab uid={user.id} prefill={prefill.design} />}
      {tab === 'spaces' && <SpacesTab uid={user.id} prefill={prefill.spaces} />}
      {tab === 'vigilias' && <VigiliasTab />}
      {tab === 'swarm' && <SwarmTab />}
      {tab === 'connectors' && <ConnectorsTab />}
    </AppShell>
  )
}
