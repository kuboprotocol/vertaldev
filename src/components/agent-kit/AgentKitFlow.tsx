// Vertal Agent Kit · fluxo guiado: pedido → cartões de escolha (com a opção recomendada) → criar.
// Criar = app do agente + agent.json num projeto NOVO → GitMoon → Vertal.app Pages → vigília no Agendador.
// Nada aqui cobra, envia ou compra. A vigília nasce com send_to vazio e sem ação em apps; o resto pede aprovação.
import { useEffect, useMemo, useState } from 'react'
import { Check, ExternalLink, Loader2, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import { primaryButton, secondaryButton, smallButton } from '@/components/site'
import {
  agentKitErrorText, agentKitStatus, type AgentInput, type AgentKitStatus, type AgentSpec, type AgentVigilia, callAgentKit,
  createAgentVigilia, runAgentNow,
} from '@/lib/agentKit/client'

const field = 'w-full rounded-md border border-border/70 bg-background px-3 py-2 text-[14px] outline-none focus:border-primary/70'
const browserLang = () => (typeof navigator !== 'undefined' ? navigator.language : 'pt-BR')

export const STARTERS: Array<{ id: string; label: string; prompt: string }> = [
  { id: 'picucho', label: 'Assistente pessoal (como o Picucho)', prompt: 'Crie um agente assistente pessoal como o Picucho que me manda o resumo do dia com o que precisa da minha atenção' },
  { id: 'watcher', label: 'Vigia de preço', prompt: 'Crie um agente que vigia o preço de um produto e me avisa quando baixar' },
  { id: 'news', label: 'Resumo de notícias', prompt: 'Crie um agente que me manda as notícias mais importantes de um tema todo dia' },
  { id: 'leads', label: 'Caçador de clientes', prompt: 'Crie um agente que encontra empresas de um nicho na minha cidade que podem virar clientes' },
]

interface PlanData { draft: AgentSpec; missing: AgentInput[]; recommended: { schedule: string; approvals: string } }
export interface CreateData {
  agent: AgentSpec
  projectId: string
  links: { runUrl: string; vibeUrl: string; pageUrl: string | null }
  gitmoon: { ok: boolean; url?: string | null; repository?: string | null; error?: string | null }
  page: { ok: boolean; url?: string; error?: string }
  vigilia: AgentVigilia
}
type Step = 'ask' | 'planning' | 'cards' | 'creating' | 'done'
type Progress = { app: 'wait' | 'ok' | 'fail'; vigilia: 'wait' | 'ok' | 'fail' | 'skip' }

function Chip({ on, recommended, onClick, children, testId }: { on: boolean; recommended?: boolean; onClick: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-left text-[13px] transition-colors',
        on ? 'border-primary/80 bg-primary/10 text-foreground' : 'border-border/70 text-foreground/85 hover:border-foreground/40',
      )}
    >
      {on && <Check className="h-3.5 w-3.5" aria-hidden />}
      {children}
      {recommended && <span className="text-[11px] font-medium text-primary">recomendado</span>}
    </button>
  )
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[10px] border border-border/70 bg-card/40 p-3">
      <p className="mb-2 text-sm font-medium text-foreground">{title}</p>
      {children}
    </div>
  )
}

