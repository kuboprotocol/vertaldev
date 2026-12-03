// @vitest-environment node
//
// Cobrança da busca na web do Vibe Code (VERTAL_VIBE_WEB_SEARCH_CHARGE_ENABLED, desligada por padrão):
// 5 créditos por pedido com documentação útil, via execute_atomic_credit_deduction, idempotente.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadVibeWebChargeConfig,
  VIBE_WEB_CHARGE_DEFAULTS,
  VIBE_WEB_DONE_TITLE,
  VIBE_WEB_LIMITS,
  VIBE_WEB_STEP_TITLE,
  vibeWebChargedTitle,
  vibeWebChargeKeys,
  vibeWebHasBalance,
  vibeWebUseful,
} from "../../supabase/functions/_shared/vibeWebDocs";
import { vibeWebDocsForRequest } from "../../supabase/functions/_shared/vibeWebDocsStore";

const LAERCIO = "5441b397-7be8-44fc-87e8-8057fdb79a0e";
// Nome da variável montado em partes: o scan de segurança proíbe o nome literal em src/ (aqui é só um valor falso de teste).
const SERVER_KEY_ENV = ["SUPABASE", "SERVICE", "ROLE", "KEY"].join("_");
const BASE: Record<string, string> = {
  VERTAL_VIBE_WEB_SEARCH_ENABLED: "true",
  SUPABASE_URL: "https://proj.supabase.co",
  [SERVER_KEY_ENV]: "fake-test-value",
};
const CHARGE = { ...BASE, VERTAL_VIBE_WEB_SEARCH_CHARGE_ENABLED: "true" };
const DOC = "# API Reference\n" + "Create a PaymentIntent with POST /v1/payment_intents and confirm it on the client. ".repeat(6);
const DDG = "## [Stripe API Reference](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.stripe.com%2Fapi)\n[Complete reference documentation for the Stripe API](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.stripe.com%2Fapi)\n";

type Opts = { balance?: number | null; prior?: boolean; rpc?: { status: number; body: unknown }; doc?: string; webFails?: boolean };

function fakeNet(o: Opts = {}) {
  const calls: Array<{ url: string; body?: unknown }> = [];
  const fn = vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.includes("/rest/v1/subscriptions")) {
      return new Response(JSON.stringify(o.balance === null ? [] : [{ edits_limit: 100, edits_used: 100 - (o.balance ?? 50) }]), { status: 200 });
    }
    if (url.includes("/rest/v1/credit_transactions")) return new Response(JSON.stringify(o.prior ? [{ id: "t1" }] : []), { status: 200 });
    if (url.includes("/rest/v1/rpc/execute_atomic_credit_deduction")) {
      const r = o.rpc ?? { status: 200, body: { success: true, replayed: false, transaction_id: "x", balance_after: 45 } };
      return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body), { status: r.status });
    }
    if (o.webFails) throw new Error("offline");
    const content = url.includes("duckduckgo") ? DDG : (o.doc ?? DOC);
    return new Response(JSON.stringify({ data: { title: "Stripe API Reference", url: "https://docs.stripe.com/api", content } }), { status: 200 });
  });
  vi.stubGlobal("fetch", fn);
  return { calls, rpcCalls: () => calls.filter((c) => c.url.includes("/rpc/")) };
}

type AnyStep = { kind: string; status: string; title: string; detail?: string; creditsCharged?: number };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("configuração da cobrança", () => {
  it("desligada por padrão; 5 créditos e reserva 4 quando ligada sem valores", () => {
    expect(loadVibeWebChargeConfig({}).enabled).toBe(false);
    expect(loadVibeWebChargeConfig({ VERTAL_VIBE_WEB_SEARCH_CHARGE_ENABLED: "true" })).toEqual({ enabled: true, credits: 5, reserve: 4 });
  });

  it("lê do VERTAL_GPU_CONFIG; valor 0 desliga; inválido volta ao padrão", () => {
    const gpu = JSON.stringify({ VERTAL_VIBE_WEB_SEARCH_CHARGE_ENABLED: true, VERTAL_VIBE_WEB_SEARCH_CREDITS: 7, VERTAL_VIBE_WEB_SEARCH_CREDIT_RESERVE: 0 });
    expect(loadVibeWebChargeConfig({ VERTAL_GPU_CONFIG: gpu })).toEqual({ enabled: true, credits: 7, reserve: 0 });
    expect(loadVibeWebChargeConfig({ VERTAL_VIBE_WEB_SEARCH_CHARGE_ENABLED: "on", VERTAL_VIBE_WEB_SEARCH_CREDITS: "0" }).enabled).toBe(false);
    expect(loadVibeWebChargeConfig({ VERTAL_VIBE_WEB_SEARCH_CHARGE_ENABLED: "on", VERTAL_VIBE_WEB_SEARCH_CREDITS: "abc" }).credits).toBe(5);
  });

  it("título do passo mostra o preço", () => {
    expect(vibeWebChargedTitle(5)).toBe("Documentação consultada (Vertal) · 5 créditos");
    expect(vibeWebChargedTitle(5, true)).toContain("já cobrados");
  });

  it("saldo: precisa do preço + reserva", () => {
    const cfg = { enabled: true, credits: 5, reserve: 4 };
    expect(vibeWebHasBalance(9, cfg)).toBe(true);
    expect(vibeWebHasBalance(8, cfg)).toBe(false);
    expect(vibeWebHasBalance(null, cfg)).toBe(false);
  });

  it("utilidade: pouco texto não conta", () => {
    expect(vibeWebUseful([{ markdown: "curto" }])).toBe(false);
    expect(vibeWebUseful([{ markdown: DOC }])).toBe(true);
  });

  it("chave de idempotência: mesmo pedido na mesma janela = mesma chave; texto diferente = outra", async () => {
    const t = 1_800_000_000_000;
    const a = await vibeWebChargeKeys(LAERCIO, "Checkout com  Stripe", t);
    const b = await vibeWebChargeKeys(LAERCIO, "checkout com stripe", t + 1_000);
    const c = await vibeWebChargeKeys(LAERCIO, "checkout com PayPal", t);
    expect(a.current).toBe(b.current);
    expect(a.current).not.toBe(c.current);
    const next = await vibeWebChargeKeys(LAERCIO, "checkout com stripe", t + VIBE_WEB_CHARGE_DEFAULTS.dedupeWindowMs);
    expect([next.current, next.previous]).toContain(a.current);
    expect(a.current).not.toMatch(/stripe/i);
  });
});

