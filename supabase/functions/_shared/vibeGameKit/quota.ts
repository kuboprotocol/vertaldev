// Vertal Game Kit · cotas diárias + interruptores (rollout para todos, 2026-12-10). Ver docs/VERTAL-GAME-KIT.md.
//
// Tudo que custa caro tem um teto por usuário por dia (UTC), além dos créditos de sempre (nenhum preço novo):
//   voice_lines  falas gravadas pelo Estúdio de Assets          (padrão 300/dia)
//   images       retratos/capa/texturas geradas                 (padrão 24/dia)
//   music        tema do jogo                                   (padrão 3/dia)
//   build_desktop / build_android / build_steam / push_itch     (padrão 3 / 3 / 5 / 10 por dia)
//   web_publish  publicar o jogo no link web                    (padrão 20/dia)
//   online_check teste ao vivo dos serviços online              (padrão 20/dia)
//   online_writes escritas de um jogo publicado (save/conquista/placar/estatística), POR JOGO (padrão 20000/dia)
//   qa_vision    v3.6 Auto-QA: checagens por visão dos quadros do self-test (padrão 6 rodadas/dia, até 12 quadros cada)
//   qa_vision_paid v3.6.1: quadros lidos pela reserva paga, só se o admin ligar VERTAL_VGK_QA_PAID_FALLBACK (padrão 24/dia)
//   app_qa_vision  Fase 7 (absorção): QA visual de qualquer app do Vibe Code (rodadas/dia, até 4 telas cada; padrão 12/dia)
//   (a narração de apps do Vibe Code usa a mesma cota voice_lines das falas de jogo)
// Ajuste sem deploy: VERTAL_VGK_QUOTAS = {"voice_lines":500,...} (segredo avulso ou chave no VERTAL_GPU_CONFIG).
// A conta do dono (Laércio) tem 10× o teto.
//
// Interruptor por recurso (admin, sem deploy): VERTAL_VGK_KILL = "voices,images,music,desktop,android,steam,itch,web,online,qa"
// + "app_qa" (QA visual de apps) e "narration" (narração de apps) (qualquer subconjunto; "all" desliga todos). Os flags de sempre (VERTAL_VIBE_GAME_*_ENABLED=false etc.) continuam valendo.

import { GAME_KIT_OWNER_IDS } from "./core.ts";

type Env = Record<string, string | undefined>;
export type VgkQuotaFeature =
  | "voice_lines" | "images" | "music" | "build_desktop" | "build_android" | "build_steam" | "push_itch"
  | "web_publish" | "online_check" | "online_writes" | "qa_vision" | "qa_vision_paid" | "app_qa_vision";
export type VgkKillFeature = "voices" | "images" | "music" | "desktop" | "android" | "steam" | "itch" | "web" | "online" | "qa" | "app_qa" | "narration" | "access" | "photo" | "perf3d" | "characters" | "interact"; // fase 8: ajudantes de app (no aparelho); fase 9: personagens vivos; fase 10: brincar com os personagens

export const VGK_QUOTA_DEFAULTS: Record<VgkQuotaFeature, number> = {
  voice_lines: 300, images: 24, music: 3, build_desktop: 3, build_android: 3, build_steam: 5, push_itch: 10,
  web_publish: 20, online_check: 20, online_writes: 20_000, qa_vision: 6, qa_vision_paid: 24, app_qa_vision: 12,
};
export const VGK_OWNER_MULTIPLIER = 10;

function read(env: Env, key: string): string {
  const own = String(env[key] ?? "").trim();
  if (own) return own;
  try {
    const cfg = JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>;
    const v = cfg?.[key];
    if (v === undefined || v === null) return "";
    return Array.isArray(v) ? (v as unknown[]).join(",") : typeof v === "object" ? JSON.stringify(v) : String(v);
  } catch { return ""; }
}

/** Teto diário de um recurso para um usuário (dono = 10×). */
export function vgkQuotaLimit(env: Env, feature: VgkQuotaFeature, userId?: string | null): number {
  let base = VGK_QUOTA_DEFAULTS[feature];
  try {
    const o = JSON.parse(read(env, "VERTAL_VGK_QUOTAS") || "{}") as Record<string, unknown>;
    const n = Number(o?.[feature]);
    if (Number.isFinite(n) && n >= 0) base = Math.floor(n);
  } catch { /* JSON ruim = padrão */ }
  const owner = !!userId && GAME_KIT_OWNER_IDS.includes(String(userId).toLowerCase());
  return owner ? base * VGK_OWNER_MULTIPLIER : base;
}

/** Interruptor do admin: o recurso está desligado para todos? */
export function vgkKilled(env: Env, feature: VgkKillFeature): boolean {
  const list = read(env, "VERTAL_VGK_KILL").toLowerCase().split(/[\s,;]+/).filter(Boolean);
  return list.includes("all") || list.includes(feature);
}

// deno-lint-ignore no-explicit-any
type Admin = any;
export interface QuotaGrant { granted: number; limit: number; ok: boolean }

/**
 * Reserva até `want` unidades de hoje. Sem a função no banco (ou erro) → nega para quem não é o dono (fail-closed:
 * o custo nunca dispara sem teto) e libera para o dono.
 */
export async function vgkQuotaTake(admin: Admin, env: Env, subject: string, feature: VgkQuotaFeature, want: number, ownerId?: string | null): Promise<QuotaGrant> {
  const limit = vgkQuotaLimit(env, feature, ownerId ?? subject);
  if (want <= 0) return { granted: 0, limit, ok: true };
  try {
    const { data, error } = await admin.rpc("vgk_quota_take", { _subject: subject, _feature: feature, _want: Math.floor(want), _limit: limit });
    if (error) throw error;
    const g = Math.max(0, Number(data ?? 0));
    return { granted: g, limit, ok: g > 0 };
  } catch {
    const owner = GAME_KIT_OWNER_IDS.includes(String(ownerId ?? subject).toLowerCase());
    return { granted: owner ? want : 0, limit, ok: owner };
  }
}

/** Devolve unidades reservadas e não usadas (ex.: falas que falharam). Nunca lança. */
export async function vgkQuotaRefund(admin: Admin, subject: string, feature: VgkQuotaFeature, n: number): Promise<void> {
  if (n <= 0) return;
  try { await admin.rpc("vgk_quota_take", { _subject: subject, _feature: feature, _want: -Math.floor(n), _limit: 0 }); } catch { /* ok */ }
}

/** Provedor de publicação → recurso da cota e do interruptor. */
export function publishQuotaFor(provider: string): { quota: VgkQuotaFeature; kill: VgkKillFeature } | null {
  switch (provider) {
    case "desktop": return { quota: "build_desktop", kill: "desktop" };
    case "android": return { quota: "build_android", kill: "android" };
    case "steam": return { quota: "build_steam", kill: "steam" };
    case "itch": return { quota: "push_itch", kill: "itch" };
    default: return null;
  }
}
