// LOUCA (Crazy Woman Chat) · ação "louca" da edge function vertal-code-ai (sem função nova, sem segredo novo,
// sem migração). Lógica pura com dependências injetadas (LLM, leitura do saldo), testada no Vitest.
// Não cobra créditos, não envia nada, não compra nada, não liga para ninguém.
//
//   {action:"louca", op:"status"}                                         → {enabled, modes, moods, credit}
//   {action:"louca", op:"chat", messages[], mode?, mood?, humor?, sarcasm?, lang?, ownerName?}
//                                                                         → {reply, mode, mood, serious, credit, model}
//   Com VERTAL_LOUCA_VIBECODE_* ligado: status traz vibeCode:true; um pedido de construir app/site/jogo/código (ou
//   vibe:true, o botão "Vibe Code") volta SEM chamar o modelo, com a fala dela e handoff:{prompt, lang}. O navegador
//   então chama o Vibe Code de sempre (créditos de sempre). Desligado: nada muda.
//   Com VERTAL_LOUCA_FILES_* (+ VERTAL_CHAT_FILES_*) ligado: status traz files:true e chat aceita files:[ids] — os
//   anexos do "+" (mesmo "Meus arquivos" do Vertal Chat). O texto deles entra como DADOS na última mensagem.
//   Com VERTAL_LOUCA_NAVIGATOR_* ligado: status traz navigator:true; se a tela manda navigator:true (mostra o cartão),
//   um pedido de navegar ("/navegar …", "abra example.com e …") volta SEM chamar o modelo, com a fala dela e
//   navigator:{task, url?, lang}. A tela então roda o Vertal Navigator de sempre (minutos de sempre). Desligado: nada muda.
import { isLoucaNavigatorEnabled, loucaBrowseAsk, loucaBrowseLang, loucaBrowseLine } from "./navigator.ts";
import { isLoucaVibeEnabled, loucaHandoffLine, loucaVibeLang, looksBuildRequest } from "./vibe.ts";
import { looksGameRequest } from "../gameAgent/core.ts"; // GAME_AGENTS
import { isLoucaEnabled, type LoucaEnv, lowCreditRatios } from "./config.ts";
import { cleanFileIds } from "./files.ts";
import {
  cleanOwnerName, isMode, isMood, level, LOUCA_MODES, LOUCA_MOODS, LOUCA_TOPUP_URL, type LoucaMood, looksCrisis,
  looksSerious, loucaSystemPrompt, lowCreditLevel, lowCreditNotice,
} from "./persona.ts";

export interface LoucaMsg { role: "system" | "user" | "assistant"; content: string }
export interface LoucaLlm {
  (messages: LoucaMsg[], opts: { maxTokens: number; timeoutMs: number; serious: boolean }): Promise<{ content: string; label?: string }>;
}
export interface LoucaCredits { balance: number | null; reference: number | null }
export interface LoucaDeps {
  env: LoucaEnv;
  userId: string | null;
  llm: LoucaLlm;
  /** Só leitura do saldo existente. Falha = null (o chat segue normal, sem aviso). */
  credits?: () => Promise<LoucaCredits | null>;
  /** Anexos do "+" (Vertal Chat · Arquivos). Ausente = desligado para esta conta. */
  files?: { context: (ids: string[]) => Promise<{ text: string; files: number }> };
  /** Sorteio do humor quando a pessoa não escolhe (testável). */
  random?: () => number;
  /** GAME_AGENTS: agente de jogos liberado para a LOUCA nesta conta (flag VERTAL_GAME_AGENT_* + allowlist da LOUCA). Ausente = passagem de sempre. */
  gameAgent?: boolean;
}
export interface LoucaResult { status: number; body: Record<string, unknown> }

const MAX_TURNS = 16;
const MAX_CHARS = 4000;
const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const langOf = (v: unknown) => (typeof v === "string" && /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(v) ? v : null);

/** Histórico vindo do navegador: só user/assistant, texto curto, últimas MAX_TURNS mensagens. */
export function cleanHistory(raw: unknown): LoucaMsg[] {
  if (!Array.isArray(raw)) return [];
  const out: LoucaMsg[] = [];
  for (const m of raw.slice(-MAX_TURNS)) {
    const r = (m as Record<string, unknown>)?.role;
    const c = s((m as Record<string, unknown>)?.content, MAX_CHARS);
    if ((r === "user" || r === "assistant") && c) out.push({ role: r, content: c });
  }
  return out;
}

/** Tira prefixos de papel que alguns modelos repetem ("LOUCA:", "Assistant:"). */
export function cleanReply(t: string): string {
  return t.replace(/^\s*(louca|assistant|assistente)\s*:\s*/i, "").trim().slice(0, 12_000);
}

async function creditState(deps: LoucaDeps, lang: string | null) {
  let c: LoucaCredits | null = null;
  try {
    c = deps.credits ? await deps.credits() : null;
  } catch {
    c = null;
  }
  const state = lowCreditLevel(c?.balance ?? null, c?.reference ?? null, lowCreditRatios(deps.env));
  return lowCreditNotice(state, lang, LOUCA_TOPUP_URL);
}

