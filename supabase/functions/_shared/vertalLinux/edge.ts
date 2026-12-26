// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// Vertal Linux · dependências reais (Deno): tabelas vertal_linux_*, extrato de créditos do Vertal, controlador de sandboxes
// (app "vertal-linux") e o cérebro do VERTAL Code AI (mesma cadeia de modelos, só leitura dos módulos dele).
import type { Action } from "./core.ts";
import type { LinuxConfig } from "./core.ts";
import type { LinuxDeps, LinuxStore, Project, Run, Sess } from "./server.ts";
import { LEDGER_CATEGORY } from "./core.ts";
import { buildChain, estimateCostUsd, expandVcaEnv } from "../vertalCodeAi/router.ts";
import { callMetered } from "../vertalCodeAi/gateway.ts";
import { resolveEnvForRun } from "../kuboSecrets.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const T = { projects: "vertal_linux_projects", sessions: "vertal_linux_sessions", runs: "vertal_linux_runs" };

function must(r: { data: any; error: any }): any {
  if (r.error) throw new Error(`db:${r.error.code ?? ""}`);
  return r.data;
}
const toRun = (r: any): Run | null => (r ? { ...r, wholesale: Number(r.wholesale ?? 0), history: Array.isArray(r.history) ? r.history : [], pending: Array.isArray(r.pending) ? (r.pending as Action[]) : null } : null);
const num = (o: any): any => {
  if (!o) return o;
  const out: Record<string, unknown> = { ...o };
  for (const k of ["created_at", "updated_at", "started_at", "last_at", "paid_until", "charged"]) if (k in out && out[k] !== null) out[k] = Number(out[k]);
  return out;
};

export function supabaseStore(admin: any): LinuxStore {
  return {
    async listProjects(userId) {
      return (must(await admin.from(T.projects).select("id,name,mode,created_at,updated_at").eq("user_id", userId).order("updated_at", { ascending: false }).limit(100)) ?? []).map(num);
    },
    async countProjects(userId) {
      const r = await admin.from(T.projects).select("id", { count: "exact", head: true }).eq("user_id", userId);
      if (r.error) throw new Error("db:count");
      return r.count ?? 0;
    },
    async insertProject(p: Project) { must(await admin.from(T.projects).insert(p)); },
    async getProject(userId, id) {
      if (!UUID_RE.test(id)) return null;
      return num(must(await admin.from(T.projects).select("*").eq("id", id).eq("user_id", userId).maybeSingle()));
    },
    async deleteProject(id) { must(await admin.from(T.projects).delete().eq("id", id)); },
    async touchProject(id, t) { must(await admin.from(T.projects).update({ updated_at: t }).eq("id", id)); },
    async liveSession(projectId) {
      return num(must(await admin.from(T.sessions).select("*").eq("project_id", projectId).eq("status", "on").order("started_at", { ascending: false }).limit(1).maybeSingle()));
    },
    async getSession(id) { return num(must(await admin.from(T.sessions).select("*").eq("id", id).maybeSingle())); },
    async insertSession(s: Sess) { must(await admin.from(T.sessions).insert(s)); },
    async updateSession(id, patch) { must(await admin.from(T.sessions).update(patch).eq("id", id)); },
    async closeProjectSessions(projectId) { must(await admin.from(T.sessions).update({ status: "off", sandbox: null }).eq("project_id", projectId)); },
    async expiredSessions(userId, before) {
      return (must(await admin.from(T.sessions).select("*").eq("user_id", userId).eq("status", "on").lt("paid_until", before).lt("last_at", before).limit(50)) ?? []).map(num);
    },
    async insertRun(r: Run) { must(await admin.from(T.runs).insert(r)); },
    async getRun(userId, id) {
      if (!UUID_RE.test(id)) return null;
      return toRun(num(must(await admin.from(T.runs).select("*").eq("id", id).eq("user_id", userId).maybeSingle())));
    },
    async updateRun(id, patch) { must(await admin.from(T.runs).update(patch).eq("id", id)); },
    async countActiveRuns(userId, since) {
      const r = await admin.from(T.runs).select("id", { count: "exact", head: true }).eq("user_id", userId).in("status", ["running", "confirm", "local"]).gt("updated_at", since);
      if (r.error) throw new Error("db:count");
      return r.count ?? 0;
    },
    async staleRuns(userId, before) {
      return (must(await admin.from(T.runs).select("*").eq("user_id", userId).in("status", ["running", "confirm", "local", "paused"]).lt("updated_at", before).limit(50)) ?? []).map((x: any) => toRun(num(x))!);
    },
    async recentRuns(projectId) {
      return (must(await admin.from(T.runs).select("id,prompt,status,charged,refunded,steps,final,created_at").eq("project_id", projectId).order("created_at", { ascending: false }).limit(10)) ?? []).map(num);
    },
  };
}

