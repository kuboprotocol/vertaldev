/**
 * VERTAL FLOW AI (/builder → generate-code) — pedido de COMPRA de domínio não vira app.
 *
 * Pedido do Laércio (30/11/2026 21:57, "Sim, corrija"): no /builder, "compra um domínio pra mim" ou
 * "quero comprar vertalteste.com.br" gerava um app falso de registro de domínio. Agora o builder faz o mesmo
 * que o Vertal Chat (PR #379): não gera código, responde curto e honesto no idioma do usuário com a estimativa
 * de preço, diz que quem compra é o usuário na página de domínios da Vertal e mostra o botão "Comprar domínio →".
 * Pedido para CRIAR um app/site de domínios ("cria um app de busca de domínios") continua gerando o app.
 *
 * PURO (sem Deno, DOM, rede ou banco): reaproveita o detector e o acabamento de vertalPersonaV21/vertalDomainDesk.
 * Liga/desliga (sem deploy): VERTAL_BUILDER_DOMAIN_DESK (secret próprio ou chave no VERTAL_GPU_CONFIG) =
 * "off" → o builder volta ao comportamento antigo. Sem a chave = ligado. A página vem de VERTAL_DOMAIN_DESK_URL.
 */

import { domainDeskUrlFrom, domainFromText, dropCantBuyClause, finishDomainPurchase, type DeskLang } from "./vertalDomainDesk.ts";
import { detectLang, isDomainPurchase } from "./vertalPersonaV21.ts";

type Env = Record<string, string | undefined>;

const OFF = /^(off|false|0|no|disabled?)$/i;

/** Interceptação no builder ligada? (padrão: sim). */
export function builderDomainDeskEnabled(env: Env): boolean {
  let raw: unknown = env?.VERTAL_BUILDER_DOMAIN_DESK;
  if (raw === undefined) {
    try {
      const cfg = JSON.parse(String(env?.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>;
      if (cfg && typeof cfg === "object" && "VERTAL_BUILDER_DOMAIN_DESK" in cfg) raw = cfg.VERTAL_BUILDER_DOMAIN_DESK;
    } catch { /* config inválida: padrão */ }
  }
  if (raw === undefined || raw === null) return true;
  if (raw === false) return false;
  return !OFF.test(String(raw).trim());
}

/** "compra um domínio pra mim" / "quero comprar vertalteste.com.br" (e não "cria um app de busca de domínios"). */
export function isBuilderDomainPurchase(lastUserText: string): boolean {
  // Arquivos anexados entram no fim da mensagem ("Attached files: …"): só o que a pessoa escreveu conta.
  const t = String(lastUserText ?? "").split(/\n\nAttached files:/)[0];
  return isDomainPurchase(t);
}

const ESTIMATE: Record<DeskLang, { both: string; br: string; com: string; other: (tld: string) => string }> = {
  pt: {
    both: "Estimativa de preço: .com.br ~R$ 40/ano · .com ~US$ 12/ano.",
    br: "Estimativa de preço: ~R$ 40/ano (.com.br).",
    com: "Estimativa de preço: ~US$ 12/ano (.com).",
    other: (tld) => `Estimativa de preço: .com.br ~R$ 40/ano · .com ~US$ 12/ano (o valor de .${tld} aparece na página).`,
  },
  en: {
    both: "Price estimate: .com ~US$ 12/year · .com.br ~R$ 40/year.",
    br: "Price estimate: ~R$ 40/year (.com.br).",
    com: "Price estimate: ~US$ 12/year (.com).",
    other: (tld) => `Price estimate: .com ~US$ 12/year · .com.br ~R$ 40/year (the .${tld} price shows on the page).`,
  },
  es: {
    both: "Precio estimado: .com ~US$ 12/año · .com.br ~R$ 40/año.",
    br: "Precio estimado: ~R$ 40/año (.com.br).",
    com: "Precio estimado: ~US$ 12/año (.com).",
    other: (tld) => `Precio estimado: .com ~US$ 12/año · .com.br ~R$ 40/año (el precio de .${tld} aparece en la página).`,
  },
};

const INTRO: Record<DeskLang, string> = {
  pt: "Domínio não é app, então aqui eu não gero código para isso.",
  en: "A domain isn't an app, so I won't generate code for it here.",
  es: "Un dominio no es una app, así que aquí no genero código para eso.",
};

const SOON: Record<DeskLang, (d: string | null) => string> = {
  pt: (d) => `A compra de domínio dentro da Vertal chega em breve — por enquanto eu não compro ${d ? `**${d}**` : "domínios"}. Quando quiser, eu crio aqui o site.`,
  en: (d) => `Buying domains inside Vertal is coming soon — for now I don't buy ${d ? `**${d}**` : "domains"}. Whenever you want, I can build the site here.`,
  es: (d) => `La compra de dominios dentro de Vertal llega pronto — por ahora no compro ${d ? `**${d}**` : "dominios"}. Cuando quieras, creo aquí el sitio.`,
};

/** Resposta pronta do builder (markdown, sem HTML — não vira preview nem salva projeto). */
export function builderDomainReply(input: { lastUserText: string; deskUrl: string | null }): string {
  const text = String(input.lastUserText ?? "").split(/\n\nAttached files:/)[0];
  const lang = detectLang(text);
  const domain = domainFromText(text);
  const tld = domain ? domain.split(".").slice(domain.endsWith(".com.br") ? -2 : -1).join(".") : null;
  const est = !tld ? ESTIMATE[lang].both : tld === "com.br" ? ESTIMATE[lang].br : tld === "com" ? ESTIMATE[lang].com : ESTIMATE[lang].other(tld);
  const base = dropCantBuyClause(`${INTRO[lang]}\n\n${est}`);
  if (!input.deskUrl) return `${base}\n\n${SOON[lang](domain)}`;
  return finishDomainPurchase({ reply: base, lastUserText: text, lang, deskUrl: input.deskUrl }).reply;
}

/** Para o generate-code: resposta pronta ou null (segue o fluxo normal de gerar app). */
export function builderDomainTurn(env: Env, lastUserText: string): string | null {
  if (!builderDomainDeskEnabled(env) || !isBuilderDomainPurchase(lastUserText)) return null;
  return builderDomainReply({ lastUserText, deskUrl: domainDeskUrlFrom(env) });
}

/** Mesmo formato SSE que o cliente (streamChat) lê dos provedores. */
export function builderDomainSse(reply: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\ndata: [DONE]\n\n`;
}