export async function handleLouca(body: Record<string, unknown>, deps: LoucaDeps): Promise<LoucaResult> {
  if (!isLoucaEnabled(deps.env, deps.userId)) return { status: 404, body: { error: "not_found" } };
  const op = s(body.op, 20) || "status";
  const lang = langOf(body.lang);

  if (op === "status") {
    const vibeCode = isLoucaVibeEnabled(deps.env, deps.userId);
    const navigator = isLoucaNavigatorEnabled(deps.env, deps.userId);
    return { status: 200, body: { enabled: true, modes: LOUCA_MODES, moods: LOUCA_MOODS, credit: await creditState(deps, lang), ...(vibeCode ? { vibeCode: true } : {}), ...(vibeCode && deps.gameAgent ? { gameAgent: true } : {}), // GAME_AGENTS
      ...(deps.files ? { files: true } : {}), ...(navigator ? { navigator: true } : {}) } };
  }
  if (op !== "chat") return { status: 400, body: { error: "unknown_op" } };

  const history = cleanHistory(body.messages);
  const last = [...history].reverse().find((m) => m.role === "user");
  if (!last) return { status: 400, body: { error: "missing_message" } };

  const mode = isMode(body.mode) ? body.mode : "crazy";
  const crisis = looksCrisis(last.content);
  const serious = mode === "professional" || crisis || looksSerious(last.content);
  const rnd = deps.random ?? Math.random;
  const mood: LoucaMood | null = mode === "professional" || crisis
    ? null
    : isMood(body.mood) ? body.mood : LOUCA_MOODS[Math.floor(rnd() * LOUCA_MOODS.length) % LOUCA_MOODS.length];

  const fileIds = deps.files ? cleanFileIds(body.files) : [];
  // LOUCA → navegador na nuvem: só quando a tela mostra o cartão (navigator:true). Crise, anexos e o botão Vibe Code nunca.
  const browse = !crisis && body.navigator === true && body.vibe !== true && !fileIds.length && isLoucaNavigatorEnabled(deps.env, deps.userId)
    ? loucaBrowseAsk(last.content) : null;
  if (browse) {
    const blang = loucaBrowseLang(last.content, lang);
    const credit = await creditState(deps, lang);
    return {
      status: 200,
      body: {
        reply: loucaBrowseLine(mode, blang), mode, mood, serious: false, crisis: false, credit, model: null,
        navigator: { task: browse.task, ...(browse.url ? { url: browse.url } : {}), lang: blang },
      },
    };
  }
  // LOUCA → Vibe Code: pedido de construir (ou o botão) vira passagem para o Vibe Code, na voz dela. Crise nunca.
  // Com anexos, só o botão manda para o Vibe Code (ela lê o arquivo e responde; "faz um resumo deste app" não vira build).
  if (!crisis && isLoucaVibeEnabled(deps.env, deps.userId) && (body.vibe === true || (!fileIds.length && looksBuildRequest(last.content)))) {
    const vlang = loucaVibeLang(last.content, lang);
    const credit = await creditState(deps, lang);
    return {
      status: 200,
      body: {
        reply: loucaHandoffLine(mode, vlang, rnd), mode, mood, serious: false, crisis: false, credit, model: null,
        handoff: { prompt: last.content, lang: vlang, ...(deps.gameAgent && looksGameRequest(last.content) ? { game: true } : {}) }, // GAME_AGENTS: jogo → agente de jogos (Game Kit + self-test)
      },
    };
  }

  const system = loucaSystemPrompt({
    mode,
    humor: level(body.humor, 60),
    sarcasm: level(body.sarcasm, 50),
    mood,
    lang,
    serious,
    crisis,
    ownerName: cleanOwnerName(body.ownerName) || null,
  });

  // Saldo lido ANTES de responder: a LOUCA avisa, mas nunca corta a resposta no meio (ela não cobra nada).
  const credit = await creditState(deps, lang);
  // Anexos: o texto entra como DADOS na última mensagem do dono (depois do corte de 4000 caracteres do histórico).
  let filesUsed = 0;
  let convo = history;
  if (fileIds.length && deps.files) {
    try {
      const ctx = await deps.files.context(fileIds);
      if (ctx.text) {
        filesUsed = ctx.files;
        const at = history.lastIndexOf(last);
        convo = history.map((m, i) => (i === at ? { ...m, content: `${m.content}\n\n${ctx.text}` } : m));
      }
    } catch {
      filesUsed = 0; // sem anexos agora: ela responde só com o texto
    }
  }
  const r = await deps.llm([{ role: "system", content: system }, ...convo], {
    maxTokens: serious ? 2400 : filesUsed ? 1600 : 900,
    timeoutMs: serious ? 90_000 : filesUsed ? 60_000 : 45_000,
    serious,
  });
  const reply = cleanReply(r.content ?? "");
  if (!reply) return { status: 502, body: { error: "louca_empty" } };
  return { status: 200, body: { reply, mode, mood, serious, crisis, credit, model: r.label ?? null, ...(filesUsed ? { filesRead: filesUsed } : {}) } };
}
