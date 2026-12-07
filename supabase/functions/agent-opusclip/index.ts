// OpusClip — gera sugestões de cortes virais a partir de transcrição/descrição.
import { runAgent } from "../_shared/agentRuntime.ts";
import { callLlm } from "../_shared/llm.ts";
import { parseJsonObject } from "../_shared/aiText.ts";

Deno.serve((req) =>
  runAgent("opusclip", req, async ({ input }) => {
    const { transcript, videoTitle, count = 5, language = "pt-BR" } = input as Record<string, string | number>;
    if (!transcript) throw new Error("missing_transcript");
    const n = Math.min(Math.max(Number(count) || 5, 1), 15);

    const sys = `Você é um editor especialista em cortes virais. Analise a transcrição e retorne JSON estrito: { "clips": [{ "title": string, "hook": string, "start_seconds": number, "end_seconds": number, "duration_seconds": number, "virality_score": number, "captions_suggestion": string }] } com ${n} clipes. Idioma: ${language}.`;
    const user = `Título: ${videoTitle ?? "—"}\nTranscrição:\n${transcript}`;

    // Antes: gateway da Lovable (sem chave em produção → sempre falhava). Agora o mesmo LLM dos outros agentes.
    const { content } = await callLlm({
      prefer: "kimi",
      json: true,
      max_tokens: 3000,
      messages: [{ role: "system", content: sys }, { role: "user", content: user }],
    });
    const parsed = parseJsonObject(content || "{}");
    if (!Object.keys(parsed).length) throw new Error("empty_ai_output");
    return { output: parsed };
  })
);
