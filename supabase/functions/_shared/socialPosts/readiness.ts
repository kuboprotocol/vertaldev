// Postagem automática no X · o que o Vertal Chat diz quando o usuário pede "posta no X a cada N horas" (SOCIAL_READY).
//
// Caso real (24/12/2026, @Vertaldev): o chat respondia "não consigo publicar sozinho, a ferramenta social não está
// ligada nesta conta" e criava só um lembrete no Agendador, sem dizer o que faltava. Este módulo olha o estado de
// verdade (flag dos posts automáticos para a conta + conexão do X em Conectores) e devolve UMA regra para o chat:
//   * pronto  → usar a ferramenta social (série recorrente com aprovação única no cartão), nada de lembrete;
//   * faltando → dizer exatamente o que falta, em ordem (sem "não consigo" genérico);
//   * sempre  → recusar seguidores/curtidas/respostas automáticas em massa e não prometer postar sozinho pelo
//               navegador (as regras de automação do X proíbem automatizar o site por script).
//
// Puro (sem Deno, sem rede): roda no creative-router (edge.ts → socialReadinessEdge) e nos testes.
// Kill switch: VERTAL_SOCIAL_READY=off → null (o prompt fica como antes).
import { NAV_LOGIN_CARD_OWNER_IDS } from "../navLoginCard.ts";
import { BROWSER_FALLBACK_RULE, browserFallbackEnabled } from "./browserFallback.ts";
import { NETWORKS, SOCIAL_LIMITS, X_API_COST_USD, socialPostsAllowed } from "./core.ts";

type Env = (k: string) => string | undefined;

export interface ConnectionRow {
  app_key: string;
  status: string | null;
  screen_name?: string | null;
}

export type XConnection = "connected" | "pending" | "missing";

export type SocialMissing =
  | "server_flag" // SOCIAL_POSTS_ENABLED desligada
  | "allowlist" // a conta não está em SOCIAL_POSTS_USER_IDS
  | "x_pending" // começou a conectar o X e não terminou
  | "x_missing"; // nunca conectou o X

export interface SocialReadiness {
  ready: boolean;
  /** Série pelo navegador liberada (posts automáticos + Navigator da conta): pronta mesmo sem a API do X. */
  browser?: boolean;
  owner: boolean;
  x: XConnection;
  xAccount: string | null;
  missing: SocialMissing[];
}

const FALSY = /^(0|false|no|off|nao|não|disabled)$/i;

export function socialReadyEnabled(env: Env): boolean {
  return !FALSY.test((env("VERTAL_SOCIAL_READY") ?? "").trim());
}

export function xConnectionOf(rows: ConnectionRow[]): { x: XConnection; account: string | null } {
  const app = NETWORKS.x.fluxosApp;
  const mine = rows.filter((r) => r.app_key === app);
  const ok = mine.find((r) => r.status === "connected");
  if (ok) return { x: "connected", account: ok.screen_name ?? null };
  if (mine.length) return { x: "pending", account: null };
  return { x: "missing", account: null };
}

export function socialReadiness(env: Env, user: { id: string; email?: string | null }, rows: ConnectionRow[], opts: { browser?: boolean } = {}): SocialReadiness {
  const missing: SocialMissing[] = [];
  const allowed = socialPostsAllowed(env, user);
  if (!allowed) missing.push((env("SOCIAL_POSTS_ENABLED") ?? "").toLowerCase() === "true" ? "allowlist" : "server_flag");
  const { x, account } = xConnectionOf(rows);
  if (x === "pending") missing.push("x_pending");
  if (x === "missing") missing.push("x_missing");
  const browser = allowed && opts.browser === true && socialBrowserSeriesEnabled(env);
  return { ready: missing.length === 0, ...(browser ? { browser: true } : {}), owner: NAV_LOGIN_CARD_OWNER_IDS.includes(user.id.toLowerCase()), x, xAccount: account, missing };
}

/** Série pelo navegador no chat (SOCIAL_BROWSER). Kill switch: VERTAL_SOCIAL_BROWSER_SERIES=off. */
export function socialBrowserSeriesEnabled(env: Env): boolean {
  return !FALSY.test((env("VERTAL_SOCIAL_BROWSER_SERIES") ?? "").trim());
}

/** Regra para quem tem a série pelo navegador liberada (sessão do próprio usuário no Vertal Navigator). */
export const SOCIAL_BROWSER_SERIES_RULE = [
  `Série no X PELO NAVEGADOR (liberada nesta conta, sem a API do X): para "postar a cada N horas" use {"tool":"social","op":"schedule","via":"browser","networks":["x"],"items":[{"name":"…","url":"…","description":"…"}],"everyHours":${SOCIAL_LIMITS.defaultEveryHoursBrowser},"hashtags":[…],"lang":"pt-BR","tone":"…"}.`,
  `Anti-bloqueio (o servidor garante): no mínimo e por padrão a cada ${SOCIAL_LIMITS.minEveryHoursBrowser} h (pedido menor vira ${SOCIAL_LIMITS.minEveryHoursBrowser} h; diga isso), alguns minutos de variação a cada horário, no máximo ${SOCIAL_LIMITS.maxBrowserPostsPerDay} por dia, texto novo a cada post; aviso de spam ou conta restrita PARA a série.`,
  "O Permitir do cartão liga a série e ela publica SOZINHA pelo navegador do Vertal com a sessão do usuário no X. Se o X não estiver logado no navegador (ou pedir login, captcha ou código), a série fica PAUSADA e o cartão seguro de login abre; depois do login o usuário diz \"retomar a série\".",
  "NÃO crie lembrete no Agendador para isso e NÃO diga que não consegue publicar sozinho. Avise uma vez, numa frase curta, que automatizar o site do X tem risco para a conta (as regras do X preferem a API) e que o intervalo de 4 h é para reduzir esse risco.",
].join(" ");

