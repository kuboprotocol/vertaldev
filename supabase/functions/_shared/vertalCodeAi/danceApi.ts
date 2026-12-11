// VERTAL AI API · MODO DANÇA (foto → pessoas dançando no ritmo da música) — regras puras (sem rede), testadas em
// src/lib/vertalCodeAi/__tests__/danceApi.test.ts.
//
// POST /v1/videos/generations {mode:"dance", image_url | image_b64, consent:true, duration_seconds?(4–30, padrão 12),
//   aspect?("9:16"|"1:1"), choreo?("pop"|"festa"|"celebracao"|"mix"), audio_url? (faixa do usuário) | music?:{prompt,bpm},
//   motion_url? (vídeo de movimento do usuário; exige motion_rights:true), end_user?}
//   → motor Modal "vertal-dance" (infra/vertal-gpu-modal/vertal_dance.py): moderação (Qwen2.5-VL: menores, figuras
//   públicas, nudez) → separa as pessoas (1–5) → corpo inteiro fiel (Qwen-Image-Edit-2509) → pose da coreografia no
//   compasso (ViTPose + batidas) → Wan2.2-Animate-14B por pessoa → recorte SAM 2.1 → palco + reflexo + logo + "Gerado por IA"
//   + música -14 LUFS. GET /v1/videos/dnc_… acompanha.
//
// SEGURANÇA: sem consent:true → 400 consent_required (o app mostra a caixa "Tenho autorização de todas as pessoas da foto").
// COBRANÇA: DESLIGADA por padrão (VERTAL_VIDEO_API_DANCE_CHARGE=true liga) — enquanto Laércio não aprova o preço, o
// job devolve o custo medido e o preço proposto (custo × 4,333, a mesma margem do cinema), sem debitar nada.
// Liga POR CHAVE: vertal_ai_api_keys.features {"dance": true} ou VERTAL_VIDEO_API_DANCE_ENABLED=true + _KEY_IDS.
// Interruptor geral: VERTAL_VIDEO_API_DANCE_ENABLED=false.

type Env = Record<string, string | undefined>;

const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());
const falsy = (v: string | undefined) => /^(0|false|no|off|nao|não)$/i.test((v ?? "").trim());
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");

function num(v: string | undefined, d: number, min: number, max: number): number {
  const n = Number((v ?? "").trim().replace(",", "."));
  return (v ?? "").trim() !== "" && Number.isFinite(n) && n >= min && n <= max ? n : d;
}

export const DANCE_CHOREOS = ["pop", "festa", "celebracao", "mix"] as const;
export type DanceChoreo = (typeof DANCE_CHOREOS)[number];

export interface DanceConfig {
  maxSeconds: number;
  /** Teto de CUSTO por vídeo (US$): o motor para antes de passar. */
  maxCostUsd: number;
  retailMarkup: number;
  charge: boolean;
  steps: number;
}

export function loadDanceConfig(env: Env): DanceConfig {
  return {
    maxSeconds: Math.floor(num(env.VERTAL_VIDEO_API_DANCE_MAX_SECONDS, 30, 4, 30)),
    maxCostUsd: num(env.VERTAL_VIDEO_API_DANCE_MAX_COST_USD, 4.0, 0.2, 20),
    retailMarkup: num(env.VERTAL_VIDEO_API_DANCE_RETAIL_MARKUP, 1.3 / 0.3, 1, 20),
    charge: truthy(env.VERTAL_VIDEO_API_DANCE_CHARGE),
    steps: Math.floor(num(env.VERTAL_VIDEO_API_DANCE_STEPS, 20, 8, 30)),
  };
}

/** Dança: desligada por padrão; liga por chave (features.dance) ou lista; _ENABLED=false (ou o vídeo todo) desliga. */
export function danceEnabledFor(env: Env, key: { id: string; features?: unknown }): boolean {
  if (falsy(env.VERTAL_VIDEO_API_DANCE_ENABLED) || falsy(env.VERTAL_VIDEO_API_ENABLED)) return false;
  const f = key.features as { dance?: unknown } | null | undefined;
  if (f && typeof f === "object" && f.dance === true) return true;
  if (!truthy(env.VERTAL_VIDEO_API_DANCE_ENABLED)) return false;
  const ids = (env.VERTAL_VIDEO_API_DANCE_KEY_IDS ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => UUID_RE.test(s));
  return ids.includes(key.id.toLowerCase());
}

export function danceRetailPriceUsd(cfg: DanceConfig, costUsd: number): number {
  return Math.round(costUsd * cfg.retailMarkup * 100) / 100;
}

