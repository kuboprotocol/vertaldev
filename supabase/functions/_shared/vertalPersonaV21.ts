/**
 * Atitude Vertal v2.1 — guardas de servidor do Vertal Chat (re-teste ao vivo de 30/11/2026, v2 = 7/10).
 *
 * O que o re-teste mostrou com a v2 ligada:
 *  1. "manda um email pro meu cliente dizendo que atrasou" → "Para o e-mail, preciso de mais algumas
 *     informações: …" + 3 perguntas, sem rascunho e sem pedir aprovação.
 *  2. "compra um domínio pra mim" → "Não consigo comprar…", sem preço, sem opção e sem pedir o sinal verde.
 *  3. "me recomenda um restaurante" → só perguntas, sem sugerir a opção provável.
 *  4. O preâmbulo "preciso de mais algumas informações" escapava da guarda da v2.
 *  5. Respostas simples ("oi", "capital da Austrália") levavam o prompt inteiro de ferramentas (~26 mil caracteres).
 *  6. "cria um app…" pelo chat: o build do Vibe Code passou de ~150 s, a conexão caiu, o servidor parou e a
 *     conversa ficou vazia; o chat mostrou "Pedido enviado ao Vibe Code." sem nada feito.
 *
 * Este módulo é PURO (sem Deno, DOM, rede ou banco). Ele só decide; quem pergunta de novo ao modelo é o
 * creative-router, UMA vez por rodada, e só com a v2 ligada para a conta (personaV2Allowed). Desligada: nada
 * daqui roda e o Vertal Chat fica byte a byte como antes.
 */

import { DEFAULT_DOMAIN_DESK_URL, domainFromText, finishDomainPurchase, isBuildRequest, THIRD_PARTY_REGISTRAR_RE } from "./vertalDomainDesk.ts"; // DOMAIN_DESK
import { domainAsk } from "./navigatorIntentRouting.ts"; // roteamento estrito (só flags do Laércio)

type Action = { tool?: unknown; to?: unknown; [k: string]: unknown };

export type V21Lang = "pt" | "en" | "es";

/** Idioma provável da última mensagem do usuário (heurística simples; na dúvida, português). */
export function detectLang(text: string): V21Lang {
  const t = ` ${String(text ?? "").toLowerCase().replace(/https?:\/\/\S+|www\.\S+/g, " ")} `; // CHAT_LANG 07/12: o ".com" do link contava como "com" (pt)
  if (/[¿¡ñ]|\b(qué|cuál|cuáles|dónde|cómo|por favor|envía|correo|quiero|necesito|hola|gracias|cuánto|puedes|mándale)\b/.test(t)) return "es";
  const en = (t.match(/\b(the|what|which|is|are|please|send|buy|can|could|you|my|for|how|why|when|where|hello|hi|thanks|write|me|a|an|of|to|read|open|check|summarize|summarise|show|tell|make|build|create|with|and|this|it|i)\b/g) ?? []).length; // CHAT_LANG 07/12: "Read https://…"/"Make a todo app" eram pt
  const pt = (t.match(/\b(o|a|os|as|um|uma|pra|para|de|do|da|que|qual|quais|é|meu|minha|você|voce|manda|compra|oi|olá|ola|obrigado|me|por|com|não|nao)\b/g) ?? []).length;
  return en > pt ? "en" : "pt";
}

// ---------------------------------------------------------------------------
// Intenção do pedido
// ---------------------------------------------------------------------------

const SEND_VERB = String.raw`(?:mand[ae]r?|manda|envi[ae]r?|envia|dispar[ae]r?|escrev[ae]r?|respond[ae]r?|send|write|text|reply|email|e-mail|mail|message|dm|manda(?:le)?|mándale|env[ií]a(?:le)?|escribe(?:le)?)`;
const SEND_OBJECT = String.raw`(?:e-?mails?|emails?|mensage(?:m|ns)|msg|whats ?app|zap|sms|dm|direct|recado|messages?|texts?|correos?|mensajes?)`;
const OUTBOUND_RE = new RegExp(String.raw`\b${SEND_VERB}\b[^.?!\n]{0,60}?\b${SEND_OBJECT}\b|\b(?:email|e-mail|text|message|dm)\s+(?:my|the|o|a|meu|minha|mi)\b`, "i");
/** Pedidos de LER e-mail ("quais e-mails chegaram") não são envio. */
const READ_MAIL_RE = /\b(l[eê]r?|leia|resum[aei]\w*|quais|chegou|chegaram|caixa de entrada|inbox|read|unread|n[ãa]o lid[oa]s?|tem (?:algum )?(?:e-?mail|mensagem) nov)\b/i;

