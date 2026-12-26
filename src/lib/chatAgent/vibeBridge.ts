// Ponte Chat → Vibe Code: lógica pura (corpo do pedido, leitura do stream e link),
// separada de runAction.ts para ser testável sem rede.
import type { AgentAction } from './contract';
import { isVibeConversationId, VIBE_CODE_CHAT_ORIGIN } from './contract';
import {
  type ChatDelegateResult,
  insertDelegateAnswer,
  type RouterCall,
  runChatDelegation,
} from '../../../supabase/functions/_shared/chatDelegate';
import { NAVIGATOR_LIMITS, normalizeNavigatorUrl } from '../../../supabase/functions/_shared/navigatorCore';
import { filesFromVibeSteps as stepsToFiles, VIBE_RESUME_MAX_MS as RESUME_MAX, VIBE_RESUME_POLL_MS as RESUME_POLL } from '../../../supabase/functions/_shared/vertalPersonaV21';

export type VibeCodeAction = Extract<AgentAction, { tool: 'vibe_code' }>;

/** Rota do Vibe Code que abre direto a conversa. */
export const VIBE_CODE_ROUTE = '/vibe-code';

export function vibeCodeHref(conversationId: string): string {
  return `${VIBE_CODE_ROUTE}?conversation=${encodeURIComponent(conversationId)}`;
}

/** Conversa pedida na URL do Vibe Code (?conversation=<uuid>), ou null. */
export function vibeConversationFromSearch(search: string): string | null {
  const id = new URLSearchParams(search).get('conversation');
  return isVibeConversationId(id) ? id.toLowerCase() : null;
}

/**
 * Corpo enviado ao vibe-code-agent. Sempre em preview (o chat nunca grava no
 * projeto) e com origin 'vertal_chat', que o servidor usa para barrar nova delegação.
 * "status" não chama a função (lê a conversa direto do banco).
 */
export function vibeCodeRequestBody(action: VibeCodeAction, chatConversationId?: string | null, lang?: 'pt' | 'en' | 'es' | null): Record<string, unknown> | null {
  const base = {
    origin: VIBE_CODE_CHAT_ORIGIN,
    delegationDepth: 1,
    ...(action.conversationId ? { conversationId: action.conversationId } : {}),
    ...(chatConversationId ? { chatConversationId } : {}),
    // Projeto do app criado no chat: o Vibe Code abre esse projeto (não um vazio).
    ...('projectId' in action && action.projectId ? { projectId: action.projectId } : {}),
    // VIBE_USER_LANG: idioma da conversa do chat (só com a flag de idioma ligada; null = nada muda). O servidor confere a flag.
    ...(lang ? { lang } : {}),
  };
  switch (action.op) {
    case 'start':
    case 'continue':
      // Conector Vertal AI: o Dev aceitou no chat → o Vibe Code ativa (idempotente; flag e allowlist no servidor).
      if ('vertalAi' in action && action.vertalAi) return { ...base, prompt: action.prompt, mode: 'preview', ...(action.authKit ? { authKit: { enabled: true, branding: 'vertal' } } : {}), vertalAi: { enabled: true } };
      // Pelo chat, o kit sai sempre com o logo do Vertal: marca branca exige o checkbox no Vertal Code.
      return { ...base, prompt: action.prompt, mode: 'preview', ...(action.authKit ? { authKit: { enabled: true, branding: 'vertal' } } : {}) };
    case 'ask':
      return { ...base, prompt: action.prompt, review: { command: 'ask', question: action.prompt } };
    case 'status':
      return null;
  }
}

export interface VibeStreamSummary {
  conversationId?: string;
  title?: string;
  reply: string;
  files: string[];
  /** O Vibe Code gravou (commit) os arquivos em vez de deixar na prévia. */
  applied?: boolean;
  error?: string;
  done?: string;
}

