/**
 * Atitude Vertal v3 — camada ADITIVA sobre a v2/v2.1/v2.2 (pedido do Laércio, 05/12/2026: "comportar como um
 * assistente caprichado, com pequenas melhorias, sem mudar a arquitetura da Vertal").
 *
 * Texto e regras originais da Vertal. Este módulo é PURO (sem Deno, DOM, rede ou banco): roda igual na edge
 * function e no Vitest, e o cliente importa daqui os rótulos de progresso do Vibe Code.
 *
 * O que a v3 faz (só comportamento observável):
 *  1. Recusou no cartão ("Não permitir")? A ação recusada NÃO volta no mesmo pedido e a resposta diz, em uma
 *     frase, que nada foi feito (antes: o cartão voltava 2-3 vezes e o "Preparando a tarefa agendada…" nunca saía).
 *  2. Ação pendente de aprovação: nada de "Anotado/Agendado/Enviado" antes do OK — vira "Preparei".
 *  3. Trabalho longo (Vibe Code): a primeira linha diz o que está sendo feito; o chat mostra o progresso real.
 *  4. Resumo final do Vibe Code só cita arquivos que foram gravados/preparados nesta rodada.
 *  5. Passos do Vibe Code sem nome de motor/fornecedor (marca branca), também para quem não está no modo rápido.
 *  6. Bloco curto de prompt com as regras de atitude que faltavam na v2 (recomendação + 1 alternativa, preço antes
 *     do OK, status curto em trabalho longo, uma próxima ação natural, design sem cara de IA).
 *
 * Flags (secret próprio OU chave dentro de VERTAL_GPU_CONFIG; o secret próprio vence):
 *   VERTAL_PERSONA_V3_ENABLED    "true"/"on"/"1" liga. Sem valor = DESLIGADA para todos (nada muda).
 *   VERTAL_PERSONA_V3_USER_IDS   allowlist (uuids por vírgula). Vazio = só a conta do Laércio. "*" = todos
 *                                (decisão dele, nunca o padrão).
 * No chat a v3 só vale para quem também está na v2 (ela é uma camada por cima).
 */
import { detectLang, isDomainPurchase, type V21Lang } from "./vertalPersonaV21.ts";
import { domainAsk } from "./navigatorIntentRouting.ts"; // roteamento estrito link → Navigator (só v3)

type Vars = Record<string, string | undefined>;

export const VERTAL_PERSONA_V3_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio
export const VERTAL_PERSONA_V3_MARKER = "Atitude Vertal v3";

const TRUTHY = /^(1|true|yes|on|sim)$/i;
const FLAG_KEY = /^VERTAL_PERSONA_V3_[A-Z_]+$/;

/** Puxa VERTAL_PERSONA_V3_* de VERTAL_GPU_CONFIG. O secret próprio vence. */
export function personaV3VarsFrom(vars: Vars): Vars {
  const out: Vars = { ...vars };
  const raw = (vars.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!FLAG_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
  }
  return out;
}

export interface PersonaV3Config {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
}

export function loadPersonaV3Config(varsIn: Vars): PersonaV3Config {
  const vars = personaV3VarsFrom(varsIn ?? {});
  const enabled = TRUTHY.test((vars.VERTAL_PERSONA_V3_ENABLED ?? "").trim());
  const raw = (vars.VERTAL_PERSONA_V3_USER_IDS ?? "").trim();
  const allUsers = raw === "*";
  const ids = (raw && !allUsers ? raw : VERTAL_PERSONA_V3_OWNER_IDS.join(","))
    .split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return { enabled, allUsers, userIds: ids };
}

export function personaV3Allowed(cfg: PersonaV3Config, userId: string | null | undefined): boolean {
  if (!cfg.enabled) return false;
  if (cfg.allUsers) return true;
  return !!userId && cfg.userIds.includes(userId.trim().toLowerCase());
}

// ---------------------------------------------------------------------------
// Bloco de prompt (vai no FIM do prompt do chat, depois de tudo; nunca tira ferramentas)
// ---------------------------------------------------------------------------

