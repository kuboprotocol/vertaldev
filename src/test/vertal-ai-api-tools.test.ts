// VERTAL AI API · tool calling (formato OpenAI). Garante que pedidos SEM tools ficam idênticos
// e cobre tools, resposta com tool_calls, round-trip com role "tool" e stream (SSE).
import { describe, expect, it, vi } from "vitest";
import {
  CompatError,
  completionResponse,
  completionSse,
  parseChatRequest,
} from "../../supabase/functions/_shared/vertalCodeAi/openaiCompat";
import { requestBody, type VcaModel } from "../../supabase/functions/_shared/vertalCodeAi/router";
import {
  callMeteredTools,
  parseToolRequest,
  toolCapableChain,
  toolRequestBody,
  type ToolRequest,
} from "../../supabase/functions/_shared/vertalCodeAi/tools";

const WEATHER = {
  type: "function",
  function: {
    name: "get_weather",
    description: "Clima de uma cidade",
    parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
  },
};

function model(over: Partial<VcaModel>): VcaModel {
  return {
    id: "m",
    label: "Vertal",
    provider: "cerebras",
    url: "https://x.test/v1/chat/completions",
    keyEnv: "K",
    model: "x",
    cost: "free",
    vision: false,
    context: 32_000,
    jsonMode: true,
    reasoning: false,
    efforts: ["auto"],
    ...over,
  };
}

const okJson = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