/** Lê os eventos SSE ("data: {...}") que o vibe-code-agent manda e junta o que o chat precisa. */
export function summarizeVibeStream(raw: string): VibeStreamSummary {
  const out: VibeStreamSummary = { reply: '', files: [] };
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith('data: ')) continue;
    let evt: Record<string, unknown>;
    try {
      evt = JSON.parse(line.slice(6)) as Record<string, unknown>;
    } catch {
      continue;
    }
    const kind = evt.kind;
    if (kind === 'conversation' && isVibeConversationId(evt.conversationId)) {
      out.conversationId = evt.conversationId;
      if (typeof evt.title === 'string') out.title = evt.title;
    } else if (kind === 'reply' && typeof evt.detail === 'string') {
      out.reply = evt.detail;
    } else if ((kind === 'diff' || kind === 'commit') && typeof evt.path === 'string') {
      if (!out.files.includes(evt.path)) out.files.push(evt.path); // contagem real (sem teto): o cartão diz o mesmo número que o Vibe Code grava
      if (kind === 'commit') out.applied = true;
    } else if (kind === 'error') {
      out.error = typeof evt.title === 'string' ? evt.title : 'O Vibe Code parou.';
    } else if (kind === 'done' && typeof evt.title === 'string') {
      out.done = evt.title;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// PERSONA_V21: build longo pelo chat (a conexão cai em ~150 s, o build continua no servidor)
// ---------------------------------------------------------------------------

export { filesFromVibeSteps, vibeStillRunningReply, vibeStreamTruncated, VIBE_RESUME_MAX_MS, VIBE_RESUME_POLL_MS } from '../../../supabase/functions/_shared/vertalPersonaV21';

export interface VibeResumeDeps {
  /** Última resposta do agente gravada na conversa desde o início do pedido (ou null). */
  fetchLast: () => Promise<{ content: string; steps: unknown } | null>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  maxMs?: number;
  pollMs?: number;
}

/** Espera o build que seguiu em segundo plano gravar a resposta. null = ainda não terminou. */
export async function waitForVibeResult(deps: VibeResumeDeps): Promise<{ reply: string; files: string[]; applied?: boolean } | null> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => Date.now());
  const maxMs = deps.maxMs ?? RESUME_MAX;
  const pollMs = deps.pollMs ?? RESUME_POLL;
  const until = now() + maxMs;
  for (;;) {
    const row = await deps.fetchLast().catch(() => null);
    if (row && typeof row.content === 'string' && row.content.trim()) return { reply: row.content, files: stepsToFiles(row.steps), ...(Array.isArray(row.steps) && row.steps.some((x) => (x as { kind?: unknown })?.kind === 'commit') ? { applied: true } : {}) };
    if (now() + pollMs > until) return null;
    await sleep(pollMs);
  }
}

/** Lê o corpo do stream guardando o que chegou, mesmo se a conexão cair no meio. */
export async function readStreamText(resp: Response, onChunk?: (chunk: string) => void): Promise<{ text: string; cut: boolean }> { // PERSONA_V3: onChunk opcional (progresso ao vivo)
  if (!resp.body) return { text: await resp.text().catch(() => ''), cut: false };
  const reader = resp.body.getReader();
  const dec = new TextDecoder();
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const piece = dec.decode(value, { stream: true });
      text += piece;
      if (onChunk) {
        try {
          onChunk(piece);
        } catch {
          /* progresso é secundário */
        }
      }
    }
    return { text, cut: false };
  } catch {
    return { text, cut: true };
  }
}

const ORIGIN_ERRORS: Record<string, string> = {
  delegation_depth_exceeded: 'O Vibe Code não aceita delegar de novo um pedido que já veio do chat.',
  delegation_preview_only: 'Pelo chat o Vibe Code só prepara a prévia; aplique as mudanças no Vibe Code.',
  invalid_origin: 'Pedido ao Vibe Code com origem inválida.',
  rate_limited: 'Muitos pedidos ao Vibe Code em pouco tempo. Aguarde um minuto.',
  missing_authorization: 'Sua sessão expirou. Entre novamente.',
  invalid_token: 'Sua sessão expirou. Entre novamente.',
};

/** Erro HTTP do vibe-code-agent ({"error":"..."}) em linguagem de usuário. */
export function vibeHttpError(status: number, text: string): string {
  try {
    const code = (JSON.parse(text) as { error?: unknown }).error;
    if (typeof code === 'string' && ORIGIN_ERRORS[code]) return ORIGIN_ERRORS[code];
  } catch {
    /* corpo não é JSON */
  }
  return `O Vibe Code não respondeu (HTTP ${status}).`;
}

