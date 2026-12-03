// Vibe Code · Arquivos — liga/desliga. Módulo puro.
//
// O "+" do Vibe Code usa o MESMO sistema de arquivos do Vertal Chat (bucket chat-files, tabelas vertal_chat_files /
// vertal_chat_file_chunks, catálogo de 316 tipos, limites de ZIP). Por isso a conta precisa estar liberada nos DOIS:
//   1) VERTAL_CHAT_FILES_* (ver ../chatFiles/config.ts; padrão = só a conta do Laércio) e
//   2) VERTAL_VIBE_FILES_*:
//        VERTAL_VIBE_FILES_ENABLED    vazio = ligado só para a lista; "off"/"false" = desligado para todos (sem deploy)
//        VERTAL_VIBE_FILES_USER_IDS   uuids separados por vírgula. Vazio = só a conta do Laércio. "*" = todos (decisão dele).
//        VERTAL_VIBE_FILES_ASSETS     publicar imagem/áudio/vídeo no bucket público quando o pedido mandar usar no app
//                                     (padrão ligado; "off" = o agente só recebe a descrição)
// Segredo avulso OU chave dentro do segredo JSON VERTAL_GPU_CONFIG (o avulso vence). Sem cobrança nenhuma.
import { chatFilesAllowed, loadChatFilesConfig, type ChatFilesConfig } from "../chatFiles/config.ts";

type Env = Record<string, string | undefined>;

export const VIBE_FILES_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

const FALSY = /^(0|false|no|off|nao|não)$/i;
const FLAG_KEY = /^VERTAL_VIBE_FILES_[A-Z_]+$/;

/** Traz VERTAL_VIBE_FILES_* de dentro do VERTAL_GPU_CONFIG. O segredo avulso vence. */
export function vibeFilesEnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!FLAG_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
  }
  return out;
}

export interface VibeFilesConfig {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
  assets: boolean;
  chat: ChatFilesConfig;
}

export function loadVibeFilesConfig(envIn: Env): VibeFilesConfig {
  const env = vibeFilesEnvFrom(envIn ?? {});
  const rawIds = (env.VERTAL_VIBE_FILES_USER_IDS ?? "").trim();
  const ids = (rawIds || VIBE_FILES_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return {
    enabled: !FALSY.test((env.VERTAL_VIBE_FILES_ENABLED ?? "").trim()),
    allUsers: ids.includes("*"),
    userIds: ids.filter((s) => s !== "*"),
    assets: !FALSY.test((env.VERTAL_VIBE_FILES_ASSETS ?? "").trim()),
    chat: loadChatFilesConfig(envIn ?? {}),
  };
}

/** A conta pode usar o "+" do Vibe Code? Precisa estar liberada nos arquivos do chat E no Vibe. */
export function vibeFilesAllowed(cfg: VibeFilesConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  if (!chatFilesAllowed(cfg.chat, userId)) return false;
  return cfg.allUsers || cfg.userIds.includes(userId.trim().toLowerCase());
}
