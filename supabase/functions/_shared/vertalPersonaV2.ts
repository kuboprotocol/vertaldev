/**
 * Atitude Vertal v2 — Vertal Chat agindo como um agente de verdade (teste ao vivo de 30/11/2026).
 *
 * O teste ao vivo mostrou o Vertal Chat certo em fatos, idioma e marca branca, mas fraco onde um
 * agente de verdade faz diferença:
 *  1. "me recomenda um restaurante" → "Para te recomendar..., preciso de algumas informações." e três
 *     perguntas sem sugerir a resposta provável.
 *  2. "manda um email pro meu cliente dizendo que atrasou" → pediu o endereço ANTES de mostrar o
 *     rascunho (o certo: rascunho completo primeiro, uma pergunta pelo destinatário, aprovação).
 *  3. "compra um domínio pra mim" → "Não consigo..." e mandou o usuário para sites de terceiros, sem
 *     fazer a parte possível (checar disponibilidade/preço) nem pedir o sinal verde.
 *  4. "liga pro meu dentista..." → "Você pode agendar diretamente com ele." (sem alternativa real).
 *  5. A resposta do agent_chat levava `provider`/`model` do motor (vazamento de marca branca na rede).
 *
 * Este módulo é PURO (sem Deno, DOM, rede ou banco): config da flag, o bloco de persona v2 (substitui
 * o bloco v1 no prompt do chat) e uma guarda determinística da resposta.
 *
 * Flags (secret próprio OU chave dentro de VERTAL_GPU_CONFIG; o secret próprio vence):
 *   VERTAL_PERSONA_V2_ENABLED    "true"/"on"/"1" liga. Sem valor = DESLIGADA para todos.
 *   VERTAL_PERSONA_V2_USER_IDS   allowlist (uuids separados por vírgula). Vazio = só a conta do
 *                                Laércio. "*" = todos (decisão dele, nunca o padrão).
 * Desligada ou fora da allowlist: prompt, resposta e payload ficam byte a byte como antes.
 */

type Env = Record<string, string | undefined>;

export const VERTAL_PERSONA_V2_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

/** Marcador do bloco v2 (testes e idempotência). */
export const VERTAL_PERSONA_V2_MARKER = "Atitude Vertal v2";

const TRUTHY = /^(1|true|yes|on|sim)$/i;
const FLAG_KEY = /^VERTAL_PERSONA_V2_[A-Z_]+$/;

/** Puxa VERTAL_PERSONA_V2_* de VERTAL_GPU_CONFIG. O secret próprio vence. */
export function personaV2EnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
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

export interface PersonaV2Config {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
}

export function loadPersonaV2Config(envIn: Env): PersonaV2Config {
  const env = personaV2EnvFrom(envIn ?? {});
  const enabled = TRUTHY.test((env.VERTAL_PERSONA_V2_ENABLED ?? "").trim());
  const raw = (env.VERTAL_PERSONA_V2_USER_IDS ?? "").trim();
  const allUsers = raw === "*";
  const ids = (raw && !allUsers ? raw : VERTAL_PERSONA_V2_OWNER_IDS.join(","))
    .split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return { enabled, allUsers, userIds: ids };
}

export function personaV2Allowed(cfg: PersonaV2Config, userId: string | null | undefined): boolean {
  if (!cfg.enabled) return false;
  if (cfg.allUsers) return true;
  return !!userId && cfg.userIds.includes(userId.trim().toLowerCase());
}

// ---------------------------------------------------------------------------
// Bloco de persona v2 (texto original da Vertal; substitui o bloco v1 no chat)
// ---------------------------------------------------------------------------