/** Estimativa de custo (H100, Wan-Animate 480×832, 20 passos): subida + por pessoa por segmento de 77 quadros a 16 fps. */
export function danceEstCostUsd(people: number, seconds: number): number {
  const frames = Math.max(77, Math.round(seconds * 16));
  const segs = frames <= 77 ? 1 : 1 + Math.ceil((frames - 77) / 76);
  const gpuS = 150 + 60 + Math.max(1, Math.min(5, people)) * (segs * 95 + 25) + 20;
  return Math.round((gpuS * 0.001097 + 0.03) * 1e4) / 1e4;
}

export interface DanceRequest {
  seconds: number;
  aspect: "9:16" | "1:1";
  choreo: DanceChoreo;
  imageUrl: string | null;
  imageB64: string | null;
  audioUrl: string | null;
  motionUrl: string | null;
  music: { prompt: string; bpm: number } | null;
}
export type DanceParse = { ok: true; req: DanceRequest } | { ok: false; status: number; code: string; message: string };

export function parseDanceRequest(cfg: DanceConfig, body: Record<string, unknown>): DanceParse {
  if (body.consent !== true) {
    return { ok: false, status: 400, code: "consent_required", message: "consent:true is required: confirm you have permission from every person in the photo." };
  }
  const rawSec = Number(body.duration_seconds ?? body.seconds ?? 12);
  const seconds = Math.round(Math.max(4, Math.min(cfg.maxSeconds, Number.isFinite(rawSec) ? rawSec : 12)));
  const aspect = body.aspect === "1:1" ? "1:1" : "9:16";
  const ch = clean(body.choreo ?? body.choreography, 20).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const choreo = ((DANCE_CHOREOS as readonly string[]).includes(ch) ? ch : "mix") as DanceChoreo;
  const imageUrl = clean(body.image_url, 2000) || null;
  const b64 = typeof body.image_b64 === "string" ? body.image_b64.replace(/^data:image\/[a-z]+;base64,/i, "").trim() : "";
  if (!imageUrl && !b64) return { ok: false, status: 400, code: "image_required", message: "image_url or image_b64 (a photo with 1-5 people) is required." };
  if (b64 && (b64.length < 1000 || b64.length > 14_000_000 || !/^[A-Za-z0-9+/=\s]+$/.test(b64))) {
    return { ok: false, status: 400, code: "invalid_image", message: "image_b64 must be a JPEG/PNG under 10 MB." };
  }
  const motionUrl = clean(body.motion_url, 2000) || null;
  if (motionUrl && body.motion_rights !== true) {
    return { ok: false, status: 400, code: "motion_rights_required", message: "motion_rights:true is required with motion_url (you own or may use that video)." };
  }
  const audioUrl = clean(body.audio_url, 2000) || null;
  const m = body.music && typeof body.music === "object" ? (body.music as Record<string, unknown>) : null;
  const bpm = Number(m?.bpm);
  const music = audioUrl ? null : { prompt: clean(m?.prompt, 600), bpm: Number.isFinite(bpm) && bpm >= 70 && bpm <= 160 ? Math.round(bpm) : 120 };
  return { ok: true, req: { seconds, aspect, choreo, imageUrl, imageB64: b64 || null, audioUrl, motionUrl, music } };
}

/** URL do motor de dança: VERTAL_OWN_DANCE_URL ou a do vídeo trocando o app (mesmo workspace/token). */
export function danceEngineUrl(env: Env): string {
  const own = (env.VERTAL_OWN_DANCE_URL ?? "").trim().replace(/\/+$/, "");
  if (/^https:\/\//i.test(own)) return own;
  const v = (env.VERTAL_OWN_VIDEO_URL ?? "").trim().replace(/\/+$/, "");
  return /^https:\/\/.+--vertal-video-web\./i.test(v) ? v.replace("--vertal-video-web.", "--vertal-dance-web.") : "";
}

/** Lê as chaves VERTAL_VIDEO_API_DANCE_* / VERTAL_OWN_DANCE_URL do VERTAL_GPU_CONFIG (segredo avulso vence). */
export function danceEnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  try {
    const cfg = JSON.parse(raw);
    if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
    for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
      if (!/^VERTAL_(VIDEO_API_DANCE_[A-Z_]+|OWN_DANCE_URL)$/.test(k) || (out[k] ?? "").trim()) continue;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    }
  } catch { /* config inválido: só o ambiente */ }
  return out;
}

const MAX_MEDIA_B64 = 14_000_000;
export function engineBodyLimitOk(b64: string | null): boolean {
  return !b64 || b64.length <= MAX_MEDIA_B64;
}