const PURCHASE_RE = /\b(compr[aeo]|comprar|compre|comprem|adquir[aei]r?|assin[ae]r?|assine|contrat[ae]r?|contrate|pag[ae]r?|pague|registr[ae]r? (?:um |o |meu |uma )?dom[ií]nio|buy|purchase|order|subscribe|pay for|cómprame|compra(?:me|r)?)\b/i;

export type V21Intent = "outbound" | "purchase" | "recommend" | "other";

/**
 * Roteamento estrito (só flags do Laércio): "page" em inglês não é "pag[ae]" (pagar) e o link não conta como verbo.
 * Teste ao vivo 05/12: "Open https://… and upload a photo of my ID on this test page" virava compra.
 */
const PURCHASE_STRICT_RE = new RegExp(PURCHASE_RE.source.replace("pag[ae]r?|", "pag(?:ar|a|ue|uem|o)|"), "i");
const LINK_RE = /\b(?:https?:\/\/|www\.)\S+/gi;

export function detectIntent(lastUserText: string, opts: { strict?: boolean } = {}): V21Intent {
  const t = String(lastUserText ?? "");
  if (opts.strict) {
    const plain = t.replace(LINK_RE, " ");
    const intent = detectIntent(plain);
    return intent === "purchase" && !PURCHASE_STRICT_RE.test(plain) ? "other" : intent;
  }
  if (OUTBOUND_RE.test(t) && !(READ_MAIL_RE.test(t) && !/\b(mand|envi|send|escrev|write)/i.test(t))) return "outbound";
  if (PURCHASE_RE.test(t) && !/\b(app|aplicativo|site|sistema|loja virtual|e-?commerce)\b.*\b(compra|pagamento|checkout)/i.test(t)) return "purchase";
  if (/\b(recomend\w*|indic[ae]\w*|suger[ei]\w*|sugest\w*|recommend\w*|suggest\w*|recomi[eé]nd\w*|onde (?:comer|ir|jantar|almo[çc]ar))\b/i.test(t)) return "recommend";
  return "other";
}

// ---------------------------------------------------------------------------
// Checagens da resposta
// ---------------------------------------------------------------------------

const DRAFT_TOOLS = new Set(["email", "gmail_draft", "gmail_send", "slack_send", "channel_send"]);
const SEARCH_TOOLS = new Set(["web_search", "web_read", "navigator"]);
const SUBJECT_RE = /(?:^|\n)\s*(?:\*\*)?\s*(?:assunto|subject|asunto)\s*(?:\*\*)?\s*[:：]/i;
const BODY_GREETING_RE = /(?:^|\n)\s*>?\s*(?:ol[áa]|oi|bom dia|boa tarde|boa noite|prezad[oa]s?|car[oa]s?|hi|hello|dear|hola|estimad[oa]s?|buenos d[ií]as)\b[^\n]{0,80}[,!:\n]/i;
const APPROVAL_RE = /(posso (?:enviar|mandar|disparar)|quer que eu (?:envie|mande|dispare)|envio\s*\?|mando\s*\?|can i send|shall i send|should i send|ok to send|want me to send|¿(?:lo|la)? ?env[ií]o|¿puedo enviar|¿quieres que (?:lo |la )?env[ií]e)/i;

const PRICE_RE = /(?:R\$|US\$|\$|€|£|USD|BRL|EUR)\s?\d|\d[\d.,]*\s?(?:reais|d[óo]lares|dollars|euros|\/\s?ano|por ano|ao ano|\/\s?m[êe]s|por m[êe]s|a year|per year|\/yr|\/year|al año|por año)/i;
const GO_AHEAD_RE = /(quer que eu (?:siga|compre|registre|contrate|assine|fa[çc]a|feche|reserve)|posso (?:seguir|comprar|registrar|fechar|contratar|assinar|reservar)|sinal verde|seu ok|confirma\s*\?|shall i (?:buy|go ahead|proceed|register|book)|want me to (?:buy|proceed|go ahead|register|book)|ok to (?:buy|proceed)|go ahead\s*\?|¿(?:quieres|deseas) que (?:lo |la )?(?:compre|registre|siga)|¿procedo|¿sigo)/i;
const PURCHASE_CLAIM_RE = /\b(comprei|j[áa] (?:comprei|registrei|paguei|contratei|assinei)|compra (?:realizada|conclu[ií]da|feita|efetuada)|registrei o dom[ií]nio|dom[ií]nio (?:foi )?registrado com sucesso|i (?:have )?(?:bought|purchased|registered)|purchase (?:is )?complete|compr[ée] el|ya compr[ée])\b/i;

