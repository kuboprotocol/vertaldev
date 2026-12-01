/**
 * Vertal Chat — "compra um domínio pra mim" leva à página de compra de domínios da Vertal.
 *
 * Pedido do Laércio (30/11/2026 21:25): "E vai depois para a página de compra de domínio".
 * Antes (persona v2.1) o chat respondia com estimativa + "Quer que eu siga com a compra?", como se ele
 * mesmo comprasse — e o modelo às vezes indicava registradores de terceiros. O chat NÃO compra domínio:
 * quem compra é o usuário, na página /domains do Vertal Dev (aba Comprar, checkout Entri Sell — PR #375).
 *
 * Este módulo é PURO (sem Deno, DOM, rede ou banco). Só roda dentro do caminho da persona v2
 * (creative-router → finishPersonaV21Turn), então com a v2 desligada nada muda.
 *
 * Config (secret próprio OU chave dentro de VERTAL_GPU_CONFIG; o secret próprio vence):
 *   VERTAL_DOMAIN_DESK_URL   página de compra. Sem a chave → DEFAULT_DOMAIN_DESK_URL.
 *                            "off" / "none" / "" → modo "em breve" (sem botão; o chat diz que a compra
 *                            dentro da Vertal chega em breve e oferece guardar a ideia de nome).
 *                            Só aceita https://. Trocar de página (ex.: vertal.app) = só mudar a chave.
 */

type Env = Record<string, string | undefined>;

export const DEFAULT_DOMAIN_DESK_URL = "https://vertal.dev/domains";
const OFF = /^(off|none|false|0|disabled?|em ?breve)$/i;

/** URL da página de compra (ou null = modo "em breve"). */
export function domainDeskUrlFrom(env: Env): string | null {
  let raw: string | undefined = env?.VERTAL_DOMAIN_DESK_URL;
  if (raw === undefined) {
    const cfgRaw = String(env?.VERTAL_GPU_CONFIG ?? "").trim();
    if (cfgRaw) {
      try {
        const cfg = JSON.parse(cfgRaw) as Record<string, unknown>;
        if (cfg && typeof cfg === "object" && !Array.isArray(cfg) && "VERTAL_DOMAIN_DESK_URL" in cfg) {
          const v = cfg.VERTAL_DOMAIN_DESK_URL;
          raw = v === null || v === false ? "" : String(v);
        }
      } catch { /* config inválida: usa o padrão */ }
    }
  }
  if (raw === undefined) return DEFAULT_DOMAIN_DESK_URL;
  const v = raw.trim();
  if (!v || OFF.test(v)) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" ? u.toString() : DEFAULT_DOMAIN_DESK_URL;
  } catch {
    return DEFAULT_DOMAIN_DESK_URL;
  }
}

const DOMAIN_NAME_RE = /(?<![@\w.-])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com\.br|net\.br|org\.br|app\.br|dev\.br|[a-z]{2,24}))(?![\w-]|\.[a-z])/i;
const NOT_DOMAINS = /^(?:ex\.|e\.g\.|i\.e\.|etc\.)/i;

/** Primeiro nome de domínio que o usuário escreveu ("quero comprar vertalteste.com.br" → "vertalteste.com.br"). */
export function domainFromText(text: string): string | null {
  const t = String(text ?? "").replace(/https?:\/\/\S+/g, (u) => {
    try { return new URL(u).hostname; } catch { return " "; }
  });
  const m = t.match(DOMAIN_NAME_RE);
  if (!m || NOT_DOMAINS.test(m[1])) return null;
  const d = m[1].toLowerCase().replace(/^www\./, "");
  return d.includes(".") ? d : null;
}

/** Link da página com a aba Comprar aberta e o nome já preenchido (quando houver). */
export function domainBuyLink(base: string, domain?: string | null): string {
  const u = new URL(base);
  u.searchParams.set("tab", "buy");
  if (domain) u.searchParams.set("domain", domain);
  return u.toString();
}

/**
 * Pedido para CRIAR algo (app, site, sistema…) — mesmo que fale em comprar domínio.
 * "cria um app de busca de domínios", "faz um site pra comprar domínios" → constrói o app, não é compra.
 */
