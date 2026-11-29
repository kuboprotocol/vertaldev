// Vertal Chat / Vibe Code: auto-continuation (no more "say continue").
//
// Case SunKAI (29/11): "Integre a SunKAI ao GitHub" → the model wrote "[artefato: github …]" as plain
// text instead of an action; the Vertal AI sanitizer (vertalAiChat.ts, PR #335) replaced that reply with
// "Ainda não executei isso … Diga **continue** que eu faço agora."; the user said "Continue" and the
// exact same thing happened again (no tool ran, no github-repos call). Same family: the last round of
// the client tool loop told the model "Se faltou algo, diga o quê", which it turned into "peça para
// continuar"; and Vibe Code stopped with no edits when its read budget (MAX_TURNS) ran out.
//
// This module is PURE (no Deno, no DOM, no network, no database):
// 1. Detects a turn that claims work but ran nothing (fake "[artefato …]" text, "diga continue").
// 2. Builds ONE corrective re-ask (server side, same request; no user round-trip).
// 3. Deterministic fallback for "link/integrate <app> to GitHub": github export_project for the app
//    of this conversation (still goes through the user's confirmation card).
// 4. Cleans the history the model sees: canned "diga continue" replies and fake artifacts become a
//    neutral note, and a bare "continue" from the user points at the pending request.
// 5. Strips "say continue / peça para continuar" sentences from replies.
// 6. Last round of a client tool-loop segment: the model returns the next actions and the client
//    opens a new segment by itself (capped), showing progress.
// 7. Vibe Code: one extra turn to deliver when the read budget runs out.
//
// Flags (standalone secret or key inside VERTAL_GPU_CONFIG; the standalone secret wins):
//   VERTAL_CHAT_AUTOCONTINUE_ENABLED       unset = ON for the allowlist only; "off"/"false" = off for all
//   VERTAL_CHAT_AUTOCONTINUE_USER_IDS      allowlist (comma-separated uuids). Unset = only Laércio's
//                                          account. "*" = everyone (Laércio's call, never the default).
//   VERTAL_CHAT_AUTOCONTINUE_MAX_SEGMENTS  extra automatic segments per chat turn (default 3, max 5)
// User not allowed → nothing here runs: prompts, replies and actions stay byte-for-byte as today.

type Env = Record<string, string | undefined>;

export const VERTAL_CHAT_AUTOCONTINUE_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

export const AUTO_CONTINUE_LIMITS = {
  defaultSegments: 3,
  maxSegments: 5,
} as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FALSY = /^(0|false|no|off|nao|não)$/i;
const FLAG_KEY = /^VERTAL_CHAT_AUTOCONTINUE_[A-Z_]+$/;

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

/** Pulls VERTAL_CHAT_AUTOCONTINUE_* out of VERTAL_GPU_CONFIG. The standalone secret wins. */
export function autoContinueEnvFrom(env: Env): Env {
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

export interface AutoContinueConfig {
  enabled: boolean;
  userIds: string[];
  allUsers: boolean;
  maxSegments: number;
}

export function loadAutoContinueConfig(envIn: Env): AutoContinueConfig {
  const env = autoContinueEnvFrom(envIn ?? {});
  const flag = (env.VERTAL_CHAT_AUTOCONTINUE_ENABLED ?? "").trim();
  const rawIds = (env.VERTAL_CHAT_AUTOCONTINUE_USER_IDS ?? "").trim();
  const ids = (rawIds || VERTAL_CHAT_AUTOCONTINUE_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const seg = Number(env.VERTAL_CHAT_AUTOCONTINUE_MAX_SEGMENTS);
  return {
    enabled: !FALSY.test(flag),
    userIds: ids.filter((s) => UUID_RE.test(s)),
    allUsers: ids.includes("*"),
    maxSegments: (env.VERTAL_CHAT_AUTOCONTINUE_MAX_SEGMENTS ?? "").trim() !== "" && Number.isFinite(seg) && seg >= 0
      ? Math.min(Math.round(seg), AUTO_CONTINUE_LIMITS.maxSegments)
      : AUTO_CONTINUE_LIMITS.defaultSegments,
  };
}

export function autoContinueAllowed(cfg: AutoContinueConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).toLowerCase());
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

/** Canned reply of vertalAiChat.ts (#335) that sent the user into the "continue" loop. */
export const CANNED_CONTINUE_REPLY = "Ainda não executei isso: nenhuma ferramenta rodou nesta resposta. Diga **continue** que eu faço agora.";

// "[artefato: …]" or "[artefato a3: …]" written by the MODEL as text. In a model reply it is always
// fake (nothing ran): real artifact notes only exist in the client's history.
const FAKE_ARTIFACT_LINE = /^\s*\[artefato(?: [a-z0-9_-]{1,40})?:[^\]\n]*\]\s*$/im;
const FAKE_ARTIFACT_ALL = /^\s*\[artefato(?: [a-z0-9_-]{1,40})?:[^\]\n]*\]\s*$/gim;

