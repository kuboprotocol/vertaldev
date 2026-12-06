/**
 * Roteamento "abrir/agir num link" × "comprar/registrar/consultar um domínio" (pt/en/es).
 *
 * Bug do teste ao vivo (05/12/2026, conta do Laércio): "Open https://…vertalrun.com and upload a photo of my ID on
 * this test page" abria o cartão de compra de domínio em vez do Vertal Navigator. Causa: a palavra inglesa "page"
 * casava com o verbo português "pag[ae]" (pagar) do detector de compra, e o link no texto contava como domínio.
 *
 * Este módulo é PURO (sem Deno, rede ou banco) e só vale para quem está nas flags já ligadas só para o Laércio
 * (VERTAL_PERSONA_V3_* / VERTAL_KYC_HANDOFF_*). Fora delas, o detector de sempre (isDomainPurchase) segue igual.
 */
import { domainFromText, isBuildRequest } from "./vertalDomainDesk.ts";

/** Links com protocolo ou www (o texto do pedido sem eles serve para ler os verbos). */
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const HAS_URL_RE = /\b(?:https?:\/\/|www\.)\S+/i;
const BARE_HOST_RE = /\b[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?/gi;

/** Verbos de abrir/agir numa página (pt/en/es). */
const NAV_VERB_RE = new RegExp(
  String.raw`\b(?:open|go to|goto|visit|navigate|browse|access|load|log ?in|sign ?in|upload|fill(?: in| out)?|click|submit|` +
    String.raw`abr[aei]r?|abre|acess[ae]r?|acesse|entr[ae]r?|entre|naveg(?:ue|ar|a)|visit[ae]r?|carreg(?:ue|ar|a)|preench(?:a|er|e)|clique|clicar|clica|fa[çc]a login|v[áa] (?:at[ée]|para|no|na|em)|` +
    String.raw`ve a|ir a|visita|navega|accede|acceder|entra en|sube|subir|rellena|haz clic|inicia sesi[oó]n)\b`,
  "i",
);

const DOMAIN_WORD_RE = /\b(?:dom[ií]nios?|domains?|dominios?)\b/i;
/** Comprar/registrar (pt/en/es). Sem "pag[ae]" solto: "page" em inglês não é "pagar". */
const BUY_VERB_RE = /\b(?:buy|purchase|register|grab|get me|compr(?:ar|e|a|o|em)|registr(?:ar|e|a|o)|adquir(?:ir|a|o)|c[óo]mprame|reg[ií]stra(?:me|r)?|comprarlo)\b/i;
/** Consultar se está livre (pt/en/es). */
const AVAILABLE_RE = /\b(?:available|availability|taken|still free|dispon[ií]vel|disponibilidade|livre|disponible|disponibilidad|libre|ocupado)\b/i;
const CHECK_RE = /\b(?:check|lookup|look up|verific(?:ar|a|ue)|consult(?:ar|a|e)|comprob(?:ar|ar si)|revis(?:ar|a))\b/i;

function withoutLinks(text: string): string {
  return String(text ?? "").replace(URL_RE, " ");
}

/** Pedido para abrir uma página / agir nela, com um link no texto ("Open https://… and upload…"). */
export function wantsNavigatorAction(text: string): boolean {
  const raw = String(text ?? "").split(/\n\nAttached files:/)[0];
  const hasLink = HAS_URL_RE.test(raw) || !!domainFromText(raw);
  if (!hasLink) return false;
  return NAV_VERB_RE.test(withoutLinks(raw).replace(BARE_HOST_RE, " "));
}

/**
 * O usuário está pedindo para comprar, registrar ou consultar um domínio?
 * "is vertaltest123.com available?" / "buy vertal.dev" / "quero registrar o domínio x.com.br" / "¿está disponible x.com?".
 * Um pedido de abrir/agir num link sem a palavra "domínio" nem "disponível" vai para o Navigator.
 */
export function asksAboutDomain(text: string): boolean {
  const raw = String(text ?? "").split(/\n\nAttached files:/)[0];
  if (!raw.trim() || isBuildRequest(raw)) return false;
  const t = withoutLinks(raw);
  const domainWord = DOMAIN_WORD_RE.test(t);
  const hasDomain = domainWord || !!domainFromText(raw);
  if (!hasDomain) return false;
  const available = AVAILABLE_RE.test(t);
  if (wantsNavigatorAction(raw) && !domainWord && !available) return false; // abrir/agir num link: Navigator
  return BUY_VERB_RE.test(t) || available || (domainWord && CHECK_RE.test(t));
}

/** Detector de compra de domínio: estrito (flags do Laércio) ou o de sempre. */
export function domainAsk(text: string, strict: boolean, legacy: (t: string) => boolean): boolean {
  return strict ? asksAboutDomain(text) : legacy(text);
}