describe("sem tools: comportamento inalterado", () => {
  it("parseChatRequest não ganha campo tools e mantém a forma de antes", () => {
    const p = parseChatRequest({ model: "vertal-code-ai", messages: [{ role: "user", content: "oi" }] }, 4096);
    expect(p).toEqual({
      model: expect.objectContaining({ id: "vertal-code-ai" }),
      messages: [{ role: "user", content: "oi" }],
      maxTokens: 2048,
      temperature: 0.7,
      stream: false,
      effort: "auto",
      hasImages: false,
      user: undefined,
    });
    expect("tools" in p).toBe(false);
  });

  it("role tool sem tools continua inválido (como antes)", () => {
    expect(() =>
      parseChatRequest({ model: "vertal-code-ai", messages: [{ role: "tool", tool_call_id: "c1", content: "x" }] }, 4096),
    ).toThrow(/role inválido/);
  });

  it("functions (formato antigo) continua recusado com unsupported_parameter", () => {
    try {
      parseChatRequest({ model: "vertal-code-ai", messages: [{ role: "user", content: "oi" }], functions: [] }, 4096);
      throw new Error("devia falhar");
    } catch (e) {
      expect(e).toBeInstanceOf(CompatError);
      expect((e as CompatError).code).toBe("unsupported_parameter");
    }
  });

  it("completionResponse e completionSse sem toolCalls têm exatamente a forma antiga", () => {
    const o = { id: "chatcmpl-vtl-1", model: "vertal-code-ai", created: 1, content: "olá", finishReason: "stop", promptTokens: 3, completionTokens: 2, costCredits: 0.01 };
    expect(completionResponse(o)).toEqual({
      id: "chatcmpl-vtl-1",
      object: "chat.completion",
      created: 1,
      model: "vertal-code-ai",
      choices: [{ index: 0, message: { role: "assistant", content: "olá" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
      vertal: { cost_credits: 0.01 },
    });
    const base = { id: "chatcmpl-vtl-1", object: "chat.completion.chunk", created: 1, model: "vertal-code-ai" };
    expect(completionSse(o)).toBe(
      `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "olá" }, finish_reason: null }] })}\n\n` +
        `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } })}\n\n` +
        "data: [DONE]\n\n",
    );
  });

  it("requestBody da cadeia normal não ganha tools", () => {
    const b = requestBody(model({}), [{ role: "user", content: "oi" }], { effort: "auto", json: false, maxTokens: 100 });
    expect(b).not.toHaveProperty("tools");
    expect(b).not.toHaveProperty("tool_choice");
  });

  it("tools vazio ou null = sem tools", () => {
    expect(parseToolRequest({ tools: [] })).toBeNull();
    expect(parseToolRequest({ tools: null })).toBeNull();
    expect("tools" in parseChatRequest({ model: "vertal-code-ai", messages: [{ role: "user", content: "oi" }], tools: [] }, 4096)).toBe(false);
  });
});

describe("com tools", () => {
  it("lê tools e tool_choice", () => {
    const p = parseChatRequest(
      { model: "vertal-code-ai", messages: [{ role: "user", content: "clima em SP?" }], tools: [WEATHER], tool_choice: "required" },
      4096,
    );
    expect(p.tools?.tools[0].function.name).toBe("get_weather");
    expect(p.tools?.toolChoice).toBe("required");
  });

  it("recusa tool_choice para função inexistente e tool sem nome", () => {
    expect(() =>
      parseChatRequest({ model: "vertal-code-ai", messages: [{ role: "user", content: "x" }], tools: [WEATHER], tool_choice: { type: "function", function: { name: "nao_existe" } } }, 4096),
    ).toThrow(CompatError);
    expect(() => parseChatRequest({ model: "vertal-code-ai", messages: [{ role: "user", content: "x" }], tools: [{ type: "function", function: {} }] }, 4096)).toThrow(CompatError);
  });

  it("cadeia com tools só tem alvos com function calling", () => {
    const chain = [
      model({ id: "own", provider: "ollama", budget: { firstTokenMs: 1, totalMs: 1, maxInputTokens: 1, maxOutputTokens: 1 } }),
      model({ id: "cer", provider: "cerebras" }),
      model({ id: "ext", provider: "extra" }),
      model({ id: "orf", provider: "openrouter", model: "openrouter/free" }),
      model({ id: "ds", provider: "deepseek", cost: "paid" }),
    ];
    expect(toolCapableChain(chain).map((m) => m.id)).toEqual(["cer", "ds"]);
  });

  it("resposta com tool_calls: ids próprios, arguments string, finish tool_calls", async () => {
    const fetchImpl = vi.fn(async () =>
      okJson({
        id: "provider-id",
        model: "provider-model",
        choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "prov_1", type: "function", function: { name: "get_weather", arguments: { city: "SP" } } }] }, finish_reason: "tool_calls" }],
        usage: { prompt_tokens: 50, completion_tokens: 10 },
      }),
    );
    const t: ToolRequest = { tools: [WEATHER as never] };
    const r = await callMeteredTools({ chain: [model({})], env: { K: "k" }, messages: [{ role: "user", content: "clima?" }], tools: t, effort: "auto", maxTokens: 100, fetchImpl });
    expect(r.finishReason).toBe("tool_calls");
    expect(r.toolCalls).toHaveLength(1);
    expect(r.toolCalls[0].id).toMatch(/^call_/);
    expect(r.toolCalls[0].id).not.toContain("prov");
    expect(r.toolCalls[0].function).toEqual({ name: "get_weather", arguments: '{"city":"SP"}' });
    expect(r.usage).toEqual({ promptTokens: 50, completionTokens: 10, estimated: false });
    const sent = JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(sent.tools[0].function.name).toBe("get_weather");

    const body = completionResponse({ id: "c", model: "vertal-code-ai", created: 1, content: r.raw, finishReason: r.finishReason, promptTokens: 50, completionTokens: 10, costCredits: 0, toolCalls: r.toolCalls });
    expect(body.choices[0]).toEqual({ index: 0, message: { role: "assistant", content: null, tool_calls: r.toolCalls }, finish_reason: "tool_calls" });
    expect(JSON.stringify(body)).not.toContain("provider");
  });

  it("required sem chamada, tool desconhecida ou 400 → próximo da cadeia", async () => {
    const replies = [
      new Response("bad", { status: 400 }),
      okJson({ choices: [{ message: { content: "sem chamar" } }] }),
      okJson({ choices: [{ message: { content: null, tool_calls: [{ id: "a", function: { name: "rm_rf", arguments: "{}" } }] } }] }),
      okJson({ choices: [{ message: { content: null, tool_calls: [{ id: "b", function: { name: "get_weather", arguments: '{"city":"Rio"}' } }] } }] }),
    ];
    const fetchImpl = vi.fn(async () => replies.shift()!);
    const chain = [model({ id: "a" }), model({ id: "b" }), model({ id: "c" }), model({ id: "d" })];
    const r = await callMeteredTools({ chain, env: {}, messages: [{ role: "user", content: "x" }], tools: { tools: [WEATHER as never], toolChoice: "required" }, effort: "auto", maxTokens: 50, fetchImpl, log: () => {} });
    expect(r.model.id).toBe("d");
    expect(r.attempts).toBe(4);
    expect(r.toolCalls[0].function.arguments).toBe('{"city":"Rio"}');
  });

  it("modelo pode responder texto (tool_choice auto)", async () => {
    const fetchImpl = vi.fn(async () => okJson({ choices: [{ message: { content: "Não preciso de ferramenta." }, finish_reason: "stop" }] }));
    const r = await callMeteredTools({ chain: [model({})], env: {}, messages: [{ role: "user", content: "oi" }], tools: { tools: [WEATHER as never] }, effort: "auto", maxTokens: 50, fetchImpl });
    expect(r.toolCalls).toEqual([]);
    expect(r.raw).toBe("Não preciso de ferramenta.");
    expect(r.finishReason).toBe("stop");
  });
});