/** Sentences that hand the work back to the user just to keep going. */
const CONTINUE_ASK_RE =
  /(?:\b(?:diga|digite|escreva|mande|envie|responda|fale|pe[çc]a|me pe[çc]a|pode pedir|[ée] s[óo] pedir|basta (?:dizer|pedir|escrever))\b[^.!?\n]{0,40}\bcontinu\w*)|(?:\b(?:say|type|reply|ask me to|tell me to)\b[^.!?\n]{0,30}\bcontinue\b)|(?:\bquer que eu continue\??)/i;

/** The reply is only fake artifact line(s), with no real text around. */
export function isFakeArtifactOnly(reply: string): boolean {
  const r = (reply ?? "").trim();
  if (!r) return false;
  return FAKE_ARTIFACT_LINE.test(r) && !r.replace(FAKE_ARTIFACT_ALL, "").trim();
}

export function hasFakeArtifact(reply: string): boolean {
  return FAKE_ARTIFACT_LINE.test(reply ?? "");
}

export function asksToContinue(reply: string): boolean {
  return CONTINUE_ASK_RE.test(reply ?? "");
}

/** A turn that claims or promises work but ran no tool: worth one server-side re-ask. */
export function needsActionRetry(turn: { reply: string; actions: unknown[] }): boolean {
  if (turn.actions.length > 0) return false;
  const r = turn.reply ?? "";
  return hasFakeArtifact(r) || asksToContinue(r) || r.trim() === CANNED_CONTINUE_REPLY;
}

