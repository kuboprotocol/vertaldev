// Esquadrão de Marketing · rota {tool:"marketing_squad"} do creative-router. Sem Deno direto (tudo entra por deps),
// para o Vitest rodar o fluxo inteiro com dublês. Fora da flag/allowlist responde 404 (como cameras/dns/social).
//
// ops:
//   access → { enabled, agents (catálogo sem prompts), credits_per_agent }      grátis
//   plan   → { agents: ids na ordem do orquestrador, credits_estimate }          grátis
//   agent  → um agente trabalha: pesquisa pública (se o papel pede) + modelo → { title, blocks, handoffs, sources, credits }
//            cobra créditos por agente (preço do "documento"); resposta não-2xx = devolvido pelo withRefundOnFailure.
import {
  SQUAD_LIMITS, buildAgentMessages, clipPrevious, formatResearch, lintForReviewer, marketingSquadAllowed,
  marketingSquadChargeAdmins, marketingSquadCredits, marketingSquadEnvFrom, marketingSquadMaxPerHour, parseAgentOutput,
  planSquad, researchPlan, squadAgent, squadCatalog, squadLang, withSources, SquadOutputError,
  type SquadSource,
} from "./core.ts";

type Env = Record<string, string | undefined>;
type OpResult = [number, Record<string, unknown>];

export interface MarketingSquadDeps {
  env: Env;
  json: (status: number, body: Record<string, unknown>) => Response;
  rateLimit: (userId: string, bucket: string, opts: { max: number; windowSeconds: number; userEmail?: string | null }) => Promise<{ ok: true } | { ok: false; error: string; retryAfter?: number }>;
  /** Cobra (idempotente na chave). chargeAdmins vem da flag. */
  deduct: (amount: number, metadata: Record<string, unknown>, key: string | null, chargeAdmins: boolean) => Promise<{ ok: true; charged?: boolean } | { ok: false; error: string; status?: number }>;
  /** Uma chamada ao modelo (JSON). Lança em falha. */
  model: (messages: Array<{ role: "system" | "user"; content: string }>) => Promise<string>;
  /** A mesma busca/leitura grátis do chat (DuckDuckGo + Jina; Firecrawl de reserva): op web_search | web_read. */
  web: (input: Record<string, unknown>) => Promise<OpResult>;
  now?: () => Date;
  /** WEB_GROWTH: DADOS do Crescer na internet para este agente ("" = sem flag/sem dados; o Esquadrão segue igual). */
  growthContext?: (agentId: string) => Promise<string>;
}

