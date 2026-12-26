// LOUCA → Vibe Code (aditivo, DESLIGADO por padrão). Lógica pura (sem Deno, sem rede): flag, detecção do pedido de
// construir algo e as falas da LOUCA em volta do build. O build em si é o Vibe Code de sempre (vibe-code-agent, mesma
// ponte do Vertal Chat, origin "vertal_chat", preview, créditos de sempre, projeto novo a cada passagem, GitMoon como hoje).
//
//   VERTAL_LOUCA_VIBECODE_ENABLED   "true" liga a passagem (exige também a LOUCA liberada para o usuário)
//   VERTAL_LOUCA_VIBECODE_USER_IDS  ids separados por vírgula. Vazio/ausente = SÓ a conta do Laércio. "*" = todos (decisão dele)
//
// As chaves ficam dentro do VERTAL_GPU_CONFIG (expandLoucaEnv expande VERTAL_LOUCA_*); um segredo avulso vence.
import { isLoucaEnabled, LOUCA_DEFAULT_USER_IDS, type LoucaEnv, truthy } from "./config.ts";
import { detectLang, type V21Lang } from "../vertalPersonaV21.ts";

export type LoucaVibeLang = V21Lang;
export type LoucaVibeMode = "angel" | "crazy" | "devil" | "dramatic" | "professional";

