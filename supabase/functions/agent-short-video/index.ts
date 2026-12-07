// Short Video Creator — roteiriza vídeo curto 30s/60s (cena, narração, b-roll).
import { runAgent } from "../_shared/agentRuntime.ts";
import { callLlm } from "../_shared/llm.ts";
import { parseJsonObject } from "../_shared/aiText.ts";

Deno.serve((req) =>
  runAgent("short-video", req, async ({ input }) => {
    const { prompt, duration = 30, platform = "shorts", language = "pt-BR" } =
      input as Record<string, string | number>;
    if (!prompt) throw new Error("missing_prompt");
    const d = [15, 30, 60].includes(Number(duration)) ? Number(duration) : 30;

    const sys = `Você é roteirista de vídeos curtos virais para ${platform}. Retorne JSON estrito: { "title": string, "hook": string, "duration_seconds": number, "scenes": [{ "index": number, "duration_s": number, "voiceover": string, "on_screen_text": string, "b_roll": string, "camera": string }], "cta": string, "hashtags": string[] }. Idioma: ${language}. Duração total: ${d}s.`;
    // Antes: gateway da Lovable (sem chave em produção → sempre falhava). Agora o mesmo LLM dos outros agentes.
    const { content } = await callLlm({
      prefer: "kimi",
      json: true,
      max_tokens: 3000,
      messages: [{ role: "system", content: sys }, { role: "user", content: String(prompt) }],
    });
    const parsed = parseJsonObject(content || "{}");
    if (!Object.keys(parsed).length) throw new Error("empty_ai_output");
    return { output: parsed };
  })
);
