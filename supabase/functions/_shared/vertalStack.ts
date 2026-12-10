// VERTAL_STACK (10/12/2026, revisão ao vivo do Vibe Code): o mesmo pedido saía em HTML puro (3 arquivos) no Vertal
// Chat e em Vite + React (~16 arquivos) no Vibe Code. Agora os dois escolhem a stack pela NECESSIDADE, com esta regra
// única (pedido do Laércio):
//   - página estática, landing page, site institucional, portfólio, app de uma tela → HTML, CSS e JavaScript;
//   - login, banco de dados ou várias telas → Vite + React (+ TypeScript + Tailwind).
// Stack pedida pelo usuário vence sempre (React/Vite → React; HTML puro/vanilla → HTML; Next/Vue/Svelte/… → esta
// regra não se mete). Só vale para projeto NOVO: projeto com arquivos segue a stack que já tem.
// Interruptor: VERTAL_VIBE_STACK=false (secret avulso ou chave no VERTAL_GPU_CONFIG) desliga no Vibe Code.
// Módulo PURO (sem Deno, sem rede): roda igual na edge function e no Vitest.

export type VertalStack = "html" | "react";
export type StackWhy = "explicit" | "login" | "database" | "screens" | "static";
export interface StackChoice {
  stack: VertalStack;
  why: StackWhy;
}
export type StackLang = "pt" | "en" | "es";

type Env = Record<string, string | undefined>;

const norm = (s: string) => ` ${String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")} `;

/** Outra stack pedida pelo usuário: a regra não se mete. */
const OTHER_STACK = /\b(next\.?js|nextjs|next 1\d|nuxt|vue(\.?js)?|svelte(kit)?|angular|astro|remix|solid\.?js|flutter|react native|expo|django|flask|laravel|php|wordpress|ruby on rails|rails|express(\.js)?|nestjs|python|streamlit|electron|three\.?js|phaser|godot|unity)\b/;
/** Pediu React/Vite explicitamente. */
const ASK_REACT = /\b(react(\.?js)?|vite|tsx|typescript|shadcn)\b/;
/** Pediu HTML puro explicitamente. */
const ASK_HTML = /\b(html\s*(puro|simples|estatico|plano|only|so|e css|\/css|,\s*css)|html,? css,? (e |and |y )?(js|javascript)|vanilla( js| javascript)?|(javascript|js) puro|plain (html|javascript|js)|static html|sem (framework|react|build)|without (a )?(framework|react|build)|sin (framework|react))\b/;

const LOGIN = /\b(login|log in|logar|entrar com|sign ?in|sign ?up|signup|cadastr\w*|registr(o|ar|e) de usuario|autentica\w*|authentica\w*|auth\b|senha|password|contrasena|conta de usuario|contas de usuario|user accounts?|area (logada|restrita|do cliente|do aluno|de membros)|members? area|area de miembros|iniciar sesion|inicio de sesion|perfil de usuario|user profiles?)\b/;
const DATABASE = /\b(banco de dados|database|base de datos|\bdb\b|supabase|firebase|postgres\w*|mysql|mongo\w*|sqlite|backend|back-end|crud|api propria|own api|salv(a|ar|e) (no|na) (servidor|nuvem)|save to (the )?(server|cloud)|guardar en (el )?(servidor|nube)|sincroniz\w* entre (aparelhos|dispositivos)|sync across devices|multi-?usuario|multi-?user|varios usuarios|multiple users)\b/;
const SCREENS = /\b(varias (telas|paginas|pantallas)|multiplas (telas|paginas)|multiples (pantallas|paginas)|multi-?page|multi-?pagina|multiple (screens|pages)|several (screens|pages)|many (screens|pages)|\d+ (telas|paginas|pantallas|screens|pages)|dashboard|painel( de controle| admin\w*)?|panel de (control|administracion)|admin panel|area administrativa|sistema de|system for|management system|rotas|routes|routing|navegacao entre|e-?commerce|loja virtual|online store|tienda (online|virtual)|marketplace|carrinho|shopping cart|carrito|checkout|saas|crm|erp)\b/;

