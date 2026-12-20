// Vertal Linux · lógica do servidor com dependências injetadas (banco, créditos, sandbox, cérebro). Sem Deno/Supabase aqui:
// a função vertal-linux liga as dependências reais (edge.ts) e os testes usam falsas. Portado do LOUCA (server/linux.ts).
// Cobrança (Laércio 11/12/2026 00:58 + 01:00, "ambos desconta créditos"): os dois modos pagam o cérebro; a Nuvem paga também
// o tempo de Linux. Mesmo extrato do Vertal (execute_atomic_credit_deduction / _topup), categoria vertal_linux,
// idempotência em toda cobrança/devolução. Conta admin (is_admin) nunca paga.
import {
  type Action, type ActResult, actionCommand, agentChargeUpTo, agentSystem, checkCommand, cloudStartCost, compactHist, type Ev, judge, type Lang, lang,
  LEDGER_CATEGORY, linuxAllowed, type LinuxConfig, MAX_ACTIVE_RUNS, MAX_PROJECTS, type Mode, noCreditBody, parseAgent, RECHARGE_URL, resultText,
  retailFromWholesale, RUN_STALE_MS, STEP_LINES, wholesaleFromUsd,
} from "./core.ts";
import { LONG_RUN_LIMITS, loopNudgeSummary, newLoopState, recordStep, type LoopState } from "../agentLongRun.ts"; // LONG_RUN

export interface Project { id: string; user_id: string; name: string; mode: Mode; created_at: number; updated_at: number }
export interface Sess { id: string; user_id: string; project_id: string; sandbox: string | null; status: string; started_at: number; last_at: number; paid_until: number; charged: number }
export interface Run {
  id: string; user_id: string; project_id: string; mode: Mode; prompt: string; status: string; hold: number; held: number; wholesale: number; steps: number;
  history: Array<{ role: string; content: string }>; pending: Action[] | null; final: string | null; charged: number | null; refunded: number | null; created_at: number; updated_at: number;
}

export interface LinuxStore {
  listProjects(userId: string): Promise<Array<Pick<Project, "id" | "name" | "mode" | "created_at" | "updated_at">>>;
  countProjects(userId: string): Promise<number>;
  insertProject(p: Project): Promise<void>;
  getProject(userId: string, id: string): Promise<Project | null>;
  deleteProject(id: string): Promise<void>;
  touchProject(id: string, t: number): Promise<void>;
  liveSession(projectId: string): Promise<Sess | null>;
  getSession(id: string): Promise<Sess | null>;
  insertSession(s: Sess): Promise<void>;
  updateSession(id: string, patch: Partial<Sess>): Promise<void>;
  closeProjectSessions(projectId: string): Promise<void>;
  expiredSessions(userId: string, before: number): Promise<Sess[]>;
  insertRun(r: Run): Promise<void>;
  getRun(userId: string, id: string): Promise<Run | null>;
  updateRun(id: string, patch: Partial<Run>): Promise<void>;
  countActiveRuns(userId: string, since: number): Promise<number>;
  staleRuns(userId: string, before: number): Promise<Run[]>;
  recentRuns(projectId: string): Promise<Array<Pick<Run, "id" | "prompt" | "status" | "charged" | "refunded" | "steps" | "final" | "created_at">>>;
}

export interface DebitOut { ok: boolean; balance: number | null; insufficient?: boolean }
export interface LinuxDeps {
  cfg: LinuxConfig;
  store: LinuxStore;
  now: () => number;
  uuid: () => string;
  isAdmin: (userId: string) => Promise<boolean>;
  balance: (userId: string) => Promise<number | null>;
  /** execute_atomic_credit_deduction (idempotente pela chave). */
  debit: (userId: string, amount: number, reason: string, key: string, meta: Record<string, unknown>) => Promise<DebitOut>;
  /** execute_atomic_credit_topup (idempotente pela chave). */
  refund: (userId: string, amount: number, reason: string, key: string) => Promise<boolean>;
  /** Controlador de sandboxes na nuvem (POST com token). status 503 = não configurado; 504 = tempo esgotado. */
  sandbox: <T>(path: string, body: unknown, timeoutMs: number) => Promise<{ status: number; data: T | null }>;
  /** Cérebro: VERTAL Code AI (mesma cadeia de modelos). costUsd = custo real do pedido. */
  brain: (messages: Array<{ role: string; content: string }>, timeoutMs: number) => Promise<{ content: string; costUsd: number } | { error: string }>;
  log?: (m: string) => void;
}

