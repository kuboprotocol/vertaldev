// LOUCA → navegador na nuvem (aditivo, DESLIGADO por padrão). Lógica pura (sem Deno, sem rede): flag, detecção do
// pedido de navegar e as falas dela. A navegação em si é o Vertal Navigator de sempre (Worker /api/navigator/*, sandbox
// E2B vertal-browser, tela ao vivo, Cofre, cookies, 2FA, trava de pagamento, "Assumir controle", minutos de sempre).
//
//   VERTAL_LOUCA_NAVIGATOR_ENABLED   "true" liga a passagem (exige também a LOUCA liberada para o usuário)
//   VERTAL_LOUCA_NAVIGATOR_USER_IDS  ids separados por vírgula. Vazio/ausente = SÓ a conta do Laércio. "*" = todos (decisão dele)
//
// Só acontece quando a tela diz que mostra o cartão (body.navigator === true: vertal.dev/louca). Os apps próprios
// (louca.vertal.dev, Picucho) detectam e abrem o navegador do lado deles; aqui nada muda para eles.
import { isLoucaEnabled, LOUCA_DEFAULT_USER_IDS, type LoucaEnv, truthy } from "./config.ts";

const idList = (v: string | undefined) => (v ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

/** Navegador na LOUCA liberado? LOUCA liberada + VERTAL_LOUCA_NAVIGATOR_ENABLED + id na lista. Falha fechada. */
export function isLoucaNavigatorEnabled(env: LoucaEnv, userId: string | null | undefined): boolean {
  if (!isLoucaEnabled(env, userId) || !truthy(env.VERTAL_LOUCA_NAVIGATOR_ENABLED) || !userId) return false;
  const listed = idList(env.VERTAL_LOUCA_NAVIGATOR_USER_IDS);
  const ids = listed.length ? listed : [...LOUCA_DEFAULT_USER_IDS];
  return ids.includes("*") || ids.includes(userId.trim().toLowerCase());
}

// ─── Detecção (a mesma dos apps próprios Picucho e LOUCA: src/lib/browseAsk.ts lá) ─────────────────────────────
const L = String.raw`[\p{L}\p{N}_]`;
const CMD = /^\s*\/(navegar|navegue|navegador|browse|browser|navigate)(?![\p{L}])\s*/iu;
const TLD = "(?:com|net|org|dev|app|io|ai|br|gov|edu|info|co|me|tv|xyz|site|online|store|shop|blog|news|wiki|uk|de|fr|es|pt|it|us|ca|au|jp|mx|ar|cl|in|nl|eu|ch|se|no|pl|ru|cn|kr)";
const DOMAIN = new RegExp(String.raw`(?<![\p{L}\p{N}@._-])((?:https?:\/\/)?(?:[a-z0-9-]+\.)+${TLD}(?:\.[a-z]{2})?(?::\d+)?(?:\/[^\s"'<>]*)?)`, "iu");
const VERB = new RegExp(String.raw`(?<!${L})(?:abr[aei]r?|abre|abrir|acess[ae]r?|acessa|entr[ae]r? (?:no|na|em)|entra (?:no|na|em|en)|naveg(?:ue|ar|a)|visit[ae]r?|visita|v[aá] (?:at[eé]|no|na|pro|pra|para)|ir (?:at[eé]|no|na|para)|pesquis[ae]r? n[oa]|procur[ae]r? n[oa]|busc[ae]r? n[oa]|leia|l[eê] (?:o|a)|ler (?:o|a)|veja n[oa]|ver n[oa]|clique|clica|open|go to|visit|browse|navigate|read the|check the|look up on|search on|ábreme|ve a|lee)(?!${L})`, "iu");
const HINTS = /(?<![\p{L}])(naveg(ue|ar|ador)|entr(e|ar) no site|acess(e|ar) (o )?(site|portal)|abr(a|ir) o site|no site d[oa]|pesquis(e|ar) no site|navegador na nuvem|cloud browser|use the browser|usa o navegador|use o navegador)(?![\p{L}])/iu;
const BUILD = /(?<![\p{L}])(cri[ae]r?|crie|fa[çc]a|fazer|monte|montar|construa|construir|desenvolva|build|create|make|crea|haz)(?![\p{L}])[^.?!\n]{0,40}(?<![\p{L}])(app|aplicativo|site|website|p[áa]gina|landing|loja|jogo|game|sistema)(?![\p{L}])/iu;

export interface LoucaBrowse { task: string; url?: string }

export function loucaBrowseUrl(text: string): string | undefined {
  const m = text.match(DOMAIN);
  if (!m) return undefined;
  const u = m[1].replace(/[),.;:!?]+$/, "");
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
}

