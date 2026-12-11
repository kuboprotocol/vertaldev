// VCA_OPEN — VERTAL Code AI aberto a todos, com cobrança em créditos (decisão do Laércio, 10/12/2026 22:12 + 22:21:
// "bora colocar um valor de créditos que a Vertal Company não saia no prejuízo, cobre os preços que estão cobrando hoje").
//
// Quem está em VERTAL_CODE_AI_USER_IDS continua exatamente como antes ("acesso completo"). As demais contas entram como
// "abertas" quando VERTAL_GPU_CONFIG.VERTAL_CODE_AI_OPEN = "all" (ou estão em VERTAL_CODE_AI_OPEN_TEST_IDS), e então:
//   • só as ações da tela do VERTAL Code AI (texto, aplicar, imagem, vídeo, Visão/Ouvir/Novela, Decide);
//     o resto (Prospector, Growth, carteira, Trade, LOUCA, Picucho, Mail, DNS, domínios, Equipe…) segue 404 como hoje;
//   • texto nos modelos grátis e na própria da VM = grátis; GPU própria / modelos pagos = créditos (mínimo 1,
//     ou o custo real × 1,69 ÷ US$0,03 arredondado para cima, o que for maior);
//   • imagem: própria 1 crédito (o preço de imagem de hoje no Vertal), reserva paga 3; Sentidos/Novela/Decide: tabela abaixo;
//   • vídeo: regra VIDEO_FREE_DAILY (1,5 crédito por segundo, arredondado para cima).
// Tudo cobrado ANTES (ou com checagem de saldo antes) e devolvido se falhar. Preços trocáveis sem deploy:
// VERTAL_GPU_CONFIG.VERTAL_CODE_AI_OPEN_PRICES (JSON parcial). Módulo puro (Vitest).

type Env = Record<string, string | undefined>;

export const VCA_OPEN_USD_PER_CREDIT = 0.03;
export const VCA_OPEN_MARKUP = 1.69;
export const VCA_OPEN_RECHARGE_URL = "https://vertal.dev/pricing#topup-title";

export interface VcaOpenPrices {
  /** Mínimo por pedido de texto que usou GPU própria ou modelo pago. */
  textMin: number;
  /** Custo estimado (US$) de uma chamada na GPU própria de texto (Qwen 14B, quente ~US$0,006). */
  gpuTextUsd: number;
  imageOwn: number;
  imagePaid: number;
  decide: number;
  photo: number;
  frames: number;
  hear: number;
  speak: number;
  novela: number;
}

export const VCA_OPEN_DEFAULT_PRICES: VcaOpenPrices = {
  textMin: 1,
  gpuTextUsd: 0.01,
  imageOwn: 1,
  imagePaid: 3,
  decide: 1,
  photo: 2,
  frames: 2,
  hear: 2,
  speak: 1,
  novela: 4,
};

/** Ações da tela do VERTAL Code AI liberadas para contas abertas. Qualquer outra → 404 (igual a hoje). */
export const VCA_OPEN_ACTIONS = new Set([
  "status", "run", "apply", "models", "video_quote", "video", "video_status", "video_content", "image",
  "senses", "novela", "decide", "decide_analyze", "team_status", "memory_list", "memory_delete",
]);

export function readGpuFlag(env: Env, k: string): string {
  const own = String(env[k] ?? "").trim();
  if (own) return own;
  try {
    const v = (JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>)?.[k];
    if (v && typeof v === "object" && !Array.isArray(v)) return JSON.stringify(v);
    return Array.isArray(v) ? v.map(String).join(",") : v == null ? "" : String(v);
  } catch {
    return "";
  }
}

const idList = (s: string) => s.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);

/** Conta fora da lista antiga entra como "aberta"? ("all"/"*" = todas; senão só as de teste). */
export function isVcaOpenFor(env: Env, userId: string | null | undefined): boolean {
  if (!userId) return false;
  const v = readGpuFlag(env, "VERTAL_CODE_AI_OPEN");
  if (/^(all|\*)$/i.test(v)) return true;
  return idList(readGpuFlag(env, "VERTAL_CODE_AI_OPEN_TEST_IDS")).includes(String(userId).toLowerCase());
}

