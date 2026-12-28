// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// Memória que aprende com os próprios erros (Vertal Chat + Vibe Code) — camada com banco.
// A lógica fica em vertalChatLessons.ts / vertalLessons.ts / vertalLessonsConfig.ts (puras, testadas no Vitest).
//
// Armazenamento SEM migration nova (o que já existe em produção):
//   • lições confirmadas → public.vertal_chat_memories (kind 'note', prefixo "Lição Vertal Chat" ou
//     "Lição Vibe Code"), gravadas pela RPC vertal_chat_memory_upsert (deduplica textos parecidos e
//     respeita o teto de 400 por usuário). Aparecem em Configurações → Memória e saem como qualquer memória.
//   • candidato pendente (erro + correção ainda não confirmada) → public.ai_gateway_cache
//     (chave vertal-lesson:… / vertal-chat-lesson:…, expira em 6 h). Só o service role acessa.
//
// Desligado (flag/allowlist/memória do usuário desligada) → não toca no banco e devolve vazio.

import { isSensitive } from "./chatMemory.ts";
import { loadVertalLessonsConfig, vertalLessonsAllowed } from "./vertalLessonsConfig.ts";
import {
  buildCandidate,
  formatLessonsBlock,
  isLessonContent,
  LESSON_LIMITS,
  LESSON_PREFIX,
  parseCandidate,
  projectTag,
  rankLessons,
  settleCandidate,
  type StoredLesson,
} from "./vertalLessons.ts";
import {
  buildChatCandidate,
  CHAT_CORRECTION_HINT,
  CHAT_LESSON_LIMITS,
  CHAT_LESSON_PREFIX,
  chatLessonSafe,
  chatLessonsMessage,
  isChatCorrection,
  parseChatCandidate,
  rankChatLessons,
  chatLessonReminder,
  stripChatLessonLines,
  settleChatCandidate,
  type StoredChatLesson,
} from "./vertalChatLessons.ts";

type Env = Record<string, string | undefined>;
type Send = (step: Record<string, unknown>) => void;

export const VERTAL_LESSON_STEP = "Lições da Vertal";

const pendingKey = (userId: string, projectId: string | null) => `vertal-lesson:${userId}:${projectTag(projectId)}`;
const chatPendingKey = (userId: string) => `vertal-chat-lesson:${userId}`;

async function memoryOn(admin: any, userId: string): Promise<boolean> {
  try {
    const { data, error } = await admin.from("vertal_chat_memory_settings").select("enabled").eq("user_id", userId).maybeSingle();
    if (error) return false; // tabela indisponível → desligado
    return data ? data.enabled !== false : true;
  } catch {
    return false;
  }
}

async function readPendingRaw(admin: any, key: string): Promise<string | null> {
  const { data } = await admin.from("ai_gateway_cache").select("content, expires_at").eq("key", key).maybeSingle();
  if (!data || Date.parse(data.expires_at) < Date.now()) return null;
  return String(data.content ?? "");
}

async function savePending(admin: any, key: string, content: string, ttlMs: number) {
  await admin.from("ai_gateway_cache").upsert(
    { key, content, task_kind: "vertal_lesson", model: "vertal", expires_at: new Date(Date.now() + ttlMs).toISOString() },
    { onConflict: "key" },
  );
}

async function dropPending(admin: any, key: string) {
  await admin.from("ai_gateway_cache").delete().eq("key", key);
}

/** Grava uma lição (só se passar no filtro de dados sensíveis da memória). */
async function saveLesson(admin: any, userId: string, content: string, importance: number): Promise<boolean> {
  if (!(isLessonContent(content) || chatLessonSafe(content)) || isSensitive(content)) return false;
  const { data, error } = await admin.rpc("vertal_chat_memory_upsert", {
    p_user_id: userId,
    p_kind: "note",
    p_content: content,
    p_importance: importance,
    p_conversation_id: null,
    p_max: 400,
  });
  return !error && data !== "skipped";
}

