// Regressão (29/12/2026): o Gemini só aproveita uma mensagem system. Com a marca + as instruções do cliente + os dados
// em mensagens separadas, quase tudo se perdia e a Dona Maria respondia sem persona, sem formato e sem memória.
import { describe, expect, it } from "vitest";
import { requestBody, type VcaChatMessage, type VcaModel } from "../../supabase/functions/_shared/vertalCodeAi/router";
import { toolRequestBody } from "../../supabase/functions/_shared/vertalCodeAi/tools";

const model = (provider: string) => ({ id: "m", label: "Vertal", provider, model: "x", cost: "free", vision: true, jsonMode: true } as unknown as VcaModel);
const messages: VcaChatMessage[] = [
  { role: "system", content: "marca" },
  { role: "system", content: "instruções" },
  { role: "user", content: "oi" },
  { role: "assistant", content: "olá" },
  { role: "system", content: [{ type: "text", text: "tela" }] },
  { role: "user", content: [{ type: "text", text: "veja" }, { type: "image_url", image_url: { url: "https://x.test/a.jpg" } }] },
];
const opts = { effort: "low" as const, json: true, maxTokens: 50 };
const joined = [{ role: "system", content: "marca\n\ninstruções\n\ntela" }, messages[2], messages[3], messages[5]];

describe("Gemini recebe uma mensagem system só", () => {
  it("junta todas na ordem e mantém a conversa e a foto", () => {
    expect(requestBody(model("gemini"), messages, opts).messages).toEqual(joined);
  });
  it("vale também para o caminho com tools", () => {
    expect(toolRequestBody(model("gemini"), messages, { tools: [] } as never, { maxTokens: 50 }).messages).toEqual(joined);
  });
  it("não mexe nos outros provedores nem em quem já manda uma só", () => {
    expect(requestBody(model("cerebras"), messages, opts).messages).toBe(messages);
    const one = messages.slice(1, 3);
    expect(requestBody(model("gemini"), one, opts).messages).toBe(one);
  });
});