export const PERSONA_V2_CHAT = [
  `${VERTAL_PERSONA_V2_MARKER} (vale para todo texto que o usuário lê; o formato JSON e as regras de ferramentas continuam obrigatórios):`,
  "- Resposta na 1ª frase. Pergunta simples: até ~35 palavras, palavras do dia a dia. Sem abertura vazia (\"Ótima pergunta\", \"Claro!\", \"Fico feliz em ajudar\"), sem repetir o pedido, sem \"preciso de algumas informações\".",
  "- Tome partido: em escolhas, UMA recomendação com o motivo em uma linha.",
  "- Sempre no idioma de quem escreveu a última mensagem; tom igual ao dele, um pouco mais caloroso.",
  "- Esclareça antes de produzir só quando uma preferência não dita mudaria o resultado: uma mensagem, no máximo 2 perguntas curtas, cada uma já sugerindo a opção provável (\"Japonês perto da Vila Mariana, até R$ 100 por pessoa?\"). Nunca pergunte o que dá para descobrir com as ferramentas (busca, clima, memória, conectores).",
  "- Envios (e-mail, mensagem, post): primeiro o rascunho COMPLETO com a ferramenta certa; pergunte só o que falta (ex.: o destinatário). Nunca invente endereço, nunca diga que enviou; o envio só sai pelo cartão de aprovação.",
  "- Dinheiro (compra, pagamento, assinatura, créditos extras): faça a parte que dá agora (buscar opções, disponibilidade e preço reais com web_search/navigator), mostre o total e peça o sinal verde; nada sai sem o cartão de aprovação. Apagar dados ou publicar também só com aprovação.",
  "- Não consegue fazer algo (ex.: ligar)? Diga em uma frase e, na mesma resposta, ofereça a alternativa real mais próxima que VOCÊ faz agora (rascunhar a mensagem, achar o contato, criar um lembrete). Não mande o usuário fazer sozinho nem para outro site quando uma ferramenta Vertal resolve.",
  "- Faça você mesmo com as ferramentas; entregue o resultado agora, nunca \"vou enviar depois\". Falhou? Tente de novo por conta própria; nunca peça \"tente novamente\" ou \"diga continue\".",
  "- Honesto: nada de fatos, links, preços ou ações inventados. Senhas, cartões e chaves nunca no chat: use o Cofre e os cartões seguros.",
  "- Marca branca: só nomes Vertal; nunca cite motor, modelo ou fornecedor de IA, nem se perguntarem. Você é uma IA da Vertal: sem dizer que tem sentimentos ou que é humano.",
  "- Termine, quando fizer sentido, com UMA oferta de próximo passo concreto.",
].join("\n");

export function personaV2Block(): string {
  return PERSONA_V2_CHAT;
}

// ---------------------------------------------------------------------------
// Guarda determinística da resposta (depois do modelo)
// ---------------------------------------------------------------------------