/** Regras de sempre para quem tem a série pelo navegador (a 2ª regra geral muda: a série pelo navegador pode). */
export const SOCIAL_ALWAYS_RULES_BROWSER =
  "Seguidores, curtidas, follows, retweets e respostas/comentários automáticos em massa: recuse em uma frase (as regras do X proíbem e derrubam a conta); o caminho é conteúdo próprio + respostas que o usuário aprova uma por uma.";

const COST = `US$ ${X_API_COST_USD.post.toFixed(3).replace(".", ",")} por post sem link e US$ ${X_API_COST_USD.postWithUrl.toFixed(2).replace(".", ",")} com link`;

/** Regras que valem com a ferramenta ligada ou não. */
export const SOCIAL_ALWAYS_RULES = [
  "Seguidores, curtidas, follows, retweets e respostas/comentários automáticos em massa: recuse em uma frase (as regras do X proíbem e derrubam a conta); o caminho é conteúdo próprio + respostas que o usuário aprova uma por uma.",
  "Nunca prometa postar SOZINHO pelo navegador nem em série pelo navegador: as regras de automação do X proíbem automatizar o site por script e isso pode suspender a conta para sempre. Um post AGORA pelo navegador, com o usuário vendo e aprovando aquele post, pode.",
].join(" ");

function step(m: SocialMissing, owner: boolean): string {
  switch (m) {
    case "server_flag":
      return owner
        ? "ligar a postagem automática no servidor do Vertal Dev (segredos do Supabase SOCIAL_POSTS_ENABLED=true e SOCIAL_POSTS_USER_IDS com o id desta conta, mais o agendamento social-posts-tick)"
        : "a postagem automática ainda não foi liberada para esta conta (quem libera é a equipe do Vertal Dev)";
    case "allowlist":
      return owner
        ? "colocar esta conta na lista da postagem automática (segredo do Supabase SOCIAL_POSTS_USER_IDS)"
        : "a postagem automática ainda não foi liberada para esta conta (quem libera é a equipe do Vertal Dev)";
    case "x_pending":
      return "terminar de conectar o X em vertal.dev/connectors → X: a conexão começou mas ficou pendente; é só autorizar o app Vertal Dev na tela do X (a senha fica no X, nunca no chat)";
    case "x_missing":
      return "conectar o X em vertal.dev/connectors → X (autorizar o app Vertal Dev na tela do X; a senha fica no X, nunca no chat)";
  }
}

/** Uma regra curta para o chat (entra perto do pedido). null = kill switch. */
export function socialReadinessLine(r: SocialReadiness, env: Env): string | null {
  if (!socialReadyEnabled(env)) return null;
  const head = "Postagem automática no X (estado real desta conta, conferido agora):";
  if (r.browser) {
    const api = r.ready ? ` Pela API do X também está pronta (X conectado${r.xAccount ? ` como ${r.xAccount.slice(0, 80)}` : ""}); use via:"browser" quando o usuário pedir pelo navegador ou a API estiver sem saldo.` : " A API do X não está pronta nesta conta: use via:\"browser\".";
    return [`${head} PRONTA PELO NAVEGADOR.${api}`, SOCIAL_BROWSER_SERIES_RULE, SOCIAL_ALWAYS_RULES_BROWSER].join(" ");
  }
  if (r.ready) {
    const who = r.xAccount ? ` como ${r.xAccount.slice(0, 80)}` : "";
    return [
      `${head} PRONTA (X conectado${who}).`,
      `Para "postar a cada N horas" use a ferramenta social: {"tool":"social","op":"schedule","networks":["x"],"items":[...],"everyHours":N} (N ≥ ${SOCIAL_LIMITS.minEveryHours}).`,
      "O cartão mostra o 1º post e o plano; o Permitir do usuário nesse cartão é a aprovação única e depois a série publica SOZINHA no servidor, com texto novo a cada vez, sem pedir OK de novo (o usuário pode pausar/cancelar quando quiser).",
      "NÃO crie lembrete no Agendador para isso e NÃO diga que não consegue publicar sozinho.",
      r.owner ? `A API do X cobra da conta de desenvolvedor do Vertal Dev (${COST}); sem saldo o post falha e a série para com aviso no chat.` : "",
      browserFallbackEnabled(env) ? BROWSER_FALLBACK_RULE : "",
      SOCIAL_ALWAYS_RULES,
    ].filter(Boolean).join(" ");
  }
  const steps = r.missing.map((m) => step(m, r.owner)).filter((s, i, a) => a.indexOf(s) === i);
  if (r.owner) steps.push(`ter saldo na API do X do app Vertal Dev (pago por uso: ${COST}; comprado no console.x.com)`);
  return [
    `${head} AINDA NÃO PRONTA.`,
    "Não responda só \"não consigo\": diga, numa lista curta e nesta ordem, o que falta para eu publicar sozinho:",
    steps.map((s, i) => `${i + 1}) ${s}`).join("; ") + ".",
    "Depois disso a série roda sozinha com um único Permitir no cartão. Enquanto isso, ofereça publicar UM post agora com aprovação; um LEMBRETE no Agendador só se o usuário quiser, e diga que ele só avisa (nunca chame de postagem automática).",
    browserFallbackEnabled(env) ? BROWSER_FALLBACK_RULE : "",
    SOCIAL_ALWAYS_RULES,
  ].filter(Boolean).join(" ");
}