export const PERSONA_V3_CHAT = [
  `${VERTAL_PERSONA_V3_MARKER} (complementa a v2; o contrato JSON e as regras de ferramentas continuam valendo):`,
  "- Resposta primeiro, no idioma da última mensagem do usuário. Depois, no máximo uma linha de contexto.",
  "- Escolhas: UMA opção recomendada (com o porquê em poucas palavras) e no máximo UMA alternativa.",
  "- Falta um detalhe que muda o resultado? No máximo 2 perguntas curtas, cada uma JÁ com a opção sugerida para o usuário só dizer \"sim\" (ex.: \"quero um lembrete\" → \"Lembrete de quê? Sugiro amanhã às 9h — pode ser?\"). Em rascunho, marcador com sugestão: [data, sugiro 12/12]. O resto você decide ou descobre com as ferramentas.",
  "- Rascunho (e-mail, mensagem, post): mostre o texto inteiro, pronto para enviar, antes de pedir o OK.",
  "- Custa dinheiro ou créditos: diga o preço/total antes de pedir o sinal verde.",
  "- Enquanto o cartão de aprovação não for aceito, diga \"preparei\"; nunca \"anotado\", \"agendado\", \"enviado\" ou \"pronto\". Se o usuário recusar no cartão, aceite: não repita a mesma ação neste pedido e diga em uma frase que nada foi feito.",
  "- Trabalho demorado (Vibe Code, vídeo, música): a primeira frase diz o que você vai fazer e mais ou menos quanto tempo leva; o progresso aparece aqui.",
  "- Nunca diga que fez, enviou, criou ou reservou algo sem o resultado da ferramenta confirmar.",
  "- Deu erro? Você tenta de novo uma vez por conta própria; nunca peça para o usuário \"tentar novamente\".",
  "- Termine com UMA próxima ação natural, curta (\"Quer que eu deixe isso para toda segunda?\"), só quando ajudar.",
  "- Interface que você criar ou descrever segue o Design Vertal: simples, sem cara de feito por IA (sem gradiente roxo genérico, sem emojis decorativos, sem texto de marketing vazio).",
].join("\n");

export function personaV3Block(): string {
  return PERSONA_V3_CHAT;
}

const LANG_HINT: Record<Exclude<V21Lang, "pt">, string> = {
  en: "Idioma desta resposta: INGLÊS — a última mensagem do usuário está em inglês; escreva todo o texto da resposta em inglês (memória e conversa antiga em português não mudam isso).",
  es: "Idioma desta resposta: ESPANHOL — a última mensagem do usuário está em espanhol; escreva todo o texto da resposta em espanhol (memória e conversa antiga em português não mudam isso).",
};

/** v3.1: linha de idioma quando a última mensagem não é em português (teste ao vivo: inglês respondido em português). */
export function personaV3LangHint(lastUserText: string | undefined): string {
  const lang = detectLang(lastUserText ?? "");
  return lang === "pt" ? "" : LANG_HINT[lang];
}

const RESULTS_LANG_LINE: Record<Exclude<V21Lang, "pt">, string> = {
  en: "Idioma da resposta: INGLÊS — a conversa é em inglês. Escreva o \"reply\" inteiro em inglês, mesmo que os resultados acima estejam em português.",
  es: "Idioma da resposta: ESPANHOL — a conversa é em espanhol. Escreva o \"reply\" inteiro em espanhol, mesmo que os resultados acima estejam em português.",
};

/**
 * v3.2 (teste ao vivo 05/12, KYC): depois de uma ferramenta (ex.: Recusar no Navigator) o resumo final saía em
 * português numa conversa em inglês — os resultados das ferramentas (em português) vêm por último no contexto.
 * Esta linha vai no FIM da mensagem de resultados quando a conversa não é em português. Links não contam.
 */
export function personaV3ResultsLangLine(lastUserText: string | undefined): string {
  const lang = detectLang(String(lastUserText ?? "").replace(/\b(?:https?:\/\/|www\.)\S+/gi, " "));
  return lang === "pt" ? "" : RESULTS_LANG_LINE[lang];
}

/** Junta o bloco v3 no fim do prompt (idempotente) e, fora do português, a linha de idioma. */
export function withPersonaV3(system: string, on: boolean, lastUserText?: string): string {
  if (!on || system.includes(VERTAL_PERSONA_V3_MARKER)) return system;
  const hint = personaV3LangHint(lastUserText);
  return `${system}\n\n${PERSONA_V3_CHAT}${hint ? `\n${hint}` : ""}`;
}

