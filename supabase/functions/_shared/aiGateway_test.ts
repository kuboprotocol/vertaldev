import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  cacheKey,
  compressContext,
  estimateCostUsd,
  GatewayError,
  inferTaskKind,
  providerChain,
  resolveTier,
  runGateway,
  type GatewayCache,
  type Msg,
} from "./aiGateway.ts";

const ENV: Record<string, string> = { DEEPSEEK_API_KEY: "ds", OPENROUTER_API_KEY: "or" };
const env = (k: string) => ENV[k];
const noSleep = () => Promise.resolve();

function okResponse(content: string, usage = { prompt_tokens: 1000, completion_tokens: 500 }) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }], usage }), { status: 200 });
}

function memoryCache(): GatewayCache & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    get: (k) => Promise.resolve(store.get(k) ?? null),
    set: (k, v) => { store.set(k, v); return Promise.resolve(); },
  };
}

Deno.test("inferTaskKind classifica pedidos comuns", () => {
  assertEquals(inferTaskKind("Crie a arquitetura de um marketplace"), "architecture");
  assertEquals(inferTaskKind("Monte um plano passo a passo"), "plan");
  assertEquals(inferTaskKind("Esse botão não funciona, deu erro"), "debug");
  assertEquals(inferTaskKind("Escreva um componente React de login"), "code");
  assertEquals(inferTaskKind("Faça um post para o Instagram"), "marketing");
  assertEquals(inferTaskKind("Escreva o README do projeto"), "docs");
  assertEquals(inferTaskKind("oi, tudo bem?"), "chat");
});

Deno.test("resolveTier: barato por padrão, pro só onde precisa", () => {
  assertEquals(resolveTier("chat", "qualquer coisa"), "flash");
  assertEquals(resolveTier("marketing", "x".repeat(5000)), "flash");
  assertEquals(resolveTier("plan", "curto"), "pro");
  assertEquals(resolveTier("code", "ajuste a cor do botão"), "flash");
  assertEquals(resolveTier("code", "refatore toda a arquitetura de dados"), "pro");
});

Deno.test("providerChain: DeepSeek oficial primeiro, Groq só no flash", () => {
  const all = (k: string) => ({ DEEPSEEK_API_KEY: "a", OPENROUTER_API_KEY: "b", GROQ_API_KEY: "c" } as Record<string, string>)[k];
  assertEquals(providerChain("flash", all).map((p) => p.name), ["deepseek_official", "openrouter_deepseek", "groq_llama"]);
  assertEquals(providerChain("pro", all).map((p) => p.name), ["deepseek_official", "openrouter_deepseek"]);
  assertEquals(providerChain("pro", all)[0].model, "deepseek-reasoner");
  assertEquals(providerChain("flash", () => undefined), []);
});

Deno.test("compressContext mantém system e as mensagens mais recentes", () => {
  const msgs: Msg[] = [
    { role: "system", content: "S" },
    { role: "user", content: "a".repeat(500) },
    { role: "assistant", content: "b".repeat(500) },
    { role: "user", content: "c".repeat(300) },
  ];
  const { messages, dropped } = compressContext(msgs, 900);
  assertEquals(messages[0], { role: "system", content: "S" });
  assertEquals(messages.at(-1)?.content, "c".repeat(300));
  assertEquals(dropped, 1);
  assert(messages.reduce((n, m) => n + m.content.length, 0) <= 900);
});

Deno.test("compressContext corta a última mensagem gigante no meio", () => {
  const { messages } = compressContext([{ role: "user", content: "x".repeat(10_000) }], 1000);
  assert(messages[0].content.length <= 1000);
  assert(messages[0].content.includes("omitido"));
});

Deno.test("estimateCostUsd usa a tabela de preços", () => {
  assertEquals(estimateCostUsd("deepseek-chat", { prompt_tokens: 1_000_000, completion_tokens: 0 }), 0.27);
  assertEquals(estimateCostUsd("modelo-desconhecido", { prompt_tokens: 10 }), 0);
  assertEquals(estimateCostUsd("deepseek-chat", null), 0);
});

Deno.test("cacheKey é estável e muda com o conteúdo", async () => {
  const m: Msg[] = [{ role: "user", content: "oi" }];
  assertEquals(await cacheKey("docs", "deepseek-chat", m, false), await cacheKey("docs", "deepseek-chat", m, false));
  assert(await cacheKey("docs", "deepseek-chat", m, false) !== await cacheKey("docs", "deepseek-chat", m, true));
});

