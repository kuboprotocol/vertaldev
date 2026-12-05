/**
 * Porta de servidor das ferramentas de DNS (Vertal Chat e Vertal Code). PURO: a identidade (e-mail confirmado), o fetch e o relógio
 * chegam injetados — o creative-router, o vibe-code-agent e o vertal-code-ai só ligam as dependências.
 *
 *   op "call"    {name, args}         → executa; mudança arriscada devolve {status:"confirmation_required", summary, pending}
 *   op "confirm" {pending, approved}  → Vertal Chat: só com approved === true (clique do cliente no cartão)
 *   op "confirm" {pending, userText}  → Vertal Code: só com "sim" explícito digitado pelo cliente
 *
 * Identidade: chamada assinada servidor-a-servidor (VERTAL_APP_SERVICE_SECRET) com o id do usuário e o e-mail
 * CONFIRMADO dele, lido no servidor. O cliente não tem chave nenhuma para criar ou colar.
 *
 * `pending` é o selo AES-GCM (core.sealPending) com o token do Vertal.app: preso ao usuário, à superfície,
 * à ferramenta e aos argumentos, e vence em até 10 minutos. O modelo nunca recebe o selo nem o token.
 */
import {
  callDnsEndpoint, DNS_ERROR_MESSAGES, dnsToolsAllowed, isExplicitYes, openPending,
  parseDnsCall, sealPending, type DnsCall, type DnsCallResult, type DnsSurface, type DnsToolsConfig,
} from "./core.ts";

export interface DnsServerDeps {
  cfg: DnsToolsConfig;
  /** E-mail CONFIRMADO do usuário logado (lido no servidor). null = sem e-mail confirmado → nada é chamado. */
  resolveIdentity: (userId: string) => Promise<{ email: string } | null>;
  /** Segredo compartilhado com a vertal.app (VERTAL_APP_SERVICE_SECRET). null = DNS indisponível. */
  serviceSecret: string | null;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  sealSecret: string | null;
  now?: () => number;
  /** Auditoria leve (sem valores sensíveis). */
  log?: (event: { userId: string; tool: string; outcome: string }) => void;
}

export interface DnsServerResponse {
  status: number;
  body: Record<string, unknown>;
}

const ok = (body: Record<string, unknown>): DnsServerResponse => ({ status: 200, body: { ok: true, ...body } });
const fail = (status: number, error: string, extra: Record<string, unknown> = {}): DnsServerResponse => ({ status, body: { ok: false, error, ...extra } });

function publicResult(call: DnsCall, res: DnsCallResult): Record<string, unknown> {
  if (res.status === "ok") return { status: "ok", tool: call.name, domain: call.args.domain, data: res.data };
  if (res.status === "error") return { status: "error", tool: call.name, domain: call.args.domain, code: res.code, message: res.message };
  return { status: "confirmation_required", tool: call.name, domain: call.args.domain, summary: res.summary };
}

export async function runDnsRequest(deps: DnsServerDeps, surface: DnsSurface, userId: string, raw: unknown): Promise<DnsServerResponse> {
  if (!dnsToolsAllowed(deps.cfg, userId) || deps.cfg.surface !== surface) return fail(404, "dns_tools_off");
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const op = body.op === "confirm" ? "confirm" : body.op === "call" ? "call" : null;
  if (!op) return fail(400, "invalid_input");
  const now = deps.now ?? (() => Date.now());

  if (!deps.serviceSecret) return fail(503, "dns_unavailable", { message: DNS_ERROR_MESSAGES.dns_unavailable });
  const who = await deps.resolveIdentity(userId).catch(() => null);
  if (!who?.email) return fail(403, "email_not_verified", { message: DNS_ERROR_MESSAGES.email_not_verified });
  const fetchDeps = {
    fetch: deps.fetch, baseUrl: deps.cfg.baseUrl, serviceSecret: deps.serviceSecret,
    identity: { userId, email: who.email }, timeoutMs: deps.cfg.timeoutMs, ...(deps.now ? { now: deps.now } : {}),
  };

  if (op === "call") {
    const call = parseDnsCall(body);
    if (!call) return fail(400, "invalid_input");
    const res = await callDnsEndpoint(fetchDeps, call);
    deps.log?.({ userId, tool: call.name, outcome: res.status === "error" ? `error:${res.code}` : res.status });
    if (res.status !== "confirmation_required") return ok(publicResult(call, res));
    if (!deps.sealSecret) return ok({ status: "error", tool: call.name, domain: call.args.domain, code: "dns_unavailable", message: DNS_ERROR_MESSAGES.dns_unavailable });
    const pending = await sealPending(deps.sealSecret, { userId, surface, call, token: res.token, summary: res.summary }, now(), res.expiresAt);
    return ok({ ...publicResult(call, res), pending });
  }

  // confirm
  if (!deps.sealSecret) return fail(503, "dns_unavailable");
  const p = await openPending(deps.sealSecret, body.pending, userId, surface, now());
  if (!p) return fail(400, "confirmation_expired", { message: "Essa confirmação venceu ou não vale. Peça de novo para eu preparar a mudança." });
  const yes = surface === "chat" ? body.approved === true : isExplicitYes(body.userText);
  if (!yes) {
    deps.log?.({ userId, tool: p.call.name, outcome: "declined" });
    return ok({ status: "declined", tool: p.call.name, domain: p.call.args.domain });
  }
  const res = await callDnsEndpoint(fetchDeps, p.call, p.token);
  deps.log?.({ userId, tool: p.call.name, outcome: res.status === "error" ? `error:${res.code}` : `confirmed_${res.status}` });
  // O Vertal.app pediu confirmação de novo (token vencido ou argumentos diferentes): nunca reenvia sozinho.
  if (res.status === "confirmation_required") return fail(409, "confirmation_mismatch", { message: "A mudança não bateu com a confirmação. Nada foi alterado; peça de novo." });
  return ok({ ...publicResult(p.call, res), ...(res.status === "ok" ? { status: "applied" } : {}) });
}