// ---------------------------------------------------------------------------
// Ponte Vibe Code → Vertal Chat (botão "Perguntar ao Vertal Chat")
// ---------------------------------------------------------------------------

export { CHAT_DELEGATE_ORIGIN, DELEGATED_CHAT_TOOLS, filterActionsForOrigin } from '../../../supabase/functions/_shared/chatDelegate';
export type { ChatDelegateResult } from '../../../supabase/functions/_shared/chatDelegate';
export { insertDelegateAnswer };

/** Transporte do navegador até o creative-router (mesmo endpoint que o Vertal Chat usa). */
export function creativeRouterCall(opts: { url: string; token: string; apikey?: string; fetchImpl?: typeof fetch; signal?: AbortSignal }): RouterCall {
  const doFetch = opts.fetchImpl ?? fetch;
  return async (body) => {
    const resp = await doFetch(opts.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.token}`,
        ...(opts.apikey ? { apikey: opts.apikey } : {}),
      },
      body: JSON.stringify(body),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    const text = await resp.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { error: 'invalid_json' };
    }
    return { status: resp.status, data };
  };
}

/**
 * Pergunta ao Vertal Chat a partir do Vibe Code: agent_chat com origin 'vibe_code'
 * (o servidor só libera leitura/pesquisa/imagem e nunca vibe_code).
 */
export async function askVertalChatFromVibe(
  question: string,
  opts: { url: string; token: string; apikey?: string; context?: string; fetchImpl?: typeof fetch; signal?: AbortSignal },
): Promise<ChatDelegateResult> {
  const router = creativeRouterCall(opts);
  return runChatDelegation(question, router, {
    context: opts.context,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
}

/** Cartão "delegate" vindo do stream do vibe-code-agent (ação ask_chat), ou null. */
export function delegateCardFromStep(step: { kind?: string; status?: string; delegate?: unknown }): ChatDelegateResult | null {
  if (step.kind !== 'delegate' || step.status !== 'success' || !step.delegate || typeof step.delegate !== 'object') return null;
  const d = step.delegate as Partial<ChatDelegateResult>;
  if (typeof d.answer !== 'string' || !d.answer.trim()) return null;
  return {
    ok: true,
    question: typeof d.question === 'string' ? d.question : '',
    answer: d.answer,
    tools: Array.isArray(d.tools) ? d.tools : [],
    images: Array.isArray(d.images) ? d.images.filter((u): u is string => typeof u === 'string') : [],
    refused: Array.isArray(d.refused) ? d.refused : [],
  };
}

// ---------------------------------------------------------------------------
// Ponte Vibe Code → Vertal Navigator (comando "/navegar <tarefa>")
// ---------------------------------------------------------------------------

export const NAVIGATOR_VIBE_COMMAND = '/navegar';

/**
 * "/navegar abra https://x.com e veja o preço" → { task, url? }. URL só pública
 * (mesma guarda SSRF do browser_form). Fora do comando, ou sem tarefa, devolve null.
 */
export function parseVibeNavigatorCommand(text: string): { task: string; url?: string } | null {
  const m = /^\/navegar(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (!m) return null;
  const task = (m[1] ?? '').trim().slice(0, NAVIGATOR_LIMITS.maxTaskChars);
  if (task.length < 3) return null;
  const firstUrl = /https?:\/\/[^\s<>"')]+/i.exec(task)?.[0];
  const url = firstUrl ? normalizeNavigatorUrl(firstUrl) ?? undefined : undefined;
  return url ? { task, url } : { task };
}

/**
 * Delegação mínima: o Vibe Code entrega a tarefa de navegador ao Vertal Navigator
 * (mesma sessão do usuário, mesmo gate de pagamento) e recebe a resposta no formato
 * dos cartões "Perguntar ao Vertal Chat" ("Usar no pedido").
 */
export async function delegateToNavigator(task: string, url?: string): Promise<ChatDelegateResult> {
  const { runNavigatorTask } = await import('@/lib/navigator/store');
  const out = await runNavigatorTask(task, url);
  return {
    ok: out.ok,
    question: task,
    answer: out.message,
    tools: [{ tool: 'navigator', ok: out.ok }],
    images: [],
    refused: [],
    ...(out.ok ? {} : { error: out.message }),
  };
}

// ---------------------------------------------------------------------------
// Ponte Vibe Code → GitHub (comando "/github …", fase 3 do Navigator)
// ---------------------------------------------------------------------------

export { parseGithubCommand as parseVibeGithubCommand } from '../../../supabase/functions/_shared/githubOps';

/**
 * Executa uma operação do GitHub pela conexão OAuth. Escrita só depois de
 * `confirm` devolver true (cartão de confirmação). Falhou na API? A resposta
 * sugere "/navegar" como plano B.
 */
export async function delegateToGithub(
  op: import('../../../supabase/functions/_shared/githubOps').GithubOp,
  confirm: (text: string) => Promise<boolean>,
): Promise<ChatDelegateResult & { code?: string }> {
  const { callGithubOp, describeGithubOp, isGithubWrite } = await import('@/lib/github/client');
  const question = describeGithubOp(op);
  const base = { question, tools: [{ tool: 'github', ok: false }], images: [], refused: [] as string[] };
  if (isGithubWrite(op) && !(await confirm(question))) {
    return { ...base, ok: false, answer: 'Cancelado: nada foi criado no GitHub.', error: 'Cancelado pelo usuário.' };
  }
  const res = await callGithubOp(op, { confirmed: isGithubWrite(op) });
  if (!res.ok) {
    // Fase 4: sem conexão, o chat mostra o botão para /connectors/github (nunca falha em silêncio).
    if (res.code === 'not_connected') return { ...base, ok: false, answer: res.message, error: res.message, code: 'not_connected' };
    return { ...base, ok: false, answer: `${res.message} Plano B: use "/navegar" para fazer pelo navegador.`, error: res.message, ...(res.code ? { code: res.code } : {}) };
  }
  return { ...base, ok: true, answer: res.message, tools: [{ tool: 'github', ok: true }] };
}

export { GITHUB_COMMAND_HELP } from '../../../supabase/functions/_shared/githubOps';

/** Rota do conector do GitHub (botão do cartão quando não está conectado). */
export const GITHUB_CONNECTOR_ROUTE = '/connectors/github';

// ---------------------------------------------------------------------------
// Fase 4: guardar na conversa as trocas feitas no próprio chat do Vibe Code
// (/navegar, /github, navegador pedido pelo agente) — vibe-code-agent {record}.
// ---------------------------------------------------------------------------

export interface VibeRecordRequest {
  projectId?: string | null;
  conversationId?: string | null;
  prompt?: string;
  reply: string;
  steps: Array<Record<string, unknown>>;
}

/** Corpo enviado ao vibe-code-agent (só grava: sem modelo, sem créditos). */
export function vibeRecordBody(req: VibeRecordRequest): Record<string, unknown> {
  return {
    ...(req.projectId ? { projectId: req.projectId } : {}),
    ...(isVibeConversationId(req.conversationId) ? { conversationId: req.conversationId } : {}),
    record: { ...(req.prompt ? { prompt: req.prompt } : {}), reply: req.reply, steps: req.steps },
  };
}

/** Grava a troca na conversa (cria a conversa se ainda não existe). Nunca lança. */
export async function recordVibeExchange(
  req: VibeRecordRequest,
  opts: { url: string; token: string; apikey?: string; fetchImpl?: typeof fetch },
): Promise<{ ok: boolean; conversationId?: string; title?: string; error?: string }> {
  const doFetch = opts.fetchImpl ?? fetch;
  try {
    const resp = await doFetch(opts.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opts.token}`, ...(opts.apikey ? { apikey: opts.apikey } : {}) },
      body: JSON.stringify(vibeRecordBody(req)),
    });
    const text = await resp.text();
    if (!resp.ok) return { ok: false, error: vibeHttpError(resp.status, text) };
    const summary = summarizeVibeStream(text);
    if (summary.error) return { ok: false, error: summary.error };
    return { ok: true, conversationId: summary.conversationId ?? (isVibeConversationId(req.conversationId) ? req.conversationId! : undefined), title: summary.title };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Falha ao guardar a conversa.' };
  }
}
