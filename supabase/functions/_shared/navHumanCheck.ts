// Verificação humana de 1 clique no Vertal Navigator ("Não sou um robô" / "Verify you are human").
// Doc: docs/VERTAL-NAVIGATOR-HUMAN-CHECK.md
//
// Quando a página mostra a CAIXINHA de verificação (Cloudflare Turnstile, reCAPTCHA v2, hCaptcha), o navd
// clica nela uma vez como uma pessoa (movimento do mouse + clique com pequeno desvio), espera até ~15 s e tenta
// no máximo mais 2 vezes. Se o desafio virar quebra-cabeça (imagens/áudio) ou não liberar, o agente PARA e diz
// no chat que o site pede um passo humano (o usuário assume o controle na tela ao vivo).
// Nunca: serviço pago de resolver captcha, resolver imagem/áudio, falsificar impressão digital do navegador.
//
// Módulo PURO (sem Deno, sem DOM, sem rede): edge function (creative-router, tool "nav_human_check_access") e testes.
//
// Flags (segredo avulso ou chave dentro de VERTAL_GPU_CONFIG; o avulso vence):
//   VERTAL_NAV_HUMAN_CHECK_ENABLED   "true" liga. Qualquer outro valor (ou ausente) = desligado para todos.
//   VERTAL_NAV_HUMAN_CHECK_USER_IDS  allowlist (uuids). Vazio = só a conta do Laércio. "*" = todos (decisão dele).
// Desligado: o Worker não manda humanCheck ao navd e o Navigator fica exatamente como sempre.

type Env = Record<string, string | undefined>;

export const NAV_HUMAN_CHECK_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FLAG_KEY = /^VERTAL_NAV_HUMAN_CHECK_[A-Z_]+$/;
const TRUTHY = /^(1|true|yes|on|sim)$/i;

export function navHumanCheckEnvFrom(env: Env): Env {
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

export interface NavHumanCheckConfig {
  enabled: boolean;
  userIds: string[];
  allUsers: boolean;
}

export function loadNavHumanCheckConfig(envIn: Env): NavHumanCheckConfig {
  const env = navHumanCheckEnvFrom(envIn ?? {});
  const enabled = TRUTHY.test((env.VERTAL_NAV_HUMAN_CHECK_ENABLED ?? "").trim());
  const raw = (env.VERTAL_NAV_HUMAN_CHECK_USER_IDS ?? "").trim();
  const ids = (raw || NAV_HUMAN_CHECK_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return { enabled, allUsers: ids.includes("*"), userIds: ids.filter((s) => UUID_RE.test(s)) };
}

export function navHumanCheckAllowed(cfg: NavHumanCheckConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).toLowerCase());
}

/** Rota de acesso (creative-router, tool "nav_human_check_access"): 200 só para quem está na flag; senão 404. */
export function navHumanCheckAccessResponse(userId: string | null | undefined, env: Env): [number, Record<string, unknown>] {
  return navHumanCheckAllowed(loadNavHumanCheckConfig(env), userId)
    ? [200, { ok: true, enabled: true }]
    : [404, { ok: false, error: "not_found" }];
}
