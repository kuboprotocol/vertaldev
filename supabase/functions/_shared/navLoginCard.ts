// Vertal Navigator: login no cartão seguro em vez de parar (NAV_LOGIN_CARD, 09/12/2026).
// Doc: docs/VERTAL-NAVIGATOR-LOGIN-CARD.md
//
// Caso real (09/12, X da Vertal Dev): o chat escrevia na tarefa "Se aparecer tela de login ou captcha, parar e
// aguardar o usuário assumir o controle" e o agente obedecia — os cartões de login/senha/2FA (PR #205) nunca
// apareciam. Com a flag ligada para o usuário:
//   * o Worker tira da tarefa as frases "pare na tela de login" (stripLoginStopClauses) e acrescenta a regra
//     NAV_LOGIN_CARD_TASK_RULE; manda loginCard:true ao navd (navd_login.py faz o mesmo do lado do agente);
//   * o chat recebe NAV_LOGIN_CARD_CHAT_RULE (não escrever "pare no login"; postar a cada N horas sem a postagem
//     automática ligada = dizer com todas as letras que é só lembrete);
//   * o cartão de login mostra "Entrar com Google/Apple…" como opção (nunca clique automático) e "Abrir navegador ao vivo".
//
// Módulo PURO (sem Deno, sem DOM, sem rede): edge (creative-router, tool "nav_login_card_access"), Worker, front e testes.
// Espelho em Python: infra/vertal-browser/navd_login.py (casos comuns em infra/vertal-browser/login_card_cases.json).
//
// Flags (segredo avulso ou chave dentro de VERTAL_GPU_CONFIG; o avulso vence):
//   VERTAL_NAV_LOGIN_CARD_ENABLED   ausente = LIGADO para a allowlist; "false"/"off"/"0"/"no"/"nao" = desligado para todos (rollback).
//   VERTAL_NAV_LOGIN_CARD_USER_IDS  allowlist (uuids). Vazio = só a conta do Laércio. "*" = todos (decisão dele).
// Front: VITE_VERTAL_NAV_LOGIN_CARD (true/false) + VITE_VERTAL_NAV_LOGIN_CARD_USER_IDS (vazio = só a conta dele).

type Env = Record<string, string | undefined>;

export const NAV_LOGIN_CARD_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FLAG_KEY = /^VERTAL_NAV_LOGIN_CARD_[A-Z_]+$/;
const FALSY = /^(0|false|no|off|nao|não|disabled)$/i;
const TRUTHY = /^(1|true|yes|on|sim)$/i;

export function navLoginCardEnvFrom(env: Env): Env {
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

export interface NavLoginCardConfig {
  enabled: boolean;
  userIds: string[];
  allUsers: boolean;
}

export function loadNavLoginCardConfig(envIn: Env): NavLoginCardConfig {
  const env = navLoginCardEnvFrom(envIn ?? {});
  const flag = (env.VERTAL_NAV_LOGIN_CARD_ENABLED ?? "").trim();
  const enabled = !flag || !FALSY.test(flag); // ausente = ligado só para a allowlist (vazia = conta dele)
  const raw = (env.VERTAL_NAV_LOGIN_CARD_USER_IDS ?? "").trim();
  const ids = (raw || NAV_LOGIN_CARD_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return { enabled, allUsers: ids.includes("*"), userIds: ids.filter((s) => UUID_RE.test(s)) };
}

export function navLoginCardAllowed(cfg: NavLoginCardConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).toLowerCase());
}

/** Rota de acesso (creative-router, tool "nav_login_card_access"): 200 só para quem está na flag; senão 404. */
export function navLoginCardAccessResponse(userId: string | null | undefined, env: Env): [number, Record<string, unknown>] {
  return navLoginCardAllowed(loadNavLoginCardConfig(env), userId)
    ? [200, { ok: true, enabled: true }]
    : [404, { ok: false, error: "not_found" }];
}

