// Vertal Linux · cliente (navegador e app Android). Nuvem: tudo pela função vertal-linux. Local: o cérebro roda no servidor
// e os comandos rodam no celular, pela ponte nativa "VertalLinux" do app Android (proot + Alpine dentro do app).
import { supabase } from '@/integrations/supabase/client'
import { checkCommand, safePath } from '../../../supabase/functions/_shared/vertalLinux/safety'
import type { Action, ActResult, Ev, Mode, Prices } from '../../../supabase/functions/_shared/vertalLinux/core'

export { checkCommand, safePath }
export type { Action, ActResult, Ev, Mode, Prices }
export interface LProject { id: string; name: string; mode: Mode; created_at: number; updated_at: number }
export interface LState { prices: Prices; admin: boolean; balance: number | null; recharge_url: string; cloud: boolean; projects: LProject[] }
export interface LSession { id: string; on: boolean; paidUntil: number; charged: number; startedAt: number }
export interface StepOut { run: string; status: string; events: Ev[]; pending?: Action[]; steps?: number; hold?: number; charged?: number; refunded?: number }
export interface NoCredit { line?: string; needed?: number; balance?: number; recharge_url?: string }
export type Reply<T> = { ok: boolean; status: number; error?: string; data?: T & NoCredit }

/** POST {op, ...} na função vertal-linux. Lê o corpo das respostas não-2xx (402 traz a linha e o link de recarga). */
export async function callLinux<T = Record<string, unknown>>(op: string, payload: Record<string, unknown> = {}): Promise<Reply<T>> {
  const { data, error } = await supabase.functions.invoke('vertal-linux', { body: { op, ...payload } })
  if (!error) {
    const d = (data ?? {}) as Record<string, unknown>
    return d.ok === false ? { ok: false, status: 200, error: String(d.error ?? 'unavailable'), data: d as T & NoCredit } : { ok: true, status: 200, data: d as T & NoCredit }
  }
  const ctx = (error as { context?: Response }).context
  let body: Record<string, unknown> = {}
  if (ctx && typeof ctx.json === 'function') {
    try { body = (await ctx.clone().json()) ?? {} } catch { body = {} }
  }
  return { ok: false, status: ctx?.status ?? 0, error: typeof body.error === 'string' ? body.error : 'unavailable', data: body as T & NoCredit }
}

const uiLang = () => (typeof navigator !== 'undefined' ? navigator.language : 'pt').slice(0, 2)
export const linuxState = () => callLinux<LState>('state', { lang: uiLang() })
export const createProject = (name: string, mode: Mode) => callLinux<{ project: LProject }>('project_create', { name, mode })
export const getProject = (project: string) => callLinux<{ project: LProject; session: LSession | null; runs: Array<{ id: string; prompt: string; status: string; charged: number | null; refunded: number | null; final: string | null; created_at: number }> }>('project_get', { project })
export const deleteProject = (project: string) => callLinux('project_delete', { project })
export const cloudStart = (project: string) => callLinux<{ session: LSession; charged?: number }>('cloud_start', { project, lang: uiLang() })
export const cloudStop = (project: string) => callLinux('cloud_stop', { project })
export const cloudExec = (project: string, cmd: string, confirm = false) => callLinux<{ code: number; out: string; err: string; charged: number; why?: string }>('cloud_exec', { project, cmd, confirm, lang: uiLang() })
export const agentStart = (project: string, prompt: string) => callLinux<{ run: string; hold: number; admin: boolean }>('agent_start', { project, prompt, lang: uiLang() })
export const agentStep = (run: string, extra: { results?: Array<{ id: string } & ActResult>; approve?: boolean } = {}) => callLinux<StepOut>('agent_step', { run, lang: uiLang(), ...extra })
export const agentCancel = (run: string) => callLinux<{ charged: number; refunded: number }>('agent_cancel', { run })

// ── Ponte nativa (só no app Android do Vertal Dev com o Linux embutido) ──────────────────────────────
interface Bridge { call(id: string, method: string, args: string): void; version?(): string }
type W = { VertalLinux?: Bridge; __vertalLinux?: (id: string, json: string) => void }
const bridge = (): Bridge | null => (typeof window !== 'undefined' ? (window as unknown as W).VertalLinux ?? null : null)
export const localAvailable = () => !!bridge()
const waiting = new Map<string, (v: unknown) => void>()
if (typeof window !== 'undefined') {
  ;(window as unknown as W).__vertalLinux = (id, s) => {
    const f = waiting.get(id); if (!f) return
    waiting.delete(id)
    try { f(JSON.parse(s)) } catch { f({ ok: false, error: 'bad_reply' }) }
  }
}
type LocalOut<T> = T & { ok: boolean; error?: string }
export function localCall<T = Record<string, unknown>>(method: string, args: Record<string, unknown> = {}, timeoutMs = 190_000): Promise<LocalOut<T>> {
  const b = bridge()
  if (!b) return Promise.resolve({ ok: false, error: 'local_unavailable' } as LocalOut<T>)
  const id = Math.random().toString(36).slice(2, 12)
  return new Promise((res) => {
    const t = setTimeout(() => { waiting.delete(id); res({ ok: false, error: 'local_timeout' } as LocalOut<T>) }, timeoutMs)
    waiting.set(id, (v) => { clearTimeout(t); res(v as LocalOut<T>) })
    try { b.call(id, method, JSON.stringify(args)) } catch { clearTimeout(t); waiting.delete(id); res({ ok: false, error: 'local_failed' } as LocalOut<T>) }
  })
}
export interface LocalStatus { installed: boolean; abi: string; supported?: boolean; distro?: string }
export const localStatus = () => localCall<LocalStatus>('status', {}, 15_000)
export const localInstall = () => localCall('install', {}, 600_000)
export const localExec = (project: string, cmd: string, timeoutMs = 120_000) => localCall<{ code: number; out: string; err: string }>('exec', { project, cmd, timeoutMs }, timeoutMs + 15_000)

function toB64(s: string): string { const b = new TextEncoder().encode(s); let x = ''; for (let i = 0; i < b.length; i += 0x8000) x += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(x) }

/** Executa no celular uma ação que o agente pediu (a segurança é conferida de novo aqui, além do servidor). */
export async function runLocalAction(project: string, a: Action): Promise<ActResult> {
  if (a.tool === 'run') {
    const v = checkCommand(a.cmd ?? '', 'local')
    if (v.kind === 'blocked') return { skipped: `blocked:${v.why}` }
    const r = await localExec(project, a.cmd ?? '')
    return r.ok ? { code: r.code, out: r.out, err: r.err } : { skipped: r.error ?? 'local_failed' }
  }
  const p = a.tool === 'list' && (!a.path || a.path === '.') ? '.' : safePath(a.path)
  if (!p) return { skipped: 'bad_path' }
  if (a.tool === 'write') { const r = await localCall<{ bytes: number }>('write', { project, path: p, b64: toB64(a.content ?? '') }); return r.ok ? { code: 0, out: `escrito: ${p} (${r.bytes} bytes)` } : { skipped: r.error ?? 'write_failed' } }
  if (a.tool === 'read') { const r = await localCall<{ text: string }>('read', { project, path: p }); return r.ok ? { code: 0, out: r.text } : { code: 1, err: r.error } }
  const r = await localExec(project, `find '${p.replace(/'/g, `'\\''`)}' -maxdepth 3 -not -path '*/.git/*' -not -path '*/node_modules/*' | head -200`)
  return r.ok ? { code: r.code, out: r.out, err: r.err } : { skipped: r.error ?? 'local_failed' }
}