// ---------------------------------------------------------------------------
// Turno do chat: recusa no cartão, "anotado" antes do OK, status de trabalho longo
// ---------------------------------------------------------------------------

type Action = { tool?: unknown; op?: unknown; [k: string]: unknown };
type ToolResultLike = { tool?: unknown; ok?: unknown; summary?: unknown };

/** Ferramentas cujo efeito só sai pelo cartão de aprovação. */
const APPROVAL_TOOLS = new Set([
  "agendador", "gmail_send", "gmail_forward", "gmail_modify", "slack_send", "channel_send", "github", "automatisch",
  "fluxos", "huginn", "mcp_call", "dns", "api_request",
]);
const READ_OPS = new Set(["list", "history", "templates", "agenda", "status"]);

const DENIAL_RE = /(?:\b(?:o usu[aá]rio|the user|user|el usuario)\b[^.]{0,20}?(?:n[aã]o (?:confirmou|autorizou|aprovou|permitiu)|recusou|declined|denied|did not (?:confirm|approve|allow)|no (?:confirm[oó]|autoriz[oó]|aprob[oó])))|"?status"?\s*:\s*"?declined/i;

export function isDenialResult(r: ToolResultLike): boolean {
  return r?.ok === false && typeof r.summary === "string" && DENIAL_RE.test(r.summary);
}

/** Ferramentas recusadas neste pedido (o cliente acumula os resultados entre rodadas). */
export function deniedTools(results: ToolResultLike[]): Set<string> {
  const out = new Set<string>();
  for (const r of results ?? []) if (isDenialResult(r) && typeof r.tool === "string") out.add(r.tool);
  return out;
}

const ACK: Record<V21Lang, { scheduler: string; send: string; generic: string }> = {
  pt: {
    scheduler: "Tudo bem, não criei nada. Se quiser outro dia ou horário, é só me dizer.",
    send: "Tudo bem, não enviei nada. Quer que eu ajuste o texto?",
    generic: "Tudo bem, não fiz nada. Se mudar de ideia, é só pedir.",
  },
  en: {
    scheduler: "No problem, I didn't create anything. If you'd like another day or time, just tell me.",
    send: "No problem, nothing was sent. Want me to adjust the text?",
    generic: "No problem, I didn't do anything. If you change your mind, just ask.",
  },
  es: {
    scheduler: "Está bien, no creé nada. Si quieres otro día u hora, solo dímelo.",
    send: "Está bien, no envié nada. ¿Quieres que ajuste el texto?",
    generic: "Está bien, no hice nada. Si cambias de idea, solo pídelo.",
  },
};

export function denialAck(tools: Set<string>, lang: V21Lang): string {
  const L = ACK[lang] ?? ACK.pt;
  if (tools.has("agendador")) return L.scheduler;
  if (["gmail_send", "gmail_forward", "slack_send", "channel_send"].some((t) => tools.has(t))) return L.send;
  return L.generic;
}

/** Frases que pedem para confirmar de novo / reenviam o cartão (não valem depois de uma recusa). */
const RECONFIRM_RE = /(reenvi|mandar de novo|manda(?:r)? novamente|disparar de novo|de novo agora|confirm(?:e|a|ar)? no (?:cart[aã]o|aviso)|[eé] s[oó] confirmar|aprova(?:r)? no cart[aã]o|n[aã]o (?:foi|chegou a ser) (?:aprovad|preparad|conclu[ií]d)|cart[aã]o de confirma[cç][aã]o|\bagain\b|resend|confirm (?:it )?(?:in|on) the (?:card|notice)|de nuevo|confirma en (?:la|el) (?:tarjeta|aviso))/i;

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

