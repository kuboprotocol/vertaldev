// Conector Airbnb (Vertal Chat) · liga/desliga, allowlist, modo e preço. Módulo puro (Deno, navegador e vitest).
//
// Flags (segredo avulso OU chave dentro do segredo JSON VERTAL_GPU_CONFIG; o avulso vence — o projeto
// Supabase está no teto de 100 segredos, então o normal é dentro do VERTAL_GPU_CONFIG):
//   VERTAL_AIRBNB_ENABLED        "true" liga a parte do servidor. Vazio/qualquer outra coisa = DESLIGADO (404, prompt igual).
//                                É o interruptor geral (kill switch): "false" desliga para todo mundo na hora, sem deploy.
//   VERTAL_AIRBNB_USER_IDS       uuids separados por vírgula (ou lista JSON). Vazio = só a conta do Laércio.
//                                "*" = todo mundo (decisão dele; nunca o padrão).
//   VERTAL_AIRBNB_MODE           "read" (padrão) ou "link".
//                                link = só monta o link da busca no Airbnb; nenhuma página é lida (nenhum acesso automático).
//                                read = além do link, mostra até 6 hospedagens: lê a página de resultados do Airbnb SÓ se o
//                                robots.txt do Airbnb permitir aquele caminho (hoje não permite /s/*/*), senão lê UMA página
//                                de resultados de um buscador público (DuckDuckGo) com anúncios airbnb.com/rooms/… indexados.
//   VERTAL_AIRBNB_CREDITS        créditos por busca que mostrou hospedagens (padrão 1 = menor faixa paga existente).
//                                Busca que só devolve o link é grátis. Falhou/veio vazia = estorno automático.
//   VERTAL_AIRBNB_CHARGE_ADMINS  "true" cobra também contas admin (teste ao vivo do preço). Padrão: admin não paga.
//   VERTAL_AIRBNB_CACHE_MINUTES  cache por busca (padrão 30, 5–1440).
//   VERTAL_AIRBNB_RATE_MAX       buscas por conta na janela (padrão 6).
//   VERTAL_AIRBNB_RATE_WINDOW_S  janela do limite em segundos (padrão 600 = 10 min).
// Doc: docs/AIRBNB-CONECTOR.md

export type AirbnbEnv = Record<string, string | undefined>;
export type AirbnbMode = "read" | "link";

export const AIRBNB_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

export interface AirbnbConfig {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
  mode: AirbnbMode;
  credits: number;
  chargeAdmins: boolean;
  cacheMinutes: number;
  rateMax: number;
  rateWindowSeconds: number;
}

const TRUE = /^(1|true|yes|on|sim)$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY_RE = /^VERTAL_AIRBNB_[A-Z_]+$/;

/** Traz VERTAL_AIRBNB_* de dentro do VERTAL_GPU_CONFIG. O segredo avulso vence. */
export function airbnbEnvFrom(env: AirbnbEnv): AirbnbEnv {
  const out: AirbnbEnv = { ...env };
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
  }
  return out;
}

const num = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && String(v ?? "").trim() !== "" ? Math.min(Math.max(n, min), max) : def;
};

export function airbnbConfig(envIn: AirbnbEnv): AirbnbConfig {
  const env = airbnbEnvFrom(envIn);
  const ids = String(env.VERTAL_AIRBNB_USER_IDS ?? "")
    .replace(/[[\]"]/g, "")
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s === "*" || UUID_RE.test(s));
  const listed = ids.filter((s) => s !== "*");
  const mode = String(env.VERTAL_AIRBNB_MODE ?? "").trim().toLowerCase();
  return {
    enabled: TRUE.test(String(env.VERTAL_AIRBNB_ENABLED ?? "").trim()),
    allUsers: ids.includes("*"),
    userIds: listed.length ? listed : [...AIRBNB_OWNER_IDS],
    mode: mode === "link" ? "link" : "read",
    credits: Math.round(num(env.VERTAL_AIRBNB_CREDITS, 1, 0, 100)),
    chargeAdmins: TRUE.test(String(env.VERTAL_AIRBNB_CHARGE_ADMINS ?? "").trim()),
    cacheMinutes: Math.round(num(env.VERTAL_AIRBNB_CACHE_MINUTES, 30, 5, 1440)),
    rateMax: Math.round(num(env.VERTAL_AIRBNB_RATE_MAX, 6, 1, 100)),
    rateWindowSeconds: Math.round(num(env.VERTAL_AIRBNB_RATE_WINDOW_S, 600, 60, 86_400)),
  };
}

/** A conta pode usar? Servidor desligado = ninguém. Lista vazia = só o Laércio. "*" = todos. */
export function airbnbAllowed(cfg: AirbnbConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).trim().toLowerCase());
}
