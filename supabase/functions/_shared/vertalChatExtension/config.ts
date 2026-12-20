// Vertal Chat · extensão do navegador — configuração (lógica pura: sem Deno, sem rede). Aditivo e DESLIGADO por padrão.
//
// O projeto Supabase está no limite de segredos, então tudo vem de chaves VERTAL_CHAT_EXTENSION_* dentro do JSON que já
// existe (VERTAL_GPU_CONFIG). Um segredo avulso com o mesmo nome vence. Nada aqui guarda senha, chave ou frase-semente.
//
//   VERTAL_CHAT_EXTENSION_ENABLED    "true" liga a ação "chat_extension" no servidor (padrão: desligado → 404)
//   VERTAL_CHAT_EXTENSION_USER_IDS   lista de ids separados por vírgula. Vazia = NINGUÉM. "*" = todas as contas.
//   VERTAL_CHAT_EXTENSION_AGENT      "true" liga o agente que age nas abas do próprio usuário (padrão: desligado)
//   VERTAL_CHAT_EXTENSION_TRADE      "true" mostra a aba Trade na extensão. Quem decide de verdade continua sendo o
//                                    Vertal Trade AI (VERTAL_TRADE_ENABLED + VERTAL_TRADE_USER_IDS, só testnet/paper).
//   VERTAL_CHAT_EXTENSION_MAX_STEPS  máximo de passos por tarefa do agente (padrão = VERTAL_AGENT_MAX_STEPS, 2000, com a
//                                    tarefa longa ligada; 25 com ela desligada; teto 2000 — LONG_RUN 2026-12-20, antes teto 40)

import { LONG_RUN_LIMITS, loadLongRunConfig } from "../agentLongRun.ts"; // LONG_RUN

export type ChatExtEnv = Record<string, string | undefined>;

const KEY = /^VERTAL_CHAT_EXTENSION_[A-Z0-9_]+$/;
export const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());

/** Expande só as chaves VERTAL_CHAT_EXTENSION_* de dentro do VERTAL_GPU_CONFIG (o resto do ambiente fica igual). */
export function expandChatExtEnv(env: ChatExtEnv): ChatExtEnv {
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return env;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return env;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return env;
  const out: ChatExtEnv = { ...env };
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
  }
  return out;
}

const idList = (v: string | undefined) => (v ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

/** Ligado E na lista. Lista vazia = ninguém (nunca "todo mundo" por engano). */
export function isChatExtEnabled(env: ChatExtEnv, userId: string): boolean {
  if (!truthy(env.VERTAL_CHAT_EXTENSION_ENABLED)) return false;
  const ids = idList(env.VERTAL_CHAT_EXTENSION_USER_IDS);
  if (!ids.length) return false;
  return ids.includes("*") || ids.includes(String(userId ?? "").toLowerCase());
}

export interface ChatExtFlags { agent: boolean; trade: boolean; maxSteps: number }

export function chatExtFlags(env: ChatExtEnv): ChatExtFlags {
  const longRun = loadLongRunConfig(env); // LONG_RUN: mesma regra de 2000 passos dos outros agentes (kill switch volta a 25)
  const fallback = longRun.enabled ? longRun.maxSteps : 25;
  const n = Math.floor(Number(env.VERTAL_CHAT_EXTENSION_MAX_STEPS ?? fallback));
  return {
    agent: truthy(env.VERTAL_CHAT_EXTENSION_AGENT),
    trade: truthy(env.VERTAL_CHAT_EXTENSION_TRADE),
    maxSteps: Number.isFinite(n) && n > 0 ? Math.min(n, LONG_RUN_LIMITS.maxSteps) : fallback,
  };
}

export const CHAT_EXTENSION_VERSION = "0.1.0";
