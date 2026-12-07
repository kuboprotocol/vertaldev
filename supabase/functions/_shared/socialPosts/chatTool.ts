// Posts automáticos · ferramenta "social" do Vertal Chat (prompt + parser). Puro: roda no
// navegador (contract.ts) e no servidor (creative-router). Só entra no prompt com a flag
// SOCIAL_POSTS_* ligada para o usuário E a conversa falando de postar nas redes.
import { SOCIAL_LIMITS, SOCIAL_POST_DEFAULT_CREDITS } from "./core.ts";

export type SocialOpName = "networks" | "compose" | "publish" | "schedule" | "list" | "pause" | "resume" | "cancel";

export interface SocialAction {
  tool: "social";
  op: SocialOpName;
  /** Campos da operação (validados de novo no servidor). */
  args: Record<string, unknown>;
}

const OPS: SocialOpName[] = ["networks", "compose", "publish", "schedule", "list", "pause", "resume", "cancel"];

export const SOCIAL_PRICE_LABEL = `${SOCIAL_POST_DEFAULT_CREDITS} créditos por post publicado (devolvidos se falhar); rascunho, listar e pausar são grátis`;

export const SOCIAL_TOOL_PROMPT =
  `- {"tool":"social","op":"networks|compose|publish|schedule|list|pause|resume|cancel", ...campos} → posts nas redes do PRÓPRIO usuário (contas que ele conectou em Conectores: X, Página do Facebook, Instagram, LinkedIn). ` +
  `networks: quais redes estão conectadas e o que falta. compose: rascunho (network|networks, item{name,url,description,imageUrl} ou topic, link, mentions[], hashtags[], lang, tone). ` +
  `publish: publica AGORA um texto (network, text, link, imageUrl, target{pageId|igUserId}); o usuário aprova no cartão. ` +
  `schedule: uma vez (text + startAt ISO) ou série recorrente (items[] + everyHours ≥ ${SOCIAL_LIMITS.minEveryHours}, startAt, endAt|maxRuns, mentions[], hashtags[]); o cartão mostra o 1º rascunho e o plano, e com o "sim" a série roda sozinha com texto novo a cada vez. ` +
  `list | pause/resume/cancel (id da série). Custo: ${SOCIAL_PRICE_LABEL}.`;

export const SOCIAL_RULES = [
  "Posts nas redes: nunca publique nem ligue série sem o cartão de aprovação (a ferramenta mostra; não peça \"sim\" em texto e não repita a ação).",
  `No máximo ${SOCIAL_LIMITS.maxMentions} @menções por post; X tem 280 caracteres (cada link conta 23). Não invente preço, desconto nem depoimento.`,
  "Rede não conectada: diga qual conectar em Conectores. TikTok e YouTube não aceitam post de texto pela API (TikTok só vídeo/foto; YouTube só upload de vídeo).",
  "Instagram só publica com foto (imageUrl pública JPEG). Página do Facebook e Instagram precisam do destino (target); se faltar, liste com fluxos options (listPages / listIgAccounts).",
].join("\n");

/** A conversa fala de postar nas redes / agendar posts? */
export function wantsSocial(texts: string[]): boolean {
  const t = texts.slice(-6).join("\n").toLowerCase();
  return /\b(post(e|ar|a|s|agem|ando)?|publi(que|car|ca|cação)|tweet|tuit|twitter|\bx\b|instagram|insta|facebook|linkedin|threads|bluesky|rede(s)? socia(l|is)|agend(e|ar|a)\w* (os )?posts?|a cada \d+ ?h)/.test(t)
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
