// Posts automáticos · ferramenta "social" do Vertal Chat (prompt + parser). Puro: roda no
// navegador (contract.ts) e no servidor (creative-router). Só entra no prompt com a flag
// SOCIAL_POSTS_* ligada para o usuário E a conversa falando de postar nas redes.
import { SOCIAL_LIMITS, SOCIAL_POST_BROWSER_DEFAULT_CREDITS } from "./core.ts";

export type SocialOpName = "networks" | "compose" | "publish" | "schedule" | "list" | "pause" | "resume" | "cancel" | "browser_check" | "browser_login";

export interface SocialAction {
  tool: "social";
  op: SocialOpName;
  /** Campos da operação (validados de novo no servidor). */
  args: Record<string, unknown>;
}

const OPS: SocialOpName[] = ["networks", "compose", "publish", "schedule", "list", "pause", "resume", "cancel", "browser_check", "browser_login"];

export const SOCIAL_PRICE_LABEL = `${SOCIAL_POST_BROWSER_DEFAULT_CREDITS} créditos por post publicado pelo navegador (devolvidos se falhar; no mínimo ${SOCIAL_LIMITS.browserMinGapHours} h entre posts e até ${SOCIAL_LIMITS.maxBrowserPostsPerDay} por dia por conta); rascunho, listar e pausar são grátis`;

export const SOCIAL_TOOL_PROMPT =
  `- {"tool":"social","op":"networks|compose|publish|schedule|list|pause|resume|cancel", ...campos} → posts nas redes do PRÓPRIO usuário (contas que ele conectou em Conectores: X, Página do Facebook, Instagram, LinkedIn). ` +
  `networks: quais redes estão conectadas e o que falta. compose: rascunho (network|networks, item{name,url,description,imageUrl} ou topic, link, mentions[], hashtags[], lang, tone). ` +
  `publish: publica AGORA um texto (network, text, link, imageUrl, target{pageId|igUserId}); o usuário aprova no cartão. ` +
  `schedule: uma vez (text + startAt ISO) ou série recorrente (items[] + everyHours ≥ ${SOCIAL_LIMITS.minEveryHours}, startAt, endAt|maxRuns, mentions[], hashtags[]); o cartão mostra o 1º rascunho e o plano, e com o "sim" a série roda sozinha com texto novo a cada vez. ` +
  `list | pause/resume/cancel (id da série). ` +
  `Via navegador (via:"browser" em publish/schedule): o post sai pelo Vertal Navigator com a sessão que o PRÓPRIO usuário abriu na rede (X, Instagram com foto, Página do Facebook com target{pageUrl}, LinkedIn, Threads), sem API. ` +
  `Série pelo navegador: a cada ${SOCIAL_LIMITS.minEveryHoursBrowser} h no mínimo (padrão ${SOCIAL_LIMITS.defaultEveryHoursBrowser} h, com alguns minutos de variação; 1 post por conta a cada ${SOCIAL_LIMITS.browserMinGapHours} h), texto novo a cada vez; login/captcha/código pausa e spam para. ` +
  `browser_login (network): abre o navegador na página de login para o usuário entrar com a senha dele (1ª vez ou quando a rede pedir de novo). browser_check (network): confere se está logado, sem publicar. ` +
  `Custo: ${SOCIAL_PRICE_LABEL}.`;

export const SOCIAL_RULES = [
  "Posts nas redes: nunca publique nem ligue série sem o cartão de aprovação (a ferramenta mostra; não peça \"sim\" em texto e não repita a ação).",
  `No máximo ${SOCIAL_LIMITS.maxMentions} @menções por post; X tem 280 caracteres (cada link conta 23). Não invente preço, desconto nem depoimento.`,
  "Rede não conectada: diga qual conectar em Conectores. TikTok e YouTube não aceitam post de texto pela API (TikTok só vídeo/foto; YouTube só upload de vídeo).",
  "Instagram só publica com foto (imageUrl pública JPEG). Página do Facebook e Instagram precisam do destino (target); se faltar, liste com fluxos options (listPages / listIgAccounts).",
  "Para a maioria das contas os posts saem pelo navegador (o servidor escolhe e o cartão mostra a entrega e o preço). Cartão \"Permitir\" é um só: nunca repita schedule/publish para o mesmo pedido; se a resposta disser que a série já existe, só confirme.",
  "Pelo navegador: use via:\"browser\" quando o usuário pedir (\"posta pelo navegador\"). Se a API falhar ou não existir (resposta com browserAlternative: X sem saldo de API, Meta em análise, LinkedIn sem app, Threads), OFEREÇA o navegador em uma frase e espere o sim; não troque sozinho.",
  "Navegador, 1ª vez ou errorClass login_required: chame browser_login da rede; o usuário entra com a senha/código DELE no cartão do navegador (você nunca pede nem vê senha). Depois publique de novo. Página do Facebook pelo navegador precisa de target{pageUrl} (https://www.facebook.com/…).",
].join("\n");

/** A conversa fala de postar nas redes / agendar posts? */
export function wantsSocial(texts: string[]): boolean {
  const t = texts.slice(-6).join("\n").toLowerCase();
  return /\b(post(e|ar|a|s|agem|ando)?|publi(que|car|ca|cação)|tweet|tuit|twitter|\bx\b|instagram|insta|facebook|linkedin|threads|bluesky|rede(s)? socia(l|is)|agend(e|ar|a)\w* (os )?posts?|a cada \d+ ?h|retom(e|ar|a) a s[ée]rie)/.test(t)
    && /\b(post|publi|tweet|tuit|rede|instagram|facebook|linkedin|twitter|threads|bluesky|\bx\b)/.test(t);
}

/** {"tool":"social",...} do modelo → ação validada (o servidor revalida tudo). */
export function parseSocialAction(a: Record<string, unknown>): SocialAction | null {
  const op = typeof a.op === "string" ? a.op.trim().toLowerCase() as SocialOpName : null;
  if (!op || !OPS.includes(op)) return null;
  const { tool: _t, op: _o, args, ...rest } = a;
  const fields = (args && typeof args === "object" && !Array.isArray(args) ? args : rest) as Record<string, unknown>;
  if (JSON.stringify(fields).length > 20_000) return null;
  // Aprovação NUNCA vem do modelo: só o cartão do chat liga approved.
  const { approved: _a, ...clean } = fields;
  return { tool: "social", op, args: clean };
}