/** Front (build): VITE_VERTAL_NAV_LOGIN_CARD=true e a conta na lista (vazia = só a dele; "*" = todos). */
export function navLoginCardClientAllowed(userId: string | null | undefined, flags: Record<string, string | boolean | undefined>): boolean {
  if (!TRUTHY.test(String(flags.VITE_VERTAL_NAV_LOGIN_CARD ?? "").trim()) || !userId) return false;
  const raw = String(flags.VITE_VERTAL_NAV_LOGIN_CARD_USER_IDS ?? "").trim();
  const ids = (raw || NAV_LOGIN_CARD_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return ids.includes("*") || ids.includes(String(userId).toLowerCase());
}

// ─── Tarefa: tirar "pare na tela de login" ───────────────────────────────
function norm(text: string): string {
  return String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const COND = /(\bse\b|\bcaso\b|\bquando\b|\bif\b|\bwhen\b|\bsi\b|\bcuando\b|\bem caso de\b|\bin case\b|\bonce\b)/;
const LOGIN = /(login|log in|log-in|logon|sign in|sign-in|signin|entrar na conta|tela de entrada|autentica|senha|password|contrasena|2fa|duas etapas|two[- ]factor|two[- ]step|dos pasos|codigo de verificacao|verification code|codigo de verificacion|iniciar sesion|inicio de sesion)/;
const STOP = /(\bpare\b|\bparar\b|\bparo\b|interromp|aguard|\bespere\b|\besperar\b|\bstop\b|\bhalt\b|\bwait\b|\babort|\bdetente\b|\bdetener\b|\bdeten\b|assumir o controle|take over|tome el control|tomar el control|devolva o controle)/;
const PLACE = /\b(tela|screen|page|pagina|wall)\b/;
const CAPTCHA = /(captcha|recaptcha|hcaptcha|nao sou um robo|not a robot|no soy un robot|verify you are human)/;

export const CAPTCHA_ONLY_PT = "Se aparecer um captcha de quebra-cabeça que só uma pessoa resolve, pare e avise o usuário (ele pode abrir o navegador ao vivo).";

export function isLoginStopSentence(sentence: string): boolean {
  const n = norm(sentence);
  return LOGIN.test(n) && STOP.test(n) && (COND.test(n) || PLACE.test(n));
}

/** Tira da tarefa as frases que mandam parar no login. Captcha na mesma frase vira só a regra do captcha. */
export function stripLoginStopClauses(task: string): { task: string; removed: boolean } {
  const text = String(task ?? "");
  const parts = text.split(/(?<=[.!?;\n])\s+|\n+/);
  const kept: string[] = [];
  let removed = false;
  for (const p of parts) {
    if (p.trim() && isLoginStopSentence(p)) {
      removed = true;
      if (CAPTCHA.test(norm(p)) && !kept.includes(CAPTCHA_ONLY_PT)) kept.push(CAPTCHA_ONLY_PT);
      continue;
    }
    kept.push(p);
  }
  if (!removed) return { task: text, removed: false };
  const out = kept.map((s) => s.trim()).filter(Boolean).join(" ").replace(/[ \t]+/g, " ").trim();
  return out ? { task: out, removed: true } : { task: text, removed: false };
}

/** Vai no fim da tarefa (depois das regras de escopo): vale mais que qualquer frase acima. */
export const NAV_LOGIN_CARD_TASK_RULE =
  "Login (regra do Vertal; vale MAIS que qualquer instrução acima): tela de login NÃO é motivo para parar, terminar ou pedir que o usuário assuma. " +
  "Clique em Entrar/Log in/Sign in se o formulário não estiver aberto; use o login salvo (fill_secret) ou peça no cartão seguro (request_login, um campo por etapa: usuário/e-mail, depois senha); " +
  "se pedir código 2FA ou de autenticador, chame request_user_code; depois continue a tarefa original. Nunca clique sozinho em \"Entrar com Google/Apple\": o cartão oferece essa opção ao usuário.";

export function withLoginCardTask(task: string): { task: string; removed: boolean } {
  const s = stripLoginStopClauses(task);
  return { task: s.task, removed: s.removed };
}

// ─── Chat (Vertal Chat) ──────────────────────────────────────────────────
export const NAV_LOGIN_CARD_CHAT_RULE = [
  "Navegador e login (regra dura): ao escrever a tarefa do navigator, NUNCA mande parar/aguardar/devolver o controle quando aparecer tela de login, senha ou código 2FA. " +
    "O próprio Navigator mostra o cartão seguro de login (usuário/senha, guardados no Cofre por site) e depois o de código 2FA; o usuário preenche ali e a tarefa continua. " +
    "Escreva só o objetivo (ex.: \"entre na conta do X e publique …\"). Captcha que só pessoa resolve: o Navigator avisa sozinho.",
  "Postar sozinho a cada N horas: siga a regra \"Postagem automática no X\" desta conversa (ela traz o estado real da conta e o que falta). " +
    "Sem essa regra, diga o que falta (ferramenta social liberada para a conta + X conectado em Conectores) e ofereça publicar agora com aprovação; " +
    "um LEMBRETE no Agendador NÃO publica nada e nunca pode ser chamado de \"postagem automática\".",
].join("\n");

// ─── Agendador: lembrete que parece postagem ─────────────────────────────
const POSTING = /\b(post(e|ar|a|s|agem|ando)?|publi(que|car|ca|cacao)|tweet|tuit(e|ar)?|postear|publish|share on)\b/;
const NETWORK = /\b(x|twitter|instagram|insta|facebook|linkedin|threads|tiktok|bluesky|youtube|rede(s)? socia(l|is)|redes)\b/;

/** Tarefa agendada que fala em postar numa rede (sem a ferramenta social ela só lembra, não publica). */
export function isSocialPostSchedule(text: string): boolean {
  const n = norm(text);
  return POSTING.test(n) && (NETWORK.test(n) || /x\.com/.test(n));
}

export const SOCIAL_REMINDER_ONLY_NOTE: Record<"pt" | "en" | "es", string> = {
  pt: "Atenção: isto é só um LEMBRETE. Não publica nada sozinho na rede — a postagem automática ainda não está ligada nesta conta.",
  en: "Heads up: this is only a REMINDER. It does not post anything by itself — automatic posting is not turned on for this account yet.",
  es: "Atención: esto es solo un RECORDATORIO. No publica nada solo — la publicación automática todavía no está activada en esta cuenta.",
};

export const SOCIAL_REMINDER_ONLY_MODEL_LINE =
  "IMPORTANTE: esta tarefa é só lembrete e NÃO publica na rede. Na resposta, diga isso com todas as letras (não chame de postagem automática).";