export async function marketingSquadEdge(
  user: { id: string; email?: string | null },
  raw: unknown,
  deps: MarketingSquadDeps,
  idempotencyKey?: string | null,
): Promise<Response> {
  const env = marketingSquadEnvFrom(deps.env);
  if (!marketingSquadAllowed(env, user.id)) return deps.json(404, { error: "not_found" });
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const op = String(input.op ?? "");
  const brief = String(input.brief ?? "").slice(0, SQUAD_LIMITS.maxBriefChars);
  const lang = squadLang(input.lang, brief);
  const credits = marketingSquadCredits(env);

  if (op === "access") return deps.json(200, { enabled: true, agents: squadCatalog(lang), credits_per_agent: credits });

  if (op === "plan") {
    const agents = planSquad({ brief, agents: input.agents });
    return deps.json(200, { agents, credits_estimate: agents.length * credits, credits_per_agent: credits });
  }

  if (op !== "agent") return deps.json(400, { error: "invalid_input" });
  const agent = squadAgent(typeof input.agent === "string" ? input.agent : "");
  if (!agent) return deps.json(400, { error: "invalid_agent" });

  const rl = await deps.rateLimit(user.id, "marketing_squad", { max: marketingSquadMaxPerHour(env), windowSeconds: 3600, userEmail: user.email ?? null });
  if (!rl.ok) return deps.json(429, { error: "squad_rate_limited" });

  const charge = await deps.deduct(credits, { agent: agent.id }, idempotencyKey ?? null, marketingSquadChargeAdmins(env));
  if (charge.ok === false) {
    const failed = charge as { ok: false; error: string; status?: number };
    const status = failed.status ?? 402;
    return deps.json(status, { error: status === 402 || failed.error === "deduction_failed" ? "insufficient_credits" : failed.error });
  }

  const previous = clipPrevious(input.previous);
  // Pesquisa pública: só busca e páginas abertas (nunca login, nunca conta de outra pessoa).
  let research: string | undefined;
  const sources: SquadSource[] = [];
  let researchFailed = false;
  if (agent.research) {
    const plan = researchPlan(agent, brief, (deps.now?.() ?? new Date()).getUTCFullYear());
    const summaries: string[] = [];
    const calls = [
      ...plan.queries.map((query) => deps.web({ op: "web_search", query, max: 5 }).catch(() => [500, {}] as OpResult)),
      ...plan.urls.map((url) => deps.web({ op: "web_read", url }).catch(() => [500, {}] as OpResult)),
    ];
    const done = await Promise.all(calls);
    let failures = 0;
    for (const [status, body] of done) {
      if (status !== 200 || body.ok !== true) { failures += 1; continue; }
      if (Array.isArray(body.results)) {
        for (const r of body.results as Array<Record<string, unknown>>) {
          const url = typeof r.url === "string" ? r.url : "";
          if (!/^https?:\/\//.test(url) || sources.some((s) => s.url === url)) continue;
          sources.push({ title: String(r.title ?? url), url });
        }
      } else if (typeof body.url === "string") {
        if (!sources.some((s) => s.url === body.url)) sources.push({ title: String(body.title ?? body.url), url: body.url as string });
      }
      if (typeof body.summary === "string") summaries.push(body.summary);
    }
    researchFailed = failures === done.length;
    research = formatResearch(sources.slice(0, SQUAD_LIMITS.maxSources), researchFailed, summaries);
  }

  const growth = deps.growthContext ? await deps.growthContext(agent.id).catch(() => "") : ""; // WEB_GROWTH
  const messages = buildAgentMessages({
    agent, brief, lang, previous, research, ...(growth ? { growth } : {}), // WEB_GROWTH
    ...(agent.id === "revisor" ? { lint: lintForReviewer(previous) } : {}),
  });
  let out;
  try {
    out = parseAgentOutput(agent, await deps.model(messages));
  } catch (e) {
    // Uma nova tentativa quando o JSON veio quebrado; falha de novo = 502 (créditos devolvidos).
    if (!(e instanceof SquadOutputError)) {
      try { out = parseAgentOutput(agent, await deps.model(messages)); } catch { return deps.json(503, { error: "ai_unavailable" }); }
    } else {
      try { out = parseAgentOutput(agent, await deps.model(messages)); } catch { return deps.json(502, { error: "invalid_model_output" }); }
    }
  }
  if (!growth) out = { ...out, handoffs: out.handoffs.filter((h) => h.tool !== "web_growth") }; // WEB_GROWTH: sem a flag, nunca sugere
  const final = withSources(out, sources.slice(0, SQUAD_LIMITS.maxSources), lang);
  return deps.json(200, {
    ok: true,
    agent: agent.id,
    name: agent.name[lang],
    title: final.title,
    blocks: final.blocks,
    handoffs: final.handoffs,
    assumptions: final.assumptions,
    sources: sources.slice(0, SQUAD_LIMITS.maxSources),
    ...(agent.research ? { research: researchFailed ? "failed" : sources.length ? "ok" : "empty" } : {}),
    ...(growth ? { growth: true } : {}), // WEB_GROWTH: o agente usou dados reais do radar/relatório
    credits: (charge as { charged?: boolean }).charged === false ? 0 : credits,
  });
}
