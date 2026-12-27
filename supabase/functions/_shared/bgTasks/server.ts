// BG_TASKS · partes com Deno e rede: tabela agent_runs, passos do chat no servidor e o aviso por push.
// A lógica pura está em core.ts. Ver docs/TAREFAS-EM-SEGUNDO-PLANO.md.
//
// Como o chat segue sem o navegador: cada passo é uma chamada do creative-router a si mesmo (tool "bg_task", op
// "step"), com o JWT da própria pessoa. O passo responde 202 na hora e trabalha em EdgeRuntime.waitUntil: pergunta
// ao cérebro do chat (o mesmo agent_chat, com os mesmos créditos e limites de sempre), roda as ferramentas de
// leitura no servidor, grava o estado e chama o próximo passo. O token nunca é gravado: só passa de um passo ao
// outro no cabeçalho. Se ele vencer (1 h), a tarefa espera a pessoa abrir o Vertal (aviso "preciso de você").
import { flagEnv, primeDbFlags } from "../vertalFlags/db.ts"; // VERTAL_FLAGS
import { notifyUser } from "../webPush/server.ts"; // WEB_PUSH
import {
  agentOpInput, applyResults, BG_LIMITS, BG_TASKS_TABLE, bgActionLabel, bgTasksAllowed, brainBody, type ChatRunState,
  deviceNeedLabel, encodeChatMessage, finalText, isFinalRound, parseBrainTurn, parseChatHandoff, planAfterTurn,
  pushProgress, runPush, type RunEvent, tooOld,
} from "./core.ts";
import { creditsStopLine } from "../agentLongRun.ts";
import type { AgentAction, ToolResult } from "../chatAgent.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = any;
type User = { id: string; email?: string | null };
type OpResult = [number, unknown];

export interface BgEdgeDeps {
  admin: Admin;
  json: (status: number, body: unknown) => Response;
  /** Authorization da requisição (JWT da pessoa), repassado aos passos seguintes. */
  authHeader: string;
  /** Busca/leitura/memória do chat (handleChatBrainOp, grátis). */
  agentOp: (input: Record<string, unknown>) => Promise<OpResult>;
  fetcher?: typeof fetch;
}

