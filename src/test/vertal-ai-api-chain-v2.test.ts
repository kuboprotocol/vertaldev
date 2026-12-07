// Regressão (07/12/2026): a Vertal AI API dava 503 em série ("cadeia esgotada: vca-code-free:429, …") porque
// usava o ambiente cru (sem VERTAL_GPU_CONFIG / chaves grátis do cofre) e só tinha OpenRouter grátis; cada
// tentativa esperava até 90 s (a paga nunca chegava), a LLM própria quebrava (SyntaxError: resposta em stream
// lida como JSON), stream=true era um bloco único e o texto vinha com "\n\n" no começo.
import { describe, expect, it } from "vitest";
import {
  apiChainV2On,
  attemptTimeouts,
  cleanLeading,
  createLeadingCleaner,
  orderApiChain,
  PAID_RESERVE_MS,
  providerMaxTokens,
  REASONING_FLOOR_TOKENS,
  runApiChain,
} from "../../supabase/functions/_shared/vertalCodeAi/apiStream";
import { sseDelta, sseEnd, sseRole } from "../../supabase/functions/_shared/vertalCodeAi/openaiCompat";
import { buildChain, expandVcaEnv, type VcaModel } from "../../supabase/functions/_shared/vertalCodeAi/router";

function model(over: Partial<VcaModel>): VcaModel {
  return {
    id: "m",
    label: "Vertal",
    provider: "openrouter",
    url: "https://x.test/v1/chat/completions",
    keyEnv: "K",
    model: "x",
    cost: "free",
    vision: false,
    context: 32_000,
    jsonMode: true,
    reasoning: false,
    efforts: ["auto", "low", "high", "max"],
    ...over,
  };
}