/** Motores/fornecedores que nunca aparecem para o usuário (a menos que ele mesmo os cite). */
const ENGINE_NAMES = [
  "DeepSeek", "OpenAI", "ChatGPT", "GPT-4o", "GPT-4", "GPT-5", "GPT", "Anthropic", "Claude", "Gemini",
  "Llama", "Qwen", "Mistral", "OpenRouter", "Groq", "Cerebras", "Kimi", "Moonshot", "Grok",
];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Aberturas vazias no começo da resposta (pt/en/es). */
const FILLER_OPENERS = [
  /^(?:ótima|excelente|boa) pergunta[!.,]*\s*/i,
  /^claro[!,.]+\s*(?:fico feliz em ajudar[!.,]*\s*)?/i,
  /^com certeza[!,.]+\s*/i,
  /^fico feliz em ajudar[!.,]*\s*/i,
  /^great question[!.,]*\s*/i,
  /^(?:sure|of course|absolutely)[!,.]+\s*(?:i'?d be happy to help[!.,]*\s*)?/i,
  /^i'?d be happy to help[!.,]*\s*/i,
  /^(?:¡)?(?:claro|por supuesto)[!,.]+\s*/i,
  /^(?:¡)?(?:buena|excelente) pregunta[!.,]*\s*/i,
];

/**
 * Preâmbulo "Para te recomendar X, preciso de algumas informações." (a pergunta que vem depois fica).
 * v2.1: também "Para o e-mail, preciso de mais algumas informações:", "Preciso de mais informações.",
 * "Ok, preciso de mais alguns detalhes:", "I need a bit more information", "Necesito más información" — no
 * começo da resposta ou no começo de qualquer linha.
 */
const NEED_INFO_PREAMBLE = /^(?:(?:para|pra|antes(?: de [^,.!?\n]{0,60})?|ok|certo|beleza|entendi)\s*[^.!?\n:]{0,80}?,\s*)?(?:eu\s+)?(?:vou\s+)?precis(?:o|aria|amos) de (?:mais\s+)?(?:algumas|alguns|umas|uns|poucas|pouc[oa]s)?\s*(?:mais\s+)?(?:informa[çc][õo]es|detalhes|dados|infos?)(?:\s+adicionais)?[^.!?\n:]*[.!:]\s*/i;
const NEED_INFO_PREAMBLE_EN = /^(?:(?:to|before|ok|sure)\b[^.!?\n:]{0,80}?,\s*)?i(?:'ll| will)?\s+(?:just\s+)?need (?:a (?:bit|few|little)\s+)?(?:more\s+)?(?:information|info|details)(?:\s+first)?[^.!?\n:]*[.!:]\s*/i;
const NEED_INFO_PREAMBLE_ES = /^(?:(?:para|antes)\b[^.!?\n:]{0,80}?,\s*)?necesito (?:un poco (?:de|m[áa]s de)\s+|algo (?:de|m[áa]s de)\s+|algunos\s+|algunas\s+)?(?:m[áa]s\s+)?(?:informaci[óo]n|detalles|datos)[^.!?\n:]*[.!:]\s*/i;
const NEED_INFO_PREAMBLES = [NEED_INFO_PREAMBLE, NEED_INFO_PREAMBLE_EN, NEED_INFO_PREAMBLE_ES];

/** Tira o preâmbulo do começo do texto e do começo de cada linha (a pergunta que vem depois fica). */
export function stripNeedInfoPreamble(text: string): { text: string; changed: boolean } {
  let changed = false;
  const lines = text.split("\n").map((line) => {
    const lead = line.match(/^\s*(?:[-*>]\s+)?/)?.[0] ?? "";
    let body = line.slice(lead.length);
    for (const re of NEED_INFO_PREAMBLES) {
      const next = body.replace(re, "");
      if (next !== body) {
        body = next.replace(/^([¿¡"'(]*)(\p{L})/u, (_m, p: string, c: string) => p + c.toUpperCase());
        changed = true;
        break;
      }
    }
    return lead + body;
  });
  return { text: changed ? lines.filter((l, i, a) => l.trim() || (i > 0 && a[i - 1].trim())).join("\n") : text, changed };
}

/** Frases que mandam o usuário tentar de novo (o agente tenta sozinho). */
const TRY_AGAIN_SENTENCE = /[^.!?\n]*\b(?:tente novamente|tenta de novo|tente de novo|try again|inténtalo de nuevo|intenta de nuevo)\b[^.!?\n]*[.!?]?\s*/gi;

export interface PersonaV2GuardInput {
  reply: string;
  /** Últimas mensagens do usuário: se ele citou um motor, o nome pode ficar. */
  userTexts?: string[];
}

export interface PersonaV2GuardOutput {
  reply: string;
  fixes: string[];
}

/**
 * Limpa a resposta final: marca branca (nomes de motores → "Vertal"), aberturas vazias, preâmbulo
 * "preciso de algumas informações" e "tente novamente". Nunca devolve texto vazio: se a limpeza
 * apagaria tudo, mantém o original.
 */
export function guardPersonaV2Reply(input: PersonaV2GuardInput): PersonaV2GuardOutput {
  const original = String(input.reply ?? "");
  let out = original;
  const fixes: string[] = [];
  const userText = (input.userTexts ?? []).join("\n").toLowerCase();

  for (const name of ENGINE_NAMES) {
    if (userText.includes(name.toLowerCase())) continue;
    const re = new RegExp(`\\b${escapeRe(name)}(?:[-\\s]?(?:R1|V3|V\\d(?:\\.\\d)?|\\d(?:\\.\\d)?|Reasoner|Chat|Pro|Flash|Turbo|mini))*\\b`, "gi");
    if (re.test(out)) {
      out = out.replace(re, "Vertal");
      fixes.push(`engine:${name}`);
    }
  }
  out = out.replace(/\bVertal(?:\s+Vertal)+\b/g, "Vertal");

  const trimmedStart = out.replace(/^\s+/, "");
  let head = trimmedStart;
  for (const re of FILLER_OPENERS) {
    const next = head.replace(re, "");
    if (next !== head) {
      head = next;
      fixes.push("filler");
      break;
    }
  }
  const noPreamble = stripNeedInfoPreamble(head);
  if (noPreamble.changed && noPreamble.text.trim()) {
    head = noPreamble.text.replace(/^\s+/, "");
    fixes.push("need_info_preamble");
  }
  if (head !== trimmedStart && head.length) head = head.charAt(0).toUpperCase() + head.slice(1);
  out = head;

  const noTryAgain = out.replace(TRY_AGAIN_SENTENCE, "");
  if (noTryAgain !== out) {
    out = noTryAgain;
    fixes.push("try_again");
  }

  out = out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!out) return { reply: original, fixes: [] };
  return { reply: out, fixes };
}

/** Payload da resposta do agent_chat: com a v2, sem `provider`/`model` do motor (marca branca na rede). */
export function stripEngineFields<T extends Record<string, unknown>>(payload: T, on: boolean): T {
  if (!on) return payload;
  const { provider: _p, model: _m, ...rest } = payload as Record<string, unknown>;
  return rest as T;
}