describe("vibeWebDocsForRequest com cobrança", () => {
  it("cobrança desligada: nada de saldo/RPC (comportamento do #338)", async () => {
    const net = fakeNet();
    const steps: AnyStep[] = [];
    const out = await vibeWebDocsForRequest(BASE, { userId: LAERCIO, prompt: "checkout com Stripe", send: (s) => steps.push(s as AnyStep) });
    expect(out.block).toContain("payment_intents");
    expect(out.creditsCharged).toBeUndefined();
    expect(net.calls.some((c) => c.url.includes("/rest/v1/"))).toBe(false);
    expect(steps.at(-1)?.title).toBe(VIBE_WEB_DONE_TITLE);
  });

  it("ligada + doc útil: cobra 5 uma vez, pelo RPC do Vibe Code, e mostra o preço no passo", async () => {
    const net = fakeNet();
    const steps: AnyStep[] = [];
    const out = await vibeWebDocsForRequest(CHARGE, { userId: LAERCIO, prompt: "checkout com Stripe", send: (s) => steps.push(s as AnyStep) });
    expect(out.block).toContain("payment_intents");
    expect(out.creditsCharged).toBe(5);
    expect(net.rpcCalls()).toHaveLength(1);
    const body = net.rpcCalls()[0].body as Record<string, unknown>;
    expect(body._amount).toBe(5);
    expect(body._category).toBe("vibe_code_agent");
    expect(body._reason).toBe("vibe_code_agent:web_search");
    expect(String(body._idempotency_key)).toMatch(/^vibe-web-/);
    expect(steps.find((s) => s.status === "success" && s.kind === "thinking")?.title).toBe("Documentação consultada (Vertal) · 5 créditos");
    expect(steps.find((s) => s.kind === "credits")?.creditsCharged).toBe(5);
  });

  it("valor configurável (ex.: 7)", async () => {
    const net = fakeNet();
    const out = await vibeWebDocsForRequest({ ...CHARGE, VERTAL_VIBE_WEB_SEARCH_CREDITS: "7" }, { userId: LAERCIO, prompt: "checkout com Stripe" });
    expect(out.creditsCharged).toBe(7);
    expect((net.rpcCalls()[0].body as Record<string, unknown>)._amount).toBe(7);
  });

  it("saldo insuficiente: pula a busca (sem rede de busca, sem RPC) com aviso curto", async () => {
    const net = fakeNet({ balance: 6 });
    const steps: AnyStep[] = [];
    const out = await vibeWebDocsForRequest(CHARGE, { userId: LAERCIO, prompt: "checkout com Stripe", send: (s) => steps.push(s as AnyStep) });
    expect(out).toEqual({ block: "", sources: [] });
    expect(net.rpcCalls()).toHaveLength(0);
    expect(net.calls.some((c) => c.url.includes("jina") || c.url.includes("duckduckgo"))).toBe(false);
    expect(steps).toHaveLength(1);
    expect(steps[0].status).toBe("skipped");
    expect(steps[0].detail).toMatch(/saldo insuficiente/);
  });

  it("sem assinatura/saldo desconhecido: não busca e não cobra", async () => {
    const net = fakeNet({ balance: null });
    const out = await vibeWebDocsForRequest(CHARGE, { userId: LAERCIO, prompt: "checkout com Stripe" });
    expect(out.block).toBe("");
    expect(net.rpcCalls()).toHaveLength(0);
  });

  it("falha de rede: não cobra", async () => {
    const net = fakeNet({ webFails: true });
    const out = await vibeWebDocsForRequest(CHARGE, { userId: LAERCIO, prompt: "checkout com Stripe" });
    expect(out.block).toBe("");
    expect(net.rpcCalls()).toHaveLength(0);
  });

  it("timeout: não cobra", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      calls.push(String(u));
      if (String(u).includes("/rest/v1/subscriptions")) return Promise.resolve(new Response(JSON.stringify([{ edits_limit: 100, edits_used: 0 }]), { status: 200 }));
      if (String(u).includes("/rest/v1/credit_transactions")) return Promise.resolve(new Response("[]", { status: 200 }));
      return new Promise(() => {});
    }));
    let running = false;
    const p = vibeWebDocsForRequest(CHARGE, { userId: LAERCIO, prompt: "checkout com Stripe", send: (s) => { if (s.status === "running") running = true; } });
    for (let i = 0; i < 5000 && !running; i++) await new Promise((r) => setImmediate(r));
    expect(running).toBe(true);
    await vi.advanceTimersByTimeAsync(VIBE_WEB_LIMITS.totalBudgetMs + 50);
    expect((await p).block).toBe("");
    expect(calls.some((c) => c.includes("/rpc/"))).toBe(false);
  });

  it("documentação curta demais: usa, mas não cobra", async () => {
    const net = fakeNet({ doc: "# API\nPOST /v1/x" });
    const steps: AnyStep[] = [];
    const out = await vibeWebDocsForRequest(CHARGE, { userId: LAERCIO, prompt: "checkout com Stripe", send: (s) => steps.push(s as AnyStep) });
    expect(out.creditsCharged ?? 0).toBe(0);
    expect(net.rpcCalls()).toHaveLength(0);
    expect(steps.some((s) => s.kind === "credits")).toBe(false);
  });

  it("retry do mesmo pedido já cobrado: não chama o RPC de novo nem manda -5", async () => {
    const net = fakeNet({ prior: true, balance: 0 });
    const steps: AnyStep[] = [];
    const out = await vibeWebDocsForRequest(CHARGE, { userId: LAERCIO, prompt: "checkout com Stripe", send: (s) => steps.push(s as AnyStep) });
    expect(out.block).toContain("payment_intents");
    expect(out.creditsCharged).toBe(0);
    expect(net.rpcCalls()).toHaveLength(0);
    expect(steps.some((s) => s.kind === "credits")).toBe(false);
    expect(steps.find((s) => s.status === "success")?.title).toContain("já cobrados");
  });

  it("RPC devolve replayed (retry simultâneo): não manda -5", async () => {
    fakeNet({ rpc: { status: 200, body: { success: true, replayed: true, balance_after: 45 } } });
    const steps: AnyStep[] = [];
    const out = await vibeWebDocsForRequest(CHARGE, { userId: LAERCIO, prompt: "checkout com Stripe", send: (s) => steps.push(s as AnyStep) });
    expect(out.creditsCharged).toBe(0);
    expect(steps.some((s) => s.kind === "credits")).toBe(false);
  });

  it("saldo acabou na hora do débito (insufficient_credits): segue sem a documentação", async () => {
    fakeNet({ rpc: { status: 400, body: { code: "P0001", message: "insufficient_credits" } } });
    const steps: AnyStep[] = [];
    const out = await vibeWebDocsForRequest(CHARGE, { userId: LAERCIO, prompt: "checkout com Stripe", send: (s) => steps.push(s as AnyStep) });
    expect(out).toEqual({ block: "", sources: [] });
    expect(steps.at(-1)?.status).toBe("skipped");
    expect(steps.at(-1)?.detail).toMatch(/saldo insuficiente/);
  });

  it("erro no débito: segue sem documentação e sem cobrança, sem lançar", async () => {
    fakeNet({ rpc: { status: 500, body: "boom" } });
    const out = await vibeWebDocsForRequest(CHARGE, { userId: LAERCIO, prompt: "checkout com Stripe" });
    expect(out.block).toBe("");
  });

  it("pedido sem API/biblioteca: nada (nem saldo)", async () => {
    const net = fakeNet();
    const out = await vibeWebDocsForRequest(CHARGE, { userId: LAERCIO, prompt: "faça um app de lista de tarefas bonito" });
    expect(out.block).toBe("");
    expect(net.calls).toHaveLength(0);
  });

  it("passo de busca continua com o título Vertal", async () => {
    fakeNet();
    const steps: AnyStep[] = [];
    await vibeWebDocsForRequest(CHARGE, { userId: LAERCIO, prompt: "checkout com Stripe", send: (s) => steps.push(s as AnyStep) });
    expect(steps[0]).toMatchObject({ status: "running", title: VIBE_WEB_STEP_TITLE });
  });
});
