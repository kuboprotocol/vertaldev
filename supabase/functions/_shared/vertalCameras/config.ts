// Vertal Câmeras · liga/desliga, allowlist e preços. Módulo puro (Deno, navegador e vitest).
//
// Flags (segredo avulso OU chave dentro do segredo JSON VERTAL_GPU_CONFIG; o avulso vence — o projeto
// Supabase está no teto de 100 segredos, então o normal é dentro do VERTAL_GPU_CONFIG):
//   VERTAL_CAMERAS_ENABLED        "true" liga a parte do servidor. Vazio/qualquer outra coisa = DESLIGADO (404).
//   VERTAL_CAMERAS_USER_IDS       uuids separados por vírgula (ou lista JSON). Vazio = só a conta do Laércio.
//                                 "*" = todo mundo (decisão dele; nunca o padrão).
//   VERTAL_CAMERAS_CHARGE         "true" desconta créditos de verdade. Padrão: desligado (só estimativa).
//   VERTAL_CAMERAS_PRICES         JSON com os preços (créditos) que vencem os padrões abaixo, ex.: {"describe":2}.
//   VERTAL_CAMERAS_STOP_BELOW     saldo (créditos) abaixo do qual a gravação/análise para com aviso. Padrão 2.
//   VERTAL_CAMERAS_EMAIL_DAILY_CAP e-mails por conta por dia (padrão 20, teto 200).
//   VERTAL_CAMERAS_EMAIL_FROM     remetente (padrão "Vertal <ola@vertalrun.com>", domínio já verificado no Resend).
//   VERTAL_CAMERAS_CLOUD_CLIPS    reservado (fase 2): clipes na nuvem. Hoje nada sobe para a nuvem.
// Visão/transcrição usam a MESMA cadeia da Vertal Visão/Ouvir (VERTAL_OWN_OMNI_* + reserva com
// VERTAL_CODE_AI_ALLOW_PAID). Sem ela, "descrever" e "transcrever" respondem "indisponível".

export type CamEnv = Record<string, string | undefined>;

export const CAMERAS_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

/** 1 crédito = 1.000.000 micro. Preços por minuto são frações de crédito. */
export const MICRO = 1_000_000;

/**
 * Preços PROPOSTOS (créditos). Referência do repo: 1 crédito ≈ US$0,03 no varejo
 * (docs/VERTAL-CODE-AI.md: créditos = (custo + US$0,05) × 1,5 ÷ US$0,03).
 * Ver ao vivo e gravar no próprio aparelho não custam nada à Vertal (P2P, arquivo local); a cobrança
 * por minuto existe porque o Laércio pediu "debitar aos poucos enquanto roda". Ele decide os valores.
 */
export const DEFAULT_CAMERA_PRICES = {
  /** Ver ao vivo (P2P). */
  live_per_min: 0,
  /** Gravar vídeo no aparelho, por câmera. 0,05/min = 3 créditos por hora. */
  record_video_per_min: 0.05,
  /** Gravar só áudio, por câmera. */
  record_audio_per_min: 0.03,
  /** Gravar vídeo + áudio, por câmera. */
  record_both_per_min: 0.06,
  /** "Mapear o que acontece": contagem de pessoas no aparelho + regras ligadas, por câmera. */
  map_per_min: 0.05,
  /** Descrever/resumir uma imagem (Vertal Visão), por pedido. */
  describe: 3,
  /** Transcrever áudio, por minuto (mínimo 1). */
  transcribe_per_min: 1,
  /** Cada e-mail enviado por uma regra ou pelo chat. */
  email: 0.5,
} as const;

export type CameraPrices = { -readonly [K in keyof typeof DEFAULT_CAMERA_PRICES]: number };

export interface CamerasConfig {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
  charge: boolean;
  prices: CameraPrices;
  stopBelow: number;
  emailDailyCap: number;
  emailFrom: string;
  cloudClips: boolean;
}

const TRUE = /^(1|true|yes|on|sim)$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY_RE = /^VERTAL_CAMERAS_[A-Z_]+$/;

/** Traz VERTAL_CAMERAS_* de dentro do VERTAL_GPU_CONFIG. O segredo avulso vence. Objetos viram JSON. */
export function camerasEnvFrom(env: CamEnv): CamEnv {
  const out: CamEnv = { ...env };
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
    if (!KEY_RE.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.map((x) => String(x ?? "")).join(",");
    else if (v && typeof v === "object") out[k] = JSON.stringify(v);
  }
  return out;
}

const num = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && String(v ?? "").trim() !== "" ? Math.min(Math.max(n, min), max) : def;
};

function pricesFrom(raw: string | undefined): CameraPrices {
  const out: CameraPrices = { ...DEFAULT_CAMERA_PRICES };
  if (!raw?.trim()) return out;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    for (const k of Object.keys(out) as Array<keyof CameraPrices>) {
      if (o && k in o) out[k] = num(o[k], out[k], 0, 1000);
    }
  } catch { /* JSON ruim = padrões */ }
  return out;
}

export function camerasConfig(envIn: CamEnv): CamerasConfig {
  const env = camerasEnvFrom(envIn);
  const ids = String(env.VERTAL_CAMERAS_USER_IDS ?? "")
    .replace(/[[\]"]/g, "")
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s === "*" || UUID_RE.test(s));
  const from = String(env.VERTAL_CAMERAS_EMAIL_FROM ?? "").trim();
  return {
    enabled: TRUE.test(String(env.VERTAL_CAMERAS_ENABLED ?? "").trim()),
    allUsers: ids.includes("*"),
    userIds: ids.length ? ids.filter((s) => s !== "*") : [...CAMERAS_OWNER_IDS],
    charge: TRUE.test(String(env.VERTAL_CAMERAS_CHARGE ?? "").trim()),
    prices: pricesFrom(env.VERTAL_CAMERAS_PRICES),
    stopBelow: num(env.VERTAL_CAMERAS_STOP_BELOW, 2, 0, 10_000),
    emailDailyCap: Math.floor(num(env.VERTAL_CAMERAS_EMAIL_DAILY_CAP, 20, 1, 200)),
    emailFrom: /<[^@\s]+@[^>\s]+>$|^[^@\s]+@[^@\s]+$/.test(from) ? from : "Vertal <ola@vertalrun.com>",
    cloudClips: TRUE.test(String(env.VERTAL_CAMERAS_CLOUD_CLIPS ?? "").trim()),
  };
}

/** A conta pode usar? Servidor desligado = ninguém. Lista vazia = só o Laércio. */
export function camerasAllowed(cfg: CamerasConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).trim().toLowerCase());
}