// ── Cérebro: cadeia do VERTAL Code AI (grátis/própria primeiro), custo real em US$ para a cobrança ───────
const FREE_KEY_NAMES = ["VERTAL_GEMINI_KEY", "VERTAL_CEREBRAS_KEY"];
let freeKeys: { at: number; env: Record<string, string> } | null = null;
async function loadFreeKeys(admin: any): Promise<void> {
  if (freeKeys && Date.now() - freeKeys.at < 600_000) return;
  const base = expandVcaEnv(Deno.env.toObject());
  const owner = (base.VERTAL_FREE_KEYS_OWNER ?? "").trim();
  const missing = FREE_KEY_NAMES.filter((k) => !(base[k] ?? "").trim());
  if (!UUID_RE.test(owner) || !missing.length) { freeKeys = { at: Date.now(), env: {} }; return; }
  try {
    const r = await resolveEnvForRun(admin, owner, missing, { target: "vertal_linux_free_tier" });
    freeKeys = { at: Date.now(), env: r.env };
  } catch {
    freeKeys = { at: Date.now() - 540_000, env: freeKeys?.env ?? {} };
  }
}
let liveFree: { at: number; ids: string[] } | null = null;
async function liveFreeIds(): Promise<string[] | null> {
  if (liveFree && Date.now() - liveFree.at < 3_600_000) return liveFree.ids;
  try {
    const r = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(3_000) });
    if (!r.ok) return liveFree?.ids ?? null;
    const ids = (((await r.json())?.data ?? []) as Array<{ id: string }>).map((m) => m.id).filter((id) => id.endsWith(":free"));
    liveFree = { at: Date.now(), ids };
    return ids;
  } catch {
    return liveFree?.ids ?? null;
  }
}

export function makeDeps(admin: any, cfg: LinuxConfig): LinuxDeps {
  return {
    cfg,
    store: supabaseStore(admin),
    now: () => Date.now(),
    uuid: () => crypto.randomUUID(),
    isAdmin: async (userId) => {
      const { data } = await admin.rpc("is_admin", { p_user_id: userId });
      return data === true;
    },
    balance: async (userId) => {
      const { data, error } = await admin.from("subscriptions").select("edits_limit, edits_used").eq("user_id", userId).eq("is_active", true).maybeSingle();
      if (error || !data) return null;
      return Math.max(0, Number(data.edits_limit ?? 0) - Number(data.edits_used ?? 0));
    },
    debit: async (userId, amount, reason, key, meta) => {
      const { data, error } = await admin.rpc("execute_atomic_credit_deduction", {
        _user_id: userId, _amount: amount, _reason: reason, _category: LEDGER_CATEGORY, _metadata: meta, _idempotency_key: key,
      });
      if (error || data?.success === false) {
        const insufficient = /insufficient_credits|subscription_not_found/.test(String(error?.message ?? data?.message ?? ""));
        return { ok: false, insufficient, balance: null };
      }
      return { ok: true, balance: typeof data?.balance_after === "number" ? data.balance_after : null };
    },
    refund: async (userId, amount, reason, key) => {
      const { error } = await admin.rpc("execute_atomic_credit_topup", {
        _user_id: userId, _amount: amount, _reason: reason, _category: `${LEDGER_CATEGORY}_refund`, _metadata: { app: "vertal_linux" }, _idempotency_key: key,
      });
      return !error;
    },
    sandbox: async <R>(path: string, body: unknown, timeoutMs: number) => {
      if (!cfg.url || !cfg.token) return { status: 503, data: null as R | null };
      try {
        const r = await fetch(`${cfg.url}${path}`, {
          method: "POST",
          signal: AbortSignal.timeout(timeoutMs),
          headers: { "x-vertal-linux-token": cfg.token, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        return { status: r.status, data: (await r.json().catch(() => null)) as R | null };
      } catch {
        return { status: 504, data: null as R | null };
      }
    },
    brain: async (messages, timeoutMs) => {
      try {
        await Promise.race([loadFreeKeys(admin), new Promise((r) => setTimeout(r, 2_000))]);
        const env = expandVcaEnv({ ...(freeKeys?.env ?? {}), ...Deno.env.toObject() });
        const chain = buildChain(env, { effort: "auto", liveFreeIds: await liveFreeIds() });
        if (!chain.length) return { error: "ai_unavailable" };
        const res = await callMetered({ chain, env, messages: messages as any, effort: "auto", parse: (raw: string) => raw, maxTokens: 6000, temperature: 0.2, budgetMs: timeoutMs });
        const content = String(res.raw ?? "").trim();
        if (!content) return { error: "ai_empty" };
        return { content, costUsd: estimateCostUsd(res.model, res.usage.promptTokens, res.usage.completionTokens) };
      } catch (e) {
        console.warn(`[vertal-linux] brain: ${e instanceof Error ? e.message.slice(0, 120) : "err"}`);
        return { error: "ai_unavailable" };
      }
    },
    log: (m) => console.warn(m),
  };
}
