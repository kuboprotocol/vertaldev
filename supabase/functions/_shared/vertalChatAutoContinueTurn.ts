// Vertal Chat auto-continue: the server-side step of one agent round (creative-router).
// Kept out of creative-router/index.ts so the engine only gets single, tagged lines (engine guard).
// Only called for users allowed by VERTAL_CHAT_AUTOCONTINUE_* (see vertalChatAutoContinue.ts).
import { formatToolResults, parseAgentAction, parseAgentOutput, type AgentAction, type ToolResult } from "./chatAgent.ts";
import {
  AUTO_CONTINUE_FINAL_ROUND,
  actionRetryMessage,
  githubExportFallback,
  hasFakeArtifact,
  needsActionRetry,
  noActionReply,
  pendingUserRequest,
  stripContinueAsks,
} from "./vertalChatAutoContinue.ts";

type Turn = { reply: string; actions: AgentAction[] };
type Msg = { role: "assistant" | "user"; content: string };

/** Tool results for the last round of a client segment: "next actions, Vertal continues", not "say what's missing". */
export function formatToolResultsAutoContinue(results: ToolResult[]): string {
  const lines = formatToolResults(results, { final: false }).split("\n\n");
  const i = lines.findIndex((l) => l.startsWith('Agora responda ao usuário em "reply"'));
  if (i >= 0) lines[i] = AUTO_CONTINUE_FINAL_ROUND;
  else lines.push(AUTO_CONTINUE_FINAL_ROUND);
  return lines.join("\n\n");
}

/**
 * A round that claims work but ran nothing gets ONE re-ask (same request), then the deterministic
 * GitHub export for "link <app> to GitHub", then an honest reply. "Say continue" sentences and fake
 * "[artefato …]" lines are always removed. When new actions are not allowed (plan synthesis, last
 * round for an old client), only the text is cleaned.
 */
export async function autoContinueTurn<T extends Turn>(input: {
  turn: T;
  allowNewActions: boolean;
  rawContent: string;
  userTexts: string[];
  assistantTexts: string[];
  reask: (extra: Msg[]) => Promise<string>;
  log?: (msg: string) => void;
}): Promise<T> {
  let turn: T = input.turn;
  const pending = pendingUserRequest(input.userTexts);
  if (input.allowNewActions && needsActionRetry(turn)) {
    try {
      const raw = await input.reask([{ role: "assistant", content: input.rawContent }, { role: "user", content: actionRetryMessage(pending) }]);
      const again = parseAgentOutput(raw).turn;
      if (again.actions.length) {
        input.log?.(`auto-continue: nova tentativa trouxe ${again.actions.length} ação(ões)`);
        turn = { ...turn, ...again };
      }
    } catch (e) {
      input.log?.(`auto-continue: nova tentativa falhou: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!turn.actions.length) {
      const fb = githubExportFallback({ userTexts: input.userTexts, assistantTexts: input.assistantTexts });
      const action = fb ? parseAgentAction(fb) : null;
      if (action) {
        input.log?.("auto-continue: github export_project determinístico");
        turn = { ...turn, reply: "Vou criar o repositório privado no seu GitHub e enviar os arquivos do app. Confirme no cartão.", actions: [action] };
      }
    }
  }
  const cleaned = stripContinueAsks(turn.reply);
  if (cleaned !== turn.reply || hasFakeArtifact(turn.reply)) {
    const fallback = turn.actions.length ? "Fazendo agora." : input.allowNewActions ? noActionReply(pending) : "Parei aqui com o que já saiu acima.";
    turn = { ...turn, reply: cleaned || fallback };
  }
  return turn;
}