async function loadByPrefix(admin: any, userId: string, prefix: string): Promise<Array<{ id: string; content: string; importance?: number; updated_at?: string }>> {
  const { data, error } = await admin
    .from("vertal_chat_memories")
    .select("id, content, importance, updated_at")
    .eq("user_id", userId)
    .eq("kind", "note")
    .like("content", `${prefix}%`)
    .order("updated_at", { ascending: false })
    .limit(120);
  if (error) return [];
  return data ?? [];
}

// ---------------------------------------------------------------------------
// Vertal Chat
// ---------------------------------------------------------------------------

export interface ChatLessonsResult {
  /** Lições relevantes como DADOS (mensagem separada, antes do histórico). */
  message: { role: "user"; content: string } | null;
  /** Orientação curta para a rodada em que a pessoa corrige a resposta anterior (desculpa + corrige + termina). */
  hint: string | null;
  /** Lembrete curto para colar no pedido atual, depois da regra de idioma (só quando há lição usada). */
  reminder: string | null;
  used: number;
  learned: number;
  correcting: boolean;
}

/**
 * Uma vez por turno (1ª rodada): fecha o candidato anterior, abre um novo quando a pessoa corrige a
 * resposta anterior e devolve as lições relevantes. Nunca lança; desligado → null sem tocar no banco.
 */
export async function vertalChatLessonsFor(
  admin: any,
  env: Env,
  input: { userId: string; userTexts: string[]; exclude?: string; now?: number },
): Promise<ChatLessonsResult | null> {
  const cfg = loadVertalLessonsConfig(env);
  if (!vertalLessonsAllowed(cfg, input.userId) || !cfg.chat) return null;
  const texts = input.userTexts.filter((t) => typeof t === "string");
  const current = texts[texts.length - 1] ?? "";
  if (!current.trim()) return null;
  if (!(await memoryOn(admin, input.userId))) return null;
  const now = input.now ?? Date.now();
  const correcting = isChatCorrection(current);
  const key = chatPendingKey(input.userId);
  let learned = 0;
  try {
    const prev = parseChatCandidate(await readPendingRaw(admin, key));
    const fresh = buildChatCandidate({ request: texts[texts.length - 2] ?? "", correction: current, now });
    // Mesma mensagem de novo (o navegador repete 1x quando a rede cai): não conta duas vezes.
    const repeated = !!prev && !!fresh && prev.corrections[prev.corrections.length - 1] === fresh.corrections[0];
    if (prev && !repeated) {
      const s = settleChatCandidate(prev, current, now);
      if (s.outcome === "worked") {
        if (await saveLesson(admin, input.userId, s.lesson.content, s.lesson.importance)) learned += 1;
        await dropPending(admin, key);
      } else if (s.outcome === "retry") {
        await savePending(admin, key, JSON.stringify(s.candidate), CHAT_LESSON_LIMITS.candidateTtlMs);
      } else {
        await dropPending(admin, key);
        if (s.outcome === "expired" && fresh) await savePending(admin, key, JSON.stringify(fresh), CHAT_LESSON_LIMITS.candidateTtlMs);
      }
    }
    if (!prev && fresh) await savePending(admin, key, JSON.stringify(fresh), CHAT_LESSON_LIMITS.candidateTtlMs);
  } catch {
    // sem lição desta vez; o pedido segue normal
  }
  let used = 0;
  let message: ChatLessonsResult["message"] = null;
  let reminder: string | null = null;
  try {
    const query = correcting ? texts[texts.length - 2] ?? current : current;
    const ranked = rankChatLessons(query, (await loadByPrefix(admin, input.userId, CHAT_LESSON_PREFIX)) as StoredChatLesson[], {});
    message = chatLessonsMessage(ranked, { maxTokens: cfg.maxTokens, correcting: false });
    used = message ? ranked.length : 0;
    reminder = used && !correcting ? chatLessonReminder(ranked) : null;
  } catch {
    message = null;
  }
  console.log(`[vertal-lessons] chat used=${used} learned=${learned} correcting=${correcting}`);
  return { message, hint: correcting ? CHAT_CORRECTION_HINT : null, reminder, used, learned, correcting };
}