export interface Out { status: number; body: Record<string, unknown> }
const ok = (body: Record<string, unknown> = {}, status = 200): Out => ({ status, body: { ok: true, ...body } });
const bad = (error: string, status: number, extra: Record<string, unknown> = {}): Out => ({ status, body: { ok: false, error, ...extra } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── Créditos (admin nunca paga) ──────────────────────────────────────────────────────────────────────────
interface Charge { ok: boolean; charged: number; balance: number | null; error?: string; needed?: number }
async function charge(d: LinuxDeps, userId: string, admin: boolean, amount: number, reason: string, key: string, meta: Record<string, unknown>): Promise<Charge> {
  if (amount <= 0 || admin) return { ok: true, charged: 0, balance: null };
  const r = await d.debit(userId, amount, reason, key, { app: "vertal_linux", ...meta });
  if (r.ok) return { ok: true, charged: amount, balance: r.balance };
  return { ok: false, charged: 0, error: r.insufficient ? "insufficient_credits" : "debit_failed", needed: amount, balance: r.insufficient ? (r.balance ?? (await d.balance(userId))) : r.balance };
}
async function giveBack(d: LinuxDeps, userId: string, amount: number, reason: string, key: string): Promise<number> {
  if (amount <= 0) return 0;
  const r = await d.refund(userId, amount, reason, `refund:${key}`);
  if (!r) d.log?.(`[vertal-linux] refund falhou ${reason}`);
  return r ? amount : 0;
}

const pubSess = (s: Sess) => ({ id: s.id, on: s.status === "on", paidUntil: s.paid_until, charged: s.charged, startedAt: s.started_at });

// ── Nuvem ────────────────────────────────────────────────────────────────────────────────────────────────
async function cloudStart(d: LinuxDeps, userId: string, admin: boolean, p: Project, l: Lang): Promise<Out> {
  const P = d.cfg.prices;
  let s = await d.store.liveSession(p.id);
  if (s?.sandbox) {
    const a = await d.sandbox<{ alive: boolean }>("/alive", { sandbox: s.sandbox }, 20_000);
    if (a.data?.alive) return ok({ session: pubSess(s), reused: true, charged: 0 });
  }
  const paidLeft = !!s && s.paid_until > d.now();
  const cost = paidLeft ? 0 : cloudStartCost(P);
  const sid = paidLeft ? s!.id : d.uuid();
  const key = `vertal-linux-start-${sid}`;
  let paid = 0;
  if (cost > 0) {
    const c = await charge(d, userId, admin, cost, "vertal_linux:cloud_start", key, { project: p.id, minutes: P.cloudBlockMin });
    if (!c.ok) return c.error === "insufficient_credits" ? { status: 402, body: noCreditBody(c.needed ?? 1, c.balance, l) } : bad(c.error ?? "debit_failed", 502);
    paid = c.charged;
  }
  const r = await d.sandbox<{ ok: boolean; sandbox: string }>("/start", { project: p.id, user: userId, timeout: 3600, idle: P.cloudBlockMin * 60 }, 100_000);
  if (!r.data?.sandbox) {
    const back = await giveBack(d, userId, paid, "vertal_linux:cloud_start", key);
    return bad(r.status === 503 ? "linux_unavailable" : "linux_start_failed", 502, { refunded: back });
  }
  const t = d.now();
  if (paidLeft) {
    await d.store.updateSession(sid, { sandbox: r.data.sandbox, last_at: t });
  } else {
    if (s) await d.store.updateSession(s.id, { status: "off" });
    await d.store.insertSession({ id: sid, user_id: userId, project_id: p.id, sandbox: r.data.sandbox, status: "on", started_at: t, last_at: t, paid_until: t + P.cloudBlockMin * 60_000, charged: paid });
  }
  s = await d.store.getSession(sid);
  return ok({ session: s ? pubSess(s) : null, charged: paid });
}

interface ExecOut { ok: boolean; code?: number; out?: string; err?: string; charged?: number; status?: number; error?: string; needed?: number; balance?: number | null }
/** Roda um comando no Linux na nuvem; cobra mais um bloco quando o tempo pago acabou e religa sozinho se ele desligou parado. */
async function cloudExec(d: LinuxDeps, userId: string, admin: boolean, p: Project, cmd: string, stdinB64?: string, timeout = 120): Promise<ExecOut> {
  const P = d.cfg.prices;
  const s = await d.store.liveSession(p.id);
  if (!s) return { ok: false, status: 409, error: "linux_off" };
  let charged = 0, key = "";
  if (d.now() > s.paid_until) {
    const block = Math.floor((d.now() - s.started_at) / (P.cloudBlockMin * 60_000));
    key = `vertal-linux-block-${s.id}-${block}`;
    const c = await charge(d, userId, admin, P.cloudBlock, "vertal_linux:cloud_minutes", key, { project: p.id, minutes: P.cloudBlockMin });
    if (!c.ok) return { ok: false, status: c.error === "insufficient_credits" ? 402 : 502, error: c.error, needed: c.needed, balance: c.balance };
    charged = c.charged;
    await d.store.updateSession(s.id, { paid_until: d.now() + P.cloudBlockMin * 60_000, charged: s.charged + charged });
  }
  const t = Math.max(5, Math.min(timeout, 120));
  const exec = (sb: string) => d.sandbox<{ code: number; out: string; err: string }>("/exec", { sandbox: sb, cmd, stdin_b64: stdinB64, timeout: t }, (t + 25) * 1000);
  let r = s.sandbox ? await exec(s.sandbox) : { status: 410, data: null };
  if (r.status === 410 || r.status === 404) {
    // desligou sozinho (5 min parado): dentro do tempo pago, religa sem cobrar de novo
    const again = await d.sandbox<{ sandbox: string }>("/start", { project: p.id, user: userId, timeout: 3600, idle: P.cloudBlockMin * 60 }, 100_000);
    if (!again.data?.sandbox) {
      if (charged) await giveBack(d, userId, charged, "vertal_linux:cloud_minutes", key);
      await d.store.updateSession(s.id, { status: "off", sandbox: null });
      return { ok: false, status: 409, error: "linux_off" };
    }
    await d.store.updateSession(s.id, { sandbox: again.data.sandbox });
    r = await exec(again.data.sandbox);
  }
  await d.store.updateSession(s.id, { last_at: d.now() });
  if (!r.data || typeof r.data.code !== "number") return { ok: false, status: 502, error: r.status === 504 ? "linux_timeout" : "linux_exec_failed" };
  return { ok: true, code: r.data.code, out: String(r.data.out ?? ""), err: String(r.data.err ?? ""), charged };
}

// ── Agente ───────────────────────────────────────────────────────────────────────────────────────────────
/** Fecha um pedido: cobra o usado (mín. 1, máx. a reserva) e devolve o resto. Falha do cérebro = devolve tudo. */
export async function settle(d: LinuxDeps, run: Run, okRun: boolean, final: string): Promise<{ charged: number; refunded: number }> {
  if (["done", "failed", "cancelled"].includes(run.status)) return { charged: run.charged ?? 0, refunded: run.refunded ?? 0 };
  const c = run.held > 0 ? agentChargeUpTo(run.wholesale, okRun && run.steps > 0, run.held, d.cfg.prices) : 0;
  const back = run.held - c;
  const refunded = await giveBack(d, run.user_id, back, "vertal_linux:agent", `vertal-linux-run-${run.id}`);
  const status = okRun ? "done" : "failed";
  await d.store.updateRun(run.id, { status, final: final.slice(0, 4000), charged: c, refunded, pending: null, updated_at: d.now() });
  run.status = status; run.charged = c; run.refunded = refunded;
  return { charged: c, refunded };
}

/** LONG_RUN: estado do detector de laço por pedido (vive na instância da função; corte = recomeça a contagem). */
const loopStates = new Map<string, LoopState>();
void LONG_RUN_LIMITS;

type StepBody = { results?: Array<{ id: string } & ActResult>; approve?: boolean };

async function agentStep(d: LinuxDeps, userId: string, admin: boolean, run: Run, p: Project, body: StepBody, l: Lang): Promise<Out> {
  const P = d.cfg.prices;
  let hist = run.history.slice();
  const events: Ev[] = [];
  const t0 = d.now();
  let pending: Action[] = run.pending ?? [];
  const save = async (status: string) => {
    await d.store.updateRun(run.id, { history: hist, pending: pending.length ? pending : null, wholesale: run.wholesale, steps: run.steps, held: run.held, status, updated_at: d.now() });
    run.status = status;
  };
  const reply = (status: string, extra: Record<string, unknown> = {}) => ok({ run: run.id, status, events, pending: pending.length ? pending : undefined, steps: run.steps, hold: run.held, ...extra });
  const credit402 = async (r: { needed?: number; balance?: number | null }) => {
    pending = [];
    await save("running");
    const s = await settle(d, run, run.steps > 0, "insufficient_credits");
    return { status: 402, body: noCreditBody(r.needed ?? 1, r.balance ?? 0, l, { run: run.id, events, ...s }) } as Out;
  };
  // LONG_RUN: detector de laço (mesma ação falhando 3x → aviso ao cérebro; 5x, ou 8 falhas seguidas → para).
  const loop = loopStates.get(run.id) ?? newLoopState();
  const track = (a: Action, okAct: boolean, lines: string[]): boolean => {
    const { verdict, repeats, state } = recordStep(loopStates.get(run.id) ?? loop, { tool: a.tool, cmd: a.cmd, path: a.path }, okAct);
    loopStates.set(run.id, state);
    if (verdict === "nudge") lines.push(loopNudgeSummary(a.tool, repeats, l));
    return verdict === "stop";
  };
  const loopStop = async (): Promise<Out> => {
    pending = []; loopStates.delete(run.id);
    events.push({ type: "say", text: STEP_LINES.loop[l] }); await save("running"); const s = await settle(d, run, true, STEP_LINES.loop[l]); return reply("done", s);
  };
  const runCloud = async (acts: Action[], lines: string[]): Promise<Out | null> => {
    for (const a of acts) {
      if (a.verdict?.kind === "danger" && body.approve !== true) { const r = { skipped: "the user did not confirm this destructive action" }; events.push({ type: "action", action: a, result: r }); lines.push(resultText(a, r)); continue; }
      const { cmd, stdin } = actionCommand(a);
      const r = await cloudExec(d, userId, admin, p, cmd, stdin);
      if (!r.ok) {
        if (r.error === "insufficient_credits") return credit402(r);
        const rr = { skipped: r.error }; events.push({ type: "action", action: a, result: rr }); lines.push(resultText(a, rr));
        if (r.error === "linux_off") { pending = []; await save("paused"); return reply("linux_off"); }
        if (track(a, false, lines)) return loopStop(); // LONG_RUN
        continue;
      }
      const rr = { code: r.code, out: r.out, err: r.err };
      events.push({ type: "action", action: a, result: rr }); lines.push(resultText(a, rr));
      if (track(a, rr.code === 0, lines)) return loopStop();
    }
    return null;
  };

  // 1) ações pendentes (confirmação ou resultados do celular)
  if (pending.length) {
    const lines: string[] = [];
    if (run.mode === "local") {
      const res = new Map((body.results ?? []).map((r) => [r.id, r]));
      for (const a of pending) {
        if (a.verdict?.kind === "danger" && body.approve !== true) { const r = { skipped: "the user did not confirm this destructive action" }; events.push({ type: "action", action: a, result: r }); lines.push(resultText(a, r)); continue; }
        const r = res.get(a.id);
        if (!r) return reply("local", { need: "results" });
        const rr = r.skipped ? { skipped: String(r.skipped).slice(0, 200) } : { code: r.code, out: String(r.out ?? "").slice(0, 30_000), err: String(r.err ?? "").slice(0, 10_000) };
        events.push({ type: "action", action: a, result: rr }); lines.push(resultText(a, rr));
        if (track(a, !r.skipped && r.code === 0, lines)) return loopStop();
      }
    } else {
      const stop = await runCloud(pending, lines);
      if (stop) return stop;
    }
    pending = [];
    hist.push({ role: "user", content: `Results:\n\n${lines.join("\n\n")}` });
  }

  // 2) laço do cérebro (cada chamada HTTP fica abaixo de ~50 s; o navegador chama de novo)
  let badJson = 0, nudged = 0;
  while (true) {
    if (run.steps >= P.maxSteps) {
      const msg = STEP_LINES.maxSteps[l];
      events.push({ type: "say", text: msg }); await save("running"); const s = await settle(d, run, true, msg); return reply("done", s);
    }
    if (run.held > 0 && retailFromWholesale(run.wholesale, P) >= run.held && P.agentHold > 0) {
      // LONG_RUN: renova a reserva (mesmo valor de antes, agentHold) enquanto há saldo; sem saldo → para e avisa.
      const n = Math.round(run.held / P.agentHold);
      const c = await charge(d, userId, admin, P.agentHold, "vertal_linux:agent", `vertal-linux-run-hold-${run.id}-${n}`, { project: p.id, mode: run.mode, renew: n });
      if (c.ok && c.charged > 0) { run.held += c.charged; await save("running"); continue; }
      const msg = c.error === "insufficient_credits" ? STEP_LINES.credits[l] : STEP_LINES.reserve[l];
      events.push({ type: "say", text: msg }); await save("running"); const s = await settle(d, run, true, msg); return reply("done", s);
    }
    if (run.held > 0 && retailFromWholesale(run.wholesale, P) >= run.held) {
      const msg = STEP_LINES.reserve[l];
      events.push({ type: "say", text: msg }); await save("running"); const s = await settle(d, run, true, msg); return reply("done", s);
    }
    const msgs = compactHist(hist).map((m) => ({ ...m }));
    const last = msgs[msgs.length - 1];
    if (last?.role === "user") last.content += '\n\n(Answer ONLY with the JSON object {"say":…,"actions":[…],"done":…}. To change files or run anything, use actions; never just describe code.)';
    const left = 50_000 - (d.now() - t0);
    const b = await d.brain([{ role: "system", content: agentSystem(run.mode, l) }, ...msgs], Math.max(15_000, Math.min(45_000, left)));
    if ("error" in b) {
      await save("running");
      const s = await settle(d, run, false, b.error);
      return { status: 502, body: { ok: false, error: b.error, run: run.id, events, ...s } };
    }
    run.steps += 1; run.wholesale += wholesaleFromUsd(b.costUsd, P);
    const parsed = parseAgent(b.content);
    if (!parsed) badJson += 1; else badJson = 0;
    if (!parsed && badJson >= 2) {
      const msg = STEP_LINES.badFormat[l];
      events.push({ type: "say", text: msg }); await save("running"); const s = await settle(d, run, false, "bad_format"); return reply("failed", s);
    }
    if (!parsed) {
      if (!/```|\{\s*"/.test(b.content) && b.content.length < 1500) {
        const say = b.content.trim(); events.push({ type: "say", text: say });
        hist.push({ role: "assistant", content: JSON.stringify({ say, actions: [], done: true }) }); await save("running");
        const s = await settle(d, run, true, say); return reply("done", s);
      }
      hist.push({ role: "assistant", content: b.content.slice(0, 2000) }, { role: "user", content: "That was not valid JSON. Reply with ONE valid JSON object only (escape newlines in strings as \\n, no text after it)." });
      if (d.now() - t0 > 40_000) { await save("running"); return reply("running"); }
      continue;
    }
    hist.push({ role: "assistant", content: JSON.stringify({ say: parsed.say, actions: parsed.actions.map(({ id: _i, verdict: _v, ...x }) => (x.content && x.content.length > 1500 ? { ...x, content: `${x.content.slice(0, 1500)}…` } : x)), done: parsed.done }) });
    if (parsed.say) events.push({ type: "say", text: parsed.say });
    if (!parsed.actions.length && !parsed.done && nudged < 1) {
      nudged += 1;
      hist.push({ role: "user", content: parsed.rawCount ? 'Your actions were not in the required shape. Use exactly {"tool":"run","cmd":"..."} / {"tool":"write","path":"...","content":"..."} / {"tool":"read","path":"..."} / {"tool":"list","path":"."}.' : 'You said what you will do but sent no actions. Send the actions now (or "done":true if nothing is needed).' });
      continue;
    }
    if (!parsed.actions.length) { await save("running"); const s = await settle(d, run, true, parsed.say); return reply("done", s); }
    for (const a of parsed.actions) a.verdict = judge(a, run.mode);
    const blocked = parsed.actions.filter((a) => a.verdict?.kind === "blocked");
    const go = parsed.actions.filter((a) => a.verdict?.kind !== "blocked");
    const lines = blocked.map((a) => { const r = { skipped: `blocked by Vertal safety (${(a.verdict as { why: string }).why})` }; events.push({ type: "action", action: a, result: r }); return resultText(a, r); });
    if (!go.length) { hist.push({ role: "user", content: `Results:\n\n${lines.join("\n\n")}` }); continue; }
    pending = go;
    if (blocked.length) hist.push({ role: "user", content: `Results (blocked):\n\n${lines.join("\n\n")}` });
    if (go.some((a) => a.verdict?.kind === "danger")) { await save("confirm"); return reply("confirm"); }
    if (run.mode === "local") { await save("local"); return reply("local"); }
    const out: string[] = [];
    const stop = await runCloud(go, out);
    if (stop) return stop;
    pending = [];
    hist.push({ role: "user", content: `Results:\n\n${out.join("\n\n")}` });
    hist = hist.slice(-40);
    if (d.now() - t0 > 35_000) { await save("running"); return reply("running"); }
  }
}

/** Arruma a casa da conta: fecha pedidos parados há mais de 20 min (cobra o usado, devolve o resto) e desliga sessões vencidas. */
export async function cleanupUser(d: LinuxDeps, userId: string): Promise<number> {
  const stale = await d.store.staleRuns(userId, d.now() - RUN_STALE_MS);
  for (const r of stale) await settle(d, r, r.steps > 0, "timeout");
  const old = await d.store.expiredSessions(userId, d.now() - 10 * 60_000);
  for (const s of old) {
    if (s.sandbox) await d.sandbox("/stop", { sandbox: s.sandbox }, 30_000);
    await d.store.updateSession(s.id, { status: "off", sandbox: null });
  }
  return stale.length + old.length;
}

// ── Entrada única (POST {op, ...}) ───────────────────────────────────────────────────────────────────────
export async function handleLinux(d: LinuxDeps, user: { id: string }, raw: unknown): Promise<Out> {
  if (!linuxAllowed(d.cfg, user.id)) return bad("not_found", 404);
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const op = String(body.op ?? "state");
  const l = lang(body.lang);
  const uid = user.id;
  const admin = await d.isAdmin(uid);
  const proj = async () => (typeof body.project === "string" && UUID.test(body.project) ? d.store.getProject(uid, body.project) : null);

  if (op === "state") {
    await cleanupUser(d, uid).catch((e) => d.log?.(`[vertal-linux] cleanup: ${e instanceof Error ? e.message : e}`));
    const [balance, projects] = await Promise.all([admin ? Promise.resolve(null) : d.balance(uid), d.store.listProjects(uid)]);
    return ok({ prices: d.cfg.prices, admin, balance, recharge_url: RECHARGE_URL, cloud: !!(d.cfg.url && d.cfg.token), projects });
  }
  if (op === "project_create") {
    const name = String(body.name ?? "").trim().slice(0, 60) || "Projeto";
    if (body.mode !== "cloud" && body.mode !== "local") return bad("mode_required", 400); // a pessoa escolhe; nunca escolhemos por ela
    if ((await d.store.countProjects(uid)) >= MAX_PROJECTS) return bad("too_many_projects", 400);
    const id = d.uuid(), t = d.now();
    const p: Project = { id, user_id: uid, name, mode: body.mode, created_at: t, updated_at: t };
    await d.store.insertProject(p);
    return ok({ project: { id, name, mode: p.mode, created_at: t, updated_at: t } });
  }
  if (op === "project_get") {
    const p = await proj(); if (!p) return bad("project_not_found", 404);
    const s = await d.store.liveSession(p.id);
    return ok({ project: p, session: s ? pubSess(s) : null, runs: await d.store.recentRuns(p.id) });
  }
  if (op === "project_delete") {
    const p = await proj(); if (!p) return bad("project_not_found", 404);
    const s = await d.store.liveSession(p.id);
    if (s?.sandbox) await d.sandbox("/stop", { sandbox: s.sandbox }, 60_000);
    if (p.mode === "cloud") await d.sandbox("/delete_project", { project: p.id }, 60_000);
    await d.store.closeProjectSessions(p.id);
    await d.store.deleteProject(p.id);
    return ok();
  }
  if (op === "cloud_start") {
    const p = await proj(); if (!p || p.mode !== "cloud") return bad("project_not_found", 404);
    return cloudStart(d, uid, admin, p, l);
  }
  if (op === "cloud_stop") {
    const p = await proj(); if (!p) return bad("project_not_found", 404);
    const s = await d.store.liveSession(p.id);
    if (s?.sandbox) await d.sandbox("/stop", { sandbox: s.sandbox }, 60_000);
    if (s) await d.store.updateSession(s.id, { status: "off", sandbox: null });
    return ok();
  }
  if (op === "cloud_exec") {
    const p = await proj(); if (!p || p.mode !== "cloud") return bad("project_not_found", 404);
    const cmd = String(body.cmd ?? "").slice(0, 6000);
    const v = checkCommand(cmd, "cloud");
    if (v.kind === "blocked") return bad("blocked", 403, { why: v.why });
    if (v.kind === "danger" && body.confirm !== true) return bad("needs_confirm", 409, { why: v.why });
    const r = await cloudExec(d, uid, admin, p, cmd, undefined, Number(body.timeout) || 120);
    if (!r.ok) return r.error === "insufficient_credits" ? { status: 402, body: noCreditBody(r.needed ?? 1, r.balance ?? 0, l) } : bad(r.error ?? "linux_exec_failed", r.status ?? 502);
    await d.store.touchProject(p.id, d.now());
    return ok({ code: r.code, out: r.out, err: r.err, charged: r.charged });
  }
  if (op === "agent_start") {
    const p = await proj(); if (!p) return bad("project_not_found", 404);
    const prompt = String(body.prompt ?? "").trim().slice(0, 4000);
    if (prompt.length < 2) return bad("empty_prompt", 400);
    if (p.mode === "cloud" && !(await d.store.liveSession(p.id))) return bad("linux_off", 409);
    if ((await d.store.countActiveRuns(uid, d.now() - RUN_STALE_MS)) >= MAX_ACTIVE_RUNS) return bad("agent_busy", 429);
    const P = d.cfg.prices;
    const id = d.uuid();
    const c = await charge(d, uid, admin, P.agentHold, "vertal_linux:agent", `vertal-linux-run-hold-${id}`, { project: p.id, mode: p.mode });
    if (!c.ok) return c.error === "insufficient_credits" ? { status: 402, body: noCreditBody(c.needed ?? 1, c.balance, l) } : bad(c.error ?? "debit_failed", 502);
    const t = d.now();
    const history = [{ role: "user", content: `Project "${p.name}" (${p.mode === "cloud" ? "cloud Linux" : "Linux on the phone"}).\nRequest: ${prompt}` }];
    try {
      await d.store.insertRun({ id, user_id: uid, project_id: p.id, mode: p.mode, prompt, status: "running", hold: P.agentHold, held: c.charged, wholesale: 0, steps: 0, history, pending: null, final: null, charged: null, refunded: null, created_at: t, updated_at: t });
    } catch (e) {
      await giveBack(d, uid, c.charged, "vertal_linux:agent", `vertal-linux-run-${id}`);
      throw e;
    }
    await d.store.touchProject(p.id, t);
    return ok({ run: id, hold: c.charged, admin });
  }
  if (op === "agent_step") {
    const run = await d.store.getRun(uid, String(body.run ?? ""));
    if (!run) return bad("run_not_found", 404);
    if (["done", "failed", "cancelled"].includes(run.status)) return ok({ run: run.id, status: run.status, events: [], charged: run.charged, refunded: run.refunded });
    const p = await d.store.getProject(uid, run.project_id);
    if (!p) { const s = await settle(d, run, false, "project_not_found"); return bad("project_not_found", 404, s); }
    const results = Array.isArray(body.results) ? (body.results as Array<{ id: string } & ActResult>).slice(0, 8) : undefined;
    return agentStep(d, uid, admin, run, p, { results, approve: body.approve === true }, l);
  }
  if (op === "agent_cancel") {
    const run = await d.store.getRun(uid, String(body.run ?? ""));
    if (!run) return bad("run_not_found", 404);
    const s = await settle(d, run, run.steps > 0, "cancelled");
    await d.store.updateRun(run.id, { status: "cancelled" });
    return ok(s);
  }
  return bad("unknown_op", 400);
}

export { LEDGER_CATEGORY };