Deno.test("runGateway: sucesso no primeiro provedor com custo e tentativas", async () => {
  const calls: string[] = [];
  const res = await runGateway(
    { messages: [{ role: "user", content: "oi" }] },
    { env, sleep: noSleep, fetch: (url) => { calls.push(String(url)); return Promise.resolve(okResponse("olá")); } },
  );
  assertEquals(res.content, "olá");
  assertEquals(res.kind, "chat");
  assertEquals(res.tier, "flash");
  assertEquals(res.provider, "deepseek_official");
  assertEquals(res.attempts, ["deepseek_official:ok"]);
  assert(res.costUsd > 0);
  assertEquals(calls.length, 1);
});

Deno.test("runGateway: 503 → retry → próximo provedor", async () => {
  const seq = [new Response("x", { status: 503 }), new Response("x", { status: 503 }), okResponse("via openrouter")];
  const res = await runGateway(
    { messages: [{ role: "user", content: "oi" }] },
    { env, sleep: noSleep, fetch: () => Promise.resolve(seq.shift()!) },
  );
  assertEquals(res.provider, "openrouter_deepseek");
  assertEquals(res.attempts, ["deepseek_official:503", "deepseek_official:503", "openrouter_deepseek:ok"]);
});

Deno.test("runGateway: 401 no oficial pula para o próximo sem retry", async () => {
  const seq = [new Response("x", { status: 401 }), okResponse("ok")];
  const res = await runGateway(
    { messages: [{ role: "user", content: "oi" }] },
    { env, sleep: noSleep, fetch: () => Promise.resolve(seq.shift()!) },
  );
  assertEquals(res.attempts, ["deepseek_official:401", "openrouter_deepseek:ok"]);
});

Deno.test("runGateway: 400 (pedido inválido) não troca de provedor", async () => {
  const err = await assertRejects(
    () => runGateway(
      { messages: [{ role: "user", content: "oi" }] },
      { env, sleep: noSleep, fetch: () => Promise.resolve(new Response("bad", { status: 400 })) },
    ),
    GatewayError,
  );
  assertEquals(err.attempts, ["deepseek_official:400"]);
});

Deno.test("runGateway: sem chave de provedor → 503 claro", async () => {
  const err = await assertRejects(
    () => runGateway({ messages: [{ role: "user", content: "oi" }] }, { env: () => undefined }),
    GatewayError,
  );
  assertEquals(err.status, 503);
  assertEquals(err.message, "missing_secret:DEEPSEEK_API_KEY");
});

Deno.test("runGateway: cache só para tarefas determinísticas", async () => {
  const cache = memoryCache();
  let calls = 0;
  const deps = { env, sleep: noSleep, cache, fetch: () => { calls++; return Promise.resolve(okResponse("doc")); } };
  const req = { kind: "docs" as const, messages: [{ role: "user" as const, content: "resuma" }] };
  const first = await runGateway(req, deps);
  const second = await runGateway(req, deps);
  assertEquals(first.cached, false);
  assertEquals(second.cached, true);
  assertEquals(second.costUsd, 0);
  assertEquals(calls, 1);

  await runGateway({ kind: "chat", messages: [{ role: "user", content: "oi" }] }, deps);
  await runGateway({ kind: "chat", messages: [{ role: "user", content: "oi" }] }, deps);
  assertEquals(calls, 3);
});

Deno.test("runGateway: deepseekOnly não cai para outro provedor", async () => {
  const calls: string[] = [];
  const err = await assertRejects(
    () => runGateway(
      { deepseekOnly: true, messages: [{ role: "user", content: "oi" }] },
      { env, sleep: noSleep, fetch: (url) => { calls.push(String(url)); return Promise.resolve(new Response("x", { status: 503 })); } },
    ),
    GatewayError,
  );
  assertEquals(err.attempts, ["deepseek_official:503", "deepseek_official:503"]);
  assert(calls.every((u) => u.includes("api.deepseek.com")));
});

// ─── Cadeia escolhida pelo roteador + Claude ────────────────────────────

function claudeResponse(text: string, stop = "end_turn") {
  return new Response(
    JSON.stringify({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-haiku-5-5",
      content: [{ type: "text", text }],
      stop_reason: stop,
      stop_sequence: null,
      usage: { input_tokens: 1000, output_tokens: 200 },
    }),
    { status: 200, headers: { "content-type": "application/json", "request-id": "req_1" } },
  );
}

const ROUTED = [
  { name: "claude-haiku-5-5", url: "https://api.anthropic.com/v1/messages", key: "ak", model: "claude-haiku-5-5", api: "anthropic" as const, effort: "medium" as const },
  { name: "deepseek-chat", url: "https://api.deepseek.com/chat/completions", key: "ds", model: "deepseek-chat" },
];

