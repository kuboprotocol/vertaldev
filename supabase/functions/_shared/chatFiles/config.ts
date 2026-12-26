// Vertal Chat · Arquivos — liga/desliga e limites. Módulo puro.
//
// Flags (segredo avulso OU chave dentro do segredo JSON VERTAL_GPU_CONFIG; o avulso vence —
// o projeto Supabase está no teto de 100 segredos, então o normal é dentro do VERTAL_GPU_CONFIG):
//   VERTAL_CHAT_FILES_ENABLED          vazio = LIGADO só para a lista; "off"/"false" = desligado para todos
//   VERTAL_CHAT_FILES_USER_IDS         lista (uuids separados por vírgula). Vazio = só a conta do Laércio.
//                                      "*" = todo mundo (decisão dele; nunca o padrão).
//   VERTAL_CHAT_FILES_MAX_MB           tamanho máximo por arquivo (padrão 50, teto 500; o bucket também limita)
//   VERTAL_CHAT_FILES_MAX_FILES        arquivos por envio (padrão 10, teto 50)
//   VERTAL_CHAT_FILES_QUOTA_MB         espaço total por conta (padrão 2048)
//   VERTAL_CHAT_FILES_MAX_TEXT_CHARS   texto guardado por arquivo para a IA consultar (padrão 400000)
//   VERTAL_CHAT_FILES_VISION           leitura de imagens pela Vertal Visão (padrão ligado; "off" desliga)
//   VERTAL_CHAT_FILES_VISION_MODEL     modelo multimodal da reserva (padrão o mesmo da Vertal Visão)
//   VERTAL_CHAT_FILES_VISION_ORDER     "fast" (padrão) = reserva rápida primeiro, GPU própria só se ela falhar;
//                                      "own" = própria primeiro (antigo; a própria fria levava ~45 s por imagem)
//   VERTAL_CHAT_FILES_VISION_TIMEOUT_S prazo de cada tentativa da visão (padrão 20 s, 5–60)
//   VERTAL_CHAT_FILES_ZIP_MAX_ENTRIES  arquivos lidos dentro de um compactado (padrão 500)
//   VERTAL_CHAT_FILES_ZIP_MAX_MB       total descompactado lido de um compactado (padrão 200)
//   VERTAL_CHAT_FILES_ZIP_MAX_DEPTH    compactado dentro de compactado (padrão 2)
//   VERTAL_CHAT_FILES_ZIP_MAX_RATIO    taxa de compressão máxima por arquivo (padrão 200; acima = bomba)
//   VERTAL_CHAT_FILES_TRANSCRIBE       transcrição de áudio/vídeo (Whisper na Groq se houver GROQ_API_KEY, senão o multimodal da Vertal Visão; padrão ligado; "off" desliga)
//   VERTAL_CHAT_FILES_TRANSCRIBE_MAX_MB tamanho máximo do áudio/vídeo transcrito (padrão 15 = cabe inline no multimodal, 1–100)
// Sem cobrança: nenhuma operação desconta créditos (preço é decisão do Laércio; ver docs/VERTAL-CHAT-ARQUIVOS.md).

type Env = Record<string, string | undefined>;

export const CHAT_FILES_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

const FALSY = /^(0|false|no|off|nao|não)$/i;
const FLAG_KEY = /^VERTAL_CHAT_FILES_[A-Z_]+$/;

/** Traz VERTAL_CHAT_FILES_* de dentro do VERTAL_GPU_CONFIG. O segredo avulso vence. */
export function chatFilesEnvFrom(env: Env): Env {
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

export interface ChatFilesConfig {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
  maxBytes: number;
  maxFilesPerSend: number;
  quotaBytes: number;
  maxTextChars: number;
  vision: boolean;
  visionModel: string;
  /** "fast" = reserva paga rápida primeiro; "own" = GPU própria primeiro. */
  visionOrder: "fast" | "own";
  visionTimeoutMs: number;
  zip: { maxEntries: number; maxTotalBytes: number; maxDepth: number; maxRatio: number };
  /** Transcrição de áudio/vídeo (texto pesquisável). */
  transcribe: boolean;
  transcribeMaxBytes: number;
}

const MB = 1024 * 1024;
const int = (v: string | undefined, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.max(min, Math.floor(n))) : def;
};

export function loadChatFilesConfig(envIn: Env): ChatFilesConfig {
  const env = chatFilesEnvFrom(envIn ?? {});
  const rawIds = (env.VERTAL_CHAT_FILES_USER_IDS ?? "").trim();
  const ids = (rawIds || CHAT_FILES_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return {
    enabled: !FALSY.test((env.VERTAL_CHAT_FILES_ENABLED ?? "").trim()),
    allUsers: ids.includes("*"),
    userIds: ids.filter((s) => s !== "*"),
    maxBytes: int(env.VERTAL_CHAT_FILES_MAX_MB, 50, 1, 500) * MB,
    maxFilesPerSend: int(env.VERTAL_CHAT_FILES_MAX_FILES, 10, 1, 50),
    quotaBytes: int(env.VERTAL_CHAT_FILES_QUOTA_MB, 2048, 10, 1_000_000) * MB,
    maxTextChars: int(env.VERTAL_CHAT_FILES_MAX_TEXT_CHARS, 400_000, 1_000, 2_000_000),
    vision: !FALSY.test((env.VERTAL_CHAT_FILES_VISION ?? "").trim()),
    visionModel: (env.VERTAL_CHAT_FILES_VISION_MODEL ?? "").trim(),
    visionOrder: /^(own|propria|própria|own_first)$/i.test((env.VERTAL_CHAT_FILES_VISION_ORDER ?? "").trim()) ? "own" : "fast",
    visionTimeoutMs: int(env.VERTAL_CHAT_FILES_VISION_TIMEOUT_S, 20, 5, 60) * 1000,
    zip: {
      maxEntries: int(env.VERTAL_CHAT_FILES_ZIP_MAX_ENTRIES, 500, 1, 5_000),
      maxTotalBytes: int(env.VERTAL_CHAT_FILES_ZIP_MAX_MB, 200, 1, 2_000) * MB,
      maxDepth: int(env.VERTAL_CHAT_FILES_ZIP_MAX_DEPTH, 2, 0, 5),
      maxRatio: int(env.VERTAL_CHAT_FILES_ZIP_MAX_RATIO, 200, 10, 10_000),
    },
    transcribe: !FALSY.test((env.VERTAL_CHAT_FILES_TRANSCRIBE ?? "").trim()),
    transcribeMaxBytes: int(env.VERTAL_CHAT_FILES_TRANSCRIBE_MAX_MB, 15, 1, 100) * MB,
  };
}

/** Esta conta pode usar os arquivos do chat? Fora da lista: nada muda (prompt, ações e tela iguais aos de antes). */
export function chatFilesAllowed(cfg: ChatFilesConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(userId.trim().toLowerCase());
}

/** O que o navegador recebe no op "config" (sem segredos). */
export function publicChatFilesConfig(cfg: ChatFilesConfig, allowed: boolean) {
  return allowed
    ? { enabled: true, max_bytes: cfg.maxBytes, max_files: cfg.maxFilesPerSend, quota_bytes: cfg.quotaBytes, max_text_chars: cfg.maxTextChars, vision: cfg.vision, transcribe: cfg.transcribe, transcribe_max_bytes: cfg.transcribeMaxBytes, zip: { max_entries: cfg.zip.maxEntries, max_total_bytes: cfg.zip.maxTotalBytes, max_depth: cfg.zip.maxDepth, max_ratio: cfg.zip.maxRatio } }
    : { enabled: false };
}