const sse = (pieces: Array<Record<string, unknown>>) =>
  new Response(pieces.map((p) => `data: ${JSON.stringify(p)}\n\n`).join("") + "data: [DONE]\n\n", {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
const delta = (content: string) => ({ choices: [{ delta: { content } }] });

describe("Vertal AI API · cadeia v2", () => {
  it("ambiente expandido traz Ollama Cloud, Cerebras e a paga para a cadeia (antes: só OpenRouter grátis)", () => {
    const raw = {
      OPENROUTER_API_KEY: "o",
      DEEPSEEK_API_KEY: "d",
      VERTAL_CODE_AI_ALLOW_PAID: "true",
      VERTAL_CEREBRAS_KEY: "c",
      VERTAL_OLLAMA_CLOUD_KEY: "k",
      VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_OLLAMA_CLOUD_URL: "https://ollama.com", VERTAL_OLLAMA_URL_2: "https://gpu.test", VERTAL_OLLAMA_TOKEN_2: "t" }),
    };
    const providers = (env: Record<string, string>) => new Set(buildChain(env, { effort: "auto", promptTokens: 50 }).map((m) => m.provider));
    expect(providers(raw).has("ollama_cloud")).toBe(false); // o bug: ambiente cru
    const p = providers(expandVcaEnv({ ...raw, VERTAL_GEMINI_KEY: "g" }) as Record<string, string>);
    for (const x of ["ollama", "ollama_cloud", "cerebras", "gemini", "deepseek"]) expect(p.has(x)).toBe(true);
  });

  it("kill switch VERTAL_AI_API_CHAIN_V2: padrão ligado; 'false' (avulso ou no VERTAL_GPU_CONFIG) desliga", () => {
    expect(apiChainV2On({})).toBe(true);
    expect(apiChainV2On({ VERTAL_AI_API_CHAIN_V2: "false" })).toBe(false);
    expect(apiChainV2On({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_AI_API_CHAIN_V2: "false" }) })).toBe(false);
  });

  it("fast põe os grátis rápidos primeiro e tira a VM CPU; VM só entra em stream curto", () => {
    const vm = model({ id: "vca-self-hosted", provider: "ollama", cost: "self_hosted", budget: { firstTokenMs: 1, totalMs: 75_000, maxInputTokens: 1500, maxOutputTokens: 1024 } });
    const gpu = model({ id: "vca-self-hosted-2", provider: "ollama", cost: "self_hosted", budget: { firstTokenMs: 1, totalMs: 75_000, maxInputTokens: 9000, maxOutputTokens: 2048 } });
    const cloud = model({ id: "vca-ollama-fast", provider: "ollama_cloud", cost: "paid" });
    const cer = model({ id: "vca-veloz-free", provider: "cerebras" });
    const orf = model({ id: "vca-code-free" });
    const ds = model({ id: "vca-turbo-direct", provider: "deepseek", cost: "paid" });
    const chain = [vm, gpu, cloud, cer, orf, ds];
    expect(orderApiChain(chain, "low").map((m) => m.id)).toEqual(["vca-veloz-free", "vca-ollama-fast", "vca-code-free", "vca-self-hosted-2", "vca-turbo-direct"]);
    expect(orderApiChain(chain, "auto").map((m) => m.id)).toEqual(["vca-self-hosted-2", "vca-ollama-fast", "vca-veloz-free", "vca-code-free", "vca-turbo-direct"]);
    expect(orderApiChain(chain, "auto", { stream: true, maxTokens: 300 })[0].id).toBe("vca-self-hosted");
  });

  it("prazo de cada tentativa deixa reserva para a paga (antes: 90 s por grátis)", () => {
    const ds = model({ id: "ds", provider: "deepseek", cost: "paid" });
    const t = attemptTimeouts(model({}), 120_000, [ds], "auto");
    expect(t.firstMs).toBeLessThanOrEqual(15_000);
    expect(t.totalMs).toBeLessThanOrEqual(120_000 - PAID_RESERVE_MS);
    expect(attemptTimeouts(ds, 100_000, [], "auto").totalMs).toBeGreaterThan(90_000);
  });

  it("limpa '\\n\\n' e <think> do começo, inclusive picado em pedaços", () => {
    expect(cleanLeading("\n\nOlá")).toBe("Olá");
    expect(cleanLeading("<think>x</think>\n Oi")).toBe("Oi");
    const c = createLeadingCleaner();
    expect([c("\n"), c("\n<thi"), c("nk>a</th"), c("ink>\nO"), c("i\n\nfim")].join("")).toBe("Oi\n\nfim");
  });

  it("429 → pula; 1º pedaço → stream real com cada trecho na hora; uso vem do provedor", async () => {
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      if (url.includes("a.test")) return new Response("{}", { status: 429 });
      return sse([delta("\n\nOl"), delta("á, "), delta("mundo"), { choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 7, completion_tokens: 3 } }]);
    }) as unknown as typeof fetch;
    const got: string[] = [];
    const r = await runApiChain(
      { chain: [model({ id: "a", url: "https://a.test" }), model({ id: "b", url: "https://b.test", provider: "cerebras" })], messages: [{ role: "user", content: "oi" }], effort: "auto", maxTokens: 50, onDelta: (t) => got.push(t) },
      { env: {}, fetch: fake, log: () => {} },
    );
    expect(calls.length).toBe(2);
    expect(got).toEqual(["Ol", "á, ", "mundo"]);
    expect(r.raw).toBe("Olá, mundo");
    expect(r.model.id).toBe("b");
    expect(r.usage).toMatchObject({ promptTokens: 7, completionTokens: 3, estimated: false });
  });

  it("LLM própria em stream não quebra mais com SyntaxError; resposta vazia (só raciocínio) pula", async () => {
    const own = model({ id: "vca-self-hosted-2", provider: "ollama", cost: "self_hosted", budget: { firstTokenMs: 1, totalMs: 75_000, maxInputTokens: 9000, maxOutputTokens: 2048 } });
    const fake = (async (url: string) =>
      url.includes("empty") ? sse([{ choices: [{ delta: { reasoning: "pensando" } }] }, { choices: [{ delta: {}, finish_reason: "length" }] }]) : sse([delta("ok")])) as unknown as typeof fetch;
    const r = await runApiChain(
      { chain: [model({ id: "e", url: "https://empty.test", provider: "cerebras" }), own], messages: [{ role: "user", content: "oi" }], effort: "auto", maxTokens: 50 },
      { env: {}, fetch: fake, log: () => {} },
    );
    expect(r.model.id).toBe("vca-self-hosted-2");
    expect(r.trail[0]).toMatch(/^e:vazio/);
  });

  it("silêncio além do prazo do 1º sinal → próximo modelo (não espera 90 s)", async () => {
    const fake = ((url: string, init: RequestInit) =>
      url.includes("slow")
        ? new Promise((_, rej) => init.signal?.addEventListener("abort", () => rej(new DOMException("t", "TimeoutError"))))
        : Promise.resolve(sse([delta("rápido")]))) as unknown as typeof fetch;
    const t0 = Date.now();
    const r = await runApiChain(
      { chain: [model({ id: "s", url: "https://slow.test" }), model({ id: "f", url: "https://fast.test", provider: "deepseek", cost: "paid" })], messages: [{ role: "user", content: "oi" }], effort: "low", maxTokens: 50, budgetMs: 40_000 },
      { env: {}, fetch: fake, log: () => {} },
    );
    expect(r.raw).toBe("rápido");
    expect(Date.now() - t0).toBeLessThan(9_500);
  }, 15_000);

  it("SSE no formato OpenAI: papel, deltas e fim com usage + [DONE]", () => {
    const meta = { id: "chatcmpl-vtl-1", model: "vertal-code-ai", created: 1 };
    const out = sseRole(meta) + sseDelta(meta, "a") + sseEnd(meta, "stop", 3, 1, 0.01);
    const lines = out.split("\n\n").filter(Boolean);
    expect(lines.at(-1)).toBe("data: [DONE]");
    const end = JSON.parse(lines.at(-2)!.slice(6));
    expect(end.choices[0].finish_reason).toBe("stop");
    expect(end.usage.total_tokens).toBe(4);
    expect(JSON.parse(lines[1].slice(6)).choices[0].delta.content).toBe("a");
  });

  it("max_tokens pequeno não deixa modelo que pensa voltar vazio: piso ao provedor e corte visível no max_tokens", async () => {
    const cer = model({ id: "c", provider: "cerebras", maxOutputTokens: 8_000 });
    expect(providerMaxTokens(cer, 30)).toBe(REASONING_FLOOR_TOKENS);
    expect(providerMaxTokens(model({ provider: "deepseek", cost: "paid" }), 30)).toBe(30);
    let sent = 0;
    const fake = (async (_url: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body)).max_tokens;
      return sse([delta("a".repeat(30)), delta("b".repeat(30)), delta("c".repeat(30))]);
    }) as unknown as typeof fetch;
    const got: string[] = [];
    const r = await runApiChain({ chain: [cer], messages: [{ role: "user", content: "oi" }], effort: "auto", maxTokens: 10, onDelta: (t) => got.push(t) }, { env: {}, fetch: fake, log: () => {} });
    expect(sent).toBe(REASONING_FLOOR_TOKENS);
    expect(r.raw.length).toBe(40);
    expect(got.join("")).toBe(r.raw);
    expect(r.finishReason).toBe("length");
  });

  it("GPU própria fria (sem 1º token) não entra em castigo; a VM CPU entra", async () => {
    const budget = { firstTokenMs: 1, totalMs: 60_000, maxInputTokens: 9000, maxOutputTokens: 2048 };
    const gpu = model({ id: "vca-self-hosted-2", provider: "ollama", cost: "self_hosted", budget });
    const ok = model({ id: "ok", url: "https://ok.test", provider: "gemini" });
    const fake = ((url: string, init: RequestInit) =>
      url.includes("ok.test")
        ? Promise.resolve(sse([delta("oi")]))
        : new Promise((_, rej) => init.signal?.addEventListener("abort", () => rej(new DOMException("t", "TimeoutError"))))) as unknown as typeof fetch;
    const cooldown = new Map<string, number>();
    const r = await runApiChain({ chain: [gpu, ok], messages: [{ role: "user", content: "oi" }], effort: "auto", maxTokens: 50, budgetMs: 60_000 }, { env: {}, fetch: fake, cooldown, log: () => {} });
    expect(r.model.id).toBe("ok");
    expect(cooldown.has("vca-self-hosted-2")).toBe(false);
  }, 20_000);
});
