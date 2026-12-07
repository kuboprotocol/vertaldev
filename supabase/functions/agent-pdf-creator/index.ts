// PDF Creator — devolve markdown estruturado pronto para renderização em PDF no cliente.
// O download/render final ocorre no front (mantém edge function leve e sem libs binárias).
import { runAgent } from "../_shared/agentRuntime.ts";
import { callLlm } from "../_shared/llm.ts";

interface PdfInput {
  topic?: string;
  audience?: string;
  style?: "report" | "proposal" | "ebook" | "pitch";
  sections?: number;
  language?: string;
}

const STYLE_PROMPTS: Record<string, string> = {
  report: "Relatório executivo formal, com sumário, dados e conclusões.",
  proposal: "Proposta comercial profissional, com escopo, prazos e investimento.",
  ebook: "E-book didático com capítulos, exemplos e exercícios.",
  pitch: "Pitch deck textual com problema, solução, mercado, tração, time, ask.",
};

Deno.serve((req) =>
  runAgent("pdf-creator", req, async ({ input }) => {
    const { topic, audience = "geral", style = "report", sections = 6, language = "pt-BR" } =
      input as PdfInput;
    if (!topic) throw new Error("invalid_topic");

    const sys = `Você é um redator técnico sênior. Produza um documento ${style} em ${language}.
Estilo: ${STYLE_PROMPTS[style] ?? STYLE_PROMPTS.report}
Público-alvo: ${audience}.
Estruture em exatamente ${Math.min(Math.max(sections, 3), 15)} seções com títulos H1/H2,
listas, callouts e uma conclusão final acionável. Use Markdown puro.`;

    // Antes: gateway da Lovable (sem chave em produção → sempre falhava). Agora o mesmo LLM dos outros agentes.
    const { content: markdown, usage } = await callLlm({
      prefer: "kimi",
      max_tokens: 6000,
      messages: [
        { role: "system", content: sys },
        { role: "user", content: `Tema: ${topic}` },
      ],
    });
    if (!markdown?.trim()) throw new Error("empty_ai_output");

    // Regex tolerante para garantir captura de bullets e listas numeradas em listas aninhadas
    const bulletRegex = /^[ \t]*([*+-]|\d+[.)])[ \t]+(.+)$/gm;
    const bullets = [...markdown.matchAll(bulletRegex)].map(m => m[2].trim());

    return {
      output: {
        format: "markdown",
        style,
        language,
        title: topic,
        markdown,
        extracted_bullets: bullets,
        bullet_count: bullets.length,
        render_hint: "client_pdf",
        usage: usage ?? null,
      },
    };
  })
);