const idList = (v: string | undefined) => (v ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

/** Passagem LOUCA → Vibe Code liberada? LOUCA liberada + VERTAL_LOUCA_VIBECODE_ENABLED + id na lista. Falha fechada. */
export function isLoucaVibeEnabled(env: LoucaEnv, userId: string | null | undefined): boolean {
  if (!isLoucaEnabled(env, userId) || !truthy(env.VERTAL_LOUCA_VIBECODE_ENABLED) || !userId) return false;
  const listed = idList(env.VERTAL_LOUCA_VIBECODE_USER_IDS);
  const ids = listed.length ? listed : [...LOUCA_DEFAULT_USER_IDS];
  return ids.includes("*") || ids.includes(userId.trim().toLowerCase());
}

// ─── Detecção: "cria um app", "faz um site", "build me a game", "hazme una página" ─────────────────────────
const VERB = String.raw`(?:cri[ae]r?|cria|crie|fa[çc]a|fazer|faz|me faz|mont[ae]r?|monta|ger[ae]r?|gera|constr[óo]i|constru[ai]r?|construa|desenvolv[ae]r?|desenvolve|program[ae]r?|programa|codific[ae]r?|quero|preciso(?: de)?|build|create|make|code|develop|program|i want|i need|crea[r]?|crea|haz|hazme|hacer|construye|genera|desarrolla|quiero|necesito)`;
const NOUN = String.raw`(?:apps?|aplicativos?|aplica[çc][ãa]o|aplicaci[óo]n|aplicaciones|web ?apps?|webapp|sites?|websites?|p[áa]ginas?|landing(?: ?pages?)?|sistemas?|plataformas?|platforms?|jogos?|games?|juegos?|joguinhos?|dashboards?|pain[ée]is|painel|chat ?bots?|bots?|lojas?|e-?commerce|stores?|shops?|tiendas?|ferramentas?|tools?|herramientas?|saas|mvp|portf[óo]lios?|blogs?|calculadoras?|calculators?|apis?|scripts?|programas?|programs?|extens[ãa]o|extensions?|extensi[óo]n|crud|backend|front-?end|projetos? de c[óo]digo|code projects?|software)`;
// \b do JS não entende acento ("constrói", "página"): limites por letra (Unicode) em vez de \b.
const L = String.raw`[\p{L}\p{N}_]`;
const BUILD_RE = new RegExp(String.raw`(?<!${L})${VERB}(?!${L})[^.?!\n]{0,60}?(?<!${L})${NOUN}(?!${L})`, "iu");
/** Perguntas sobre COMO fazer ("como crio um app?", "how do I build a site?") não são pedido de construir. */
const HOW_RE = /^\s*(?:como|how|c[óo]mo|o que [ée]|what(?:'s| is)?|why|por ?qu[eé]|qual|quais|cu[aá]l|explica|explique|explain)(?![\p{L}])/iu;

/** A pessoa pediu para CONSTRUIR um app, site, jogo ou projeto de código? */
export function looksBuildRequest(text: string | null | undefined): boolean {
  const t = String(text ?? "").trim();
  if (t.length < 6) return false;
  if (HOW_RE.test(t) && /\?\s*$/.test(t)) return false;
  return BUILD_RE.test(t);
}

/** Idioma da passagem: o do texto do pedido (mesma detecção do Vibe Code); sem pistas, o do navegador; senão pt. */
export function loucaVibeLang(text: string, browserLang?: string | null): LoucaVibeLang {
  const fromText = detectLang(text);
  if (fromText !== "pt") return fromText;
  const b = String(browserLang ?? "").toLowerCase();
  const t = ` ${text.toLowerCase()} `;
  const ptHits = (t.match(/(?<![\p{L}])(o|os|um|uma|pra|do|da|meu|minha|com|não|nao|faz|cria|crie|jogo|aplicativo|loja|você|voce)(?![\p{L}])/gu) ?? []).length;
  // detectLang só vê espanhol com acento/pergunta; pedidos curtos ("hazme una página para mi tienda") caem aqui.
  const esHits = (t.match(/(?<![\p{L}])(hazme|haz|créame|creame|crea|construye|constrúyeme|construyeme|mi|tienda|juego|aplicación|aplicacion|sitio|necesito|quiero|el|los|las|y|con)(?![\p{L}])/gu) ?? []).length;
  if (esHits > ptHits) return "es";
  if (!ptHits && !esHits && (b.startsWith("en") || b.startsWith("es"))) return b.startsWith("en") ? "en" : "es";
  return "pt";
}

// ─── Falas da LOUCA (a passagem, o fim, o erro, o build que segue em segundo plano) ───────────────────────
type Lines = Record<LoucaVibeMode, string[]>;
const HANDOFF: Record<LoucaVibeLang, Lines> = {
  pt: {
    crazy: [
      "Deixa comigo, vou construir isso agora, e não reclama do resultado.",
      "Ai, lá vou eu construir mais uma coisa pra você. Tô abrindo o Vibe Code agora, e não reclama do resultado.",
    ],
    angel: ["Claro, meu bem! Já estou construindo isso pra você no Vibe Code, com todo o carinho do mundo."],
    devil: ["Senta e assiste. Vou construir isso agora no Vibe Code. Se ficar feio, a culpa é do seu pedido."],
    dramatic: ["Mais um pedido… e lá vou eu, sozinha, carregar o mundo nas costas. Construindo agora no Vibe Code!"],
    professional: ["Entendido. Vou construir isso agora no Vibe Code e te mostro o resultado aqui."],
  },
  en: {
    crazy: ["Leave it to me, I'm building this right now, and don't complain about the result."],
    angel: ["Of course, sweetheart! I'm building this for you in Vibe Code right now, with all my love."],
    devil: ["Sit down and watch. I'm building this in Vibe Code now. If it looks ugly, blame your request."],
    dramatic: ["Another request… and there I go, alone, carrying the world on my shoulders. Building it in Vibe Code now!"],
    professional: ["Understood. I'm building this in Vibe Code now and will show you the result here."],
  },
  es: {
    crazy: ["Déjamelo a mí, lo construyo ahora mismo, y no te quejes del resultado."],
    angel: ["¡Claro, cariño! Ya lo estoy construyendo para ti en Vibe Code, con todo mi amor."],
    devil: ["Siéntate y mira. Lo construyo ahora en Vibe Code. Si queda feo, la culpa es de tu pedido."],
    dramatic: ["Otro pedido… y ahí voy yo, sola, cargando el mundo. ¡Construyéndolo ahora en Vibe Code!"],
    professional: ["Entendido. Lo construyo ahora en Vibe Code y te muestro el resultado aquí."],
  },
};

type Tone = "fun" | "professional";
const DONE: Record<LoucaVibeLang, Record<Tone, string>> = {
  pt: { fun: "Pronto. Tá aí, do jeito que você pediu (ou quase). Abre no Vibe Code e não reclama.", professional: "Pronto. O projeto está no Vibe Code." },
  en: { fun: "Done. There it is, just how you asked (more or less). Open it in Vibe Code and don't complain.", professional: "Done. The project is in Vibe Code." },
  es: { fun: "Listo. Ahí está, como lo pediste (más o menos). Ábrelo en Vibe Code y no te quejes.", professional: "Listo. El proyecto está en Vibe Code." },
};
const RUNNING: Record<LoucaVibeLang, Record<Tone, string>> = {
  pt: { fun: "O build ainda tá rodando no Vibe Code. Vai lá acompanhar, que eu não vou ficar aqui segurando vela.", professional: "O build continua no Vibe Code. Abra a conversa para acompanhar." },
  en: { fun: "The build is still running in Vibe Code. Go follow it there, I'm not babysitting it.", professional: "The build is still running in Vibe Code. Open the conversation to follow it." },
  es: { fun: "El build sigue corriendo en Vibe Code. Ve a seguirlo allí, que yo no lo voy a vigilar.", professional: "El build sigue en Vibe Code. Abre la conversación para seguirlo." },
};
const FAIL: Record<LoucaVibeLang, Record<Tone, string>> = {
  pt: { fun: "Deu ruim no Vibe Code: {e} Não foi culpa minha. Manda de novo que eu tento.", professional: "O Vibe Code não concluiu: {e}" },
  en: { fun: "Vibe Code tripped: {e} Not my fault. Send it again and I'll try.", professional: "Vibe Code did not finish: {e}" },
  es: { fun: "Vibe Code falló: {e} No fue culpa mía. Mándalo otra vez y lo intento.", professional: "Vibe Code no terminó: {e}" },
};
const BUSY: Record<LoucaVibeLang, string> = {
  pt: "Um build de cada vez, criatura. Espera esse terminar.",
  en: "One build at a time, boss. Wait for this one to finish.",
  es: "Un build a la vez, jefe. Espera a que termine este.",
};

const okMode = (m: unknown): LoucaVibeMode => (["angel", "crazy", "devil", "dramatic", "professional"].includes(String(m)) ? m as LoucaVibeMode : "crazy");
const okLang = (l: unknown): LoucaVibeLang => {
  const s = String(l ?? "").toLowerCase();
  return s.startsWith("en") ? "en" : s.startsWith("es") ? "es" : "pt";
};
const tone = (m: unknown): Tone => (okMode(m) === "professional" ? "professional" : "fun");

export function loucaHandoffLine(mode: unknown, lang: unknown, rnd: () => number = Math.random): string {
  const list = HANDOFF[okLang(lang)][okMode(mode)];
  return list[Math.floor(rnd() * list.length) % list.length];
}
export function loucaVibeDoneLine(mode: unknown, lang: unknown): string { return DONE[okLang(lang)][tone(mode)]; }
export function loucaVibeRunningLine(mode: unknown, lang: unknown): string { return RUNNING[okLang(lang)][tone(mode)]; }
export function loucaVibeFailLine(mode: unknown, lang: unknown, err: string): string {
  const e = String(err ?? "").trim();
  return FAIL[okLang(lang)][tone(mode)].replace("{e}", e ? (/[.!?]$/.test(e) ? e : `${e}.`) : "?").replace(/\s+$/, "");
}
export function loucaVibeBusyLine(lang: unknown): string { return BUSY[okLang(lang)]; }

/** Rótulos do cartão do build e do botão. */
export interface LoucaVibeUi { building: string; open: string; files: (n: number) => string; button: string; prefix: string; back: string }
const UI: Record<LoucaVibeLang, LoucaVibeUi> = {
  pt: { building: "Construindo no Vibe Code…", open: "Abrir no Vibe Code", files: (n) => `${n} arquivo(s)`, button: "Construir no Vibe Code", prefix: "Constrói pra mim: ", back: "Voltar pra LOUCA" },
  en: { building: "Building in Vibe Code…", open: "Open in Vibe Code", files: (n) => `${n} file(s)`, button: "Build in Vibe Code", prefix: "Build me: ", back: "Back to LOUCA" },
  es: { building: "Construyendo en Vibe Code…", open: "Abrir en Vibe Code", files: (n) => `${n} archivo(s)`, button: "Construir en Vibe Code", prefix: "Constrúyeme: ", back: "Volver a LOUCA" },
};
export const loucaVibeUi = (lang: unknown): LoucaVibeUi => UI[okLang(lang)];
