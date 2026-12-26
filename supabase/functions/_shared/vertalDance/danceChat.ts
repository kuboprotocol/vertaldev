// VERTAL_DANCE_CHAT — os agentes da Vertal ganham as ferramentas "dance" (foto → vídeo da pessoa dançando) e
// "cinema" (cena/curta com roteiro) da API Vertal AI. Parte pura (sem Deno), testada em src/test/vertal-dance-chat.test.ts.
//
// Fluxo no chat: o usuário pede ("faça um vídeo meu dançando com esta foto") → o agente pede a FOTO (pelo "+"),
// o CONSENTIMENTO explícito de todas as pessoas da foto, a coreografia/música e o formato → só então emite a ação.
// Segurança (dupla: aqui no texto + o motor modera a foto com Qwen2.5-VL): consentimento obrigatório; sem menores,
// sem celebridades/figuras públicas, sem conteúdo sexual; o vídeo sai com a logo Vertal Company + selo "Gerado por IA".
//
// Liga por conta: VERTAL_DANCE_CHAT_ENABLED (=false desliga tudo) e VERTAL_DANCE_CHAT_USER_IDS
// (vazio = só a conta do Laércio; "*" = todos — decisão dele). Cobrança: nenhuma por este caminho (preço não aprovado).

type Env = Record<string, string | undefined>;

export const VERTAL_DANCE_CHAT_DEFAULT_USER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"] as const;
export const VERTAL_DANCE_CHAT_LIMITS = { minSeconds: 4, maxSeconds: 15, defaultSeconds: 8, cinemaMaxSeconds: 30, cinemaDefaultSeconds: 15 } as const;
export const VERTAL_DANCE_CHOREOS = ["pop", "festa", "celebracao", "mix"] as const;

const falsy = (v: string | undefined) => /^(0|false|no|off|nao|não)$/i.test((v ?? "").trim());
const clean = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const fold = (t: string) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function vertalDanceChatEnvFrom(env: Env): Env {
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  let cfg: Record<string, unknown> = {};
  if (raw.startsWith("{")) { try { cfg = JSON.parse(raw); } catch { cfg = {}; } }
  const out: Env = { ...env };
  for (const k of ["VERTAL_DANCE_CHAT_ENABLED", "VERTAL_DANCE_CHAT_USER_IDS"]) {
    if ((out[k] ?? "") === "" && typeof cfg[k] === "string") out[k] = cfg[k] as string;
  }
  return out;
}

/** Conta liberada para as ferramentas dance/cinema do agente. */
export function vertalDanceChatAllowed(env: Env, userId: string | null | undefined): boolean {
  if (!userId || falsy(env.VERTAL_DANCE_CHAT_ENABLED)) return false;
  const raw = (env.VERTAL_DANCE_CHAT_USER_IDS ?? "").trim();
  if (raw === "*") return true;
  const ids = raw.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return (ids.length ? ids : [...VERTAL_DANCE_CHAT_DEFAULT_USER_IDS]).includes(userId.toLowerCase());
}

/** O pedido é de vídeo dançando? */
export function wantsVertalDance(text: string): boolean {
  const t = fold(text);
  return /\b(danc|dancando|danca|bailand|bailar|coreografi|dance|dancing|rebol|sambando|sambar|forro|funk dan)/.test(t)
    && /\b(video|clipe|clip|reel|tiktok|short|me |meu|minha|foto|eu |nos |a gente|pessoa)/.test(t + " ");
}

/** O pedido é de vídeo cinema (cena/curta/trailer com roteiro)? */
export function wantsVertalCinema(text: string): boolean {
  const t = fold(text);
  return /\b(cinema|cinematograf|curta[- ]metragem|curta|trailer|cena de filme|filme curto|micro ?serie|short film|movie scene|novelinha|episodio)\b/.test(t)
    && /\b(video|faz|faca|cria|crie|gera|gere|make|create|quero)\b/.test(t);
}