/** Removes "say continue" sentences and fake artifact lines (may return ""). */
export function stripContinueAsks(reply: string): string {
  if (!reply) return reply;
  const lines = reply.replace(FAKE_ARTIFACT_ALL, "").split("\n").map((line) => {
    const parts = line.split(/(?<=[.!?])\s+/);
    return parts.filter((p) => !CONTINUE_ASK_RE.test(p)).join(" ");
  });
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ---------------------------------------------------------------------------
// GitHub intent (link / integrate / push an app of this conversation)
// ---------------------------------------------------------------------------

const GITHUB_WORD = /\b(?:github|git hub|reposit[óo]rio|repo)\b/i;
const LINK_VERB = /\b(?:integr\w*|lig\w*|conect\w*|vincul\w*|link\w*|sub(?:a|ir|ido|e)|envi\w*|export\w*|public\w*|cri\w*|coloc\w*|mand\w*|sincroniz\w*|push|upload|connect\w*|create)\b/i;

export function wantsGithubLink(text: string): boolean {
  const t = text ?? "";
  return GITHUB_WORD.test(t) && LINK_VERB.test(t);
}

export function isBareContinue(text: string): boolean {
  return /^(?:ok[,.!]?\s*)?(?:continu\w*|segue|siga|prossiga|vai|pode ir|go on)[.!]*$/i.test((text ?? "").trim());
}

/** Last user request that is not a bare "continue" (the real pending request). */
export function pendingUserRequest(userTexts: string[]): string {
  for (let i = userTexts.length - 1; i >= 0; i--) {
    const t = (userTexts[i] ?? "").trim();
    if (t && !isBareContinue(t)) return t;
  }
  return "";
}

/** Repo name from the app name ("SunKAI" → "sunkai"). GitHub rules: [A-Za-z0-9._-], ≤100. */
export function repoNameFrom(title: string): string {
  const base = (title ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/["“”'`]/g, " ")
    .toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").replace(/-{2,}/g, "-");
  return (base.slice(0, 60).replace(/[-.]+$/g, "")) || "vertal-app";
}

/** App name the user wrote ("Integre a SunKAI ao GitHub" → "SunKAI"), else the artifact title. */
export function appNameFrom(request: string, artifactTitle?: string): string {
  const re = /\b([A-Z][\w-]{2,40})\b(?=[^\n]{0,30}\b(?:[Aa]o|[Nn]o|[Pp]ara o|[Tt]o|[Oo]n)\s+[Gg]it ?[Hh]ub\b)/g;
  const skip = /^(?:GitHub|Integre|Integrar|Ligue|Ligar|Conecte|Conectar|Suba|Subir|Envie|Enviar|Crie|Criar|Coloque|Vincule|Link|Connect|Push|Upload|Por|Pode|Quero)$/i;
  for (const m of (request ?? "").matchAll(re)) if (!skip.test(m[1])) return m[1];
  return (artifactTitle ?? "").trim();
}

/** Last app (Dev Code project) noted in the history ("[artefato a2: aplicativo "X", projectId …]"). */
const APP_NOTE_RE = /\[artefato [a-z0-9_-]{1,40}: aplicativo "([^"\n]*)", projectId ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/gi;
export function lastChatApp(texts: string[]): { projectId: string; title: string } | null {
  let last: { projectId: string; title: string } | null = null;
  for (const t of texts) for (const m of (t ?? "").matchAll(APP_NOTE_RE)) last = { title: m[1], projectId: m[2].toLowerCase() };
  return last;
}

/**
 * Deterministic action when the model still ran nothing: export the app of this conversation to a
 * private GitHub repo. It is a write op, so the user still confirms it on the card.
 */
export function githubExportFallback(input: { userTexts: string[]; assistantTexts: string[] }): Record<string, unknown> | null {
  const request = pendingUserRequest(input.userTexts);
  if (!wantsGithubLink(request)) return null;
  const app = lastChatApp([...input.assistantTexts, ...input.userTexts]);
  if (!app) return null;
  return { tool: "github", op: "export_project", projectId: app.projectId, name: repoNameFrom(appNameFrom(request, app.title)) };
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

/** One corrective re-ask, same request (server side). */
export function actionRetryMessage(pending: string): string {
  return [
    "Sua resposta anterior não executou nada: nenhuma ação foi incluída em \"actions\" (texto como \"[artefato …]\" ou \"diga continue\" não executa ferramenta nenhuma).",
    pending ? `Pedido pendente do usuário: «${pending.slice(0, 600)}»` : "",
    "Responda de novo AGORA, só com o JSON {\"reply\",\"actions\"}: inclua em \"actions\" a(s) ferramenta(s) que fazem o pedido. Nunca escreva \"[artefato …]\" e nunca peça para o usuário dizer \"continue\".",
    "Se for impossível sem uma decisão, credencial ou aprovação do usuário, diga em \"reply\" exatamente qual e deixe \"actions\" vazio.",
  ].filter(Boolean).join("\n");
}

/** Extra system rule (allowed users only). */
export const AUTO_CONTINUE_RULES =
  "Continuidade: nunca termine pedindo para o usuário dizer \"continue\" ou \"peça para continuar\" — o Vertal continua sozinho. Se há trabalho a fazer, inclua a ação em \"actions\" agora. Só pare e pergunte quando precisar de uma decisão, aprovação ou credencial do usuário, e diga qual. \"[artefato …]\" no histórico é nota do sistema; você nunca escreve isso na resposta.";

/** Tool line for the chat prompt (allowed users, GitHub in the conversation). */
export const AUTO_CONTINUE_GITHUB_EXPORT_TOOL =
  `- {"tool":"github","op":"export_project","projectId":"uuid do app (o projectId do [artefato …] do histórico)","name":"nome-do-repo"} (ou "repo":"dono/repo" que já existe) → liga/integra/sobe um app desta conversa no GitHub: cria o repositório privado (ou usa o de mesmo nome) e envia os arquivos num commit; o usuário confirma no cartão. É ESTA a ação para "ligar/integrar X ao GitHub".`;

/** Last round of a client loop segment (replaces "Se faltou algo, diga o quê"). */
export const AUTO_CONTINUE_FINAL_ROUND =
  'Este ciclo de ferramentas chegou ao limite. Em "reply", resuma em 1 a 2 frases o que já saiu. Se ainda falta trabalho para cumprir o pedido, inclua as PRÓXIMAS ações em "actions": o Vertal continua sozinho em seguida, sem o usuário pedir. Nunca peça para o usuário dizer "continue".';

/** Fallback text when even the re-ask ran nothing (honest, no "continue"). */
export function noActionReply(pending: string): string {
  return wantsGithubLink(pending)
    ? "Não consegui executar a ligação com o GitHub nesta resposta. Para eu criar o repositório e enviar o app, preciso saber qual app desta conversa você quer ligar (nome ou link do projeto)."
    : "Não consegui executar isso nesta resposta. Me diga o resultado final que você quer (um arquivo, um app, um repositório…) que eu faço direto.";
}

// ---------------------------------------------------------------------------
// History the model sees
// ---------------------------------------------------------------------------

// In the history, real notes always carry an id ("[artefato a2: aplicativo …]", written by the client);
// a note without an id can only have come from the model (fake).
const FAKE_NOTE_NO_ID = /^\s*\[artefato:[^\]\n]*\]\s*$/gim;
function isFakeNoteOnly(text: string): boolean {
  const r = (text ?? "").trim();
  return !!r && /^\s*\[artefato:/im.test(r) && !r.replace(FAKE_NOTE_NO_ID, "").trim();
}

const HISTORY_NOTE = "(nota do sistema: nesta resposta nenhuma ferramenta rodou; o pedido anterior do usuário continua pendente)";

/**
 * Cleans the history window: canned "diga continue" replies and replies that were only fake artifacts
 * become a neutral note (the model stops imitating them); a bare "continue" from the user is expanded so
 * the model knows what to resume.
 */
export function cleanHistoryForModel<T extends { role: string; content: string }>(messages: T[]): T[] {
  const seenUser: string[] = [];
  return messages.map((m) => {
    if (m.role === "assistant") {
      const text = m.content ?? "";
      if (text.trim() === CANNED_CONTINUE_REPLY || isFakeNoteOnly(text)) return { ...m, content: HISTORY_NOTE };
      return m;
    }
    if (m.role === "user") {
      const pending = isBareContinue(m.content) ? pendingUserRequest(seenUser) : "";
      seenUser.push(m.content);
      if (pending) return { ...m, content: `${m.content.trim()} — execute agora, com as ferramentas, o pedido pendente: «${pending.slice(0, 400)}»` };
    }
    return m;
  });
}

// ---------------------------------------------------------------------------
// Prompt budget: keep the github tool when the user just asked for GitHub
// ---------------------------------------------------------------------------

/**
 * chatAgent.ts drops the github tool first when the prompt is over budget (memory, recall, summary and
 * the Vertal AI connectors block fill it). When the pending request IS about GitHub, drop optional
 * context instead. Returns the first prompt that fits with the tool, or null (old behaviour applies).
 */
export function autoContinueGithubFit<C extends { media?: boolean; recall?: string; summary?: string; automatisch?: boolean; huginn?: boolean; fluxosApps?: unknown[] }>(
  ctx: C,
  build: (c: C) => string,
  budget: number,
): string | null {
  const tries: C[] = [
    { ...ctx, media: false },
    { ...ctx, media: false, recall: "" },
    { ...ctx, media: false, recall: "", summary: (ctx.summary ?? "").slice(0, 600) },
    { ...ctx, media: false, recall: "", summary: "", automatisch: false, huginn: false, fluxosApps: [] },
  ];
  for (const t of tries) {
    const p = build(t);
    if (p.length <= budget) return p;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Vibe Code (vibe-code-agent): read budget reached
// ---------------------------------------------------------------------------

/**
 * Appended to the observations when the regular turns (MAX_TURNS) run out while the agent is still
 * reading: it gets ONE extra turn to deliver instead of the run ending with no edits.
 */
export const VIBE_FINAL_NUDGE =
  'Limite de leituras desta execução atingido. Não leia mais nada: entregue AGORA as edições com "final": true usando o que já leu. Se faltar algo que só o usuário sabe, use ask_user com UMA pergunta. Nunca peça para o usuário dizer "continue".';
