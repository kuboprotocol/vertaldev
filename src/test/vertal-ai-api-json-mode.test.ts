// Regressão (29/12/2026): a API aceitava response_format json_object e ignorava em silêncio (json: false fixo na cadeia).
// Quem pedia JSON (Dona Maria) recebia texto solto, descartava a resposta e repetia a mesma pergunta para a pessoa.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runApiChain } from "../../supabase/functions/_shared/vertalCodeAi/apiStream";
import { apiJsonModeOn, parseChatRequest, withJsonHint } from "../../supabase/functions/_shared/vertalCodeAi/openaiCompat";
import type { VcaModel } from "../../supabase/functions/_shared/vertalCodeAi/router";

const model = (over: Partial<VcaModel> = {}): VcaModel => ({
  id: "m", label: "Vertal", provider: "gemini", url: "https://x.test/v1/chat/completions", keyEnv: "K", model: "x", cost: "free", vision: false,
  context: 32_000, jsonMode: true, reasoning: false, efforts: ["auto", "low", "high", "max"], price: { in: 0, out: 0 }, ...over,
} as VcaModel);
const req = (rf?: unknown) => parseChatRequest({ model: "vertal-code-ai-fast", messages: [{ role: "user", content: "oi" }], ...(rf === undefined ? {} : { response_format: rf }) }, 4096);

async function sentBody(m: VcaModel, json?: boolean) {
  let body: Record<string, unknown> = {};
  const fake = (async (_u: string, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "{}" } }] })}\n\ndata: [DONE]\n\n`, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  }) as unknown as typeof fetch;
  await runApiChain({ chain: [m], messages: [{ role: "user", content: "oi" }], effort: "low", maxTokens: 50, json }, { env: {}, fetch: fake, log: () => {} });
  return body;
}

describe("Vertal AI API · response_format", () => {
  it("lê json_object e json_schema; sem ele ou com text, nada muda", () => {
    expect(req({ type: "json_object" }).json).toBe(true);
    expect(req({ type: "json_schema", json_schema: {} }).json).toBe(true);
    for (const rf of [undefined, null, { type: "text" }, "json"]) expect(req(rf)).not.toHaveProperty("json");
  });
  it("chega ao modelo que aceita; não vai para o que não aceita nem quando ninguém pediu", async () => {
    expect((await sentBody(model(), true)).response_format).toEqual({ type: "json_object" });
    expect(await sentBody(model({ jsonMode: false }), true)).not.toHaveProperty("response_format");
    expect(await sentBody(model())).not.toHaveProperty("response_format");
  });
  it("garante a palavra JSON no pedido sem mexer em quem já fala dela", () => {
    const plain = [{ role: "user" as const, content: "oi" }];
    expect(withJsonHint(plain)).toHaveLength(2);
    const said = [{ role: "system" as const, content: "Devolva um objeto JSON" }, ...plain];
    expect(withJsonHint(said)).toBe(said);
  });
  it("interruptor: ligado por padrão; false desliga", () => {
    expect(apiJsonModeOn({})).toBe(true);
    expect(apiJsonModeOn({ VERTAL_AI_API_JSON_MODE: "false" })).toBe(false);
  });
  it("o endpoint repassa o modo JSON nos três caminhos sem tools", () => {
    const src = readFileSync("supabase/functions/vertal-ai-api/index.ts", "utf8");
    expect(src.match(/json: jsonMode/g)).toHaveLength(3);
  });
});
