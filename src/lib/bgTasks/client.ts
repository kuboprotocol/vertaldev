// BG_TASKS · navegador: entrega o pedido ao servidor quando a pessoa sai da tela e acompanha a tarefa ao voltar.
// Ver docs/TAREFAS-EM-SEGUNDO-PLANO.md. Sem a flag para a conta, `bgTasksEnabled()` responde false e nada muda.
import { supabase } from '@/integrations/supabase/client';

import type { BgRun, BgSurface } from './view';
export * from './view';

/** Corpo do handoff: o que o navegador manda ao sair (o servidor valida e corta de novo). */
export interface ChatHandoff {
  conversationId: string;
  request: string;
  lang: 'pt' | 'en' | 'es';
  timezone: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  replies: string[];
  toolResults: Array<{ tool: string; ok: boolean; summary: string }>;
  round: number;
  steps: number;
  maxSteps?: number;
  inFlight?: string[];
  connections?: unknown;
}

const KEEPALIVE_MAX = 60_000; // limite do fetch keepalive do navegador é 64 KB

async function call<T>(bg: Record<string, unknown>): Promise<T | null> {
  try {
    const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'bg_task', bg } });
    if (error) return null;
    return (data ?? null) as T | null;
  } catch {
    return null;
  }
}

let enabledCache: { at: number; value: Promise<boolean> } | null = null;

/** A conta tem tarefas em segundo plano? (cache de 5 min; erro = não) */
export function bgTasksEnabled(): Promise<boolean> {
  if (enabledCache && Date.now() - enabledCache.at < 5 * 60_000) return enabledCache.value;
  const value = call<{ enabled?: boolean }>({ op: 'status' }).then((d) => d?.enabled === true).catch(() => false);
  enabledCache = { at: Date.now(), value };
  return value;
}

/** Só para testes. */
export function resetBgTasksCache(): void {
  enabledCache = null;
}

export async function bgRunsFor(conversationId: string, surface: BgSurface): Promise<{ enabled: boolean; runs: BgRun[] }> {
  const d = await call<{ enabled?: boolean; runs?: BgRun[] }>({ op: 'status', conversationId, surface });
  return { enabled: d?.enabled === true, runs: Array.isArray(d?.runs) ? d!.runs! : [] };
}

/**
 * Entrega o pedido do chat ao servidor. Usa keepalive quando cabe (a página pode estar indo para o fundo).
 * Responde o id da tarefa, ou null se o servidor não aceitou (aí o chat segue no aparelho como antes).
 */
export async function bgStartChat(handoff: ChatHandoff): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return null;
    const body = JSON.stringify({ tool: 'bg_task', bg: { op: 'start', ...handoff } });
    const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/creative-router`;
    const resp = await fetch(url, {
      method: 'POST',
      keepalive: body.length <= KEEPALIVE_MAX,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
      body,
    });
    if (!resp.ok) return null;
    const d = (await resp.json().catch(() => ({}))) as { runId?: string };
    return typeof d.runId === 'string' ? d.runId : null;
  } catch {
    return null;
  }
}

export async function bgResume(runId: string, results: Array<{ tool: string; ok: boolean; summary: string }>, stayed: boolean): Promise<boolean> {
  const d = await call<{ ok?: boolean }>({ op: 'resume', runId, results, stayed });
  return d?.ok === true;
}

export async function bgStop(runId: string): Promise<boolean> {
  const d = await call<{ ok?: boolean }>({ op: 'stop', runId });
  return d?.ok === true;
}

export async function bgSeen(runId: string): Promise<void> {
  await call({ op: 'seen', runId });
}