describe("round-trip com role tool", () => {
  it("aceita assistant.tool_calls + role tool e repassa ao provedor", () => {
    const p = parseChatRequest(
      {
        model: "vertal-code-ai",
        tools: [WEATHER],
        messages: [
          { role: "user", content: "clima em SP?" },
          { role: "assistant", content: null, tool_calls: [{ id: "call_abc", type: "function", function: { name: "get_weather", arguments: '{"city":"SP"}' } }] },
          { role: "tool", tool_call_id: "call_abc", content: '{"temp":28}' },
        ],
      },
      4096,
    );
    expect(p.messages[1]).toEqual({ role: "assistant", content: null, tool_calls: [{ id: "call_abc", type: "function", function: { name: "get_weather", arguments: '{"city":"SP"}' } }] });
    expect(p.messages[2]).toEqual({ role: "tool", tool_call_id: "call_abc", content: '{"temp":28}' });
    const body = toolRequestBody(model({}), p.messages, p.tools!, { maxTokens: 100 });
    expect(body.messages).toEqual(p.messages);
    expect(body.tools).toEqual(p.tools!.tools);
  });

  it("role tool sem tool_call_id é recusado", () => {
    expect(() =>
      parseChatRequest({ model: "vertal-code-ai", tools: [WEATHER], messages: [{ role: "tool", content: "x" }] }, 4096),
    ).toThrow(/tool_call_id/);
  });
});

describe("stream (SSE) com tool_calls", () => {
  it("emite delta.tool_calls com index e finish_reason tool_calls", () => {
    const calls = [{ id: "call_1", type: "function" as const, function: { name: "get_weather", arguments: '{"city":"SP"}' } }];
    const sse = completionSse({ id: "c", model: "vertal-code-ai", created: 1, content: "", finishReason: "tool_calls", promptTokens: 1, completionTokens: 1, costCredits: 0, toolCalls: calls });
    const events = sse.trim().split("\n\n").map((l) => l.replace(/^data: /, ""));
    expect(events.at(-1)).toBe("[DONE]");
    const first = JSON.parse(events[0]);
    expect(first.choices[0].delta).toEqual({ role: "assistant", content: null, tool_calls: [{ index: 0, ...calls[0] }] });
    expect(JSON.parse(events[1]).choices[0].finish_reason).toBe("tool_calls");
  });
});