export function AgentKitFlow({ initialPrompt = '', onCreated, compact = false }: { initialPrompt?: string; onCreated?: (d: CreateData) => void; compact?: boolean }) {
  const [status, setStatus] = useState<AgentKitStatus | null>(null)
  const [prompt, setPrompt] = useState(initialPrompt)
  const [step, setStep] = useState<Step>('ask')
  const [error, setError] = useState('')
  const [plan, setPlan] = useState<PlanData | null>(null)
  const [spec, setSpec] = useState<AgentSpec | null>(null)
  const [progress, setProgress] = useState<Progress>({ app: 'wait', vigilia: 'wait' })
  const [result, setResult] = useState<CreateData | null>(null)
  const [taskId, setTaskId] = useState<string | null>(null)
  const [run, setRun] = useState<{ busy: boolean; text: string }>({ busy: false, text: '' })

  useEffect(() => { void agentKitStatus().then(setStatus) }, [])

  const doPlan = async (text: string) => {
    const p = text.trim()
    if (!p) return
    setError('')
    setStep('planning')
    const r = await callAgentKit<PlanData>('plan', { prompt: p, lang: browserLang() })
    if (!r.ok || !r.data) { setError(agentKitErrorText(r.error)); setStep('ask'); return }
    setPlan(r.data)
    setSpec(r.data.draft)
    setStep('cards')
  }

  // Pedido que chegou do chat/Vibe Code: já vai direto para os cartões.
  useEffect(() => { if (initialPrompt.trim()) void doPlan(initialPrompt) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const missing = useMemo(() => (spec ? spec.inputs.filter((i) => !i.value.trim() && spec.runPrompt.includes(`{${i.key}}`)) : []), [spec])

  const create = async () => {
    if (!spec || missing.length) return
    setError('')
    setStep('creating')
    setProgress({ app: 'wait', vigilia: 'wait' })
    const r = await callAgentKit<CreateData>('create', { spec })
    if (!r.ok || !r.data) { setError(agentKitErrorText(r.error)); setProgress({ app: 'fail', vigilia: 'skip' }); setStep('cards'); return }
    const d = r.data
    setResult(d)
    setProgress({ app: 'ok', vigilia: 'wait' })
    const v = await createAgentVigilia(d.vigilia, d.agent.lang)
    setTaskId(v.task?.id ?? null)
    setProgress({ app: 'ok', vigilia: v.ok ? 'ok' : 'fail' })
    if (!v.ok) setError(v.message ?? 'Não consegui criar a vigília no Agendador.')
    setStep('done')
    onCreated?.(d)
  }

  const runNow = async () => {
    if (!taskId) return
    setRun({ busy: true, text: '' })
    const r = await runAgentNow(taskId)
    setRun({ busy: false, text: r.ok ? (r.text ?? 'Rodou. O resultado também está no Vertal Chat.') : (r.message ?? 'Não rodou desta vez.') })
  }

  const set = (patch: Partial<AgentSpec>) => setSpec((s) => (s ? { ...s, ...patch } : s))
  const setInput = (key: string, value: string) => setSpec((s) => (s ? { ...s, inputs: s.inputs.map((i) => (i.key === key ? { ...i, value } : i)) } : s))
  const toggleTool = (id: string) => setSpec((s) => {
    if (!s) return s
    const has = s.tools.includes(id as AgentSpec['tools'][number])
    const tools = has ? s.tools.filter((t) => t !== id) : [...s.tools, id as AgentSpec['tools'][number]]
    return { ...s, tools: tools.length ? tools : s.tools }
  })

  return (
    <div className={cn('space-y-4', compact && 'text-[14px]')} data-testid="agent-kit-flow">
      {step === 'ask' && (
        <div className="space-y-3">
          <label className="block text-sm font-medium" htmlFor="agent-kit-prompt">O que o seu agente faz?</label>
          <textarea
            id="agent-kit-prompt"
            data-testid="agent-kit-prompt"
            className={cn(field, 'min-h-[84px]')}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ex.: crie um agente que vigia o preço de um produto e me avisa"
          />
          <div className="flex flex-wrap gap-2">
            {STARTERS.map((s) => (
              <Chip key={s.id} on={false} recommended={s.id === 'picucho' && !prompt} onClick={() => setPrompt(s.prompt)} testId={`agent-kit-starter-${s.id}`}>{s.label}</Chip>
            ))}
          </div>
          <button type="button" className={primaryButton} disabled={!prompt.trim()} onClick={() => void doPlan(prompt)} data-testid="agent-kit-plan">Continuar</button>
        </div>
      )}

      {step === 'planning' && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Montando o rascunho do agente…</p>
      )}

      {(step === 'cards' || step === 'creating') && spec && (
        <div className="space-y-3" data-testid="agent-kit-cards">
          <Card title="Nome e objetivo">
            <input className={cn(field, 'mb-2')} value={spec.name} onChange={(e) => set({ name: e.target.value.slice(0, 60) })} aria-label="Nome do agente" data-testid="agent-kit-name" />
            <textarea className={cn(field, 'min-h-[56px]')} value={spec.goal} onChange={(e) => set({ goal: e.target.value.slice(0, 400) })} aria-label="Objetivo do agente" />
          </Card>
          {spec.inputs.length > 0 && (
            <Card title="O que o agente precisa saber">
              <div className="space-y-2">
                {spec.inputs.map((i) => (
                  <label key={i.key} className="block text-[13px]">
                    <span className="mb-1 block text-muted-foreground">{i.label}{missing.some((m) => m.key === i.key) && <span className="text-primary"> · falta preencher</span>}</span>
                    <input className={field} value={i.value} placeholder={i.placeholder} onChange={(e) => setInput(i.key, e.target.value.slice(0, 300))} data-testid={`agent-kit-input-${i.key}`} />
                  </label>
                ))}
              </div>
            </Card>
          )}
          <Card title="Ferramentas Vertal que ele usa">
            <div className="flex flex-wrap gap-2">
              {(status?.tools ?? []).map((t) => (
                <Chip key={t.id} on={spec.tools.includes(t.id as AgentSpec['tools'][number])} recommended={plan?.draft.tools.includes(t.id as AgentSpec['tools'][number])} onClick={() => toggleTool(t.id)} testId={`agent-kit-tool-${t.id}`}>{t.label}</Chip>
              ))}
            </div>
            {spec.tools.includes('fluxos') && <p className="mt-2 text-[12px] text-muted-foreground">Conecte os apps uma vez em <a className="underline" href="/connectors">Conectores</a>; o agente só lê. Mudar algo pede aprovação.</p>}
            <p className="mt-2 text-[12px] text-muted-foreground">Sempre incluídos: app guardado no GitMoon, página no Vertal.app e login com a conta Vertal.</p>
          </Card>
          <Card title="Quando ele roda?">
            <div className="flex flex-wrap gap-2">
              {(status?.schedules ?? []).map((c) => (
                <Chip key={c.id} on={spec.schedule === c.id} recommended={plan?.recommended.schedule === c.id} onClick={() => set({ schedule: c.id })} testId={`agent-kit-schedule-${c.id}`}>{c.label}</Chip>
              ))}
            </div>
          </Card>
          <Card title="O que ele pode fazer sozinho?">
            <div className="flex flex-wrap gap-2">
              {(status?.approvals ?? []).map((c) => (
                <Chip key={c.id} on={spec.approvals === c.id} recommended={c.id === 'ask'} onClick={() => set({ approvals: c.id as AgentSpec['approvals'] })} testId={`agent-kit-approval-${c.id}`}>{c.label}</Chip>
              ))}
            </div>
          </Card>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={primaryButton} disabled={step === 'creating' || missing.length > 0 || !spec.goal.trim()} onClick={() => void create()} data-testid="agent-kit-create">
              {step === 'creating' ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />Criando…</> : 'Criar agente'}
            </button>
            <button type="button" className={secondaryButton} disabled={step === 'creating'} onClick={() => { setStep('ask'); setSpec(null) }}>Voltar</button>
            {missing.length > 0 && <span className="text-[12px] text-muted-foreground">Preencha {missing.map((m) => m.label).join(', ')}.</span>}
          </div>
          {step === 'creating' && (
            <ul className="space-y-1 text-[13px] text-muted-foreground" data-testid="agent-kit-progress">
              <li>Montando o app e o agent.json…</li>
              <li>Guardando no GitMoon…</li>
              <li>Publicando no Vertal.app…</li>
              <li>Criando a vigília…</li>
            </ul>
          )}
        </div>
      )}

      {step === 'done' && result && (
        <div className="space-y-3" data-testid="agent-kit-done">
          <p className="text-[15px] font-medium">Agente “{result.agent.name}” criado.</p>
          <ul className="space-y-1.5 text-[13px]">
            <li>{progress.app === 'ok' ? '✓' : '·'} App salvo em um projeto novo do Vibe Code</li>
            <li data-testid="agent-kit-gitmoon">{result.gitmoon.ok ? '✓ Guardado no GitMoon' : `· GitMoon: ${result.gitmoon.error ?? 'não confirmou'}`}</li>
            <li data-testid="agent-kit-page">{result.page.ok ? '✓ Publicado no Vertal.app' : `· Vertal.app: ${result.page.error === 'pages_not_configured' ? 'publicação ainda não configurada' : 'não publicou desta vez'}`}</li>
            <li data-testid="agent-kit-vigilia">{progress.vigilia === 'ok' ? `✓ Vigília criada (${result.vigilia.manual ? 'pausada, roda quando você pedir' : result.vigilia.when})` : '· Vigília não criada'}</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            {result.page.ok && result.links.pageUrl && <a className={smallButton} href={result.links.pageUrl} target="_blank" rel="noopener noreferrer" data-testid="agent-kit-open-page">Abrir app <ExternalLink className="ml-1 h-3.5 w-3.5" aria-hidden /></a>}
            {result.gitmoon.url && <a className={smallButton} href={result.gitmoon.url} target="_blank" rel="noopener noreferrer">GitMoon <ExternalLink className="ml-1 h-3.5 w-3.5" aria-hidden /></a>}
            <a className={smallButton} href={result.links.vibeUrl}>Editar no Vibe Code</a>
            {taskId && <button type="button" className={smallButton} disabled={run.busy} onClick={() => void runNow()} data-testid="agent-kit-run">{run.busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : <Play className="mr-1 h-3.5 w-3.5" aria-hidden />}Rodar agora</button>}
          </div>
          {run.text && <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-border/70 bg-background p-3 text-[13px]" data-testid="agent-kit-run-output">{run.text}</pre>}
        </div>
      )}

      {error && <p className="text-[13px] text-destructive" role="alert">{error}</p>}
    </div>
  )
}