/** "Anotado: …" / "Agendado!" / "já está agendado" antes do OK → "Preparei". */
export function rewritePendingClaimsV3(reply: string, lang: V21Lang): string {
  let out = reply;
  if (lang === "en") {
    out = out.replace(/^(\s*)(?:Done|Noted|Scheduled|Booked|Sent|All set)\s*[:!,.-]\s*/i, "$1Prepared: ");
    out = out.replace(/\b(?:is|has been) (?:scheduled|booked|sent|created)\b/gi, "will be set once you confirm");
    return out;
  }
  if (lang === "es") {
    out = out.replace(/^(\s*)(?:Listo|Anotado|Agendado|Programado|Enviado|Hecho)\s*[:!,.-]\s*/i, "$1Preparé: ");
    out = out.replace(/\b(?:ya )?(?:est[aá]|qued[oó]) (?:agendad|programad|enviad|cread)[oa]\b/gi, "queda listo cuando confirmes");
    return out;
  }
  out = out.replace(/^(\s*)(?:Anotado|Agendado|Marcado|Criado|Enviado|Feito|Pronto|Combinado|Fechado)\s*[:!,.-]\s*/i, "$1Preparei: ");
  out = out.replace(/\b(?:j[aá] )?(?:est[aá]|ficou|foi) (?:anotad|agendad|marcad|criad|enviad)[oa]\b/gi, "fica pronto assim que você confirmar");
  return out;
}