/** Consentimento explícito escrito pelo usuário ("autorizo", "tenho autorização de todos", "I consent"…). */
export function consentInText(text: string): boolean {
  const t = fold(text);
  if (/\b(nao|not|no|sem)\s+(autorizo|tenho autorizacao|consinto|consent|concordo)/.test(t)) return false;
  return /\b(autorizo|eu autorizo|tenho (a )?autorizacao|tenho permissao|todos autoriz|todas autoriz|consinto|dou (meu )?consentimento|dou permissao|concordo com o uso|i consent|i authorize|i have (their )?permission|tengo permiso|doy mi consentimiento|autorizado por todos)\b/.test(t);
}

export type DanceBlock = "minor" | "public_figure" | "sexual" | null;

/** Pedido que nunca vira vídeo de dança (o motor ainda modera a foto). */
export function danceBlockedReason(text: string): DanceBlock {
  const t = fold(text);
  if (/\b(crianca|criancas|bebe|bebes|nenem|meu filho|minha filha|meus filhos|minhas filhas|menor de idade|menores|adolescente|garotinh|menininh|neto|neta|sobrinh[oa] de \d|kid|kids|child|children|baby|toddler|teen|nino|nina)\b/.test(t)) return "minor";
  if (/\b(nu|nua|nus|nuas|pelad|sem roupa|sensual|sexy|strip|striptease|eroti|porn|nude|naked|topless|lingerie|calcinha|desnud|twerk sensual|pole dance)\b/.test(t)) return "sexual";
  if (/\b(celebridade|famos[oa]|presidente|politic[oa]|cantor famoso|cantora famosa|ator famoso|atriz famosa|celebrity|famous|lula|bolsonaro|trump|biden|neymar|anitta|messi|ronaldo|taylor swift|beyonce|shakira|elon musk)\b/.test(t)) return "public_figure";
  return null;
}

export const DANCE_BLOCK_MSG: Record<Exclude<DanceBlock, null>, string> = {
  minor: "Não faço vídeo de dança com crianças ou menores de idade. Posso fazer com adultos que autorizarem.",
  public_figure: "Não faço vídeo de dança com celebridades ou figuras públicas. Posso fazer com você ou com adultos que autorizarem.",
  sexual: "Não faço vídeo com conteúdo sexual ou sensual. Posso fazer uma dança divertida de festa, pop ou celebração.",
};

export interface VertalDanceAction {
  tool: "dance";
  consent: boolean;
  choreo: (typeof VERTAL_DANCE_CHOREOS)[number];
  music: string;
  aspect: "9:16" | "1:1";
  seconds: number;
}

export interface VertalCinemaAction {
  tool: "cinema";
  prompt: string;
  style: string;
  aspect: "16:9" | "9:16";
  seconds: number;
}

function secs(v: unknown, min: number, max: number, d: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(Math.max(min, Math.min(max, n))) : d;
}

export function parseVertalDanceAction(a: Record<string, unknown>): VertalDanceAction {
  const ch = fold(clean(a.choreo ?? a.choreography ?? a.coreografia, 20));
  const choreo = ((VERTAL_DANCE_CHOREOS as readonly string[]).includes(ch) ? ch : "mix") as VertalDanceAction["choreo"];
  const L = VERTAL_DANCE_CHAT_LIMITS;
  return {
    tool: "dance",
    consent: a.consent === true,
    choreo,
    music: clean(a.music ?? a.musica, 300),
    aspect: a.aspect === "1:1" ? "1:1" : "9:16",
    seconds: secs(a.seconds ?? a.duration_seconds, L.minSeconds, L.maxSeconds, L.defaultSeconds),
  };
}

export function parseVertalCinemaAction(a: Record<string, unknown>): VertalCinemaAction | null {
  const prompt = clean(a.prompt ?? a.description ?? a.roteiro, 1500);
  if (prompt.length < 8) return null;
  const L = VERTAL_DANCE_CHAT_LIMITS;
  return {
    tool: "cinema",
    prompt,
    style: clean(a.style, 40) || "cinematic",
    aspect: a.aspect === "9:16" ? "9:16" : "16:9",
    seconds: secs(a.seconds ?? a.duration_seconds, 8, L.cinemaMaxSeconds, L.cinemaDefaultSeconds),
  };
}

