// Vibe Code no idioma do usuário (2026-12-07, bug da rodada 1: pedido em inglês vindo do Vertal Chat virava
// especificação em português e o Vibe Code respondia e rotulava tudo em português; o Vibe Code direto sempre em pt).
//
// Com a flag ligada para a conta:
//   - idioma = body.lang mandado pelo Vertal Chat/Vibe Code (o idioma da conversa) → senão o do texto do pedido → pt;
//   - uma mensagem separada diz ao modelo para responder (summary/message/perguntas) e escrever a interface do
//     app nesse idioma, a menos que o usuário peça outro (a especificação em pt escrita pelo chat não conta);
//   - os rótulos dos passos e as frases fixas da resposta saem em inglês/espanhol.
// pt ou flag desligada → nada muda (mesmos textos de sempre).
//
// Flags (secret avulso ou chave dentro de VERTAL_GPU_CONFIG; o secret avulso vence):
//   VERTAL_VIBE_USER_LANG_ENABLED   sem valor = só a conta do Laércio; "false" = desligada para todos; "true" = lista abaixo
//   VERTAL_VIBE_USER_LANG_USER_IDS  lista de uuids; vazia = só a conta do Laércio; "*" = todos (decisão dele)
// Módulo PURO (sem Deno, sem rede).
import { detectLang, type V21Lang } from "./vertalPersonaV21.ts";

type Env = Record<string, string | undefined>;
export type VibeLang = V21Lang;

export const VIBE_USER_LANG_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());

function flagEnv(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  try {
    const cfg = JSON.parse(raw) as Record<string, unknown>;
    for (const [k, v] of Object.entries(cfg ?? {})) {
      if (!/^VERTAL_VIBE_USER_LANG_[A-Z_]+$/.test(k) || (out[k] ?? "").trim()) continue;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
      else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
    }
  } catch {
    /* config inválida: só os secrets avulsos */
  }
  return out;
}