export const BUILD_REQUEST_RE = /\b(cri[ae]r?|crie|cria(?:r|ndo)?|fa[çcz]a|faz(?:er)?|ger[ae]r?|gere|mont[ae]r?|monte|desenvolv\w*|constru\w*|program[ae]r?|build|make|create|develop|code|crea|haz|hacer|construye)\b[^.?!\n]{0,60}?\b(apps?|aplicativos?|aplicaci[oó]n|sites?|websites?|webapps?|sistemas?|plataformas?|p[áa]ginas?|landing(?: page)?|lojas?|ferramentas?|painel|dashboards?|tools?|bots?|clones?|buscador(?:es)?|marketplaces?|portal|prot[oó]tipos?|mvp|saas|tiendas?|herramientas?|page)\b/i;

export function isBuildRequest(text: string): boolean {
  return BUILD_REQUEST_RE.test(String(text ?? ""));
}

/**
 * "Não consigo registrar o domínio por você —" / "I can't buy domains for you." no começo da resposta do modelo:
 * a frase honesta do servidor ("Eu não compro nada sozinho.") já diz isso no fim — sem repetir (re-teste 30/11).
 */
const CANT_BUY_CLAUSE_RE = /(?:^|(?<=[.!?]\s))(?:infelizmente,?\s*|unfortunately,?\s*|lamentablemente,?\s*)?(?:eu\s+|i\s+|yo\s+)?(?:n[ãa]o (?:consigo|posso|tenho como|fa[çc]o)|can(?:no|')t|can not|am not able to|(?:no )?puedo|no puedo)\s+(?:comprar|registrar|adquirir|buy|register|purchase|comprarlo|registrarlo)[^.!?\n—–:]{0,90}?(?:\s*[—–:]\s*|\s+-\s+|[.!?](?:\s+|$)|$)/gim;

export function dropCantBuyClause(reply: string): string {
  return String(reply ?? "")
    .split("\n")
    .map((line) => {
      const out = line.replace(CANT_BUY_CLAUSE_RE, "").trim();
      if (out === line.trim()) return line;
      return out ? out.charAt(0).toUpperCase() + out.slice(1) : "";
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type DeskLang = "pt" | "en" | "es";

export const DOMAIN_BUY_LABEL: Record<DeskLang, string> = {
  pt: "Comprar domínio",
  en: "Buy domain",
  es: "Comprar dominio",
};

/** Texto do link que o chat renderiza como botão (ChatMarkdown). */
export const DOMAIN_BUY_LABEL_RE = /^\s*(comprar dom[ií]nio|buy (?:a )?domain)\b/i;

const DESK_LINE: Record<DeskLang, (d: string | null) => string> = {
  pt: (d) => `Quem compra é você, na página de domínios da Vertal: lá você confere se ${d ? `**${d}**` : "o nome"} está livre, vê o preço exato e paga. Eu não compro nada sozinho.`,
  en: (d) => `You buy it yourself on Vertal's domain page: check that ${d ? `**${d}**` : "the name"} is free, see the exact price and pay there. I don't buy anything on my own.`,
  es: (d) => `La compra la haces tú en la página de dominios de Vertal: ahí ves si ${d ? `**${d}**` : "el nombre"} está libre, el precio exacto y pagas. Yo no compro nada por mi cuenta.`,
};

const SOON_LINE: Record<DeskLang, (d: string | null) => string> = {
  pt: (d) => `A compra de domínio dentro da Vertal chega em breve — por enquanto eu não consigo comprar. Quer que eu guarde ${d ? `**${d}**` : "essa ideia de nome"} pra você?`,
  en: (d) => `Buying domains inside Vertal is coming soon — for now I can't buy one. Want me to save ${d ? `**${d}**` : "this name idea"} for you?`,
  es: (d) => `La compra de dominios dentro de Vertal llega pronto — por ahora no puedo comprar. ¿Quieres que guarde ${d ? `**${d}**` : "esta idea de nombre"}?`,
};

/** Registradores de terceiros: o chat nunca manda o usuário para eles (decisão do Laércio). */
export const THIRD_PARTY_REGISTRAR_RE = /\b(cloudflare(?:\s+registrar)?|go\s?daddy|registro\.br|namecheap|hostinger|hostgator|locaweb|google domains|squarespace(?: domains)?|porkbun|name\.com|uol host|kinghost|ionos|hostnet|domain\.com|dynadot|gandi|resellerclub|wix)\b/i;
/** "Quer que eu siga com a compra?" e parecidos: no domínio quem compra é o usuário, na página. */
const DOMAIN_GO_AHEAD_RE = /(quer que eu (?:siga|compre|registre|fa[çc]a a compra|reserve)|posso (?:seguir|comprar|registrar|reservar)|nada [ée] comprado sem|sinal verde|want me to (?:buy|go ahead|proceed|register)|shall i (?:buy|go ahead|proceed|register)|nothing is bought without|go-ahead|¿(?:quieres|deseas) que (?:lo |la )?(?:compre|registre|siga)|no se compra nada sin)/i;
const CLAIM_RE = /\b(comprei|registrei|j[áa] (?:comprei|registrei|paguei)|compra (?:realizada|conclu[ií]da|feita|efetuada)|i (?:have )?(?:bought|purchased|registered))\b/i;
const VERIFY_BEFORE_BUY_RE = /\s*\((?:confiro o valor exato antes de comprar|I check the exact price before buying|confirmo el valor exacto antes de comprar)\)/gi;

export interface DomainDeskFinish {
  reply: string;
  fixes: string[];
}

/**
 * Acabamento do pedido de compra de domínio: tira o "posso comprar/quer que eu siga", os registradores
 * de terceiros e qualquer "comprei"; acrescenta a frase honesta + o botão "Comprar domínio" (ou o "em breve").
 */
export function finishDomainPurchase(input: {
  reply: string;
  lastUserText: string;
  lang: DeskLang;
  deskUrl: string | null;
}): DomainDeskFinish {
  const fixes: string[] = [];
  const domain = domainFromText(input.lastUserText);
  let reply = String(input.reply ?? "").replace(VERIFY_BEFORE_BUY_RE, (m) => {
    fixes.push("verify_before_buy_dropped");
    return input.deskUrl ? (input.lang === "en" ? " (exact price on the buy page)" : input.lang === "es" ? " (precio exacto en la página de compra)" : " (o valor exato aparece na página de compra)") : "";
  });

  const lines = reply.split("\n");
  const kept: string[] = [];
  for (const line of lines) {
    if (THIRD_PARTY_REGISTRAR_RE.test(line)) { fixes.push("third_party_registrar_dropped"); continue; }
    if (CLAIM_RE.test(line)) { fixes.push("purchase_claim_dropped"); continue; }
    if (DOMAIN_GO_AHEAD_RE.test(line)) {
      // Mantém a parte da linha antes da pergunta de sinal verde (ex.: "Sugiro X. Quer que eu siga?").
      const sentences = line.split(/(?<=[.!?])\s+/);
      const rest = sentences.filter((s) => !DOMAIN_GO_AHEAD_RE.test(s)).join(" ").trim();
      fixes.push("go_ahead_dropped");
      if (rest) kept.push(rest);
      continue;
    }
    kept.push(line);
  }
  // "Não consigo registrar o domínio por você —" repetia a frase honesta do fim (re-teste 30/11).
  {
    const joined = kept.join("\n");
    const dropped = dropCantBuyClause(joined);
    if (dropped !== joined.trim()) {
      fixes.push("cant_buy_repeat_dropped");
      kept.splice(0, kept.length, ...dropped.split("\n"));
    }
  }
  // Linha que apresentava uma lista que sumiu ("Você pode registrar em:") não fica pendurada.
  while (kept.length && /:\s*$/.test(kept[kept.length - 1]) ) kept.pop();
  reply = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  // Link de compra que o modelo tenha escrito por conta própria sai (o servidor põe o certo).
  reply = reply.replace(/\[[^\]]*\]\((?:https?:\/\/)?[^)]*\/dom(?:ain|[ií]nio)s?[^)]*\)/gi, "").trim();

  if (input.deskUrl) {
    const link = domainBuyLink(input.deskUrl, domain);
    reply = `${reply}\n\n${DESK_LINE[input.lang](domain)}\n\n[${DOMAIN_BUY_LABEL[input.lang]} →](${link})`.trim();
    fixes.push("domain_desk_link");
  } else {
    reply = `${reply}\n\n${SOON_LINE[input.lang](domain)}`.trim();
    fixes.push("domain_desk_soon");
  }
  return { reply, fixes: [...new Set(fixes)] };
}
