// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// Vertal Câmeras · ligação na edge function (Deno). Fica fora dos arquivos do motor: no creative-router entra
// só uma linha ({tool:"cameras"} → camerasEdge). Fora da flag/allowlist responde 404. Ver docs/vertal-cameras/README.md.
import { camerasAllowed, camerasConfig } from "./config.ts";
import { runCamerasRequest, type AuditEntry, type CamerasServerDeps } from "./server.ts";
import { sensesConfig } from "../vertalCodeAi/senses.ts";
import { expandVcaEnv } from "../vertalCodeAi/router.ts";

type Env = Record<string, string | undefined>;

export function camerasAllowedFor(env: Env, userId: string): boolean {
  return camerasAllowed(camerasConfig(env), userId);
}

export async function camerasEdge(
  user: { id: string; email?: string | null },
  raw: unknown,
  ctx: {
    env: Env;
    admin: any;
    rateLimit: (userId: string, bucket: string, opts: { max: number; windowSeconds: number; userEmail: string | null }) => Promise<{ ok: boolean; error?: string }>;
    json: (status: number, body: unknown) => Response;
  },
): Promise<Response> {
  const cfg = camerasConfig(ctx.env);
  const deps: CamerasServerDeps = {
    cfg,
    senses: sensesConfig(expandVcaEnv(ctx.env)),
    sensesDeps: { fetch: (url, init) => fetch(url, init) as any },
    debit: async (userId, amount, key, meta) => {
      const { data, error } = await ctx.admin.rpc("execute_atomic_credit_deduction", {
        _user_id: userId,
        _amount: amount,
        _reason: "vertal_cameras",
        _category: "vertal_cameras",
        _metadata: meta,
        _idempotency_key: key,
      });
      if (error || data?.success === false) {
        const insufficient = /insufficient_credits|subscription_not_found/.test(String(error?.message ?? ""));
        return { ok: false, balance: insufficient ? 0 : null, insufficient };
      }
      return { ok: true, balance: typeof data?.balance_after === "number" ? data.balance_after : null, insufficient: false, replayed: data?.replayed === true };
    },
    balance: async (userId) => {
      const { data, error } = await ctx.admin.from("subscriptions").select("edits_limit, edits_used").eq("user_id", userId).eq("is_active", true).maybeSingle();
      if (error || !data) return null;
      return Number(data.edits_limit ?? 0) - Number(data.edits_used ?? 0);
    },
    sendEmail: async (m) => {
      const key = (ctx.env.RESEND_API_KEY ?? "").trim();
      if (!key) return { ok: false, error: "no_resend_key" };
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "user-agent": "VertalDev/1.0", "idempotency-key": m.key },
        body: JSON.stringify({ from: m.from, to: m.to, subject: m.subject, text: m.text, html: m.html, tags: [{ name: "kind", value: "vertal_cameras" }] }),
      });
      const j = await r.json().catch(() => ({}));
      return r.ok && j?.id ? { ok: true, id: String(j.id) } : { ok: false, error: `${r.status}:${j?.message ?? ""}` };
    },
    rateLimit: async (userId, bucket, max, windowSeconds) => (await ctx.rateLimit(userId, bucket, { max, windowSeconds, userEmail: user.email ?? null })).ok,
    // Tabela proposta em docs/vertal-cameras/proposed-migration.sql (NÃO aplicada). Sem ela: false, nada quebra.
    audit: async (userId, entries: AuditEntry[]) => {
      const { error } = await ctx.admin.from("vertal_camera_audit").insert(entries.map((e) => ({
        user_id: userId, action: e.action, camera_id: e.cameraId ?? null, detail: e.detail ?? null, created_at: e.at,
      })));
      return !error;
    },
  };
  const out = await runCamerasRequest(deps, user.id, raw);
  return ctx.json(out.status, out.body);
}