export const VERTAL_DANCE_PRICE_LABEL = "sem cobrança nesta fase de teste (leva cerca de 5 a 10 min)";

export function vertalDanceToolPrompt(): string {
  return [
    `- {"tool":"dance","consent":true,"choreo":"pop|festa|celebracao|mix","music":"descrição da música (ritmo, clima) ou vazio","aspect":"9:16|1:1","seconds":8}`,
    `→ VÍDEO DA PESSOA DA FOTO DANÇANDO no ritmo (motor Vertal AI Dança; ${VERTAL_DANCE_PRICE_LABEL}; logo Vertal Company + selo "Gerado por IA").`,
    `ANTES de emitir: (1) precisa da FOTO enviada pelo "+" (corpo ou rosto bem visível, 1 a 5 adultos) — sem foto, peça a foto e não emita;`,
    `(2) CONSENTIMENTO EXPLÍCITO: pergunte "Você confirma que tem autorização de todas as pessoas da foto para criar este vídeo? Responda 'autorizo'." e só use "consent":true depois que o usuário escrever que autoriza;`,
    `(3) pergunte (numa só mensagem, com sugestão padrão) coreografia (pop, festa, celebração ou mix), música e formato (9:16 vertical ou 1:1). Se o usuário disser "tanto faz", use mix, música animada, 9:16, 8 s.`,
    `PROIBIDO: crianças/menores, celebridades ou figuras públicas, conteúdo sexual ou sensual — recuse com educação e ofereça a alternativa. "seconds" de ${VERTAL_DANCE_CHAT_LIMITS.minSeconds} a ${VERTAL_DANCE_CHAT_LIMITS.maxSeconds}.`,
  ].join(" ");
}

export function vertalCinemaToolPrompt(): string {
  return [
    `- {"tool":"cinema","prompt":"a cena/história em 1 a 4 frases (personagens fictícios, lugar, ação, clima)","style":"cinematic|anime|documentario|micro_serie","aspect":"16:9|9:16","seconds":15}`,
    `→ VÍDEO CINEMA: cenas com roteiro, câmera, som e música (motor Vertal AI Cinema; sem cobrança nesta fase de teste; leva 5 a 15 min; selo "Gerado por IA").`,
    `Pergunte o que faltar (história e formato) antes de emitir. Nunca use pessoas reais, celebridades, menores em risco ou conteúdo sexual.`,
  ].join(" ");
}

type AnyAction = { tool: string } & Record<string, unknown>;

/**
 * Trava do servidor: a ação "dance" só passa com foto recente, consentimento escrito pelo usuário (nas últimas
 * mensagens dele) e pedido permitido. Senão a ação sai e o agente responde pedindo o que falta.
 */
export function guardVertalDanceActions<T extends AnyAction>(i: {
  actions: T[]; userTexts: string[]; hasRecentPhoto?: boolean;
}): { actions: T[]; reply: string | null } {
  const dance = i.actions.find((a) => a.tool === "dance" || a.tool === "cinema");
  if (!dance) return { actions: i.actions, reply: null };
  const recent = i.userTexts.slice(-4);
  for (const t of recent) {
    const b = danceBlockedReason(t);
    if (b) return { actions: i.actions.filter((a) => a.tool !== "dance" && a.tool !== "cinema"), reply: DANCE_BLOCK_MSG[b] };
  }
  if (dance.tool !== "dance") return { actions: i.actions, reply: null };
  if (i.hasRecentPhoto === false) {
    return { actions: i.actions.filter((a) => a.tool !== "dance"), reply: "Para o vídeo dançando, me mande uma foto (pelo +) com a pessoa bem visível — de corpo inteiro fica melhor." };
  }
  if (!recent.some(consentInText)) {
    return {
      actions: i.actions.filter((a) => a.tool !== "dance"),
      reply: "Antes de criar: você confirma que tem autorização de todas as pessoas da foto para fazer este vídeo? Responda \"autorizo\" para seguir.",
    };
  }
  return { actions: i.actions.map((a) => (a.tool === "dance" ? ({ ...a, consent: true } as T) : a)), reply: null };
}
