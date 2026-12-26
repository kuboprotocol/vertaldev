// Vertal Agent Kit · página /agentes: os agentes da conta + criar um novo. Abre um agente pelo link do app (?agent=<id>).
// Rota só existe com VITE_VERTAL_AGENT_KIT; a tela só abre se o servidor liberar o usuário (ação "agent_kit").
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { ExternalLink, Loader2, Play } from 'lucide-react'
import { AppShell, AppTopBar, PanelHeader, smallButton, surface } from '@/components/site'
import { AgentKitFlow } from '@/components/agent-kit/AgentKitFlow'
import type { SchedulerTaskView } from '@/lib/chatScheduler/client'
import { type AgentSpec, callAgentKit, listAgentVigilias, runAgentNow, useAgentKitAccess } from '@/lib/agentKit/client'

interface AgentRow { spec: AgentSpec; projectId: string; pageUrl: string | null; updatedAt: string }

export default function AgentKitPage() {
  const { access } = useAgentKitAccess()
  const location = useLocation()
  const focus = useMemo(() => new URLSearchParams(location.search).get('agent'), [location.search])
  const [agents, setAgents] = useState<AgentRow[] | null>(null)
  const [tasks, setTasks] = useState<SchedulerTaskView[]>([])
  const [running, setRunning] = useState<string | null>(null)
  const [output, setOutput] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    const [r, t] = await Promise.all([callAgentKit<{ agents: AgentRow[] }>('list'), listAgentVigilias()])
    setAgents(r.ok ? (r.data?.agents ?? []) : [])
    setTasks(t)
  }, [])
  useEffect(() => { if (access === 'allowed') void load() }, [access, load])

  const taskFor = (a: AgentRow) => tasks.find((t) => t.title === `Agente · ${a.spec.name}`.slice(0, 80))
  const run = async (a: AgentRow) => {
    const t = taskFor(a)
    if (!t) return
    setRunning(a.spec.id)
    const r = await runAgentNow(t.id)
    setOutput((o) => ({ ...o, [a.spec.id]: r.ok ? (r.text ?? 'Rodou.') : (r.message ?? 'Não rodou desta vez.') }))
    setRunning(null)
  }

  if (access === 'checking') return <AppShell><div className="flex justify-center py-24"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Carregando" /></div></AppShell>
  if (access !== 'allowed') {
    return (
      <AppShell topBar={<AppTopBar back={{ to: '/dashboard', label: 'Voltar' }} />}>
        <PanelHeader title="Agentes" description="O Agent Kit ainda não está liberado para esta conta." />
      </AppShell>
    )
  }
  const ordered = (agents ?? []).slice().sort((a, b) => (a.spec.id === focus ? -1 : b.spec.id === focus ? 1 : b.updatedAt.localeCompare(a.updatedAt)))
  return (
    <AppShell width="wide" topBar={<AppTopBar back={{ to: '/creative/chat', label: 'Vertal Chat' }} />}>
      <PanelHeader title="Agentes" description="Crie agentes de IA com as ferramentas Vertal. Cada um vira um app guardado no GitMoon, publicado no Vertal.app, que roda na nuvem e pede a sua aprovação antes de agir." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className={`${surface.card} p-5`}>
          <h2 className="mb-3 text-base font-semibold">Novo agente</h2>
          <AgentKitFlow onCreated={() => void load()} />
        </section>
        <section className="space-y-3" data-testid="agent-kit-list">
          <h2 className="text-base font-semibold">Seus agentes</h2>
          {agents === null && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Carregando" />}
          {agents?.length === 0 && <p className="text-sm text-muted-foreground">Nenhum agente ainda.</p>}
          {ordered.map((a) => {
            const t = taskFor(a)
            return (
              <div key={a.spec.id} className={`${surface.card} p-4 ${a.spec.id === focus ? 'ring-1 ring-primary/60' : ''}`}>
                <p className="font-medium">{a.spec.name}</p>
                <p className="text-[13px] text-muted-foreground">{a.spec.goal}</p>
                <p className="mt-1 text-[12px] text-muted-foreground">{t ? `Vigília: ${t.status === 'paused' ? 'pausada' : t.when_text}${t.last_run_at ? ` · última rodada ${new Date(t.last_run_at).toLocaleString()}` : ''}` : 'Sem vigília'}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {t && <button type="button" className={smallButton} disabled={running === a.spec.id} onClick={() => void run(a)}>{running === a.spec.id ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden /> : <Play className="mr-1 h-3.5 w-3.5" aria-hidden />}Rodar agora</button>}
                  {a.pageUrl && <a className={smallButton} href={a.pageUrl} target="_blank" rel="noopener noreferrer">Abrir app <ExternalLink className="ml-1 h-3.5 w-3.5" aria-hidden /></a>}
                  <a className={smallButton} href={`/vibe-code?project=${a.projectId}`}>Editar no Vibe Code</a>
                </div>
                {output[a.spec.id] && <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-border/70 bg-background p-3 text-[13px]">{output[a.spec.id]}</pre>}
              </div>
            )
          })}
        </section>
      </div>
    </AppShell>
  )
}
