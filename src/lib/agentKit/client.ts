/**
 * Vertal Agent Kit (aditivo, dez/2026): "crie um agente que…" no Vertal Chat e no Vibe Code vira um app de agente pronto
 * (cartões de escolha → app + agent.json → GitMoon → Vertal.app → vigília no Agendador).
 * Front DESLIGADO por padrão: VITE_VERTAL_AGENT_KIT liga rota, botão e atalho. Mesmo ligado, nada aparece se o servidor
 * não liberar este usuário (VERTAL_AGENT_KIT_ENABLED + VERTAL_AGENT_KIT_USER_IDS no VERTAL_GPU_CONFIG; ação "agent_kit"
 * da edge function vertal-code-ai).
 */
import { useEffect, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import { functionUrl } from '@/lib/vertalCodeAi/client'
import { callScheduler, notifySchedulerChanged, type SchedulerTaskView } from '@/lib/chatScheduler/client'
import { isAgentIntent, type AgentSpec, type AgentInput } from '../../../supabase/functions/_shared/agentKit/core'

export { isAgentIntent }
export type { AgentSpec, AgentInput }

export const AGENT_KIT_ROUTE = '/agentes'
export const AGENT_KIT_OPEN_EVENT = 'agent-kit:open'

type EnvLike = Record<string, unknown> | undefined
const on = (v: unknown) => v === true || ['true', '1', 'on'].includes(String(v ?? '').trim().toLowerCase())

export function isAgentKitBuildEnabled(env: EnvLike = import.meta.env as unknown as EnvLike): boolean {
  return on(env?.VITE_VERTAL_AGENT_KIT)
}

export interface AgentKitCall<T> { ok: boolean; data?: T; status: number; error?: string; extra?: Record<string, unknown> }

export async function callAgentKit<T>(op: string, payload: Record<string, unknown> = {}, fetchImpl: typeof fetch = fetch): Promise<AgentKitCall<T>> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, status: 401, error: 'not_signed_in' }
  try {
    const r = await fetchImpl(functionUrl(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, action: 'agent_kit', op }),
    })
    const d = (await r.json().catch(() => ({}))) as Record<string, unknown>
    if (!r.ok) return { ok: false, status: r.status, error: String(d.error ?? 'request_failed'), extra: d }
    return { ok: true, status: r.status, data: d as T }
  } catch {
    return { ok: false, status: 0, error: 'network_error' }
  }
}

export interface Choice { id: string; label: string; hint?: string }
export interface AgentKitStatus { enabled: boolean; pages: boolean; tools: Choice[]; schedules: Choice[]; approvals: Choice[]; templates: Array<Choice & { goal: string }> }
export type AgentKitAccess = 'checking' | 'allowed' | 'denied'

let cached: Promise<AgentKitStatus | null> | null = null
let live = false
export function resetAgentKitCache(): void { cached = null; live = false }

export function agentKitStatus(): Promise<AgentKitStatus | null> {
  if (!cached) {
    cached = callAgentKit<AgentKitStatus>('status').then((r) => (r.ok && r.data?.enabled ? r.data : null))
    cached.then((v) => { live = !!v; if (!v) cached = null }).catch(() => { cached = null })
  }
  return cached
}

/** 'allowed' só com VITE_VERTAL_AGENT_KIT ligado E o servidor liberando este usuário. Falha fechada. */
export function useAgentKitAccess(enabledOverride?: boolean): { access: AgentKitAccess; status: AgentKitStatus | null } {
  const buildOn = isAgentKitBuildEnabled()
  const [s, set] = useState<{ access: AgentKitAccess; status: AgentKitStatus | null }>({
    access: enabledOverride === true ? 'allowed' : enabledOverride === false || !buildOn ? 'denied' : 'checking',
    status: null,
  })
  useEffect(() => {
    if (enabledOverride === false || !buildOn) return
    let alive = true
    agentKitStatus().then((v) => alive && set({ access: v || enabledOverride ? 'allowed' : 'denied', status: v })).catch(() => alive && set({ access: enabledOverride ? 'allowed' : 'denied', status: null }))
    return () => { alive = false }
  }, [enabledOverride, buildOn])
  return s
}

/** Para o envio do Vertal Chat: "crie um agente que…" abre o Agent Kit (só com o recurso liberado). true = tratado. */
export function agentKitIntercept(input: string): boolean {
  if (!live || typeof window === 'undefined' || !isAgentIntent(input)) return false
  openAgentKit(input.trim())
  return true
}

export function openAgentKit(prompt = ''): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(AGENT_KIT_OPEN_EVENT, { detail: { prompt } }))
}

// ---------------------------------------------------------------------------------------------------------------------
// Vigília do agente no Agendador (mesmas regras das vigílias do Picucho: nada é enviado, app nenhum é acionado sozinho).

export interface AgentVigilia { title: string; when: string; manual: boolean; prompt: string }

export function agentVigiliaSpec(v: AgentVigilia, lang?: string | null): Record<string, unknown> {
  return {
    kind: 'task',
    title: v.title.slice(0, 80),
    when: v.when.slice(0, 120),
    prompt: v.prompt.slice(0, 1990),
    send_to: [],
    allow_app_actions: false,
    ...(lang ? { lang } : {}),
  }
}

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone

export async function createAgentVigilia(v: AgentVigilia, lang?: string | null): Promise<{ ok: boolean; task?: SchedulerTaskView; message?: string }> {
  const r = await callScheduler<{ task?: SchedulerTaskView }>('create', { spec: agentVigiliaSpec(v, lang), timezone: tz() })
  if (!r.ok) return { ok: false, message: r.message }
  const task = r.data.task
  // "Só quando eu pedir": a vigília existe (para o Rodar agora) mas fica pausada.
  if (task && v.manual) await callScheduler('update', { id: task.id, status: 'paused' }).catch(() => undefined)
  notifySchedulerChanged()
  return { ok: true, task }
}

export async function runAgentNow(taskId: string): Promise<{ ok: boolean; text?: string; message?: string }> {
  const r = await callScheduler<{ text?: string }>('run_now', { id: taskId })
  return r.ok ? { ok: true, text: r.data.text } : { ok: false, message: r.message }
}

export async function deleteAgentVigilia(taskId: string): Promise<boolean> {
  const r = await callScheduler('delete', { id: taskId })
  notifySchedulerChanged()
  return r.ok
}

export async function listAgentVigilias(): Promise<SchedulerTaskView[]> {
  const r = await callScheduler<{ tasks?: SchedulerTaskView[] }>('list')
  return r.ok ? (r.data.tasks ?? []).filter((t) => t.title.startsWith('Agente · ')) : []
}

export function agentKitErrorText(code: string | undefined): string {
  switch (code) {
    case 'not_signed_in': return 'Entre na sua conta para criar agentes.'
    case 'agent_kit_disabled':
    case 'vertal_code_ai_disabled': return 'O Agent Kit ainda não está liberado para esta conta.'
    case 'missing_inputs': return 'Falta preencher um campo do agente.'
    case 'missing_goal': return 'Diga o que o agente deve fazer.'
    case 'project_insert_failed': return 'Não consegui salvar o app do agente. Tente de novo.'
    case 'network_error': return 'Sem conexão com o servidor agora.'
    case 'agent_kit_failed': return 'Os modelos não responderam a tempo. Tente de novo.'
    default: return 'Não deu certo desta vez.'
  }
}