Deno.test("cadeia do roteador: chama o Claude pela Messages API, sem temperature", async () => {
  const seen: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    seen.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
    return claudeResponse('{"ok":true}');
  }) as typeof fetch;

  const r = await runGateway(
    { kind: "code", messages: [{ role: "system", content: "S" }, { role: "user", content: "faça" }], json: true, providers: ROUTED },
    { fetch: fakeFetch, env, sleep: noSleep },
  );
  assertEquals(r.provider, "claude-haiku-5-5");
  assertEquals(r.content, '{"ok":true}');
  assertEquals(r.costUsd, estimateCostUsd("claude-haiku-5-5", { prompt_tokens: 1000, completion_tokens: 200 }));
  assert(seen[0].url.endsWith("/v1/messages"));
  assertEquals(seen[0].body.temperature, undefined);
  assertEquals((seen[0].body.output_config as { effort: string }).effort, "medium");
  assert(String(seen[0].body.system).includes("JSON"));
});

Deno.test("cadeia do roteador: recusa do Claude cai para a reserva e fica registrada", async () => {
  let calls = 0;
  const fakeFetch = (async (input: RequestInfo | URL) => {
    calls++;
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    return url.includes("anthropic") ? claudeResponse("", "refusal") : okResponse("da reserva");
  }) as typeof fetch;

  const r = await runGateway(
    { kind: "chat", messages: [{ role: "user", content: "oi" }], providers: ROUTED },
    { fetch: fakeFetch, env, sleep: noSleep },
  );
  assertEquals(r.provider, "deepseek-chat");
  assertEquals(r.content, "da reserva");
  assertEquals(r.attempts, ["claude-haiku-5-5:refusal", "deepseek-chat:ok"]);
  assertEquals(calls, 2);
});

Deno.test("emptyOutputFallbackProvider: OpenRouter com outro modelo, desligável", async () => {
  const { emptyOutputFallbackProvider } = await import("./aiGateway.ts");
  const env = (m: Record<string, string>) => (k: string) => m[k];
  const p = emptyOutputFallbackProvider(env({ NAVIGATOR_OPENROUTER_KEY: "k" }));
  if (!p || p.name !== "openrouter_rescue" || p.model !== "google/gemini-3.5-flash") throw new Error("provedor de resgate errado");
  if (emptyOutputFallbackProvider(env({ OPENROUTER_API_KEY: "k", CHAT_EMPTY_FALLBACK_MODEL: "off" })) !== null) throw new Error("off não desligou");
  if (emptyOutputFallbackProvider(env({})) !== null) throw new Error("sem chave deveria ser null");
});

Deno.test("emptyOutputFallbackProviders: lista sem o modelo aposentado e env com vários modelos", async () => {
  const { emptyOutputFallbackProviders } = await import("./aiGateway.ts");
  const env = (m: Record<string, string>) => (k: string) => m[k];
  const list = emptyOutputFallbackProviders(env({ OPENROUTER_API_KEY: "k" })).map((p) => p.model);
  assertEquals(list, ["google/gemini-3.5-flash", "~google/gemini-flash-latest"]);
  const custom = emptyOutputFallbackProviders(env({ OPENROUTER_API_KEY: "k", CHAT_EMPTY_FALLBACK_MODEL: "a/b, c/d" })).map((p) => p.model);
  assertEquals(custom, ["a/b", "c/d"]);
  assertEquals(emptyOutputFallbackProviders(env({ OPENROUTER_API_KEY: "k", CHAT_EMPTY_FALLBACK_MODEL: "off" })), []);
});

Deno.test("deepseek oficial: chat sem raciocínio e reasoner com folga no max_tokens", async () => {
  const bodies: Record<string, unknown>[] = [];
  const fetchMock = ((_u: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return Promise.resolve(okResponse('{"ok":true}'));
  }) as unknown as typeof fetch;
  await runGateway(
    { messages: [{ role: "user", content: "oi" }], kind: "code", tier: "pro", json: true, maxTokens: 6000, noCache: true,
      providers: [{ name: "deepseek-reasoner", url: "https://api.deepseek.com/chat/completions", key: "k", model: "deepseek-reasoner" }] },
    { fetch: fetchMock, env, sleep: noSleep },
  );
  assertEquals(bodies[0].max_tokens, 18000);
  assertEquals(bodies[0].reasoning_effort, "low");
  await runGateway(
    { messages: [{ role: "user", content: "oi" }], kind: "chat", tier: "flash", json: true, maxTokens: 3500, noCache: true,
      providers: [{ name: "deepseek_official", url: "https://api.deepseek.com/chat/completions", key: "k", model: "deepseek-chat" }] },
    { fetch: fetchMock, env, sleep: noSleep },
  );
  assertEquals(bodies[1].thinking, { type: "disabled" });
  assertEquals(bodies[1].max_tokens, 3500);
});
