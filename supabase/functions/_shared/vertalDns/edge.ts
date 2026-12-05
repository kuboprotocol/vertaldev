/**
 * Ligação das ferramentas de DNS nas edge functions (Deno). Fica fora dos arquivos do motor (creative-router,
 * vibe-code-agent): lá entra só uma linha que chama estas funções. Ver docs/VERTAL-CHAT-DNS.md.
 */
import {
  dnsSealSecretFrom, dnsServiceSecretFrom, dnsToolsAllowed, formatDnsResultForModel, loadDnsToolsConfig,
  wantsDns, type DnsCall, type DnsSurface,
} from "./core.ts";
import { runDnsRequest, type DnsServerDeps } from "./server.ts";
import { dnsCodePromptBlock, dnsConfirmQuestion, findPendingDns, MAX_DNS_CALLS_PER_REQUEST, parseDnsActionsFromRaw } from "./code.ts";

type Env = Record<string, string | undefined>;
// deno-lint-ignore no-explicit-any
type Admin = any;

function depsFor(env: Env, admin: Admin, surface: DnsSurface, log?: DnsServerDeps["log"]): DnsServerDeps {
  return {
    cfg: loadDnsToolsConfig(env, surface),
    sealSecret: dnsSealSecretFrom(env),
    serviceSecret: dnsServiceSecretFrom(env),
    fetch: (url, init) => fetch(url, init),
    // E-mail lido no Auth (service role), nunca do navegador: só segue com e-mail CONFIRMADO.
    resolveIdentity: async (userId) => {
      const { data, error } = await admin.auth.admin.getUserById(userId);
      const u = data?.user;
      if (error || !u?.email || !u.email_confirmed_at) return null;
      return { email: String(u.email) };
    },
    ...(log ? { log } : {}),
  };
}

/** Vertal Chat: creative-router {tool:"dns", dns:{op, …}}. Fora da flag/allowlist → 404. */
export async function dnsToolsEdge(
  user: { id: string; email?: string | null },
  raw: unknown,
  ctx: {
    env: Env;
    admin: Admin;
    rateLimit: (userId: string, bucket: string, opts: { max: number; windowSeconds: number; userEmail: string | null }) => Promise<{ ok: boolean; error?: string }>;
    json: (status: number, body: unknown) => Response;
  },
): Promise<Response> {
  const deps = depsFor(ctx.env, ctx.admin, "chat", (e) => {
    void ctx.admin.from("connector_activity_logs").insert({
      user_id: e.userId, connector_slug: "vertal_dns", event_type: `dns_${e.tool}`,
      message: `${e.tool} ${e.outcome}`.slice(0, 300), status: e.outcome.startsWith("error") ? "error" : "success",
      metadata: { tool: e.tool, outcome: e.outcome, surface: "chat" },
    }).then(({ error }: { error: { message: string } | null }) => { if (error) console.error("[vertal-dns] log failed:", error.message); });
  });
  if (!dnsToolsAllowed(deps.cfg, user.id)) return ctx.json(404, { error: "dns_tools_off" });
  const limit = await ctx.rateLimit(user.id, "vertal_dns", { max: 30, windowSeconds: 60, userEmail: user.email ?? null });
  if (!limit.ok) return ctx.json(429, { error: limit.error ?? "rate_limit_exceeded" });
  const out = await runDnsRequest(deps, "chat", user.id, raw);
  return ctx.json(out.status, out.body);
}

/** VERTAL Code AI: {action:"dns", op, …}. */
export async function dnsToolsCodeAiEdge(userId: string, body: unknown, env: Env, admin: Admin): Promise<{ status: number; body: Record<string, unknown> }> {
  const deps = depsFor(env, admin, "code");
  if (!dnsToolsAllowed(deps.cfg, userId)) return { status: 404, body: { error: "dns_tools_off" } };
  return await runDnsRequest(deps, "code", userId, body);
}

type Send = (event: Record<string, unknown>) => void;
type Msg = { role: "system" | "user" | "assistant"; content: string };

export interface DnsVibe {
  /** Mensagens extras para o modelo (regras da ação dns + resultado da confirmação pendente). Vazio = nada muda. */
  messages: Msg[];
  /** Ações dns da resposta crua do modelo (o parser do motor não muda; aqui lemos só "type":"dns"). */
  parse: (raw: string) => DnsCall[];
  /** Executa uma ação dns da volta. Pendente: grava o selo no passo e pergunta "sim"; resto: resultado ao modelo. */
  run: (call: DnsCall, out: { questions: string[]; chatAnswers: string[] }) => Promise<void>;
}