const PRICE_RE = /R\$\s?\d|US\$\s?\d|\$\s?\d|€\s?\d|\d+[.,]?\d*\s?(?:reais|d[oó]lares|dollars|euros)/i;
const CANT_BUY_RE = /(?:^|\s)(?:N[aã]o consigo|I can't|I cannot|No puedo) (?:finalizar|fazer|realizar|concluir|completar|complete|make|finish|hacer|completar) (?:a |la |the )?compra[^.!?\n]*[.!?]?|(?:^|\s)I can't (?:complete|make) (?:the )?purchase[^.!?\n]*[.!?]?/gi;
const BUYER_LINE_RE = /Quem compra [eé] voc[eê]|You (?:buy|make the purchase)|Quien compra eres t[uú]/i;
const DOMAIN_PRICE_LINE: Record<V21Lang, string> = {
  pt: "Preço estimado: .com.br ~R$ 40/ano · .com ~US$ 12/ano (o valor exato aparece na página antes de pagar).",
  en: "Estimated price: .com ~US$ 12/year · .com.br ~R$ 40/year (the exact amount shows on the page before you pay).",
  es: "Precio estimado: .com ~US$ 12/año · .com.br ~R$ 40/año (el valor exacto aparece en la página antes de pagar).",
};

const LONG_WORK_LINE: Record<V21Lang, string> = {
  pt: "Vou montar isso no Vibe Code agora — costuma levar cerca de 1 minuto, e o progresso aparece aqui.",
  en: "I'm building this in Vibe Code now — it usually takes about a minute, and you'll see the progress here.",
  es: "Lo estoy armando en Vibe Code ahora — suele tardar cerca de 1 minuto y el progreso aparece aquí.",
};

export interface V3TurnInput {
  lastUserText: string;
  reply: string;
  actions: Action[];
  /** Resultados de ferramentas deste pedido (acumulados pelo cliente). */
  toolResults?: ToolResultLike[];
  /** Roteamento estrito de domínio (a v3 já é só para a allowlist). Ausente = como antes. */
  strict?: boolean;
}

export interface V3TurnOutput {
  reply: string;
  actions: Action[];
  fixes: string[];
}

export function finishPersonaV3Turn(input: V3TurnInput): V3TurnOutput {
  const lang = detectLang(input.lastUserText || input.reply);
  const fixes: string[] = [];
  let reply = input.reply ?? "";
  let actions = [...(input.actions ?? [])];

  // 1) Recusa no cartão: a mesma ferramenta não volta neste pedido; a resposta diz que nada foi feito.
  const denied = deniedTools(input.toolResults ?? []);
  if (denied.size) {
    const before = actions.length;
    actions = actions.filter((a) => !(typeof a.tool === "string" && denied.has(a.tool) && !READ_OPS.has(String(a.op ?? ""))));
    if (actions.length !== before) fixes.push("denied_action_dropped");
    const kept = splitSentences(reply).filter((s) => !RECONFIRM_RE.test(s));
    const ack = denialAck(denied, lang);
    const othersOk = (input.toolResults ?? []).some((r) => !isDenialResult(r) && r?.ok === true);
    const next = !othersOk || kept.length === 0 ? ack : `${kept.join(" ")}\n\n${ack}`;
    if (next !== reply) fixes.push("denial_ack");
    reply = next;
  }

  // 2) Ação ainda pendente do cartão: nada de "anotado/agendado/enviado".
  const pending = actions.some((a) => typeof a.tool === "string" && APPROVAL_TOOLS.has(a.tool) && !READ_OPS.has(String(a.op ?? "")));
  if (pending) {
    const next = rewritePendingClaimsV3(reply, lang);
    if (next !== reply) fixes.push("pending_claim");
    reply = next;
  }

  // 3) v3.1 — compra de domínio: o preço (estimativa marcada) aparece antes do botão, mesmo depois de uma busca
  //    que não trouxe valor; some a frase "não consigo finalizar a compra…" (o botão leva à compra).
  if (domainAsk(input.lastUserText, input.strict === true, isDomainPurchase) && !actions.some((a) => a.tool === "web_search")) {
    const kept = reply.split("\n").map((line) => line.replace(CANT_BUY_RE, "").trim()).filter((line, i, arr) => line || (i > 0 && arr[i - 1]));
    let next = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (!PRICE_RE.test(next)) {
      const est = DOMAIN_PRICE_LINE[lang] ?? DOMAIN_PRICE_LINE.pt;
      const at = next.search(BUYER_LINE_RE);
      next = at >= 0 ? `${next.slice(0, at).trimEnd()}\n\n${est}\n\n${next.slice(at)}` : `${next}\n\n${est}`;
      fixes.push("domain_price");
    }
    if (next !== reply && !fixes.includes("domain_price")) fixes.push("domain_cant_buy");
    reply = next || reply;
  }

  // 4) Trabalho longo sem linha de status: diz o que vai fazer.
  const longWork = actions.some((a) => a.tool === "vibe_code" && (a.op === "start" || a.op === "continue"));
  if (longWork && !reply.trim()) {
    reply = LONG_WORK_LINE[lang] ?? LONG_WORK_LINE.pt;
    fixes.push("long_work_status");
  }

  return { reply, actions, fixes };
}

// ---------------------------------------------------------------------------
// Vibe Code: passos sem motor, progresso para o chat e resumo honesto
// ---------------------------------------------------------------------------

const ENGINE_WORD_RE = /\b(?:deepseek|openai|chatgpt|gpt-?\d[\w.-]*|anthropic|claude|gemini|llama|qwen|mistral|openrouter|groq|cerebras|kimi|moonshot|grok|pr-agent)(?:[ -](?:reasoner|chat|flash|pro|coder|haiku|sonnet|opus))?[\w.:-]*/gi;
const ENGINE_RE = /deepseek|openai|chatgpt|gpt-?\d|anthropic|claude|gemini|llama|qwen|mistral|openrouter|groq|cerebras|kimi|moonshot|grok|reasoner|pr-agent/i;

/** Tira nome de motor/fornecedor de um texto ("segui com deepseek-chat" → "segui com Motor Vertal"). */
export function scrubEngineText(text: string): string {
  return text.replace(ENGINE_WORD_RE, "Motor Vertal").replace(/(?:Motor Vertal[\s,/·()-]*){2,}/g, "Motor Vertal ").replace(/\s{2,}/g, " ");
}

/** Passo do stream do Vibe Code sem motor (marca branca). Muta e devolve o próprio passo. */
export function personaV3ScrubVibeStep(step: Record<string, unknown>): Record<string, unknown> {
  if (step.kind === "estimate") {
    const cost = typeof step.estimatedCost === "number" ? step.estimatedCost : undefined;
    if (typeof step.title === "string" && ENGINE_RE.test(step.title)) {
      step.title = /troquei|switched/i.test(step.title)
        ? "Troquei de motor Vertal para seguir"
        : cost !== undefined ? `Estimativa: ${cost} crédito(s)` : scrubEngineText(step.title).trim();
    }
    if (typeof step.detail === "string" && ENGINE_RE.test(step.detail)) delete step.detail;
    return step;
  }
  for (const k of ["title", "detail"] as const) {
    const v = step[k];
    if (typeof v === "string" && ENGINE_RE.test(v)) step[k] = scrubEngineText(v).trim();
  }
  return step;
}

/**
 * Rótulo curto de progresso para o Vertal Chat enquanto o Vibe Code trabalha (um passo do stream SSE).
 * null = passo que não vale mostrar (ping, crédito, conversa…). `state.files` acumula os arquivos prontos.
 */
export function vibeProgressLabel(step: Record<string, unknown>, state: { files: Set<string> }): string | null {
  const kind = typeof step.kind === "string" ? step.kind : "";
  const path = typeof step.path === "string" ? step.path : "";
  if ((kind === "diff" || kind === "commit") && path) state.files.add(path);
  const n = state.files.size;
  const tail = n ? ` · ${n} arquivo(s) pronto(s)` : "";
  if (kind === "edit_file" && path) return `Vibe Code: escrevendo ${path}${tail}`;
  if ((kind === "diff" || kind === "commit") && path) return `Vibe Code: ${path} pronto${tail}`;
  if (kind === "review") return `Vibe Code: revisando o código${tail}`;
  if (kind === "design") return `Vibe Code: conferindo o design${tail}`;
  if (kind === "plan") return `Vibe Code: planejando${tail}`; // v3.1: sem o texto do plano do modelo (vazava no rótulo)
  if (kind === "done") return `Vibe Code: finalizando${tail}`;
  return null;
}

const PATH_RE = /(?:[\w@.-]+\/)*[\w@-][\w@.-]*\.(?:tsx|ts|jsx|js|mjs|cjs|css|scss|html|htm|json|md|sql|py|toml|yaml|yml|svg|txt|sh)\b/gi;
const CLAIM_RE = /\b(?:criei|criado|adicionei|adicionado|atualizei|atualizado|alterei|alterado|modifiquei|editei|gravei|escrevi|implementei|commitei|preparei|inclu[ií]|created|added|updated|changed|modified|wrote|edited|implemented|committed|cre[eé]|agregu[eé]|actualic[eé]|modifiqu[eé]|escrib[ií])\b/i;

export interface VibeClaimGuardOutput {
  reply: string;
  /** Arquivos citados como feitos que não foram gravados/preparados nesta rodada. */
  unwritten: string[];
}

const NO_FILE: Record<V21Lang, string> = {
  pt: "Nenhum arquivo foi alterado nesta rodada.",
  en: "No file was changed in this round.",
  es: "Ningún archivo cambió en esta ronda.",
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Resumo final do Vibe Code: só cita arquivos gravados (apply) ou preparados (preview) NESTA rodada.
 * Linha que diz ter criado/alterado um arquivo que não saiu: o arquivo sai da linha (ou a linha sai, se só
 * falava dele). Nenhum arquivo saiu e o resumo diz que fez? Entra a frase honesta no começo.
 */
export function guardVibeFileClaims(reply: string, written: string[], lang: V21Lang = "pt"): VibeClaimGuardOutput {
  const norm = (p: string) => p.replace(/^\.?\//, "").toLowerCase();
  const ok = new Set(written.map(norm));
  const isWritten = (p: string) => {
    const b = norm(p);
    if (ok.has(b)) return true;
    // "App.tsx" citado sem pasta vale se algum gravado termina assim.
    for (const w of ok) if (w.endsWith(`/${b}`)) return true;
    return false;
  };
  const unwritten = new Set<string>();
  const lines = (reply ?? "").split("\n").map((line) => {
    if (!CLAIM_RE.test(line)) return line;
    const paths = line.match(PATH_RE) ?? [];
    const bad = paths.filter((p) => !isWritten(p));
    if (!bad.length) return line;
    bad.forEach((p) => unwritten.add(p));
    if (!paths.some((p) => isWritten(p))) return null; // a linha só falava de arquivo que não saiu
    let fixed = line;
    for (const p of bad) fixed = fixed.replace(new RegExp(`(?:,\\s*|\\s+e\\s+|\\s+and\\s+|\\s+y\\s+)?\`?${escapeRe(p)}\`?`, "g"), "");
    return fixed.replace(/\s{2,}/g, " ").replace(/\s+([,.;:])/g, "$1").replace(/:\s*,\s*/g, ": ");
  });
  let out = lines.filter((l): l is string => l !== null).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const honest = NO_FILE[lang] ?? NO_FILE.pt;
  if (!written.length && CLAIM_RE.test(out) && !out.startsWith(honest)) out = `${honest}\n\n${out}`;
  if (!out) out = honest;
  return { reply: out, unwritten: [...unwritten] };
}