const ACTIVE = ["running", "waiting_job", "needs_device"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function bgTasksReady(userId: string): Promise<boolean> {
  await primeDbFlags();
  return bgTasksAllowed(flagEnv, userId);
}

function waitUntil(p: Promise<unknown>): void {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  try {
    if (rt?.waitUntil) rt.waitUntil(p);
    else void p;
  } catch {
    void p;
  }
}

const functionsUrl = (name: string) => `${Deno.env.get("SUPABASE_URL")}/functions/v1/${name}`;

function callFunction(deps: Pick<BgEdgeDeps, "authHeader" | "fetcher">, name: string, body: unknown, headers: Record<string, string> = {}, timeoutMs = 140_000): Promise<Response> {
  return (deps.fetcher ?? fetch)(functionsUrl(name), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: deps.authHeader, apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
}

/**
 * Chama o próximo passo (sem esperar o trabalho: o passo responde 202 e trabalha sozinho). Token vencido (401) →
 * a tarefa espera a pessoa abrir o Vertal ("preciso de você"), em vez de ficar parada sem ninguém saber.
 */
function scheduleStep(deps: Pick<BgEdgeDeps, "authHeader" | "fetcher" | "admin">, runId: string, delayMs = 0): Promise<void> {
  return (async () => {
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    try {
      const r = await callFunction(deps, "creative-router", { tool: "bg_task", bg: { op: "step", runId } }, {}, 30_000);
      await r.body?.cancel().catch(() => undefined);
      if (r.status === 401) {
        const run = await fresh(deps.admin, runId);
        if (run && ["running", "waiting_job"].includes(String(run.status))) await needsDevice(deps.admin, run, run.state as ChatRunState, [], "session");
      }
    } catch (e) {
      console.warn(`[bg-tasks] próximo passo não saiu (${runId}): ${e instanceof Error ? e.message : "erro"}`);
    }
  })();
}

async function notify(admin: Admin, userId: string, surface: "chat" | "vibe", event: RunEvent, input: { conversationId: string; title: string; need?: string; lang?: "pt" | "en" | "es" }): Promise<void> {
  try {
    await notifyUser(admin, userId, runPush(surface, event, input));
  } catch {
    /* aviso é melhor esforço */
  }
}

// ─── Rotas (creative-router, tool "bg_task") ─────────────────────────────────

export async function bgTaskEdge(user: User, raw: unknown, deps: BgEdgeDeps): Promise<Response> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const op = String(b.op ?? "");
  const enabled = await bgTasksReady(user.id);
  if (op === "status") return deps.json(200, await statusOf(user, b, deps, enabled));
  if (!enabled) return deps.json(404, { error: "not_enabled" });
  switch (op) {
    case "start": return await startChat(user, b, deps);
    case "step": return await stepEdge(user, b, deps);
    case "resume": return await resumeChat(user, b, deps);
    case "stop": return await stopRun(user, b, deps);
    case "seen": return await seenRun(user, b, deps);
    default: return deps.json(400, { error: "invalid_op" });
  }
}

function publicRun(r: Record<string, unknown>) {
  return {
    id: r.id, surface: r.surface, conversation_id: r.conversation_id, status: r.status, title: r.title, steps: r.steps,
    last_label: r.last_label, progress: r.progress, pending: r.pending, reason: r.reason, error: r.error,
    created_at: r.created_at, updated_at: r.updated_at, finished_at: r.finished_at, seen_at: r.seen_at,
  };
}

async function statusOf(user: User, b: Record<string, unknown>, deps: BgEdgeDeps, enabled: boolean) {
  if (!enabled) return { enabled: false, runs: [] };
  let q = deps.admin.from(BG_TASKS_TABLE).select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(5);
  if (typeof b.conversationId === "string" && b.conversationId) q = q.eq("conversation_id", b.conversationId.slice(0, 80));
  else q = q.in("status", ACTIVE);
  if (b.surface === "chat" || b.surface === "vibe") q = q.eq("surface", b.surface);
  const { data } = await q;
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const now = Date.now();
  for (const r of rows) {
    const idle = now - Date.parse(String(r.updated_at ?? "")) ;
    const leaseOver = !r.lease_until || Date.parse(String(r.lease_until)) < now;
    // Chat: passo que caiu no meio (o servidor reinicia funções) → a pessoa voltou, retoma com o token dela.
    if (r.surface === "chat" && ["running", "waiting_job"].includes(String(r.status)) && leaseOver && idle > 90_000) waitUntil(scheduleStep(deps, String(r.id)));
    // Chat: parou só porque o token venceu → a pessoa abriu o Vertal (token novo nesta consulta): segue sozinho.
    if (r.surface === "chat" && r.status === "needs_device" && r.reason === "session") {
      const { data: resumed } = await deps.admin.from(BG_TASKS_TABLE).update({ status: "running", reason: null, pending: [], lease_until: null, updated_at: new Date().toISOString() })
        .eq("id", r.id).eq("status", "needs_device").eq("reason", "session").select("id");
      if (Array.isArray(resumed) && resumed.length) { r.status = "running"; waitUntil(scheduleStep(deps, String(r.id))); }
    }
    // Vibe Code: pedido sem sinal há 15 min (função caiu) → fecha como falha para o cartão não ficar para sempre.
    if (r.surface === "vibe" && ACTIVE.includes(String(r.status)) && idle > 15 * 60_000) {
      await deps.admin.from(BG_TASKS_TABLE).update({ status: "failed", error: "stale", finished_at: new Date().toISOString() }).eq("id", r.id).in("status", ACTIVE);
      r.status = "failed";
      r.seen_at = new Date().toISOString(); // não recarrega a conversa à toa
    }
  }
  return { enabled: true, runs: rows.map(publicRun) };
}

async function loadRun(user: User, runId: unknown, deps: BgEdgeDeps): Promise<Record<string, unknown> | null> {
  if (typeof runId !== "string" || !UUID_RE.test(runId)) return null;
  const { data } = await deps.admin.from(BG_TASKS_TABLE).select("*").eq("id", runId).eq("user_id", user.id).maybeSingle();
  return (data as Record<string, unknown> | null) ?? null;
}

async function startChat(user: User, b: Record<string, unknown>, deps: BgEdgeDeps): Promise<Response> {
  const parsed = parseChatHandoff(b, Date.now());
  if (!parsed.ok) return deps.json(400, { error: parsed.error });
  // A conversa é da pessoa?
  const { data: conv } = await deps.admin.from("creative_conversations").select("id").eq("id", parsed.conversationId).eq("user_id", user.id).maybeSingle();
  if (!conv) return deps.json(404, { error: "conversation_not_found" });
  const { data, error } = await deps.admin.from(BG_TASKS_TABLE).insert({
    user_id: user.id, surface: "chat", conversation_id: parsed.conversationId, status: "running", title: parsed.title,
    state: parsed.state, steps: parsed.state.loop.steps, client_gone: true,
    last_label: parsed.state.lang === "en" ? "Continuing on the server" : parsed.state.lang === "es" ? "Siguiendo en el servidor" : "Continuando no servidor",
  }).select("id").single();
  if (error || !data) return deps.json(409, { error: "run_active" }); // índice único: já há tarefa nesta conversa
  waitUntil(scheduleStep(deps, data.id as string));
  return deps.json(200, { ok: true, runId: data.id });
}

async function resumeChat(user: User, b: Record<string, unknown>, deps: BgEdgeDeps): Promise<Response> {
  const run = await loadRun(user, b.runId, deps);
  if (!run || run.surface !== "chat") return deps.json(404, { error: "run_not_found" });
  if (run.status !== "needs_device") return deps.json(409, { error: "not_waiting" });
  const state = run.state as ChatRunState;
  const pending = (Array.isArray(run.pending) ? run.pending : []) as AgentAction[];
  const results: ToolResult[] = (Array.isArray(b.results) ? b.results : []).slice(0, BG_LIMITS.maxPending).flatMap((r: unknown) => {
    const x = r as Record<string, unknown>;
    return typeof x?.tool === "string" ? [{ tool: String(x.tool).slice(0, 60), ok: x.ok !== false, summary: String(x.summary ?? "").slice(0, BG_LIMITS.maxResultChars) }] : [];
  });
  // Sessão vencida (sem ações pendentes): só renova o token. Com ações: os resultados do aparelho entram na rodada.
  const next = results.length ? applyResults(state, pending, results) : state;
  await deps.admin.from(BG_TASKS_TABLE).update({
    status: "running", state: next, pending: [], reason: null, steps: next.loop.steps, lease_until: null,
    client_gone: b.stayed === true ? false : true, updated_at: new Date().toISOString(),
  }).eq("id", run.id).eq("status", "needs_device");
  waitUntil(scheduleStep(deps, run.id as string));
  return deps.json(200, { ok: true });
}

async function stopRun(user: User, b: Record<string, unknown>, deps: BgEdgeDeps): Promise<Response> {
  const run = await loadRun(user, b.runId, deps);
  if (!run) return deps.json(404, { error: "run_not_found" });
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { stop_requested: true, updated_at: now };
  // Chat: para na hora (o passo em voo confere antes de gravar). Vibe: o pedido em voo confere entre as voltas.
  if (run.surface === "chat" && ACTIVE.includes(String(run.status))) Object.assign(patch, { status: "stopped", finished_at: now, pending: [] });
  await deps.admin.from(BG_TASKS_TABLE).update(patch).eq("id", run.id);
  if (run.surface === "chat" && ACTIVE.includes(String(run.status))) {
    const state = run.state as ChatRunState;
    const text = [state.replies.join("\n\n").trim(), state.lang === "en" ? "_Stopped by you._" : state.lang === "es" ? "_Detenido por ti._" : "_Interrompido por você._"].filter(Boolean).join("\n\n");
    await addAssistantMessage(deps.admin, String(run.conversation_id), encodeChatMessage(text, state.artifacts ?? []));
  }
  return deps.json(200, { ok: true });
}

async function seenRun(user: User, b: Record<string, unknown>, deps: BgEdgeDeps): Promise<Response> {
  const run = await loadRun(user, b.runId, deps);
  if (!run) return deps.json(404, { error: "run_not_found" });
  await deps.admin.from(BG_TASKS_TABLE).update({ seen_at: new Date().toISOString() }).eq("id", run.id);
  return deps.json(200, { ok: true });
}

async function stepEdge(user: User, b: Record<string, unknown>, deps: BgEdgeDeps): Promise<Response> {
  const run = await loadRun(user, b.runId, deps);
  if (!run || run.surface !== "chat") return deps.json(404, { error: "run_not_found" });
  const { data: claimed } = await deps.admin.rpc("agent_run_claim", { p_id: run.id, p_seconds: BG_LIMITS.leaseSeconds });
  if (claimed !== true) return deps.json(202, { ok: true, skipped: "busy_or_done" });
  waitUntil(chatStep(run.id as string, deps).catch((e) => console.warn(`[bg-tasks] passo falhou: ${e instanceof Error ? e.message : "erro"}`)));
  return deps.json(202, { ok: true });
}

// ─── Um passo do chat ────────────────────────────────────────────────────────

async function addAssistantMessage(admin: Admin, conversationId: string, content: string): Promise<void> {
  if (!content.trim()) return;
  await admin.from("creative_messages").insert({ conversation_id: conversationId, role: "assistant", content: content.trim(), tokens_used: 0, is_free: false });
  await admin.from("creative_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId).then(() => undefined, () => undefined);
}

async function fresh(admin: Admin, runId: string): Promise<Record<string, unknown> | null> {
  const { data } = await admin.from(BG_TASKS_TABLE).select("*").eq("id", runId).maybeSingle();
  return (data as Record<string, unknown> | null) ?? null;
}

/** Grava o estado, só se a tarefa ainda está ativa e ninguém pediu para parar. */
async function save(admin: Admin, runId: string, patch: Record<string, unknown>): Promise<boolean> {
  const { data } = await admin.from(BG_TASKS_TABLE).update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", runId).in("status", ACTIVE).eq("stop_requested", false).select("id");
  return Array.isArray(data) && data.length > 0;
}

async function finishRun(admin: Admin, run: Record<string, unknown>, state: ChatRunState, status: "done" | "failed", extra: { error?: string; event?: RunEvent } = {}): Promise<void> {
  const conversationId = String(run.conversation_id);
  const ok = await save(admin, String(run.id), {
    status, state, steps: state.loop.steps, finished_at: new Date().toISOString(), lease_until: null, pending: [],
    ...(extra.error ? { error: extra.error.slice(0, 500) } : {}),
    last_label: status === "done" ? (state.lang === "en" ? "Done" : state.lang === "es" ? "Listo" : "Pronto") : (state.lang === "en" ? "Couldn't finish" : state.lang === "es" ? "No pude terminar" : "Não consegui terminar"),
  });
  if (!ok) return; // parado no meio: a mensagem de parada já foi gravada
  await addAssistantMessage(admin, conversationId, encodeChatMessage(finalText(state), state.artifacts ?? []));
  await notify(admin, String(run.user_id), "chat", extra.event ?? (status === "done" ? "done" : "failed"), { conversationId, title: String(run.title ?? ""), lang: state.lang });
}

async function needsDevice(admin: Admin, run: Record<string, unknown>, state: ChatRunState, pending: AgentAction[], reason: "device" | "session"): Promise<void> {
  const need = reason === "session"
    ? (state.lang === "en" ? "keep going" : state.lang === "es" ? "seguir" : "continuar")
    : deviceNeedLabel(pending[0], state.lang);
  const ok = await save(admin, String(run.id), {
    status: "needs_device", state, pending, reason, lease_until: null, steps: state.loop.steps,
    last_label: (state.lang === "en" ? "Waiting for you: " : state.lang === "es" ? "Esperándote: " : "Esperando você: ") + need,
  });
  if (ok) await notify(admin, String(run.user_id), "chat", "needs_you", { conversationId: String(run.conversation_id), title: String(run.title ?? ""), need, lang: state.lang });
}

async function chatStep(runId: string, deps: BgEdgeDeps): Promise<void> {
  const run = await fresh(deps.admin, runId);
  if (!run || !["running", "waiting_job"].includes(String(run.status)) || run.stop_requested) return;
  let state = run.state as ChatRunState;
  let progress = run.progress;

  if (tooOld(state, Date.now())) {
    state = { ...state, replies: [...state.replies, state.lang === "en" ? "_I stopped after 3 hours working on this. Ask me to continue if you want._" : state.lang === "es" ? "_Paré después de 3 horas en esto. Pídeme seguir si quieres._" : "_Parei depois de 3 horas nisso. Peça para continuar se quiser._"] };
    return await finishRun(deps.admin, run, state, "done", { event: "stopped_limit" });
  }

  // E-book por páginas em andamento: consulta e volta daqui a pouco.
  if (state.job) {
    const job = state.job;
    let status: Record<string, unknown> = {};
    try {
      const r = await callFunction(deps, "creative-ebook", { action: "status", job_id: job.jobId }, {}, 30_000);
      if (r.status === 401) return await needsDevice(deps.admin, run, state, [], "session");
      status = await r.json().catch(() => ({}));
    } catch { /* tenta de novo no próximo passo */ }
    const s = String(status.status ?? "");
    if (s === "done" && typeof status.content === "string") {
      const artifact = { id: `bg${Date.now().toString(36)}`, kind: "ebook", title: String(status.title ?? job.topic).slice(0, 200), content: status.content, ...(typeof status.cover === "string" ? { cover: status.cover } : {}) };
      state = applyResults({ ...state, job: null, artifacts: [...(state.artifacts ?? []), artifact] }, [{ tool: "ebook", topic: job.topic, pages: job.pages } as unknown as AgentAction], [{ tool: "ebook", ok: true, summary: `Ebook "${artifact.title}" com ${status.pages ?? job.pages} páginas pronto e mostrado ao usuário.` }]);
      progress = pushProgress(progress, `E-book pronto: ${artifact.title}`);
    } else if (s === "failed" || Date.now() - job.startedAt > BG_LIMITS.jobMaxWaitMs) {
      state = applyResults({ ...state, job: null }, [{ tool: "ebook", topic: job.topic, pages: job.pages } as unknown as AgentAction], [{ tool: "ebook", ok: false, summary: `O e-book falhou${status.refunded ? " (créditos devolvidos)" : ""}. Diga isso ao usuário; não troque por um documento do Office.` }]);
    } else {
      const pct = Math.max(0, Math.min(100, Math.round(Number(status.progress ?? 0))));
      if (!(await save(deps.admin, runId, { status: "waiting_job", state, last_label: `${job.label}: ${pct}%`, lease_until: null }))) return;
      waitUntil(scheduleStep(deps, runId, BG_LIMITS.jobPollMs));
      return;
    }
    if (!(await save(deps.admin, runId, { status: "running", state, progress, steps: state.loop.steps, lease_until: null }))) return;
    waitUntil(scheduleStep(deps, runId));
    return;
  }

  // Pergunta ao cérebro do chat (mesmo agent_chat do navegador: mesmos créditos e limites).
  const wasFinal = isFinalRound(state);
  let resp: Response;
  try {
    resp = await callFunction(deps, "creative-router", brainBody(state, String(run.conversation_id), wasFinal && state.round > 0));
  } catch {
    // Rede/tempo: tenta de novo em 20 s (o lease já foi solto pelo save).
    if (await save(deps.admin, runId, { lease_until: null })) waitUntil(scheduleStep(deps, runId, 20_000));
    return;
  }
  if (resp.status === 401) return await needsDevice(deps.admin, run, state, [], "session");
  const data = await resp.json().catch(() => ({})) as Record<string, unknown>;
  if (!resp.ok) {
    const code = String(data.error ?? "");
    if (code.startsWith("rate_limit_exceeded") && state.rateWaits < BG_LIMITS.maxRateWaits) {
      state = { ...state, rateWaits: state.rateWaits + 1 };
      if (await save(deps.admin, runId, { state, lease_until: null, last_label: state.lang === "en" ? "Waiting a minute (message limit)" : state.lang === "es" ? "Esperando un minuto (límite de mensajes)" : "Esperando um minuto (limite de mensagens)" })) {
        waitUntil(scheduleStep(deps, runId, BG_LIMITS.rateWaitMs));
      }
      return;
    }
    if (code === "deduction_failed" || code === "insufficient_credits") {
      state = { ...state, replies: [...state.replies, creditsStopLine(state.loop.steps, state.lang)] };
      return await finishRun(deps.admin, run, state, "done", { event: "stopped_limit" });
    }
    return await finishRun(deps.admin, run, state, "failed", { error: code || `http_${resp.status}` });
  }
  const turn = parseBrainTurn(data);
  if (!turn) return await finishRun(deps.admin, run, state, "failed", { error: "bad_turn" });
  state = { ...state, calls: state.calls + 1, rateWaits: 0, round: state.round + 1, replies: turn.reply ? [...state.replies, turn.reply].slice(-BG_LIMITS.maxReplies) : state.replies };

  const plan = planAfterTurn(state, turn, wasFinal && state.round > 1);
  if (plan.kind === "finish") return await finishRun(deps.admin, run, state, "done");

  // Ferramentas de leitura: rodam aqui, em ordem.
  const ran: AgentAction[] = [];
  const results: ToolResult[] = [];
  for (const action of plan.server) {
    const fresh2 = await fresh(deps.admin, runId);
    if (!fresh2 || fresh2.stop_requested || !ACTIVE.includes(String(fresh2.status))) return; // parado no meio
    await save(deps.admin, runId, { last_label: bgActionLabel(action, state.lang) });
    const a = action as Record<string, unknown>;
    if (a.tool === "ebook") {
      // E-book por páginas: começa o trabalho no servidor e acompanha nos próximos passos (até 50 min).
      try {
        const r = await callFunction(deps, "creative-ebook", { topic: a.topic, pages: a.pages }, { "X-Idempotency-Key": `bg-${runId}-${state.calls}` }, 60_000);
        if (r.status === 401) return await needsDevice(deps.admin, run, state, [], "session");
        const d = await r.json().catch(() => ({})) as Record<string, unknown>;
        if (r.ok && typeof d.job_id === "string") {
          state = { ...state, job: { jobId: d.job_id, topic: String(a.topic ?? "").slice(0, 300), pages: Number(a.pages), startedAt: Date.now(), label: bgActionLabel(action, state.lang) } };
          continue; // o resultado entra quando o trabalho terminar
        }
        ran.push(action);
        results.push({ tool: "ebook", ok: false, summary: `O e-book não começou (${String(d.error ?? r.status)}). Diga isso ao usuário; não troque por um documento do Office.` });
      } catch {
        ran.push(action);
        results.push({ tool: "ebook", ok: false, summary: "O e-book não começou agora. Diga isso ao usuário." });
      }
      continue;
    }
    ran.push(action);
    results.push(await runServerAction(action, state.timezone, deps));
  }
  if (ran.length) {
    state = applyResults(state, ran, results);
    for (let i = 0; i < results.length; i++) if (results[i].ok) progress = pushProgress(progress, bgActionLabel(ran[i], state.lang));
  }

  if (plan.device.length) {
    // O resto precisa do aparelho: espera a pessoa (o e-book, se começou, segue no servidor do mesmo jeito).
    await save(deps.admin, runId, { progress });
    return await needsDevice(deps.admin, run, state, plan.device, "device");
  }
  if (!(await save(deps.admin, runId, { status: state.job ? "waiting_job" : "running", state, progress, steps: state.loop.steps, lease_until: null }))) return;
  waitUntil(scheduleStep(deps, runId, state.job ? BG_LIMITS.jobPollMs : 0));
}

async function runServerAction(action: AgentAction, timezone: string, deps: BgEdgeDeps): Promise<ToolResult> {
  const a = action as Record<string, unknown>;
  const tool = String(a.tool);
  try {
    const input = agentOpInput(action, timezone);
    if (input) {
      const [, body] = await deps.agentOp(input);
      const d = (body ?? {}) as Record<string, unknown>;
      if (tool === "memory") {
        const items = Array.isArray(d.items) ? (d.items as Array<{ kind?: string; content?: string }>) : [];
        if (d.enabled === false) return { tool, ok: true, summary: "A memória está desligada pelo usuário." };
        return { tool, ok: true, summary: items.length ? `Memórias do usuário (${items.length}):\n${items.slice(0, 60).map((m) => `- [${m.kind}] ${m.content}`).join("\n")}` : "Ainda não há memórias salvas deste usuário." };
      }
      return { tool, ok: Boolean(d.ok), summary: String(d.summary ?? (tool === "web_search" ? "Nenhum resultado." : "Não consegui ler a página.")).slice(0, BG_LIMITS.maxResultChars) };
    }
    if (tool === "weather") return await serverWeather(String(a.place ?? ""), deps.fetcher ?? fetch);
    return { tool, ok: false, summary: "Esta ferramenta precisa do aparelho." };
  } catch (e) {
    return { tool, ok: false, summary: `Falhou no servidor: ${e instanceof Error ? e.message.slice(0, 120) : "erro"}` };
  }
}

const WMO: Record<number, string> = {
  0: "céu limpo", 1: "quase limpo", 2: "parcialmente nublado", 3: "nublado", 45: "neblina", 48: "neblina", 51: "garoa fraca", 53: "garoa", 55: "garoa forte",
  61: "chuva fraca", 63: "chuva", 65: "chuva forte", 71: "neve fraca", 73: "neve", 75: "neve forte", 80: "pancadas fracas", 81: "pancadas de chuva",
  82: "pancadas fortes", 95: "trovoadas", 96: "trovoadas com granizo", 99: "trovoadas com granizo",
};

async function serverWeather(place: string, f: typeof fetch): Promise<ToolResult> {
  const tool = "weather";
  let where: { latitude: number; longitude: number; label: string } | null = null;
  for (const name of [place, place.split(",")[0]]) {
    const r = await f(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name.trim())}&count=1&language=pt`, { signal: AbortSignal.timeout(15_000) });
    const hit = r.ok ? (await r.json())?.results?.[0] : null;
    if (hit) { where = { latitude: hit.latitude, longitude: hit.longitude, label: [hit.name, hit.admin1, hit.country].filter(Boolean).join(", ") }; break; }
  }
  if (!where) return { tool, ok: false, summary: `Lugar não encontrado: ${place}. Peça a cidade ao usuário.` };
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${where.latitude}&longitude=${where.longitude}` +
    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=3&timezone=auto";
  const r = await f(url, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) return { tool, ok: false, summary: "O serviço de clima não respondeu agora." };
  const d = await r.json();
  const c = d.current ?? {};
  const days = (d.daily?.time ?? []).map((day: string, i: number) =>
    `${day}: ${WMO[d.daily.weather_code[i]] ?? "tempo variado"}, ${d.daily.temperature_2m_min[i]}–${d.daily.temperature_2m_max[i]} °C, chuva ${d.daily.precipitation_probability_max[i] ?? 0}%`);
  return { tool, ok: true, summary: [`Local: ${where.label} (fuso ${d.timezone}).`, `Agora: ${WMO[c.weather_code] ?? "tempo variado"}, ${c.temperature_2m} °C (sensação ${c.apparent_temperature} °C), umidade ${c.relative_humidity_2m}%, vento ${c.wind_speed_10m} km/h.`, ...days].join("\n") };
}

// ─── Vibe Code ───────────────────────────────────────────────────────────────

/** Registra o pedido do Vibe Code como tarefa (para a tela mostrar "ainda trabalhando" e para o "Parar"). */
export async function vibeRunStart(admin: Admin, userId: string, conversationId: string, title: string): Promise<string | null> {
  try {
    // Uma tarefa ativa por conversa: a anterior (travada) fecha como falha.
    await admin.from(BG_TASKS_TABLE).update({ status: "failed", error: "replaced", finished_at: new Date().toISOString() })
      .eq("surface", "vibe").eq("conversation_id", conversationId).in("status", ACTIVE).lt("updated_at", new Date(Date.now() - 15 * 60_000).toISOString());
    const { data } = await admin.from(BG_TASKS_TABLE).insert({
      user_id: userId, surface: "vibe", conversation_id: conversationId.slice(0, 80), status: "running", title: title.replace(/\s+/g, " ").slice(0, 120),
      last_label: "Trabalhando",
    }).select("id").single();
    return (data?.id as string | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Passo do Vibe Code (rótulo curto para a tela, no máximo a cada poucos segundos). */
export async function vibeRunLabel(admin: Admin, runId: string, label: string, steps: number): Promise<void> {
  await admin.from(BG_TASKS_TABLE).update({ last_label: label.slice(0, 200), steps, updated_at: new Date().toISOString() }).eq("id", runId).in("status", ACTIVE).then(() => undefined, () => undefined);
}

/** A pessoa pediu "Parar"? (o Vibe Code confere entre as voltas, com cache curto) */
export async function vibeRunStopRequested(admin: Admin, runId: string): Promise<boolean> {
  try {
    const { data } = await admin.from(BG_TASKS_TABLE).select("stop_requested").eq("id", runId).maybeSingle();
    return data?.stop_requested === true;
  } catch {
    return false;
  }
}

export async function vibeRunFinish(admin: Admin, run: { id: string; userId: string; conversationId: string; title: string }, outcome: { status: "done" | "failed" | "stopped"; clientGone: boolean; error?: string }): Promise<void> {
  try {
    await admin.from(BG_TASKS_TABLE).update({
      status: outcome.status, client_gone: outcome.clientGone, finished_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      last_label: outcome.status === "done" ? "Pronto" : outcome.status === "stopped" ? "Parado" : "Não consegui terminar",
      ...(outcome.error ? { error: outcome.error.slice(0, 500) } : {}),
    }).eq("id", run.id);
    // Avisa só quem saiu da tela (quem está olhando já viu).
    if (outcome.clientGone && outcome.status !== "stopped") {
      await notify(admin, run.userId, "vibe", outcome.status === "done" ? "done" : "failed", { conversationId: run.conversationId, title: run.title });
    }
  } catch {
    /* melhor esforço */
  }
}

/** "Executar todas" com a pessoa fora da tela: pede a próxima tarefa do plano ao próprio Vibe Code. */
export function vibeChainNextRequest(authHeader: string, body: Record<string, unknown>): Promise<void> {
  return (async () => {
    try {
      const r = await fetch(functionsUrl("vibe-code-agent"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: authHeader, apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
      await r.body?.cancel().catch(() => undefined); // o pedido segue no servidor (waitUntil) sem ninguém lendo
    } catch (e) {
      console.warn(`[bg-tasks] próxima tarefa do plano não saiu: ${e instanceof Error ? e.message : "erro"}`);
    }
  })();
}