export function vcaOpenPrices(env: Env): VcaOpenPrices {
  const raw = readGpuFlag(env, "VERTAL_CODE_AI_OPEN_PRICES");
  const out: VcaOpenPrices = { ...VCA_OPEN_DEFAULT_PRICES };
  if (!raw) return out;
  try {
    const p = JSON.parse(raw) as Record<string, unknown>;
    for (const k of Object.keys(out) as (keyof VcaOpenPrices)[]) {
      const n = Number(p[k]);
      if (!Number.isFinite(n)) continue;
      if (k === "gpuTextUsd") {
        if (n >= 0 && n <= 5) out[k] = n;
      } else if (n >= 1 && n <= 1000) out[k] = Math.ceil(n); // nunca 0: preço que não cobre o custo não entra
    }
  } catch {
    /* JSON inválido = padrão */
  }
  return out;
}

/** Menor nº inteiro de créditos que cobre custo × margem. */
export function creditsForCost(usd: number): number {
  const n = Number(usd);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.ceil((n * VCA_OPEN_MARKUP) / VCA_OPEN_USD_PER_CREDIT - 1e-9);
}

/**
 * Preço de um pedido de texto. `paidUsd` = custo real somado dos modelos pagos; `gpuCalls` = chamadas na GPU própria;
 * só grátis/VM (nenhum dos dois) = 0.
 */
export function textCredits(p: VcaOpenPrices, i: { paidCalls: number; paidUsd: number; gpuCalls: number }): number {
  if (!(i.paidCalls > 0) && !(i.gpuCalls > 0)) return 0;
  const usd = Math.max(0, Number(i.paidUsd) || 0) + Math.max(0, i.gpuCalls) * p.gpuTextUsd;
  return Math.max(p.textMin, creditsForCost(usd));
}

/** Preço de uma imagem pelo modelo (própria/paga); a paga nunca abaixo do custo × margem. */
export function imageCredits(p: VcaOpenPrices, provider: "own" | "paid", usd: number): number {
  return provider === "own" ? Math.max(p.imageOwn, creditsForCost(usd)) : Math.max(p.imagePaid, creditsForCost(usd));
}

/** Preço de uma ação de Sentidos/Novela/Decide (0 = consulta grátis: status, resultado). */
export function sensesCredits(p: VcaOpenPrices, action: string, op: unknown): number {
  if (action === "decide" || action === "decide_analyze") return p.decide;
  const o = typeof op === "string" ? op : "";
  if (action === "novela") return o === "submit" ? p.novela : 0;
  if (action !== "senses") return 0;
  if (o === "decide") return p.decide;
  if (o === "photo") return p.photo;
  if (o === "frames") return p.frames;
  if (o === "hear") return p.hear;
  if (o === "speak") return p.speak;
  return 0;
}

/** Tabela mostrada na tela (status) antes de usar. */
export function vcaOpenPriceTable(p: VcaOpenPrices, videoPerSecond: number | null) {
  return {
    text_free_models: 0,
    text_gpu_or_paid_min: p.textMin,
    image: p.imageOwn,
    image_backup: p.imagePaid,
    decide: p.decide,
    photo: p.photo,
    frames: p.frames,
    hear: p.hear,
    speak: p.speak,
    novela: p.novela,
    video_per_second: videoPerSecond,
    recharge_url: VCA_OPEN_RECHARGE_URL,
  };
}

/** Corpo do 402 padrão (mesmo formato do vídeo: needed/balance/recharge_url/message). */
export function vcaOpenInsufficient(needed: number, balance: number, lang = "pt") {
  const b = Math.max(0, Math.floor(balance));
  const message = /^en/i.test(lang)
    ? `You need ${needed} credits for this and have ${b}. Top up to continue.`
    : /^es/i.test(lang)
    ? `Necesitas ${needed} créditos para esto y tienes ${b}. Recarga para continuar.`
    : `Você precisa de ${needed} créditos para isso e tem ${b}. Recarregue para continuar.`;
  return { error: "insufficient_credits", needed, balance: b, missing: Math.max(0, needed - b), recharge_url: VCA_OPEN_RECHARGE_URL, message };
}
