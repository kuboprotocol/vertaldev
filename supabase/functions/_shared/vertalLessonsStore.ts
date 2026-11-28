// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// Memória que aprende com erros + proteção de chaves no motor do Vibe Code — camada com banco.
// A lógica fica em vertalLessons.ts / vertalCommands.ts (puras, testadas no Vitest).
//
// Armazenamento SEM migration nova (fallback que já existe em produção):
//   • lições confirmadas → public.vertal_chat_memories (kind 'note', prefixo "Lição Vibe Code"),
//     gravadas pela RPC vertal_chat_memory_upsert (deduplica textos parecidos e respeita o teto
//     de 400 por usuário). Aparecem em /memoria e saem com /esquecer, como qualquer memória.
//   • candidato pendente (erro + correção ainda não confirmada) → public.ai_gateway_cache
//     (chave vertal-lesson:<user>:<projeto>, expira em 6 h). Só o service role acessa.
// A tabela própria proposta (docs/vertal-code-ai/proposed-migration-vertal-lessons.sql) NÃO é
// necessária para funcionar e NÃO foi aplicada.
//
// Desligado (flag/allowlist/memória do usuário desligada) → não toca no banco e devolve vazio.

import { isSensitive } from "./chatMemory.ts";
import { loadVertalCommandsConfig, redactChatMessagesInPlace, vertalCommandsAllowed } from "./vertalCommands.ts";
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

type Env = Record<string, string | undefined>;
type Send = (step: Record<string, unknown>) => void;

export const VERTAL_LESSON_STEP = "Lições da Vertal";

const pendingKey = (userId: string, projectId: string | null) => `vertal-lesson:${userId}:${projectTag(projectId)}`;

async function memoryOn(admin: any, userId: string): Promise<boolean> {
  try {
    const { data, error } = await admin.from("vertal_chat_memory_settings").select("enabled").eq("user_id", userId).maybeSingle();
    if (error) return false; // tabela indisponível → desligado
    return data ? data.enabled !== false : true;
  } catch {
    return false;
  }
}

async function readPending(admin: any, key: string) {
  const { data } = await admin.from("ai_gateway_cache").select("content, expires_at").eq("key", key).maybeSingle();
  if (!data || Date.parse(data.expires_at) < Date.now()) return null;
  return parseCandidate(data.content);
}

async function savePending(admin: any, key: string, content: string) {
  await admin.from("ai_gateway_cache").upsert(
    { key, content, task_kind: "vertal_lesson", model: "vertal", expires_at: new Date(Date.now() + LESSON_LIMITS.candidateTtlMs).toISOString() },
    { onConflict: "key" },
  );
}

async function dropPending(admin: any, key: string) {
  await admin.from("ai_gateway_cache").delete().eq("key", key);
}

/** Grava uma lição (só se passar no filtro de dados sensíveis da memória). */
async function saveLesson(admin: any, userId: string, content: string, importance: number): Promise<boolean> {
  if (!isLessonContent(content) || isSensitive(content)) return false;
  const { error } = await admin.rpc("vertal_chat_memory_upsert", {
    p_user_id: userId,
    p_kind: "note",
    p_content: content,
    p_importance: importance,
    p_conversation_id: null,
    p_max: 400,
  });
  return !error;
}

async function loadLessons(admin: any, userId: string): Promise<StoredLesson[]> {
  const { data, error } = await admin
    .from("vertal_chat_memories")
    .select("id, content, importance, updated_at")
    .eq("user_id", userId)
    .eq("kind", "note")
    .like("content", `${LESSON_PREFIX}%`)
    .order("updated_at", { ascending: false })
    .limit(120);
  if (error) return [];
  return (data ?? []) as StoredLesson[];
}

/**
 * Antes de gerar: fecha o candidato anterior (funcionou / não resolveu) e devolve o bloco de
 * lições relevantes como DADOS. Nunca lança; desligado → { block: "" } sem tocar no banco.
 */
export async function vertalLessonsForRequest(
  admin: any,
  env: Env,
  input: { userId: string; projectId: string | null; prompt: string; send?: Send },
): Promise<{ block: string; used: number; learned: number }> {
  const cfg = loadVertalCommandsConfig(env);
  if (!vertalCommandsAllowed(cfg, input.userId) || !cfg.lessons) return { block: "", used: 0, learned: 0 };
  if (!(await memoryOn(admin, input.userId))) return { block: "", used: 0, learned: 0 };
  let learned = 0;
  const key = pendingKey(input.userId, input.projectId);
  try {
    const prev = await readPending(admin, key);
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
    const ranked = rankLessons(input.prompt, await loadLessons(admin, input.userId), { project: projectTag(input.projectId) });
    const block = formatLessonsBlock(ranked, cfg.lessonsMaxTokens);
    if (block && input.send) input.send({ kind: "memory", status: "success", title: `${VERTAL_LESSON_STEP}: usando ${ranked.length} lição(ões) para não repetir erro` });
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
  const cfg = loadVertalCommandsConfig(env);
  if (!vertalCommandsAllowed(cfg, input.userId) || !cfg.lessons) return false;
  try {
    if (!(await memoryOn(admin, input.userId))) return false;
    const c = buildCandidate({ projectId: input.projectId, prompt: input.prompt, reply: input.reply, files: input.files });
    if (!c) return false;
    await savePending(admin, pendingKey(input.userId, input.projectId), JSON.stringify(c));
    return true;
  } catch {
    return false;
  }
}

/**
 * Defesa em profundidade: tira chaves coladas das mensagens do usuário ANTES do modelo
 * (o navegador já bloqueia; isto cobre API, app antigo, histórico). Desligado → 0, nada muda.
 */
export function vertalCommandsRedactForModel(env: Env, userId: string, messages: Array<{ role: string; content: unknown }>, send?: Send): number {
  const cfg = loadVertalCommandsConfig(env);
  if (!vertalCommandsAllowed(cfg, userId) || !cfg.redact) return 0;
  const n = redactChatMessagesInPlace(messages);
  if (n && send) send({ kind: "memory", status: "skipped", title: "Chave removida da mensagem (Vertal)", detail: "Chaves não vão para o modelo. Guarde no cofre com /chaves." });
  return n;
}