/** "/navegar …" sempre; senão verbo de abrir/acessar/ler + site, ou as pistas do Vertal Chat. Construir nunca. */
export function loucaBrowseAsk(text: string | null | undefined): LoucaBrowse | null {
  const t = String(text ?? "").trim();
  if (t.length < 4) return null;
  const cmd = t.match(CMD);
  if (cmd) {
    const rest = t.slice(cmd[0].length).trim();
    if (!rest) return null;
    const url = loucaBrowseUrl(rest);
    return { task: rest, ...(url ? { url } : {}) };
  }
  if (BUILD.test(t) && !HINTS.test(t)) return null;
  const url = loucaBrowseUrl(t);
  if ((url && VERB.test(t)) || HINTS.test(t)) return { task: t, ...(url ? { url } : {}) };
  return null;
}

/** Idioma do pedido (pt/en/es) pelas palavras comuns; null quando não dá para saber. */
export function loucaAskLang(text: string): "pt" | "en" | "es" | null {
  const t = ` ${text.toLowerCase()} `;
  const n = (re: RegExp) => (t.match(re) ?? []).length;
  const pt = n(/(?<![\p{L}])(o|a|os|as|e|de|do|da|no|na|um|uma|me|diga|abra|abre|qual|que|para|pra|página|título|clique|você|não|com|em)(?![\p{L}])/gu);
  const en = n(/(?<![\p{L}])(the|and|of|to|me|tell|open|what|which|page|title|click|on|in|with|is|for|read)(?![\p{L}])/gu);
  const es = n(/(?<![\p{L}])(el|la|los|las|y|de|del|en|un|una|dime|abre|qué|cuál|página|título|haz|clic|con|para)(?![\p{L}])/gu);
  const best = Math.max(pt, en, es);
  if (best < 2) return null;
  return pt === best ? "pt" : en === best ? "en" : "es";
}

type Mode = "angel" | "crazy" | "devil" | "dramatic" | "professional";
const LINES: Record<"pt" | "en" | "es", Record<Mode, string>> = {
  pt: {
    crazy: "Tá bom, tá bom… vou abrir o navegador e fuçar isso pra você. Olha aí ao vivo e não me apressa.",
    angel: "Claro, meu bem! Já estou abrindo o navegador pra você. Acompanha aqui ao vivo.",
    devil: "Senta e assiste. Vou entrar nesse site agora. Se der ruim, a culpa é do site.",
    dramatic: "Lá vou eu, sozinha, atravessar a internet inteira por você… Acompanha ao vivo!",
    professional: "Entendido. Abrindo o navegador na nuvem; acompanhe ao vivo abaixo.",
  },
  en: {
    crazy: "Fine, fine… I'm opening the browser to dig into this for you. Watch it live and don't rush me.",
    angel: "Of course, sweetheart! I'm opening the browser for you. Watch it live here.",
    devil: "Sit down and watch. I'm going into that site now. If it breaks, blame the site.",
    dramatic: "There I go, alone, crossing the whole internet for you… Watch it live!",
    professional: "Understood. Opening the cloud browser; watch it live below.",
  },
  es: {
    crazy: "Ya, ya… abro el navegador y lo reviso por ti. Míralo en vivo y no me apures.",
    angel: "¡Claro, cariño! Ya abro el navegador para ti. Míralo aquí en vivo.",
    devil: "Siéntate y mira. Entro en ese sitio ahora. Si falla, la culpa es del sitio.",
    dramatic: "Ahí voy yo, sola, cruzando todo internet por ti… ¡Míralo en vivo!",
    professional: "Entendido. Abriendo el navegador en la nube; síguelo en vivo abajo.",
  },
};
export function loucaBrowseLine(mode: string | null | undefined, lang: "pt" | "en" | "es"): string {
  const m: Mode = (["angel", "crazy", "devil", "dramatic", "professional"] as const).includes(mode as Mode) ? (mode as Mode) : "crazy";
  return LINES[lang][m];
}

/** Idioma da passagem: o do pedido; sem pistas, o do navegador (en/es); senão pt. */
export function loucaBrowseLang(text: string, browserLang?: string | null): "pt" | "en" | "es" {
  const fromText = loucaAskLang(text);
  if (fromText) return fromText;
  const b = String(browserLang ?? "").toLowerCase();
  return b.startsWith("en") ? "en" : b.startsWith("es") ? "es" : "pt";
}