export function vibeUserLangAllowed(envIn: Env | null | undefined, userId: string | null | undefined): boolean {
  try {
    const env = flagEnv(envIn ?? {});
    if (!userId) return false;
    const flag = (env.VERTAL_VIBE_USER_LANG_ENABLED ?? "").trim();
    // Sem valor = ligado SÓ para a conta do Laércio (o VERTAL_GPU_CONFIG é compartilhado e o projeto está no limite
    // de 100 secrets); "false" desliga para todos; "true" + _USER_IDS escolhe quem.
    if (!flag) return VIBE_USER_LANG_OWNER_IDS.includes(String(userId).toLowerCase());
    if (!truthy(flag)) return false;
    const raw = (env.VERTAL_VIBE_USER_LANG_USER_IDS ?? "").trim();
    const ids = (raw || VIBE_USER_LANG_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (ids.includes("*")) return true;
    return ids.filter((s) => UUID_RE.test(s)).includes(String(userId).toLowerCase());
  } catch {
    return false;
  }
}

export function normVibeLang(v: unknown): VibeLang | null {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return null;
  if (s.startsWith("pt")) return "pt";
  if (s.startsWith("en")) return "en";
  if (s.startsWith("es")) return "es";
  return null;
}

export interface VibeUserLangState {
  enabled: boolean;
  lang: VibeLang;
}

/** Idioma do pedido: o que o chat/cliente mandou (idioma da conversa) → o do texto → pt. */
export function vibeUserLangFor(env: Env, userId: string | null | undefined, input: { lang?: unknown; prompt?: string | null }): VibeUserLangState {
  if (!vibeUserLangAllowed(env, userId)) return { enabled: false, lang: "pt" };
  const lang = normVibeLang(input.lang) ?? (input.prompt ? detectLang(input.prompt) : "pt");
  return { enabled: true, lang };
}

/** Mensagem separada para o modelo (o prompt de sistema não muda). pt → nada. */
export function vibeUserLangMessages(state: VibeUserLangState): Array<{ role: "system"; content: string }> {
  if (!state.enabled || state.lang === "pt") return [];
  const name = state.lang === "en" ? "ENGLISH" : "SPANISH";
  return [{
    role: "system",
    content:
      `USER LANGUAGE: ${name}. The user writes in ${state.lang === "en" ? "English" : "Spanish"}. Write "thought", "summary", "message" and every question to the user in ${state.lang === "en" ? "English" : "Spanish"}. ` +
      `The app's interface text (labels, buttons, placeholders, sample data, <html lang>) must also be in ${state.lang === "en" ? "English" : "Spanish"}, ` +
      `unless the user explicitly asked for another language. A specification written in Portuguese by Vertal Chat is NOT a request for Portuguese. ` +
      `The JSON protocol and its keys do not change.`,
  }];
}

type Dict = Array<[RegExp, (m: RegExpMatchArray) => string, (m: RegExpMatchArray) => string]>;

/** Rótulos dos passos (pt → en/es). Só os que aparecem para o usuário; o resto fica como está. */
const STEP_TITLES: Dict = [
  [/^Resposta do agente$/, () => "Agent reply", () => "Respuesta del agente"],
  [/^Pedido vindo do Vertal Chat$/, () => "Request from Vertal Chat", () => "Pedido desde Vertal Chat"],
  [/^Projeto desta conversa$/, () => "This conversation's project", () => "Proyecto de esta conversación"],
  [/^Planejando o app$/, () => "Planning the app", () => "Planificando la app"],
  [/^Gerando (.+)$/, (m) => `Generating ${m[1]}`, (m) => `Generando ${m[1]}`],
  [/^Lendo (.+)$/, (m) => `Reading ${m[1]}`, (m) => `Leyendo ${m[1]}`],
  [/^Lido (.+)$/, (m) => `Read ${m[1]}`, (m) => `Leído ${m[1]}`],
  [/^Editando (.+)$/, (m) => `Editing ${m[1]}`, (m) => `Editando ${m[1]}`],
  [/^Preview (.+)$/, (m) => `Preview ${m[1]}`, (m) => `Vista previa ${m[1]}`],
  [/^Commitando (.+)$/, (m) => `Committing ${m[1]}`, (m) => `Haciendo commit de ${m[1]}`],
  [/^Commitado (.+)$/, (m) => `Committed ${m[1]}`, (m) => `Commit hecho: ${m[1]}`],
  [/^Checkpoint salvo$/, () => "Checkpoint saved", () => "Checkpoint guardado"],
  [/^Memória salva$/, () => "Memory saved", () => "Memoria guardada"],
  [/^Usando (\d+) memória\(s\) do Prime$/, (m) => `Using ${m[1]} Prime memory(ies)`, (m) => `Usando ${m[1]} memoria(s) de Prime`],
  [/^Lembrando (\d+) mensagem\(ns\) desta conversa$/, (m) => `Remembering ${m[1]} message(s) from this conversation`, (m) => `Recordando ${m[1]} mensaje(s) de esta conversación`],
  [/^Estimativa: (\d+) crédito\(s\)(.*)$/, (m) => `Estimate: ${m[1]} credit(s)${m[2]}`, (m) => `Estimación: ${m[1]} crédito(s)${m[2]}`],
  [/^-(\d+) créditos$/, (m) => `-${m[1]} credits`, (m) => `-${m[1]} créditos`],
  [/^O modelo respondeu fora do formato; pedindo de novo$/, () => "Reply came back in the wrong format; asking again", () => "La respuesta llegó en otro formato; pidiendo de nuevo"],
  [/^O modelo respondeu fora do formato; entregando o que já estava pronto$/, () => "Reply came back in the wrong format; delivering what was ready", () => "La respuesta llegó en otro formato; entregando lo que ya estaba listo"],
  [/^Seguindo pelo caminho completo$/, () => "Continuing with the full build", () => "Siguiendo con la construcción completa"],
  [/^Completando (\d+) arquivo\(s\) importado\(s\)$/, (m) => `Completing ${m[1]} imported file(s)`, (m) => `Completando ${m[1]} archivo(s) importado(s)`],
  [/^Completado (\S+) arquivo\(s\) importado\(s\)$/, (m) => `Completed ${m[1]} imported file(s)`, (m) => `Completado ${m[1]} archivo(s) importado(s)`],
  [/^Criada versão mínima de (\d+) arquivo\(s\) para o app compilar$/, (m) => `Created a minimal version of ${m[1]} file(s) so the app builds`, (m) => `Creada una versión mínima de ${m[1]} archivo(s) para que la app compile`],
  [/^Auto-revisão encontrou problemas em (\d+) arquivo\(s\); corrigindo$/, (m) => `Self-review found issues in ${m[1]} file(s); fixing`, (m) => `La autorrevisión encontró problemas en ${m[1]} archivo(s); corrigiendo`],
  [/^Auditoria de design: (.+)$/, (m) => `Design audit: ${m[1]}`, (m) => `Auditoría de diseño: ${m[1]}`],
  [/^Design Intelligence: perfil (.+)$/, (m) => `Design Intelligence: ${m[1]} profile`, (m) => `Design Intelligence: perfil ${m[1]}`],
  [/^Alterações aplicadas$/, () => "Changes applied", () => "Cambios aplicados"],
  [/^Parado$/, () => "Stopped", () => "Detenido"],
  [/^Caminho não permitido: (.+)$/, (m) => `Path not allowed: ${m[1]}`, (m) => `Ruta no permitida: ${m[1]}`],
  [/^Este app usa IA\. Ativar a Vertal AI\?$/, () => "This app uses AI. Turn on Vertal AI?", () => "Esta app usa IA. ¿Activar Vertal AI?"],
  [/^Vertal AI ativada neste projeto$/, () => "Vertal AI turned on for this project", () => "Vertal AI activada en este proyecto"],
  [/^IA do app conectada à Vertal AI$/, () => "App AI connected to Vertal AI", () => "IA de la app conectada a Vertal AI"],
  [/^Quer o Login com Google gerenciado pelo Vertal\?$/, () => "Want Google sign-in managed by Vertal?", () => "¿Quieres el inicio de sesión con Google gestionado por Vertal?"],
  [/^O agente vai usar o navegador na nuvem$/, () => "The agent will use the cloud browser", () => "El agente usará el navegador en la nube"],
  [/^Perguntando ao Vertal Chat$/, () => "Asking Vertal Chat", () => "Preguntando a Vertal Chat"],
  [/^Aprendi com um erro$/, () => "Learned from a mistake", () => "Aprendí de un error"],
  [/^Aprendi algo novo$/, () => "Learned something new", () => "Aprendí algo nuevo"],
  [/^Pesquisando documentação \(Vertal\)$/, () => "Searching documentation (Vertal)", () => "Buscando documentación (Vertal)"],
  [/^Projeto novo$/, () => "New project", () => "Proyecto nuevo"],
];

const STEP_DETAILS: Dict = [
  [/^Um clique: o projeto ganha a própria chave \(guardada no Cofre, fora do código\) e o uso sai dos seus créditos Vertal\. Nada para configurar\.$/,
    () => "One click: the project gets its own key (kept in the Vault, outside the code) and usage comes from your Vertal credits. Nothing to set up.",
    () => "Un clic: el proyecto recibe su propia clave (guardada en la Bóveda, fuera del código) y el uso sale de tus créditos Vertal. Nada que configurar."],
];

/** Frases fixas da resposta (composeAgentReply etc.). */
const REPLY_PARTS: Dict = [
  // Antes das frases: a lista de arquivos ("`a`, `b` e mais 9") também traduz (bug 07/12: "e mais 9" ficava em pt).
  [/(`[^`\n]+`) e mais (\d+)/, (m) => `${m[1]} and ${m[2]} more`, (m) => `${m[1]} y ${m[2]} más`],
  [/Preparei (\d+) arquivo\(s\) para você revisar: ([^\n]*?)\. Toque numa caixinha de código para abrir o arquivo; quando estiver bom, aplique as alterações\./,
    (m) => `I prepared ${m[1]} file(s) for you to review: ${m[2]}. Tap a code box to open the file; when it looks good, apply the changes.`,
    (m) => `Preparé ${m[1]} archivo(s) para que los revises: ${m[2]}. Toca una caja de código para abrir el archivo; cuando esté bien, aplica los cambios.`],
  [/Commitei (\d+) arquivo\(s\): ([^\n]*?)\. Toque numa caixinha de código para ver onde ficou\./,
    (m) => `I committed ${m[1]} file(s): ${m[2]}. Tap a code box to see where it went.`,
    (m) => `Hice commit de ${m[1]} archivo(s): ${m[2]}. Toca una caja de código para ver dónde quedó.`],
  [/(\d+) arquivo\(s\) ficaram de fora porque não passaram na auto-revisão\. Peça de novo com mais detalhes se precisar deles\./,
    (m) => `${m[1]} file(s) were left out because they failed the self-review. Ask again with more detail if you need them.`,
    (m) => `${m[1]} archivo(s) quedaron fuera porque no pasaron la autorrevisión. Pide de nuevo con más detalle si los necesitas.`],
  [/Para a aplicação funcionar, falta só uma coisa:/, () => "For the app to work, one thing is missing:", () => "Para que la app funcione, falta una cosa:"],
  [/Para a aplicação funcionar, faltam (\d+) coisas:/, (m) => `For the app to work, ${m[1]} things are missing:`, (m) => `Para que la app funcione, faltan ${m[1]} cosas:`],
  [/Antes de seguir, preciso saber:/, () => "Before I continue, I need to know:", () => "Antes de seguir, necesito saber:"],
  [/^Pronto\. Me diga o próximo passo\.$/, () => "Done. Tell me the next step.", () => "Listo. Dime el siguiente paso."],
  [/^Parei a pedido seu\. Nada foi cobrado nem commitado\.$/, () => "Stopped as you asked. Nothing was charged or committed.", () => "Me detuve como pediste. No se cobró ni se hizo commit de nada."],
];

function apply(dict: Dict, text: string, lang: VibeLang, global = false): string {
  if (!text || lang === "pt") return text;
  let out = text;
  for (const [re, en, es] of dict) {
    if (global) {
      const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
      out = out.replace(g, (...args) => {
        const m = args.slice(0, -2) as unknown as RegExpMatchArray;
        return lang === "en" ? en(m) : es(m);
      });
    } else {
      const m = out.match(re);
      if (m) return lang === "en" ? en(m) : es(m);
    }
  }
  return out;
}

export function translateVibeStepTitle(title: string, lang: VibeLang): string {
  return apply(STEP_TITLES, title, lang);
}

/** Passo do stream no idioma do usuário (muda só title/detail conhecidos). */
export function vibeUserLangScrubStep(step: Record<string, unknown>, state: VibeUserLangState): void {
  if (!state?.enabled || state.lang === "pt" || !step) return;
  try {
    if (typeof step.title === "string") step.title = apply(STEP_TITLES, step.title, state.lang);
    if (typeof step.detail === "string" && step.kind !== "reply") step.detail = apply(STEP_DETAILS, step.detail, state.lang);
  } catch {
    /* rótulo é cosmético */
  }
}

/** Frases fixas da resposta final no idioma do usuário (o texto do modelo já vem no idioma certo). */
export function vibeUserLangReply(reply: string, state: VibeUserLangState): string {
  if (!state?.enabled || state.lang === "pt") return reply;
  try {
    return apply(REPLY_PARTS, reply, state.lang, true);
  } catch {
    return reply;
  }
}
