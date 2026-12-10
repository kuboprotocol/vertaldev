// Vertal Dev · Fase 7 · QA visual de apps: ligação do Preview com o servidor (creative-router "app_qa") e o desenhista inline.
import { supabase } from '@/integrations/supabase/client'
import type { AppQaShot } from './capture'

/** VITE_VIBE_APP_QA=false esconde no cliente (o servidor tem o próprio interruptor). */
export function appQaClientOn(env: Record<string, unknown> = import.meta.env as Record<string, unknown>): boolean {
  return !/^(0|false|no|off)$/i.test(String(env?.VITE_VIBE_APP_QA ?? '').trim())
}

let libP: Promise<string> | null = null
export function renderer(): Promise<string> {
  libP ??= import('html-to-image/dist/html-to-image.js?raw').then((m) => (m as { default: string }).default)
  return libP
}

export async function runAppVisionQa(shots: AppQaShot[]): Promise<{ ok: true; checked: number; problems: Array<{ text: string; auto?: boolean; confidence?: number; severity?: string; category?: string; shots?: string[] }>; model?: string } | { ok: false; error: string }> {
  const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'app_qa', app: { shots: shots.slice(0, 4) } } })
  let d = (data ?? {}) as { ok?: boolean; checked?: number; problems?: []; error?: string; models?: { names?: string[] } }
  if (error && !data) {
    const ctx = (error as { context?: Response }).context
    try { d = (await ctx?.json?.()) ?? d } catch { /* sem corpo */ }
  }
  if (d.ok !== true) return { ok: false, error: d.error ?? 'unavailable' }
  return { ok: true, checked: Number(d.checked ?? 0), problems: Array.isArray(d.problems) ? d.problems : [], model: d.models?.names?.join(', ') || undefined }
}

