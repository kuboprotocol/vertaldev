// Vertal Chat · "Read <url>" sempre lê a página (2026-12-07).
//
// Bug reproduzido ao vivo: "Read https://example.com" → o modelo recusou ("example.com é só uma página de exemplo…
// a leitura de páginas não está disponível nesta conversa"), em português, sem rodar web_read. Na rodada anterior a
// resposta veio sem título e com ")" sobrando.
// Correção: na 1ª rodada, pedido curto e explícito de ler/abrir/resumir UM link público, sem nenhuma ferramenta de
// leitura escolhida pelo modelo → o servidor põe {"tool":"web_read","url"} e troca a recusa por uma linha neutra no
// idioma do pedido. O resumo final vem na rodada seguinte, com o conteúdo lido.
// Kill switch ligado por padrão (correção de bug): VERTAL_CHAT_READ_URL_FIX=false (secret ou VERTAL_GPU_CONFIG).
// Módulo PURO.

type Env = Record<string, string | undefined>;
type Loose = { tool: string; [k: string]: unknown };

export function chatReadUrlFixEnabled(env: Env | null | undefined): boolean {
  try {
    const e = env ?? {};
    const off = /^(0|false|off|no|n[ãa]o)$/i;
    if ((e.VERTAL_CHAT_READ_URL_FIX ?? "").trim()) return !off.test(String(e.VERTAL_CHAT_READ_URL_FIX).trim());
    const raw = (e.VERTAL_GPU_CONFIG ?? "").trim();
    if (!raw) return true;
    const v = (JSON.parse(raw) as Record<string, unknown>)?.VERTAL_CHAT_READ_URL_FIX;
    return !(v === false || (typeof v === "string" && off.test(v.trim())));
  } catch {
    return true;
  }
}

const READ_VERB =
  /^\s*(?:(?:please|por favor|pls|can you|could you|voc[êe] pode|pode|consegue|puedes)[,\s]+)?(?:read|open|check|summari[sz]e|look at|what(?:'s| is| does)(?: on)?|tell me what|leia|l[êe]|ler|abr[ae]|abrir|resum[ae]\w*|veja|olh[ae]|o que (?:tem|diz|h[áa])(?: n[oa])?|lee|leer|abre|resume|mira|qu[ée] dice)\b/i;
const URL_RE = /\bhttps?:\/\/[^\s<>"')\]]+/i;
const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[?::1\]?)/i;
const READ_TOOLS = new Set(["web_read", "web_search", "navigator", "browser_form", "api_request", "youtube", "download", "files"]);

/** URL do pedido de leitura ("Read https://…", "leia https://…") ou null. */
export function readUrlRequest(text: string | null | undefined): string | null {
  const t = String(text ?? "").trim();
  if (!t || t.length > 240 || !READ_VERB.test(t)) return null;
  const urls = t.match(new RegExp(URL_RE.source, "gi")) ?? [];
  if (urls.length !== 1) return null;
  const url = urls[0].replace(/[.,;:!?]+$/, "");
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || PRIVATE_HOST.test(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function readUrlStartReply(url: string, lang: "pt" | "en" | "es"): string {
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    /* fica a URL */
  }
  if (lang === "en") return `Reading ${host}…`;
  if (lang === "es") return `Leyendo ${host}…`;
  return `Lendo ${host}…`;
}

/** 1ª rodada: garante o web_read do link pedido. Já tem ferramenta de leitura, não é 1ª rodada ou desligado → igual. */
export function ensureReadUrlAction<T extends { tool: string }>(input: {
  enabled: boolean;
  firstRound: boolean;
  final: boolean;
  lastUserText: string;
  actions: T[];
  reply: string;
  lang: "pt" | "en" | "es";
}): { actions: T[]; reply: string; forced: boolean; replyFixed?: boolean } {
  const same = { actions: input.actions, reply: input.reply, forced: false };
  if (!input.enabled || !input.firstRound || input.final) return same;
  const url = readUrlRequest(input.lastUserText);
  if (!url) return same;
  if (input.actions.some((a) => READ_TOOLS.has((a as unknown as Loose).tool))) {
    // 07/12 (rodada 3): o modelo já escolheu ler, mas a 1ª frase dizia "não consigo ler…" e depois corrigia.
    // A 1ª rodada vira a linha neutra "Lendo <host>…"; o resumo vem na rodada seguinte com o conteúdo lido.
    const start = readUrlStartReply(url, input.lang);
    if ((input.reply ?? "").trim() === start) return same;
    return { actions: input.actions, reply: start, forced: false, replyFixed: true };
  }
  return {
    actions: [...input.actions, { tool: "web_read", url } as unknown as T],
    reply: readUrlStartReply(url, input.lang),
    forced: true,
  };
}

/**
 * Detecção de idioma para pedidos curtos em inglês que o detectLang geral deixa em pt ("Read https://…").
 * Só complementa: devolve "en" quando há verbo inglês de leitura no começo; senão o palpite recebido.
 */
export function readUrlLang(text: string, guess: "pt" | "en" | "es"): "pt" | "en" | "es" {
  if (/^\s*(?:(?:please|pls|can you|could you)[,\s]+)?(?:read|open|check|summari[sz]e|look at|what(?:'s| is| does)|tell me)\b/i.test(text ?? "")) return "en";
  if (/^\s*(?:lee|leer|abre|mira|qu[ée] dice)\b/i.test(text ?? "")) return "es";
  return guess;
}