/**
 * Stack do projeto NOVO pelo pedido. null = não decidir (stack pedida que não é React nem HTML, ou pedido vazio).
 */
export function chooseStack(prompt: string | null | undefined): StackChoice | null {
  const t = norm(prompt ?? "");
  if (!t.trim()) return null;
  const askHtml = ASK_HTML.test(t);
  const askReact = !askHtml && ASK_REACT.test(t);
  if (!askHtml && !askReact && OTHER_STACK.test(t)) return null;
  if (askHtml) return { stack: "html", why: "explicit" };
  if (askReact) return { stack: "react", why: "explicit" };
  if (LOGIN.test(t)) return { stack: "react", why: "login" };
  if (DATABASE.test(t)) return { stack: "react", why: "database" };
  if (SCREENS.test(t)) return { stack: "react", why: "screens" };
  return { stack: "html", why: "static" };
}

/** Interruptor do Vibe Code: VERTAL_VIBE_STACK=false (avulso ou dentro de VERTAL_GPU_CONFIG) desliga. Padrão: ligado. */
export function vertalStackEnabled(env: Env | null | undefined): boolean {
  const e = env ?? {};
  let v = (e.VERTAL_VIBE_STACK ?? "").trim();
  if (!v) {
    try {
      const cfg = JSON.parse((e.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>;
      if (cfg && typeof cfg === "object" && cfg.VERTAL_VIBE_STACK !== undefined) v = String(cfg.VERTAL_VIBE_STACK).trim();
    } catch {
      /* config inválida: padrão */
    }
  }
  return !/^(0|false|off|no|nao|não)$/i.test(v);
}

/**
 * Stack para este pedido do Vibe Code: só projeto novo (sem arquivos, sem app do chat como base) e fora dos kits que
 * já trazem a própria stack (Game Kit, Chain Studio). null = nada muda.
 */
export function vibeStackFor(input: { env?: Env | null; prompt: string | null | undefined; treeLength: number; hasSeed: boolean; kit: boolean }): StackChoice | null {
  if (!vertalStackEnabled(input.env)) return null;
  if (input.treeLength > 0 || input.hasSeed || input.kit) return null;
  return chooseStack(input.prompt);
}

/** Regra para o modelo do Vibe Code (mensagem separada; o prompt de sistema não muda). */
export function vibeStackRule(choice: StackChoice): string {
  if (choice.stack === "html") {
    return [
      "STACK DESTE PROJETO (regra do Vertal: página estática → HTML/CSS/JS; vale mais que o \"Vite + React\" do protocolo):",
      "entregue HTML, CSS e JavaScript puros: index.html, styles.css e script.js (outros .html/.css/.js/.svg só se fizer falta).",
      "Sem package.json, sem Vite, sem React, sem TypeScript, sem Tailwind por build, sem npm: abre direto no navegador.",
      "index.html liga styles.css e script.js por caminho relativo (<link rel=\"stylesheet\" href=\"styles.css\">, <script src=\"script.js\" defer></script>).",
      "Dados do usuário, se houver, no localStorage.",
    ].join(" ");
  }
  return "STACK DESTE PROJETO (regra do Vertal: login, banco de dados ou várias telas → Vite + React): Vite + React + TypeScript + Tailwind, pronto para `npm install && npm run dev`.";
}

/** Caminho-marcador na lista de excluídos do plano rápido: projeto novo em HTML/CSS/JS (mesmo padrão do Game Kit). */
export const VERTAL_STACK_HTML_MARKER = "vertal:stack/html";

/** Regras do plano rápido do Vibe Code para a stack escolhida (substitui a linha de arquivos do plano React). */
export function fastPlanStackLine(stack: VertalStack, maxFiles: number): string {
  if (stack === "html") {
    return "- De 2 a 6 arquivos, HTML/CSS/JS puros que abrem direto no navegador: index.html, styles.css, script.js (outros .html/.css/.js/.svg só se fizer falta). NADA de package.json, configs, src/main.tsx, React, TypeScript ou npm.";
  }
  return `- De 5 a ${maxFiles} arquivos, todos necessários para o app abrir e funcionar com \`npm install && npm run dev\` (package.json, index.html, configs, src/main.tsx, src/App.tsx, componentes, lib, estilos).`;
}

const LINES: Record<StackLang, Record<VertalStack, string> & Record<StackWhy, string>> = {
  pt: {
    html: "Stack: HTML, CSS e JavaScript",
    react: "Stack: Vite + React + TypeScript",
    static: "página estática, leve e sem build",
    login: "porque tem login",
    database: "porque usa banco de dados",
    screens: "porque tem várias telas",
    explicit: "como você pediu",
  },
  en: {
    html: "Stack: HTML, CSS and JavaScript",
    react: "Stack: Vite + React + TypeScript",
    static: "a static page, light and with no build step",
    login: "because it has login",
    database: "because it uses a database",
    screens: "because it has several screens",
    explicit: "as you asked",
  },
  es: {
    html: "Stack: HTML, CSS y JavaScript",
    react: "Stack: Vite + React + TypeScript",
    static: "página estática, ligera y sin build",
    login: "porque tiene login",
    database: "porque usa base de datos",
    screens: "porque tiene varias pantallas",
    explicit: "como pediste",
  },
};

/** Uma linha curta, no idioma do usuário, dizendo a stack escolhida e por quê. */
export function stackLine(choice: StackChoice, lang: StackLang): string {
  const d = LINES[lang] ?? LINES.pt;
  return `${d[choice.stack]} (${d[choice.why]}).`;
}

/** Idioma da linha: o que o cliente mandou (body.lang) → o do texto → pt. */
export function stackLang(bodyLang: unknown, prompt: string | null | undefined): StackLang {
  const s = String(bodyLang ?? "").trim().toLowerCase();
  if (s.startsWith("en")) return "en";
  if (s.startsWith("es")) return "es";
  if (s.startsWith("pt")) return "pt";
  const t = ` ${String(prompt ?? "").toLowerCase()} `;
  if (/[¿¡ñ]|\b(quiero|necesito|hazme|crea una|crear una|pagina para|página para|por favor|para mi)\b/.test(t)) return "es";
  const en = (t.match(/\b(the|a|an|for|my|with|and|make|build|create|page|website|app|please|to|of|i|that)\b/g) ?? []).length;
  const pt = (t.match(/\b(o|a|os|as|um|uma|para|pra|de|do|da|que|meu|minha|com|cria|crie|faça|faz|site|página|pagina)\b/g) ?? []).length;
  return en > pt ? "en" : "pt";
}

/** Acrescenta a linha da stack ao fim da resposta (uma vez só). */
export function withStackLine(reply: string, choice: StackChoice | null, lang: StackLang): string {
  if (!choice) return reply;
  const line = stackLine(choice, lang);
  if (reply.includes(line)) return reply;
  return reply.trim() ? `${reply.trimEnd()}\n\n${line}` : line;
}

/** Regra do Vertal Chat: mesma decisão, dita como escolha de ferramenta (curta: o prompt do chat tem orçamento). */
export const VERTAL_STACK_CHAT_RULE =
  'Stack por necessidade (regra do Vibe Code): página estática, landing ou portfólio → HTML+CSS+JS ({"tool":"app"}); login, banco de dados ou várias telas → Vite+React ({"tool":"vibe_code"}). Stack pedida pelo usuário vence.';

/** O chat só recebe a regra quando a conversa pede para construir site/app (últimas mensagens do usuário). */
export function wantsStackRule(userTexts: ReadonlyArray<string>): boolean {
  const t = norm(userTexts.slice(-3).join(" \n "));
  return /\b(site|website|landing|pagina|page|portfolio|portifolio|app|apps|aplicativo|aplicacao|aplicacion|webapp|sistema|dashboard|painel|loja virtual|e-?commerce|tela de login)\b/.test(t);
}
