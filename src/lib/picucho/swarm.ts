// Picucho · enxame (/swarm): divide a tarefa, roda os agentes em paralelo (no máximo 4 ao mesmo tempo; agente na
// fila não gasta nada), um verificador para cada grupo de 2 a 4 agentes, refaz uma vez o que for reprovado e junta.
// Orquestração no navegador; cada passo é uma chamada curta à ação "picucho" (op swarm_*).

export type AgentState = 'queued' | 'working' | 'verifying' | 'redo' | 'done' | 'failed'
export interface SwarmAgent { id: number; title: string; brief: string; state: AgentState; output: string; note: string; group: number; attempts: number }
export interface SwarmBoard { task: string; phase: 'planning' | 'running' | 'merging' | 'done' | 'error'; agents: SwarmAgent[]; groups: number[][]; result: string; error: string }

export type SwarmCall = <T>(op: string, payload: Record<string, unknown>) => Promise<{ ok: boolean; data?: T; error?: string }>

/** Grupos de 2 a 4 (um verificador cada). 1 agente = grupo de 1. */
export function groupAgents(n: number): number[][] {
  if (n <= 0) return []
  if (n <= 4) return [Array.from({ length: n }, (_, i) => i)]
  const groups = Math.ceil(n / 4)
  const out: number[][] = Array.from({ length: groups }, () => [])
  for (let i = 0; i < n; i++) out[i % groups].push(i)
  return out
}

async function pool<T>(items: T[], limit: number, fn: (t: T) => Promise<void>): Promise<void> {
  const queue = [...items]
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift() as T)
  })
  await Promise.all(workers)
}

export async function runSwarm(task: string, call: SwarmCall, onUpdate: (b: SwarmBoard) => void, opts: { concurrency?: number; lang?: string | null } = {}): Promise<SwarmBoard> {
  const board: SwarmBoard = { task, phase: 'planning', agents: [], groups: [], result: '', error: '' }
  const emit = () => onUpdate({ ...board, agents: board.agents.map((a) => ({ ...a })), groups: board.groups.map((g) => [...g]) })
  const lang = opts.lang ?? null
  emit()
  const plan = await call<{ subtasks: Array<{ title: string; brief: string }> }>('swarm_plan', { task, lang })
  if (!plan.ok || !plan.data?.subtasks?.length) {
    board.phase = 'error'
    board.error = plan.error ?? 'plan_failed'
    emit()
    return board
  }
  board.groups = groupAgents(plan.data.subtasks.length)
  board.agents = plan.data.subtasks.map((s, i) => ({ id: i, title: s.title, brief: s.brief, state: 'queued', output: '', note: '', group: board.groups.findIndex((g) => g.includes(i)), attempts: 0 }))
  board.phase = 'running'
  emit()

  const work = async (a: SwarmAgent, feedback = '') => {
    a.state = feedback ? 'redo' : 'working'
    a.attempts++
    emit()
    const r = await call<{ output: string }>('swarm_work', { task, title: a.title, brief: a.brief, feedback, lang })
    a.output = r.ok ? r.data?.output ?? '' : ''
    a.state = r.ok && a.output ? 'verifying' : 'failed'
    if (!r.ok) a.note = 'o agente não respondeu'
    emit()
  }

  // Cada grupo: agentes em paralelo (limite global), depois o verificador do grupo.
  const limit = Math.max(1, Math.min(4, opts.concurrency ?? 4))
  await Promise.all(board.groups.map(async (g) => {
    const members = g.map((i) => board.agents[i])
    await pool(members, limit, (a) => work(a))
    const check = async (list: SwarmAgent[]) => {
      const ready = list.filter((a) => a.state === 'verifying')
      if (!ready.length) return [] as SwarmAgent[]
      const v = await call<{ verdicts: Array<{ index: number; ok: boolean; note: string }> }>('swarm_verify', { task, lang, items: ready.map((a) => ({ title: a.title, brief: a.brief, output: a.output })) })
      const failed: SwarmAgent[] = []
      ready.forEach((a, k) => {
        const verdict = v.ok ? v.data?.verdicts?.find((x) => x.index === k) : undefined
        a.note = verdict?.note ?? (v.ok ? '' : 'verificador indisponível')
        if (!verdict || verdict.ok) a.state = 'done'
        else failed.push(a)
      })
      emit()
      return failed
    }
    const failed = await check(members)
    // Reprovado: refaz uma vez com a nota do verificador; reprovado de novo fica marcado.
    await pool(failed, limit, (a) => work(a, a.note))
    const again = await check(failed)
    for (const a of again) a.state = 'failed'
    emit()
  }))

  const done = board.agents.filter((a) => a.state === 'done')
  if (!done.length) {
    board.phase = 'error'
    board.error = 'no_agent_done'
    emit()
    return board
  }
  board.phase = 'merging'
  emit()
  const merged = await call<{ result: string }>('swarm_merge', { task, lang, items: done.map((a) => ({ title: a.title, brief: a.brief, output: a.output })) })
  board.result = merged.ok ? merged.data?.result ?? '' : done.map((a) => `## ${a.title}\n\n${a.output}`).join('\n\n')
  board.phase = 'done'
  emit()
  return board
}

export const AGENT_STATE_LABEL: Record<AgentState, string> = {
  queued: 'Na fila',
  working: 'Trabalhando',
  verifying: 'Verificando',
  redo: 'Refazendo',
  done: 'Aprovado',
  failed: 'Reprovado',
}
