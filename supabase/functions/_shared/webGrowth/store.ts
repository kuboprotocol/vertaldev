// Crescer na internet · gravação (tabelas web_growth_*, migration 20261208190000_web_growth.sql).
// Só o servidor grava (service role). Interface pequena para o Vitest trocar por memória (src/test/web-growth.test.ts).
import { parseProfile, type CapState, type GrowthChannel, type GrowthProfile, type MetricRow } from "./core.ts";

export type OppStatus = "new" | "approved" | "sent" | "skipped" | "published" | "failed" | "expired";
export type OppKind = "reply" | "post" | "article";

export interface OppRow {
  id: string;
  user_id: string;
  channel: GrowthChannel;
  kind: OppKind;
  source_url: string;
  source_post_id: string | null;
  source_author: string | null;
  source_text: string | null;
  signal: Record<string, unknown>;
  score: number;
  draft: Record<string, unknown>;
  final_text: string | null;
  status: OppStatus;
  sent_url: string | null;
  lang: string | null;
  decided_at: string | null;
  created_at: string;
}

export type NewOpp = Omit<OppRow, "id" | "user_id" | "created_at" | "decided_at" | "final_text" | "status" | "sent_url"> & { status?: OppStatus; final_text?: string | null; sent_url?: string | null; decided_at?: string | null };

export interface GrowthStore {
  getProfile(userId: string): Promise<GrowthProfile | null>;
  saveProfile(userId: string, p: GrowthProfile): Promise<void>;
  /** Insere as novas; as que já existem (mesma fonte) ficam como estão (decisão do usuário não volta). Devolve as linhas do lote. */
  upsertOpportunities(userId: string, rows: NewOpp[]): Promise<OppRow[]>;
  listOpportunities(userId: string, q: { status?: OppStatus[]; kind?: OppKind[]; sinceIso?: string; limit?: number }): Promise<OppRow[]>;
  getOpportunity(userId: string, id: string): Promise<OppRow | null>;
  updateOpportunity(userId: string, id: string, patch: Partial<OppRow>): Promise<OppRow | null>;
  insertMetrics(userId: string, rows: Array<MetricRow & { source: "api" | "navigator" | "manual"; opportunity_id?: string | null }>): Promise<number>;
  listMetrics(userId: string, sinceIso: string): Promise<MetricRow[]>;
}

/** Estado dos tetos de hoje, a partir das decisões gravadas. */
export function capStateFrom(rows: OppRow[], dayStartIso: string): CapState {
  const start = Date.parse(dayStartIso);
  const today = rows.filter((r) => r.decided_at && Date.parse(r.decided_at) >= start);
  const replies = today.filter((r) => r.kind === "reply" && (r.status === "approved" || r.status === "sent"));
  const posts = today.filter((r) => r.kind === "post" && r.status === "published");
  const postsTodayByChannel: CapState["postsTodayByChannel"] = {};
  for (const p of posts) postsTodayByChannel[p.channel] = (postsTodayByChannel[p.channel] ?? 0) + 1;
  return {
    repliesToday: replies.length,
    authorsToday: replies.map((r) => (r.source_author ?? "").toLowerCase()).filter(Boolean),
    repliedUrls: rows.filter((r) => r.kind === "reply" && (r.status === "approved" || r.status === "sent")).map((r) => r.source_url),
    recentReplyTexts: rows.filter((r) => r.kind === "reply" && r.final_text).map((r) => r.final_text as string).slice(0, 200),
    postsTodayByChannel,
  };
}

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any;

/** Implementação com o supabase-js do servidor (supaAdmin()). */
export function supabaseGrowthStore(admin: Sb): GrowthStore {
  const opp = () => admin.from("web_growth_opportunities");
  return {
    async getProfile(userId) {
      const { data, error } = await admin.from("web_growth_profiles").select("profile").eq("user_id", userId).maybeSingle();
      if (error) throw new Error(`web_growth_profile_read: ${error.message}`);
      return data?.profile ? parseProfile(data.profile) : null;
    },
    async saveProfile(userId, p) {
      const { error } = await admin.from("web_growth_profiles").upsert({ user_id: userId, profile: p, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (error) throw new Error(`web_growth_profile_write: ${error.message}`);
    },
    async upsertOpportunities(userId, rows) {
      if (!rows.length) return [];
      const payload = rows.map((r) => ({ ...r, user_id: userId, status: r.status ?? "new" }));
      const { error } = await opp().upsert(payload, { onConflict: "user_id,channel,kind,source_url", ignoreDuplicates: true });
      if (error) throw new Error(`web_growth_opp_write: ${error.message}`);
      const urls = [...new Set(rows.map((r) => r.source_url))];
      const { data, error: e2 } = await opp().select("*").eq("user_id", userId).in("source_url", urls).order("score", { ascending: false });
      if (e2) throw new Error(`web_growth_opp_read: ${e2.message}`);
      return (data ?? []) as OppRow[];
    },
    async listOpportunities(userId, q) {
      let s = opp().select("*").eq("user_id", userId);
      if (q.status?.length) s = s.in("status", q.status);
      if (q.kind?.length) s = s.in("kind", q.kind);
      if (q.sinceIso) s = s.gte("created_at", q.sinceIso);
      const { data, error } = await s.order("created_at", { ascending: false }).limit(Math.min(500, q.limit ?? 100));
      if (error) throw new Error(`web_growth_opp_read: ${error.message}`);
      return (data ?? []) as OppRow[];
    },
    async getOpportunity(userId, id) {
      const { data, error } = await opp().select("*").eq("user_id", userId).eq("id", id).maybeSingle();
      if (error) throw new Error(`web_growth_opp_read: ${error.message}`);
      return (data ?? null) as OppRow | null;
    },
    async updateOpportunity(userId, id, patch) {
      const { data, error } = await opp().update({ ...patch, updated_at: new Date().toISOString() }).eq("user_id", userId).eq("id", id).select("*").maybeSingle();
      if (error) throw new Error(`web_growth_opp_write: ${error.message}`);
      return (data ?? null) as OppRow | null;
    },
    async insertMetrics(userId, rows) {
      if (!rows.length) return 0;
      const { error } = await admin.from("web_growth_metrics").insert(rows.map((r) => ({ ...r, user_id: userId })));
      if (error) throw new Error(`web_growth_metrics_write: ${error.message}`);
      return rows.length;
    },
    async listMetrics(userId, sinceIso) {
      const { data, error } = await admin.from("web_growth_metrics").select("channel,post_url,angle,format,posted_at,captured_at,impressions,likes,replies,reposts,bookmarks,clicks,followers").eq("user_id", userId).gte("captured_at", sinceIso).order("captured_at", { ascending: false }).limit(2000);
      if (error) throw new Error(`web_growth_metrics_read: ${error.message}`);
      return (data ?? []) as MetricRow[];
    },
  };
}
