// Diagnóstico de saída "vazia" do Vertal Chat (07/12/2026). Puro (sem Deno). Nunca registra texto do usuário nem
// do modelo: só tamanho, finish_reason, chaves do JSON e nomes das ferramentas pedidas.
export interface EmptyDiagInput {
  provider: string;
  model: string;
  content: string;
  finishReason?: string;
  reasoningChars?: number;
  durationMs?: number;
}

export function agentEmptyDiag(r: EmptyDiagInput): string {
  const raw = (r.content ?? "").trim();
  let keys = "-";
  let tools = "-";
  let replyType = "-";
  try {
    const start = raw.indexOf("{");
    const obj = start >= 0 ? JSON.parse(raw.slice(start, raw.lastIndexOf("}") + 1)) : null;
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      keys = Object.keys(obj).slice(0, 8).join("|") || "(none)";
      replyType = obj.reply === undefined ? "missing" : typeof obj.reply === "string" ? (obj.reply.trim() ? "text" : "blank") : typeof obj.reply;
      const acts = Array.isArray(obj.actions) ? obj.actions : [];
      tools = acts.slice(0, 6).map((a: unknown) => (a && typeof a === "object" ? String((a as { tool?: unknown }).tool ?? "?") : typeof a)).join("|") || "(none)";
    }
  } catch {
    keys = "unparsed";
  }
  return `${r.provider}/${r.model} chars=${raw.length} finish=${r.finishReason ?? "?"} reasoning=${r.reasoningChars ?? 0}` +
    ` ms=${r.durationMs ?? "?"} keys=${keys} reply=${replyType} tools=${tools}`;
}