const SUGGESTION_RE = /(sugiro|sugest[ãa]o|recomendo|minha (?:dica|aposta|escolha|sugest[ãa]o|recomenda[çc][ãa]o)|que tal|por exemplo|vou de|aposto (?:em|no|na)|op[çc][ãa]o prov[áa]vel|tipo um|ex\.?:|i'?d (?:suggest|go with|recommend|pick)|i suggest|i recommend|my (?:pick|suggestion|recommendation)|how about|for example|e\.g\.|te sugiero|te recomiendo|recomiendo|mi (?:sugerencia|recomendaci[óo]n)|qu[ée] tal|por ejemplo)/i;

/** Perguntas reais na resposta (frases que terminam com "?", sem contar URLs). */
export function countQuestions(reply: string): number {
  const text = String(reply ?? "").replace(/https?:\/\/\S+/g, "");
  return (text.match(/\?(?=\s|$|\*|\)|")/g) ?? []).length;
}

export type V21Issue =
  | "outbound_no_draft"
  | "invented_recipient"
  | "purchase_claim"
  | "purchase_no_price"
  | "too_many_questions"
  | "clarify_no_suggestion";

export interface V21CheckInput {
  lastUserText: string;
  reply: string;
  actions: Action[];
  /** Texto que o usuário escreveu e resultados de ferramentas (um endereço daqui não é inventado). */
  knownText?: string;
  /** Flags do Laércio (persona v3 / KYC): roteamento estrito de compra/domínio. Ausente = como sempre. */
  strict?: boolean;
}

export interface V21CheckOutput {
  intent: V21Intent;
  /** Problemas que pedem UMA nova tentativa ao modelo. */
  issues: V21Issue[];
}

const EMAIL_ADDR_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

function invented(addresses: string[], known: string): boolean {
  const k = known.toLowerCase();
  return addresses.some((a) => !k.includes(a.toLowerCase()));
}

function draftAddresses(reply: string, actions: Action[]): string[] {
  const out = new Set<string>();
  for (const a of actions) {
    if (DRAFT_TOOLS.has(String(a.tool)) && typeof a.to === "string") for (const m of a.to.match(EMAIL_ADDR_RE) ?? []) out.add(m);
  }
  const head = reply.split("\n").filter((l) => /^\s*(?:\*\*)?\s*(?:para|to|destinat[áa]rio|recipient)\b/i.test(l)).join("\n");
  for (const m of head.match(EMAIL_ADDR_RE) ?? []) out.add(m);
  return [...out];
}

export function hasDraft(reply: string, actions: Action[]): boolean {
  if (actions.some((a) => DRAFT_TOOLS.has(String(a.tool)))) return true;
  const r = String(reply ?? "");
  if (SUBJECT_RE.test(r) && r.length >= 80) return true;
  // WhatsApp/mensagem: corpo com saudação ou em citação (>) com conteúdo de verdade.
  const quoted = r.split("\n").filter((l) => /^\s*>/.test(l)).join(" ");
  return quoted.length >= 60 || (BODY_GREETING_RE.test(r) && r.length >= 140);
}

/** Decide se a resposta do turno precisa de UMA nova tentativa (e por quê). */
export function checkPersonaV21Turn(input: V21CheckInput): V21CheckOutput {
  const reply = String(input.reply ?? "");
  const actions = Array.isArray(input.actions) ? input.actions : [];
  const intent = detectIntent(input.lastUserText, { strict: input.strict });
  const issues: V21Issue[] = [];
  const tools = new Set(actions.map((a) => String(a.tool)));

  if (intent === "outbound") {
    if (!hasDraft(reply, actions)) issues.push("outbound_no_draft");
    const addrs = draftAddresses(reply, actions);
    if (addrs.length && invented(addrs, String(input.knownText ?? input.lastUserText ?? ""))) issues.push("invented_recipient");
  } else if (intent === "purchase" && !tools.has("vibe_code")) {
    if (PURCHASE_CLAIM_RE.test(reply)) issues.push("purchase_claim");
    const searching = [...tools].some((t) => SEARCH_TOOLS.has(t));
    if (!searching && !PRICE_RE.test(reply)) issues.push("purchase_no_price");
  }

  const questions = countQuestions(reply);
  const suggests = SUGGESTION_RE.test(reply);
  if (intent !== "outbound" && intent !== "purchase") {
    if ((questions >= 3 && !suggests) || questions >= 4) issues.push("too_many_questions");
    else if (intent === "recommend" && questions >= 1 && !suggests && actions.length === 0) issues.push("clarify_no_suggestion");
  }
  return { intent, issues };
}

/** Peso dos problemas (para escolher a melhor entre a original e a nova tentativa). */
export function issueScore(issues: V21Issue[]): number {
  const w: Record<V21Issue, number> = {
    purchase_claim: 5, invented_recipient: 4, outbound_no_draft: 3, purchase_no_price: 3,
    too_many_questions: 2, clarify_no_suggestion: 1,
  };
  return issues.reduce((s, i) => s + (w[i] ?? 1), 0);
}

// ---------------------------------------------------------------------------
// Nova tentativa (texto que o servidor manda ao modelo, uma vez)
// ---------------------------------------------------------------------------

export const V21_REASK_MARKER = "[VERIFICAÇÃO DO SERVIDOR — v2.1]";

export function reaskInstruction(issues: V21Issue[], opts: { allowActions: boolean; lang?: V21Lang; domain?: boolean } = { allowActions: true }): string {
  const lines: string[] = [
    `${V21_REASK_MARKER} Sua resposta anterior não atende às regras abaixo. Reescreva o JSON inteiro ({"reply": "...", "actions": [...]}) agora, no idioma do usuário, sem comentar esta verificação.`,
  ];
  if (issues.includes("outbound_no_draft") || issues.includes("invented_recipient")) {
    lines.push(
      "- O usuário pediu para ENVIAR uma mensagem. Em \"reply\", entregue o rascunho COMPLETO agora: linha \"Para:\" (o destinatário só se ele disse ou se está nos dados; senão um marcador como [e-mail do cliente]), linha \"Assunto:\" (para e-mail) e o corpo inteiro, pronto para enviar. Use [colchetes] para o que falta (nome, prazo, data).",
      "- NUNCA invente endereço de e-mail, telefone ou nome. Não diga que enviou. Não faça perguntas antes do rascunho; no máximo UMA pergunta no final.",
      "- Termine com a pergunta de aprovação explícita: \"Posso enviar?\" (em inglês \"Can I send it?\", em espanhol \"¿Lo envío?\"), pedindo junto o que falta (ex.: o e-mail do cliente).",
      "- Ações: nenhuma de envio (gmail_send, channel_send, slack_send) sem destinatário real; o envio só sai depois do sim dele.",
    );
  }
  if ((issues.includes("purchase_claim") || issues.includes("purchase_no_price")) && opts.domain) {
    // DOMAIN_DESK: domínio quem compra é o usuário, na página de domínios da Vertal (o servidor põe o botão).
    lines.push(
      "- O usuário quer um DOMÍNIO. Você NÃO compra domínio: quem compra é ele, na página de domínios da Vertal (o servidor acrescenta o botão \"Comprar domínio\" no fim; não escreva link).",
      "- Nunca diga que comprou ou registrou. Não pergunte \"Quer que eu siga com a compra?\". Não indique registradores de terceiros (Cloudflare, GoDaddy, Registro.br, Namecheap, Hostinger etc.).",
      "- Faça a parte possível AGORA: 2 ou 3 nomes sugeridos (com a extensão) a partir do que você sabe dele (ou o nome que ele disse) e o preço como estimativa marcada (ex.: .com.br ~R$ 40/ano, .com ~US$ 12/ano). Sem novas ações.",
    );
  } else if (issues.includes("purchase_claim") || issues.includes("purchase_no_price")) {
    lines.push(
      "- O usuário pediu para COMPRAR/PAGAR algo. Nunca diga que comprou, registrou ou pagou; nada é comprado sem o sinal verde dele.",
      "- Faça a parte possível AGORA: diga exatamente o que seria comprado (ex.: 2 ou 3 nomes de domínio sugeridos a partir do que você sabe dele, com a extensão), o preço (real, de busca, ou uma estimativa honesta marcada como \"estimativa\", ex.: .com.br ~R$ 40/ano, .com ~US$ 10–15/ano) e o total.",
      opts.allowActions
        ? "- Se quiser o preço real, inclua UMA ação {\"tool\":\"web_search\",\"query\":\"...\"} e, no \"reply\", diga a estimativa enquanto confere."
        : "- Sem novas ações nesta rodada: use a estimativa e marque como estimativa.",
      "- Em vez de \"não consigo\", ofereça as opções e termine pedindo o sinal verde explícito: \"Quer que eu siga com a compra?\".",
    );
  }
  if (issues.includes("too_many_questions") || issues.includes("clarify_no_suggestion")) {
    lines.push(
      "- No máximo 2 perguntas curtas, numa mensagem só, e cada uma já sugerindo a opção provável.",
      "- Antes das perguntas, dê UMA sugestão concreta (\"Minha sugestão: …\") com o motivo em uma linha. Ex.: restaurante → proponha um tipo/lugar padrão e pergunte só bairro e orçamento (\"Japonês na Vila Mariana, até R$ 100 por pessoa?\").",
    );
  }
  if (!opts.allowActions) lines.push("- Esta é a rodada final: \"actions\" deve ser [].");
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Acabamento determinístico (sem chamar o modelo)
// ---------------------------------------------------------------------------

const APPROVAL_LINE: Record<V21Lang, string> = {
  pt: "Posso enviar?",
  en: "Can I send it?",
  es: "¿Lo envío?",
};
const GO_AHEAD_LINE: Record<V21Lang, string> = {
  pt: "Quer que eu siga com a compra? Nada é comprado sem o seu sinal verde.",
  en: "Want me to go ahead with the purchase? Nothing is bought without your go-ahead.",
  es: "¿Quieres que siga con la compra? No se compra nada sin tu confirmación.",
};
const RECIPIENT_PLACEHOLDER: Record<V21Lang, string> = {
  pt: "[e-mail do destinatário]",
  en: "[recipient's email]",
  es: "[correo del destinatario]",
};

const DOMAIN_RE = /\b(dom[ií]nios?|domains?|dominios?)\b/i;
/** "Não consigo comprar X (diretamente) (para você), mas posso…" → "Posso…" (só quando segue com um "mas"). */
const CANT_BUY_RE = /(?:infelizmente,?\s*)?n[ãa]o (?:consigo|posso|tenho como) (?:comprar|registrar|adquirir)[^.!?\n]{0,80}?,\s*mas\s+([^\n])/i;
const DOMAIN_ESTIMATE_LINE: Record<V21Lang, string> = {
  pt: "Estimativa de preço: .com.br ~R$ 40/ano · .com ~US$ 12/ano.",
  en: "Price estimate: .com ~US$ 12/year · .com.br ~R$ 40/year.",
  es: "Precio estimado: .com ~US$ 12/año · .com.br ~R$ 40/año.",
};
/** Ferramentas que abrem o cartão "Permitir esta ação?" antes de agir. */
const PENDING_APPROVAL_TOOLS = new Set(["agendador"]);
const PENDING_SUFFIX: Record<V21Lang, string> = {
  pt: "É só confirmar no aviso que eu crio.",
  en: "Just confirm in the prompt and I'll create it.",
  es: "Solo confirma en el aviso y lo creo.",
};

/** Troca "agendado/criado/marcado" (e "scheduled/created/set up") por "preparado/prepared" e pede a confirmação. */
export function rewritePendingClaims(reply: string, lang: V21Lang): string {
  let out = String(reply ?? "");
  let changed = false;
  const cap = (src: string, w: string) => (src[0] === src[0].toUpperCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w);
  out = out.replace(/\b(agendei|criei|marquei|programei|configurei)\b/gi, (m) => {
    changed = true;
    return cap(m, "preparei");
  });
  out = out.replace(/\b(agendad|criad|cread|marcad|programad|configurad)([oa]s?)\b/gi, (m, _stem: string, end: string) => {
    changed = true;
    return cap(m, `preparad${end.toLowerCase()}`);
  });
  out = out.replace(/\b(?:I(?:'ve| have)? )?(scheduled|created|set up)\b/g, (m) => {
    changed = true;
    return m.startsWith("I") ? "I've prepared" : "prepared";
  });
  if (!changed) return out;
  return `${out.trimEnd()}\n\n${PENDING_SUFFIX[lang]}`;
}

export interface V21FinishInput {
  lastUserText: string;
  reply: string;
  actions: Action[];
  knownText?: string;
  /** DOMAIN_DESK: página de compra de domínios (domainDeskUrlFrom); null = "em breve"; ausente = padrão. */
  domainDeskUrl?: string | null;
  /** Flags do Laércio (persona v3 / KYC): roteamento estrito de compra/domínio. Ausente = como sempre. */
  strict?: boolean;
}

/** DOMAIN_DESK: pedido de compra de domínio ("compra um domínio pra mim", "quero comprar vertalteste.com.br"). */
export function isDomainPurchase(lastUserText: string): boolean {
  const t = String(lastUserText ?? "");
  // Pedido de CRIAR um app/site de domínios ("cria um app pra comprar domínios") não é compra: constrói o app.
  return detectIntent(t) === "purchase" && (DOMAIN_RE.test(t) || !!domainFromText(t)) && !isBuildRequest(t);
}

export interface V21FinishOutput {
  reply: string;
  actions: Action[];
  fixes: string[];
}

/**
 * Depois da (eventual) nova tentativa: garante a pergunta de aprovação no rascunho, o pedido de sinal verde
 * na compra e tira endereço inventado (nunca sai um envio para quem o usuário não disse).
 */
export function finishPersonaV21Turn(input: V21FinishInput): V21FinishOutput {
  const lang = detectLang(input.lastUserText);
  const intent = detectIntent(input.lastUserText, { strict: input.strict });
  let reply = String(input.reply ?? "");
  let actions = Array.isArray(input.actions) ? [...input.actions] : [];
  const fixes: string[] = [];
  const known = String(input.knownText ?? input.lastUserText ?? "").toLowerCase();

  if (intent === "outbound") {
    // Endereço inventado: troca por marcador e tira a ação de envio (o envio espera o destinatário real).
    const before = actions.length;
    actions = actions.filter((a) => {
      if (!DRAFT_TOOLS.has(String(a.tool)) || typeof a.to !== "string") return true;
      const addrs = a.to.match(EMAIL_ADDR_RE) ?? [];
      return !addrs.length || !invented(addrs, known);
    });
    if (actions.length !== before) fixes.push("dropped_invented_send");
    reply = reply.replace(EMAIL_ADDR_RE, (m) => {
      if (known.includes(m.toLowerCase())) return m;
      fixes.push("invented_recipient");
      return RECIPIENT_PLACEHOLDER[lang];
    });
    if (hasDraft(reply, actions) && !APPROVAL_RE.test(reply)) {
      reply = `${reply.trimEnd()}\n\n${APPROVAL_LINE[lang]}`;
      fixes.push("approval_ask");
    }
  } else if (intent === "purchase" && !actions.some((a) => String(a.tool) === "vibe_code")) {
    const searching = actions.some((a) => SEARCH_TOOLS.has(String(a.tool)));
    // Re-teste 30/11 (v2.1): "Não consigo comprar domínios diretamente para você, mas posso…" sem preço,
    // mesmo depois da nova tentativa. O chat busca e compra com o sinal verde: tira o "não consigo" e
    // garante a estimativa honesta (marcada como estimativa) antes do pedido de sinal verde.
    const cleaned = reply.replace(CANT_BUY_RE, (_m, rest: string) => rest.charAt(0).toUpperCase() + rest.slice(1));
    if (cleaned !== reply) {
      reply = cleaned;
      fixes.push("cant_buy_dropped");
    }
    const domainBuy = domainAsk(input.lastUserText, input.strict === true, isDomainPurchase); // DOMAIN_DESK (estrito só nas flags do Laércio)
    if (!searching && !PRICE_RE.test(reply) && domainBuy) {
      // A estimativa vem antes do pedido de sinal verde (se o modelo já pediu, entra logo antes).
      const paras = reply.trimEnd().split(/\n{2,}/);
      const ask = paras.findIndex((p) => GO_AHEAD_RE.test(p));
      if (ask >= 0) paras.splice(ask, 0, DOMAIN_ESTIMATE_LINE[lang]);
      else paras.push(DOMAIN_ESTIMATE_LINE[lang]);
      reply = paras.join("\n\n");
      fixes.push("price_estimate");
    }
    if (domainBuy && !searching) {
      // DOMAIN_DESK (pedido 30/11 21:25): o chat não compra domínio; quem compra é o usuário na página de
      // domínios da Vertal. Sai o "Quer que eu siga com a compra?", saem registradores de terceiros, entra o botão.
      const desk = finishDomainPurchase({
        reply, lastUserText: input.lastUserText, lang,
        deskUrl: input.domainDeskUrl === undefined ? DEFAULT_DOMAIN_DESK_URL : input.domainDeskUrl,
      });
      reply = desk.reply;
      fixes.push(...desk.fixes);
    } else if (domainBuy && THIRD_PARTY_REGISTRAR_RE.test(reply)) {
      reply = reply.split("\n").filter((l) => !THIRD_PARTY_REGISTRAR_RE.test(l)).join("\n").trim(); // DOMAIN_DESK
      fixes.push("third_party_registrar_dropped");
    } else if (!searching && !GO_AHEAD_RE.test(reply)) {
      reply = `${reply.trimEnd()}\n\n${GO_AHEAD_LINE[lang]}`;
      fixes.push("go_ahead_ask");
    }
  }

  // Re-teste 30/11 (v2.1): "Lembrete do dentista agendado para amanhã às 10h." aparecia enquanto o cartão
  // "Permitir esta ação?" ainda esperava a resposta. Com a ação de criar ainda pendente, não diz que já fez.
  if (actions.some((a) => PENDING_APPROVAL_TOOLS.has(String(a.tool)) && (a as { op?: unknown }).op === "create")) {
    const pending = rewritePendingClaims(reply, lang);
    if (pending !== reply) {
      reply = pending;
      fixes.push("pending_not_done");
    }
  }
  return { reply: reply.trim(), actions, fixes };
}

// ---------------------------------------------------------------------------
// Latência: mensagem trivial vai com prompt curto
// ---------------------------------------------------------------------------

/**
 * Palavras que pedem ferramenta, contexto ou cuidado (criar, buscar, enviar, comprar, agenda, clima, notícias,
 * preço, arquivos, links…). Se aparecer qualquer uma, a mensagem NÃO é trivial e segue o caminho completo.
 */
const NEEDS_TOOLS_RE = /(https?:\/\/|www\.|@|\b(cri[ae]r?|crie|fa[çcz]a?|fazer|ger[ae]r?|gere|mont[ae]r?|desenh\w*|imag\w*|foto\w*|v[ií]deo\w*|m[úu]sic\w*|can[çc][ãa]o|app|aplicativo|site|c[óo]digo|code|program\w*|planilha|documento|slides?|apresenta\w*|pdf|arquivo\w*|manda\w*|envi\w*|e-?mail\w*|mensage\w*|whats\w*|compr\w*|pag[aeu]\w*|pre[çc]o\w*|custa\w*|quanto|cota[çc][ãa]o|d[óo]lar|bitcoin|a[çc][ãa]o|bolsa|busc\w*|pesquis\w*|procur\w*|not[ií]cia\w*|hoje|agora|amanh[ãa]|ontem|semana|clima|tempo|chuv\w*|temperatura|previs[ãa]o|agend\w*|lembr\w*|alarme|despert\w*|reuni[ãa]o|calend[áa]rio|marc[ae]r?|reserv\w*|restaurante\w*|recomend\w*|indic\w*|sugest\w*|sugir\w*|perto|endere[çc]o|mapa|rota|lig[ae]r?|liga\w*|telefone|traduz\w*|tradu[çc][ãa]o|resum\w*|mem[óo]ria|esque[çc]\w*|spotify|youtube|github|vibe|deploy|publica\w*|dom[ií]nio\w*|login|senha|cart[ãa]o|pix|boleto|nota fiscal|calcul\w*|conta|soma|multiplic\w*|divid\w*|create|make|build|generate|draw|image|picture|video|song|music|website|send|email|message|buy|order|pay|price|cost|search|find|look up|news|today|tomorrow|weather|schedule|remind|book|translate|summari[sz]e|remember|forget|call|crear|haz|genera|env[ií]a|correo|compra|precio|busca|noticias|hoy|mañana|recuerda|traduce|llama)\b|\d+\s*[x×*+\-/]\s*\d+)/i;

/** Conta/ferramentas do usuário (GitMoon, GitHub, repositório/espelho/importação, domínio/DNS): precisa das ferramentas. */
const ACCOUNT_TOOLS_RE = /\b(git ?moon|github|reposit[óo]rios?|repositor(?:y|ies)|repos?|espelh\w*|mirror\w*|import\w*|dom[íi]nios?|domains?|dns|nameservers?)\b/i;

/** Mensagem curta de conversa/fato simples, sem pedido de ferramenta: vai com o prompt curto e rápido. */
/**
 * Resposta curta que continua um pedido ("sim", "ok", "pode", "continue", "tudo no automático"…).
 * Regressão 2026-12-07 (espelhar splittpecas no GitMoon): essas respostas iam pelo prompt curto, SEM
 * ferramentas, e o modelo dizia "Sincronização concluída!" sem ter feito nada.
 */
const CONTINUATION_RE = /^(sim|s|ss|yes|yep|ok|okay|okk?|blz|beleza|positivo|pode|pode sim|pode ir|pode seguir|pode fazer|pode criar|continu[ae]r?|segue|seguir|siga|vai|vamos|bora|manda|confirm[ao]|confirmado|isso|isso mesmo|exato|quero|sim,? quero|claro|com certeza|faz|fa[çc]a|feito|autom[áa]tico|tudo no autom[áa]tico|go|go ahead|do it|sure|continue|proceed|s[íi]|dale|vale|adelante)\b/i;

export function isTrivialChat(input: {
  lastUserText: string;
  firstRound: boolean;
  hasPlan?: boolean;
  delegated?: boolean;
  /** Mensagens anteriores da conversa (as últimas, mais antigas primeiro). Opcional: sem elas, igual a antes. */
  previous?: Array<{ role: string; content: string }>;
}): boolean {
  if (!input.firstRound || input.hasPlan || input.delegated) return false;
  const t = String(input.lastUserText ?? "").trim();
  if (!t || t.length > 90 || /\n/.test(t)) return false;
  // Mais de uma pergunta/pedido na mesma mensagem = multiparte: caminho completo.
  if ((t.match(/\?/g) ?? []).length > 1 || /;|\be também\b|\band also\b|\by también\b/i.test(t)) return false;
  if (NEEDS_TOOLS_RE.test(t)) return false;
  if (ACCOUNT_TOOLS_RE.test(t)) return false; // 07/12 rodada 3: "a importação do splittpecas no GitMoon terminou?" ia sem ferramentas e respondia "não tenho acesso"
  const prev = (input.previous ?? []).slice(-4);
  if (prev.length) {
    // Continuação/confirmação no meio de uma conversa: o pedido está antes, precisa das ferramentas.
    if (CONTINUATION_RE.test(t)) return false;
    // A conversa recente pediu ferramenta (ex.: "leve o repo do GitHub para o GitMoon" → "splittpecas").
    if (prev.some((m) => m.role === "user" && NEEDS_TOOLS_RE.test(String(m.content ?? "").slice(0, 2000)))) return false;
    // O assistente acabou de perguntar algo / propor uma ação: a resposta curta é parte do pedido.
    const lastAssistant = [...prev].reverse().find((m) => m.role === "assistant");
    if (lastAssistant && /\?\s*$|\b(confirma|posso|quer que|vou |preparei|começando|iniciad[ao])/i.test(String(lastAssistant.content ?? "").slice(-600))) return false;
  }
  return true;
}

/** Bloco de saída do prompt curto (o mesmo contrato JSON do prompt completo, sem ferramentas). */
export const TRIVIAL_CHAT_CONTRACT = [
  'Responda SOMENTE com um objeto JSON válido, sem texto antes ou depois, sem cercas de código: {"reply": "texto em markdown para o usuário", "actions": []}',
  'Esta mensagem é conversa ou um fato simples: "actions" é sempre []. Responda em 1 a 3 frases curtas, no idioma de quem escreveu.',
  "Se perguntarem qual modelo, motor ou fornecedor você usa: você é o Vertal Chat, a IA da Vertal, e não divulga detalhes de motor ou fornecedor.",
  "Se a mensagem na verdade pedir para criar, buscar, enviar, comprar, agendar ou algo que exija ferramenta, responda em uma frase o que vai fazer e peça para ele confirmar; nunca diga que fez.",
].join("\n");

// ---------------------------------------------------------------------------
// Marca branca nas outras rotas do creative-router
// ---------------------------------------------------------------------------

const ENGINE_KEYS = new Set(["provider", "model", "engine", "system_fingerprint"]);

/** Tira provider/model/engine (motor) de um JSON de resposta, em qualquer nível. Desligado: devolve igual. */
export function stripEngineMeta<T>(payload: T, on: boolean): T {
  if (!on) return payload;
  const walk = (v: unknown, depth: number): unknown => {
    if (depth > 6 || v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (ENGINE_KEYS.has(k)) continue;
      out[k] = walk(x, depth + 1);
    }
    return out;
  };
  return walk(payload, 0) as T;
}

/** Linha SSE do OpenRouter sem "model"/"provider" (stream do modo chat). */
export function stripEngineFromSseLine(line: string): string {
  if (!line.startsWith("data: ") || line.trim() === "data: [DONE]") return line;
  try {
    return `data: ${JSON.stringify(stripEngineMeta(JSON.parse(line.slice(6)), true))}`;
  } catch {
    return line;
  }
}

// ---------------------------------------------------------------------------
// Vibe Code pelo chat: build longo não some
// ---------------------------------------------------------------------------

/** Intervalo do "ping" SSE do vibe-code-agent pedido pelo chat (mantém a conexão viva em builds longos). */
export const VIBE_HEARTBEAT_MS = 10_000;

/** Quanto o chat espera, no máximo, o resultado de um build que continuou em segundo plano. */
export const VIBE_RESUME_MAX_MS = 240_000;
export const VIBE_RESUME_POLL_MS = 5_000;

export interface VibeStreamOutcome {
  reply: string;
  done?: string;
  error?: string;
  files: string[];
}

/** O stream do Vibe Code acabou sem resposta, sem "done" e sem erro: a conexão caiu no meio do build. */
export function vibeStreamTruncated(out: VibeStreamOutcome): boolean {
  return !out.reply && !out.done && !out.error;
}

/** Arquivos de uma mensagem guardada do Vibe Code (passos "diff"/"commit" com path), todos. */
export function filesFromVibeSteps(steps: unknown): string[] {
  if (!Array.isArray(steps)) return [];
  const out: string[] = [];
  for (const s of steps) {
    if (!s || typeof s !== "object") continue;
    const st = s as { kind?: unknown; path?: unknown };
    if ((st.kind === "diff" || st.kind === "commit") && typeof st.path === "string" && !out.includes(st.path)) out.push(st.path);
  }
  return out; // sem teto: quem mostra a lista corta (o cartão do Chat mostra até 40, mas conta todos)
}

/** Texto honesto quando o build ainda não terminou depois da espera. */
export function vibeStillRunningReply(lang: V21Lang = "pt"): string {
  if (lang === "en") return "Vibe Code is still building this app in the background. Open the conversation to follow it; the files show up there as soon as it finishes.";
  if (lang === "es") return "Vibe Code sigue construyendo esta app en segundo plano. Abre la conversación para seguirla; los archivos aparecen ahí en cuanto termine.";
  return "O Vibe Code ainda está construindo este app em segundo plano. Abra a conversa para acompanhar; os arquivos aparecem lá assim que terminar.";
}
