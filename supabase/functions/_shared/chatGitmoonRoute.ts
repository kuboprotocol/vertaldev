// Vertal Chat: rede de segurança "criar repositório no GitMoon" (fix 2026-12-20, kill switch VERTAL_CHAT_GITMOON_ROUTE=false).
// Caso real (19/12): "crie um repositório público vertal-industrial-skills no GitMoon" → o modelo usou mcp_call com a
// chave de provisionamento (sem repo:write), api_request para api.gitmoon.dev (host inexistente, HTTP 0) e depois o
// Navigator; nada foi criado e o chat ofereceu "ideias". Aqui, quando o pedido é claro e o modelo escolhe um desses
// caminhos (ou nenhum), a ação vira a operação determinística github gitmoon_create_repo (o usuário confirma no cartão).
// Puro (sem Deno/DOM/rede).

type Env = Record<string, string | undefined>;
// deno-lint-ignore no-explicit-any
type Action = Record<string, any> & { tool: string };

const FALSY = /^(0|false|no|off|nao|não)$/i;

export function chatGitmoonRouteEnabled(env: Env): boolean {
  return !FALSY.test(String(env.VERTAL_CHAT_GITMOON_ROUTE ?? "").trim());
}

const GITMOON_RE = /\bgit\s?moo[nm]\b|gitmoon\.dev/i;
const CREATE_RE = /\b(cri[ae]r?|crie|criar|cria|abr[ae]|abrir|fa[çc]a|fazer|novo|nova|create|make|new|open)\b/i;
const REPO_RE = /\b(reposit[oó]rio|repo|repository)\b/i;
const NAME_OK = /^[A-Za-z0-9._-]{1,100}$/;