/**
 * Memórias do chat sem as linhas de lição, quando as lições estão ligadas para a pessoa
 * (a lição entra pelo bloco próprio + lembrete no pedido; como nota solta ela era ignorada).
 * Desligado → o mesmo texto.
 */
export function vertalLessonsChatMemories(env: Env, userId: string | null | undefined, memories: string): string {
  const cfg = loadVertalLessonsConfig(env);
  if (!vertalLessonsAllowed(cfg, userId) || !cfg.chat) return memories;
  return stripChatLessonLines(memories);
}

// ---------------------------------------------------------------------------
// Vibe Code (PR #346)
// ---------------------------------------------------------------------------

/**
 * Antes de gerar: fecha o candidato anterior (funcionou / não resolveu) e devolve o bloco de
 * lições relevantes como DADOS. Nunca lança; desligado → { block: "" } sem tocar no banco.
 */
export async function vertalLessonsForRequest(
  admin: any,
  env: Env,
  input: { userId: string; projectId: string | null; prompt: string; send?: Send },
): Promise<{ block: string; used: number; learned: number }> {
  const cfg = loadVertalLessonsConfig(env);
  if (!vertalLessonsAllowed(cfg, input.userId) || !cfg.vibe) return { block: "", used: 0, learned: 0 };
  if (!(await memoryOn(admin, input.userId))) return { block: "", used: 0, learned: 0 };
  let learned = 0;
  const key = pendingKey(input.userId, input.projectId);
  try {
    const prev = parseCandidate(await readPendingRaw(admin, key));
    if (prev) {
      const s = settleCandidate(prev, input.prompt, { project: projectTag(input.projectId) });
      if (s) {
        for (const l of s.lessons) if (await saveLesson(admin, input.userId, l.content, l.importance)) learned += 1;
        await dropPending(admin, key);
        if (learned && input.send) {
          input.send({
            kind: "memory",
            status: "success",
            title: s.outcome === "worked" ? "Aprendi com a última correção (Vertal)" : "Anotei que a última correção não resolveu (Vertal)",
          });
        }
      }
    }
  } catch {
    // sem lição desta vez; o pedido segue normal
  }
  try {
    const ranked = rankLessons(input.prompt, (await loadByPrefix(admin, input.userId, LESSON_PREFIX)) as StoredLesson[], { project: projectTag(input.projectId) });
    const block = formatLessonsBlock(ranked, cfg.maxTokens);
    if (block && input.send) input.send({ kind: "memory", status: "success", title: `${VERTAL_LESSON_STEP}: usando ${ranked.length} lição(ões) para não repetir erro` });
    console.log(`[vertal-lessons] vibe used=${block ? ranked.length : 0} learned=${learned}`);
    return { block, used: block ? ranked.length : 0, learned };
  } catch {
    return { block: "", used: 0, learned };
  }
}

/** Depois de uma execução que mudou arquivos: guarda o candidato (erro + correção) para confirmar no próximo pedido. */
export async function vertalLessonsAfterRun(
  admin: any,
  env: Env,
  input: { userId: string; projectId: string | null; prompt: string; reply?: string; files: string[] },
): Promise<boolean> {
  const cfg = loadVertalLessonsConfig(env);
  if (!vertalLessonsAllowed(cfg, input.userId) || !cfg.vibe) return false;
  try {
    if (!(await memoryOn(admin, input.userId))) return false;
    const c = buildCandidate({ projectId: input.projectId, prompt: input.prompt, reply: input.reply, files: input.files });
    if (!c) return false;
    await savePending(admin, pendingKey(input.userId, input.projectId), JSON.stringify(c), LESSON_LIMITS.candidateTtlMs);
    return true;
  } catch {
    return false;
  }
}
