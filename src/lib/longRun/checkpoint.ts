// LONG_RUN (2026-12-20): checkpoint da tarefa longa no aparelho. Se a aba fechar, o app for para o fundo ou a rede
// cair no meio de um pedido de muitos passos, o chat mostra "Retomar tarefa" e segue de onde parou.
// Só guarda o pedido, o número de passos e um resumo curto do que já saiu (nunca chaves ou resultados inteiros).
import {
  parseCheckpoint, resumeMessage, type LongRunCheckpoint, type LongRunLang,
} from '../../../supabase/functions/_shared/agentLongRun';

const KEY = 'vertal-longrun:';

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function saveLongRunCheckpoint(c: Omit<LongRunCheckpoint, 'v' | 'updatedAt'>): void {
  const s = storage();
  if (!s || !c.conversationId) return;
  try {
    s.setItem(KEY + c.conversationId, JSON.stringify({ ...c, v: 1, request: c.request.slice(0, 2_000), progress: c.progress.slice(-12), updatedAt: Date.now() }));
  } catch {
    // armazenamento cheio: o pedido segue, só não dá para retomar
  }
}

export function clearLongRunCheckpoint(conversationId: string | null | undefined): void {
  const s = storage();
  if (!s || !conversationId) return;
  try {
    s.removeItem(KEY + conversationId);
  } catch {
    // nada
  }
}

export function readLongRunCheckpoint(conversationId: string | null | undefined): LongRunCheckpoint | null {
  const s = storage();
  if (!s || !conversationId) return null;
  let raw: string | null = null;
  try {
    raw = s.getItem(KEY + conversationId);
  } catch {
    return null;
  }
  const c = parseCheckpoint(raw, Date.now());
  if (!c && raw) clearLongRunCheckpoint(conversationId);
  return c;
}

/** Idioma do pedido para as linhas do Vertal (parada, aviso de laço). */
export function longRunLangOf(text: string): LongRunLang {
  const t = ` ${String(text ?? '').toLowerCase().replace(/https?:\/\/\S+/g, ' ')} `;
  if (/[¿¡ñ]|\b(qué|cómo|dónde|quiero|necesito|hola|gracias|puedes)\b/.test(t)) return 'es';
  const en = (t.match(/\b(the|what|please|can|could|you|my|for|how|create|make|build|with|and|this|it|i)\b/g) ?? []).length;
  const pt = (t.match(/\b(o|a|os|as|um|uma|pra|para|de|do|da|que|meu|minha|você|voce|crie|criar|faça|com|não|nao|no|na)\b/g) ?? []).length;
  return en > pt ? 'en' : 'pt';
}

export function longRunResumeText(c: LongRunCheckpoint): string {
  return resumeMessage(c, longRunLangOf(c.request));
}