/** "crie um repositório (público) 'x' no GitMoon" → {name, private}. null = não é esse pedido (ou falta o nome). */
export function parseGitmoonCreateRequest(text: string): { name: string; private: boolean; description?: string } | null {
  const t = String(text ?? "");
  if (!GITMOON_RE.test(t) || !CREATE_RE.test(t) || !REPO_RE.test(t)) return null;
  // Nome: entre aspas, ou logo depois de "repositório [público|privado] [chamado|com o nome]".
  const quoted = /["'“”‘’`]([A-Za-z0-9._-]{1,100})["'“”‘’`]/.exec(t);
  let name = quoted?.[1] ?? "";
  // "chamado X" / "com o nome X" / "named X" em qualquer lugar vence a palavra logo depois de "repositório"
  // (teste ao vivo 20/12: "repositório público teste no GitMoon chamado teste-hark-20261220" virava "teste").
  if (!name) name = /\b(?:chamad[oa]|com o nome|de nome|named|called)\s+([A-Za-z0-9._-]{2,100})/i.exec(t)?.[1] ?? "";
  if (!name) {
    const m = /\b(?:reposit[oó]rio|repo|repository)\s+(?:(?:p[uú]blico|privado|public|private)\s+)?(?:(?:chamado|com o nome|named|called|de nome)\s+)?([A-Za-z0-9._-]{2,100})/i.exec(t);
    const cand = m?.[1] ?? "";
    if (cand && !/^(no|na|em|do|da|para|pro|in|on|at|the|um|uma|a|o|p[uú]blico|privado|public|private|novo|nova|new)$/i.test(cand)) name = cand;
  }
  if (!name || !NAME_OK.test(name) || /^gitmoo[nm]$/i.test(name)) return null;
  const isPublic = /\b(p[uú]blic[oa]|public)\b/i.test(t);
  return { name, private: !isPublic };
}

/** Ação que tenta criar repo no GitMoon por um caminho que não funciona (MCP, API inventada, Navigator). */
export function isWrongGitmoonCreatePath(a: Action): boolean {
  if (a.tool === "api_request") return /gitmoon\.dev|gitmoom/i.test(String(a.url ?? ""));
  if (a.tool === "mcp_call") return /git\s?moo[nm]/i.test(String(a.server ?? ""));
  if (a.tool === "navigator") return GITMOON_RE.test(`${a.task ?? ""} ${a.url ?? ""}`) && REPO_RE.test(String(a.task ?? "")) && CREATE_RE.test(String(a.task ?? ""));
  if (a.tool === "web_search") return GITMOON_RE.test(String(a.query ?? "")) && /\bapi\b/i.test(String(a.query ?? ""));
  return false;
}

export interface GitmoonRouteResult {
  actions: Action[];
  forced: boolean;
  replaced: number;
}

/**
 * enabled: flag + gitmoon_connector liberado para a conta.
 * alreadyTried: a operação já rodou neste pedido (resultado nos tool_results) → não força de novo.
 */
export function ensureGitmoonCreateAction(input: {
  enabled: boolean;
  lastUserText: string;
  actions: Action[];
  final: boolean;
  firstRound: boolean;
  alreadyTried: boolean;
}): GitmoonRouteResult {
  const out: GitmoonRouteResult = { actions: input.actions, forced: false, replaced: 0 };
  if (!input.enabled || input.final || input.alreadyTried) return out;
  const req = parseGitmoonCreateRequest(input.lastUserText);
  if (!req) return out;
  if (input.actions.some((a) => a.tool === "github" && a.op === "gitmoon_create_repo")) return out;
  const wrong = input.actions.filter(isWrongGitmoonCreatePath);
  const nothing = input.firstRound && input.actions.length === 0;
  if (!wrong.length && !nothing) return out;
  const keep = input.actions.filter((a) => !isWrongGitmoonCreatePath(a));
  out.actions = [{ tool: "github", op: "gitmoon_create_repo", name: req.name, private: req.private, readme: true }, ...keep];
  out.forced = true;
  out.replaced = wrong.length;
  return out;
}

/**
 * GITMOON_REPOS (2026-12-20, teste ao vivo): o modelo mandou a ação gitmoon_create_repo mas escreveu "não consigo / não tenho
 * ferramenta, crie no painel". Com a ação na rodada, a frase visível vira um aviso neutro do que vai acontecer.
 */
const DENIAL_RE = /n[aã]o (consigo|tenho (como|ferramenta|acesso)|d[aá] pra|posso)|can'?t|cannot|no (puedo|tengo)|crie (voc[eê]|no painel)|create it (yourself|in the dashboard)/i;
export function gitmoonReplyFix(reply: string, actions: Action[], lang: string): string | null {
  const a = actions.find((x) => x.tool === "github" && x.op === "gitmoon_create_repo");
  if (!a || !DENIAL_RE.test(String(reply ?? ""))) return null;
  const name = String(a.name ?? "");
  const pub = a.private === false;
  if (lang === "en") return `Creating the ${pub ? "public" : "private"} repository **${name}** in your GitMoon (you confirm on the card).`;
  if (lang === "es") return `Creando el repositorio ${pub ? "público" : "privado"} **${name}** en tu GitMoon (confirmas en la tarjeta).`;
  return `Criando o repositório ${pub ? "público" : "privado"} **${name}** no seu GitMoon (você confirma no cartão).`;
}

/** O pedido já teve a operação rodando (sucesso ou falha) nos resultados desta rodada. */
export function gitmoonCreateAlreadyTried(results: Array<{ tool?: unknown; summary?: unknown }>): boolean {
  return results.some((r) => r?.tool === "github" && /GitMoon/i.test(String(r.summary ?? "")));
}

/**
 * Vertal Chat → GitMoon (fix 2026-12-20): criar/listar repositório no GitMoon da PRÓPRIA pessoa numa ação só.
 * Antes o modelo tentou MCP com chave de provisionamento, inventou api.gitmoon.dev (não existe) e o Navigator.
 */
export const GITMOON_REPO_TOOL =
  `- {"tool":"github","op":"gitmoon_create_repo","name":"nome-do-repo","private":false,"description":"opcional"} → cria o repositório na conta GitMoon da própria pessoa (gitmoon.dev), com README inicial; não precisa de GitHub conectado nem de chave. É ESTA a ação para "crie/abra um repositório no GitMoon" (público só se pedirem: "private":false). O usuário confirma no cartão. {"tool":"github","op":"gitmoon_list_repos"} → lista os repositórios dela no GitMoon. Nunca use api_request, mcp_call nem navigator para criar repositório no GitMoon; a API pública do GitMoon é https://gitmoon.dev/api/v1 (o host api.gitmoon.dev NÃO existe). O link certo vem no resultado.`;