const OFF: DnsVibe = { messages: [], parse: () => [], run: async () => {} };

/**
 * Vibe Code (vibe-code-agent): prepara o DNS do pedido. Flag desligada, conta fora da lista ou pedido delegado
 * pelo Vertal Chat → nada muda (sem banco, sem rede).
 */
export async function dnsVibeSetup(input: {
  env: Env; admin: Admin; userId: string; origin: string; prompt: string;
  lastMessages: Array<{ role?: unknown; steps?: unknown }>; historyUserTexts: string[]; send: Send;
}): Promise<DnsVibe> {
  const deps = depsFor(input.env, input.admin, "code");
  if (input.origin === "vertal_chat" || !dnsToolsAllowed(deps.cfg, input.userId)) return OFF;
  const messages: Msg[] = [];
  const pending = findPendingDns(input.lastMessages, true);
  if (pending) {
    const r = await runDnsRequest(deps, "code", input.userId, { op: "confirm", pending: pending.pending, userText: input.prompt })
      .catch(() => ({ status: 503, body: { ok: false, error: "dns_unavailable" } as Record<string, unknown> }));
    const b = r.body;
    const applied = b.status === "applied";
    const declined = b.status === "declined";
    input.send({
      kind: "dns",
      status: applied ? "success" : declined ? "skipped" : "failed",
      title: applied ? "Mudança no DNS aplicada" : declined ? "Mudança no DNS cancelada (sem \"sim\")" : "Mudança no DNS não aplicada",
      detail: !applied && typeof b.message === "string" ? b.message : pending.summary,
    });
    messages.push({
      role: "user",
      content: applied
        ? `(DADOS) DNS: o cliente respondeu "sim" e a mudança foi aplicada: ${pending.summary} Resultado: ${JSON.stringify(b.data ?? null).slice(0, 2000)}`
        : declined
        ? `(DADOS) DNS: o cliente NÃO confirmou a mudança pendente (${pending.summary}). Nada foi alterado; trate a mensagem dele normalmente.`
        : `(DADOS) DNS: a mudança pendente não foi aplicada (${typeof b.message === "string" ? b.message : String(b.error ?? "erro")}). Nada foi alterado.`,
    });
  }
  const on = wantsDns([input.prompt, ...input.historyUserTexts]);
  if (on) messages.unshift({ role: "system", content: dnsCodePromptBlock().trim() });
  if (!on) return { ...OFF, messages };

  let calls = 0;
  let waiting = false;
  return {
    messages,
    parse: parseDnsActionsFromRaw,
    run: async (call, out) => {
      if (waiting || calls >= MAX_DNS_CALLS_PER_REQUEST) {
        input.send({ kind: "dns", status: "skipped", title: waiting ? "Aguardando o sim do cliente antes de outra mudança no DNS" : "Limite de chamadas de DNS neste pedido", detail: `${call.name} ${String(call.args.domain)}` });
        return;
      }
      calls++;
      input.send({ kind: "dns", status: "running", title: `DNS: ${call.name}`, detail: String(call.args.domain) });
      const r = await runDnsRequest(deps, "code", input.userId, { op: "call", name: call.name, args: call.args })
        .catch(() => ({ status: 503, body: { ok: false, error: "dns_unavailable" } as Record<string, unknown> }));
      const b = r.body;
      if (b.status === "confirmation_required" && typeof b.pending === "string" && typeof b.summary === "string") {
        waiting = true;
        // O selo fica só no passo gravado (cifrado); o modelo recebe só o resumo.
        input.send({ kind: "dns", status: "pending", title: "Confirme a mudança no DNS", detail: b.summary, dnsPending: b.pending });
        out.questions.push(dnsConfirmQuestion(b.summary));
        return;
      }
      if (b.ok === false || b.status === "error") {
        const msg = typeof b.message === "string" ? b.message : "O DNS da Vertal não respondeu.";
        input.send({ kind: "dns", status: "failed", title: "DNS falhou", detail: msg });
        out.chatAnswers.push(formatDnsResultForModel(call, { status: "error", code: "dns_unavailable", message: msg, httpStatus: r.status }));
        return;
      }
      input.send({ kind: "dns", status: "success", title: `DNS: ${call.name} ok`, detail: String(call.args.domain) });
      out.chatAnswers.push(formatDnsResultForModel(call, { status: "ok", data: b.data }));
    },
  };
}
