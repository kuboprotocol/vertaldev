// Crescer na internet · rota {tool:"web_growth"} do creative-router. Sem Deno direto (tudo entra por deps), para o
// Vitest rodar o fluxo inteiro com dublês. Fora da flag/allowlist responde 404 (como social/squad).
//
// ops (grátis salvo onde diz):
//   access        → liberado?, canais (o que é real × simulado), tetos, perfil salvo
//   setup_get     → perfil
//   setup_save    → valida e grava (recusa meta de crescimento falso)
//   radar         → lê sinais (X: API opcional / Navigator do usuário / busca; outras redes e comunidades: busca pública;
//                   web: Google Trends RSS + busca), pontua, grava oportunidades e rascunha as melhores.
//                   Preço PROPOSTO 2 créditos/rodada, só cobra com VERTAL_WEB_GROWTH_CHARGE=true (devolvido se falhar).
//   draft_reply   → 3 ângulos de resposta para uma oportunidade
//   approve_reply → (approved:true do cartão) confere tetos e devolve o link para o PRÓPRIO usuário publicar
//   mark_sent | skip
//   drafts        → rascunhos de post com fontes que o radar leu, usando o que já funcionou (aprendizado)
//   publish       → (approved:true) publica pela ferramenta social (API do Vertal Fluxos ou via navegador do PR #467)
//   articles      → ideias de artigo SEO para o site do usuário
//   indexnow      → (approved:true) avisa o IndexNow das URLs do site do usuário depois de conferir a chave publicada
//   metrics_sync  → lê as métricas do perfil do usuário no X (API opcional ou Navigator)
//   metrics_add   → grava números colados pelo usuário (qualquer canal)
//   report        → relatório com números reais
//   list          → oportunidades recentes
import {
  CHANNELS, GROWTH_LIMITS, GrowthInputError, GrowthOutputError, buildArticleMessages, buildPostMessages, buildReport,
  buildReplyMessages, effectivePostCap, effectiveReplyCap, forbiddenGrowthAsk, indexNowBody, learnFromMetrics,
  normalizeChannel, normalizeLang, normalizeSignals, parseArticleIdeas, parsePastedMetrics, parsePostDrafts, parseProfile,
  parseReplyDraft, parseTrendsRss, postBlocked, radarTerms, replyBlocked, replyIntentUrl, researchBlock, scoreSignals,
  squadGrowthBlock, SQUAD_GROWTH_FEEDS, trendsForNiche, webGrowthAllowed, webGrowthConfig, webGrowthEnvFrom,
  type GrowthChannel, type GrowthConfig, type GrowthProfile, type GrowthSignal, type MetricRow, type ScoredSignal,
} from "./core.ts";
import { capStateFrom, type GrowthStore, type NewOpp, type OppRow } from "./store.ts";

type Env = Record<string, string | undefined>;
type OpResult = [number, Record<string, unknown>];

export interface NavigatorReadResult {
  ok: boolean;
  items?: unknown[];
  profile?: { followers?: number | null; handle?: string | null } | null;
  errorClass?: string;
  message?: string;
}

export interface WebGrowthDeps {
  env: Env;
  json: (status: number, body: Record<string, unknown>) => Response;
  store: GrowthStore;
  rateLimit: (userId: string, bucket: string, opts: { max: number; windowSeconds: number; userEmail?: string | null }) => Promise<{ ok: true } | { ok: false; error: string; retryAfter?: number }>;
  deduct: (amount: number, metadata: Record<string, unknown>, key: string | null) => Promise<{ ok: true; charged?: boolean } | { ok: false; error: string; status?: number }>;
  model: (messages: Array<{ role: "system" | "user"; content: string }>) => Promise<string>;
  /** A mesma busca/leitura grátis do chat (DuckDuckGo + Jina): op web_search | web_read. */
  web: (input: Record<string, unknown>) => Promise<OpResult>;
  /** fetch para RSS público, API do X (opcional) e IndexNow. */
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** Leitura pela sessão do usuário no Vertal Navigator (Worker → navd /growth). Ausente = sem Navigator. */
  navigatorRead?: (userId: string, req: { op: "x_search" | "x_profile"; query?: string; handle?: string; tab?: "top" | "live" }) => Promise<NavigatorReadResult>;
  /** Publicação pela ferramenta social existente (socialPostsEdge com approved:true). */
  socialPublish: (args: Record<string, unknown>) => Promise<{ status: number; body: Record<string, unknown> }>;
  now?: () => Date;
}

const isUuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

function dayStartIso(now: Date, tz = "America/Sao_Paulo"): string {
  // Meia-noite no fuso do usuário (Brasília por padrão): o teto diário zera no dia dele.
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const hh = g("hour") % 24;
  return new Date(now.getTime() - (hh * 60 + g("minute")) * 60_000 - now.getUTCSeconds() * 1000 - now.getUTCMilliseconds()).toISOString();
}

export function channelCatalog(lang: string) {
  return (Object.keys(CHANNELS) as GrowthChannel[]).map((k) => {
    const c = CHANNELS[k];
    return { key: k, name: c.name[lang.startsWith("en") ? "en" : lang.startsWith("es") ? "es" : "pt"], read: c.read, publishPost: c.publishPost, publishReply: c.publishReply, measure: c.measure, status: c.status, note: c.note };
  });
}

/** Busca pública (DuckDuckGo) por canal → sinais sem métricas. */
async function webSignals(deps: WebGrowthDeps, channel: GrowthChannel, terms: string[], perQuery = 5): Promise<{ signals: GrowthSignal[]; failed: number; total: number }> {
  const qs = CHANNELS[channel].webQueries.slice(0, channel === "communities" ? 6 : 2);
  const calls: Array<Promise<[string, OpResult]>> = [];
  for (const t of terms.slice(0, 3)) for (const q of qs) {
    const query = q.replace("{q}", t);
    calls.push(deps.web({ op: "web_search", query, max: perQuery }).then((r) => [query, r] as [string, OpResult]).catch(() => [query, [500, {}]] as [string, OpResult]));
  }
  const done = await Promise.all(calls.slice(0, 12));
  let failed = 0;
  const signals: GrowthSignal[] = [];
  for (const [query, [status, body]] of done) {
    if (status !== 200 || body.ok !== true || !Array.isArray(body.results)) { failed += 1; continue; }
    signals.push(...normalizeSignals(body.results, channel, "web", query));
  }
  return { signals, failed, total: done.length };
}

/** X pela API (opcional; paga por uso). Só com X_API_READS=true e o nome do segredo do bearer configurado. */
async function xApiSearch(deps: WebGrowthDeps, cfg: GrowthConfig, query: string): Promise<GrowthSignal[] | null> {
  if (!cfg.xApiReads || !cfg.xBearerEnv) return null;
  const bearer = (deps.env[cfg.xBearerEnv] ?? "").trim();
  if (!bearer) return null;
  const u = new URL("https://api.x.com/2/tweets/search/recent");
  u.searchParams.set("query", `${query} -is:retweet -is:reply`);
  u.searchParams.set("max_results", "25");
  u.searchParams.set("tweet.fields", "public_metrics,created_at,lang,author_id");
  u.searchParams.set("expansions", "author_id");
  u.searchParams.set("user.fields", "username,public_metrics");
  const r = await deps.fetch(u.toString(), { headers: { Authorization: `Bearer ${bearer}` } }).catch(() => null);
  if (!r || !r.ok) return null;
  const j = await r.json().catch(() => null) as { data?: Array<Record<string, unknown>>; includes?: { users?: Array<Record<string, unknown>> } } | null;
  if (!j?.data) return [];
  const users = new Map((j.includes?.users ?? []).map((u2) => [String(u2.id), u2]));
  const items = j.data.map((t) => {
    const u2 = users.get(String(t.author_id)) as Record<string, unknown> | undefined;
    const m = (t.public_metrics ?? {}) as Record<string, number>;
    const handle = String(u2?.username ?? "");
    return {
      url: handle ? `https://x.com/${handle}/status/${t.id}` : `https://x.com/i/web/status/${t.id}`, postId: t.id, author: handle, text: t.text, createdAt: t.created_at, lang: t.lang,
      authorFollowers: (u2?.public_metrics as Record<string, number> | undefined)?.followers_count ?? null,
      metrics: { replies: m.reply_count, reposts: m.retweet_count, likes: m.like_count, quotes: m.quote_count, bookmarks: m.bookmark_count, views: m.impression_count },
    };
  });
  return normalizeSignals(items, "x", "api", query);
}

interface ChannelRead { channel: GrowthChannel; via: string; signals: GrowthSignal[]; note?: string; stop?: string }

async function readX(deps: WebGrowthDeps, cfg: GrowthConfig, userId: string, p: GrowthProfile, terms: string[]): Promise<ChannelRead> {
  const signals: GrowthSignal[] = [];
  // 1) API (só se configurada e com saldo).
  if (cfg.xReads === "api") {
    for (const t of terms.slice(0, 3)) {
      const got = await xApiSearch(deps, cfg, t);
      if (got) signals.push(...got);
    }
    if (signals.length) return { channel: "x", via: "api", signals };
  }
  // 2) Navigator: a sessão do próprio usuário (só leitura). Login/captcha/2FA → para e avisa.
  if (cfg.xReads !== "web" && deps.navigatorRead) {
    let stop: string | undefined;
    for (const t of terms.slice(0, 2)) {
      const r = await deps.navigatorRead(userId, { op: "x_search", query: t, tab: "top" }).catch(() => ({ ok: false, errorClass: "transient" }) as NavigatorReadResult);
      if (!r.ok) { if (r.errorClass === "login_required" || r.errorClass === "challenge") { stop = r.errorClass; break; } continue; }
      signals.push(...normalizeSignals(r.items, "x", "navigator", t));
    }
    if (!stop) {
      for (const h of (p.watch.x ?? []).slice(0, 5)) {
        const r = await deps.navigatorRead(userId, { op: "x_profile", handle: h }).catch(() => ({ ok: false }) as NavigatorReadResult);
        if (!r.ok) { if (r.errorClass === "login_required" || r.errorClass === "challenge") { stop = r.errorClass; break; } continue; }
        signals.push(...normalizeSignals(r.items, "x", "navigator", `@${h}`));
      }
    }
    if (signals.length || stop) return { channel: "x", via: "navigator", signals, ...(stop ? { stop } : {}) };
  }
  // 3) Busca pública (sem métricas).
  const w = await webSignals(deps, "x", terms);
  return { channel: "x", via: "web", signals: w.signals, note: "sem métricas públicas (busca)" };
}

async function readTrends(deps: WebGrowthDeps, p: GrowthProfile): Promise<Array<{ title: string; url: string; traffic: string | null }>> {
  const geo = (p.langs[0] ?? "pt-BR").split("-")[1] ?? (p.langs[0]?.startsWith("pt") ? "BR" : "US");
  const r = await deps.fetch(`https://trends.google.com/trending/rss?geo=${encodeURIComponent(geo)}`, { headers: { "User-Agent": "VertalDev/1.0 (+https://vertal.dev)" } }).catch(() => null);
  if (!r || !r.ok) return [];
  return trendsForNiche(parseTrendsRss(await r.text().catch(() => ""), geo), radarTerms(p));
}

function oppFromSignal(s: ScoredSignal, lang: string): NewOpp {
  const kind = s.channel === "web" ? "article" : "reply";
  return {
    channel: s.channel, kind, source_url: s.url, source_post_id: s.postId ?? null, source_author: s.author ?? null,
    source_text: `${s.title ? `${s.title}\n` : ""}${s.text}`.slice(0, 1200),
    signal: { metrics: s.metrics ?? {}, reasons: s.reasons, lift: s.lift, ageHours: s.ageHours, via: s.via, query: s.query ?? null, createdAt: s.createdAt ?? null, authorFollowers: s.authorFollowers ?? null },
    score: s.score, draft: {}, lang,
  };
}

function signalOf(o: OppRow): ScoredSignal {
  const g = o.signal ?? {};
  return {
    channel: o.channel, url: o.source_url, postId: o.source_post_id, author: o.source_author, text: o.source_text ?? "", title: null,
    createdAt: (g.createdAt as string) ?? null, metrics: (g.metrics as ScoredSignal["metrics"]) ?? {}, via: ((g.via as ScoredSignal["via"]) ?? "web"),
    score: o.score, lift: Number(g.lift ?? 0), reasons: (g.reasons as string[]) ?? [], ageHours: (g.ageHours as number) ?? null,
  };
}

/** Rascunha 3 ângulos para uma oportunidade (1 nova tentativa se o JSON vier quebrado). */
async function draftReplyFor(deps: WebGrowthDeps, p: GrowthProfile, o: OppRow, lang: string, lessons: string): Promise<Record<string, unknown>> {
  const msgs = buildReplyMessages({ profile: p, signal: signalOf(o), lang, lessons });
  let d;
  try { d = parseReplyDraft(await deps.model(msgs), o.channel); } catch { d = parseReplyDraft(await deps.model(msgs), o.channel); }
  return { angles: d.angles, postIdea: d.postIdea };
}

function publicOpp(o: OppRow) {
  const intent = o.kind === "reply" && o.final_text ? replyIntentUrl(o.channel, { postId: o.source_post_id, url: o.source_url, text: o.final_text }) : null;
  return {
    id: o.id, channel: o.channel, kind: o.kind, url: o.source_url, author: o.source_author, text: o.source_text, score: o.score,
    signal: o.signal, draft: o.draft, finalText: o.final_text, status: o.status, sentUrl: o.sent_url, createdAt: o.created_at, decidedAt: o.decided_at,
    ...(intent ? { intent } : {}),
  };
}

export async function webGrowthEdge(
  user: { id: string; email?: string | null },
  raw: unknown,
  deps: WebGrowthDeps,
  idempotencyKey?: string | null,
): Promise<Response> {
  const env = webGrowthEnvFrom(deps.env);
  if (!webGrowthAllowed(env, user.id)) return deps.json(404, { error: "not_found" });
  const cfg = webGrowthConfig(env);
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const op = String(input.op ?? "access");
  const now = deps.now?.() ?? new Date();
  const store = deps.store;

  try {
    const saved = await store.getProfile(user.id);
    const profile = saved ?? parseProfile({});
    const lang = normalizeLang(input.lang) || profile.langs[0] || "pt-BR";
    const replyCap = effectiveReplyCap(cfg, profile);
    const postCap = effectivePostCap(cfg, profile);

    if (op === "access") {
      return deps.json(200, {
        enabled: true, configured: !!saved, profile: saved, channels: channelCatalog(lang),
        caps: { repliesPerDay: replyCap, postsPerDay: postCap, radarPerHour: cfg.maxRadarHour, hardRepliesPerDay: GROWTH_LIMITS.hardRepliesPerDay },
        reads: { x: cfg.xReads, xApi: cfg.xApiReads && !!cfg.xBearerEnv, navigator: !!deps.navigatorRead },
        pricing: { radarCredits: cfg.radarCredits, charging: cfg.charge, proposal: true },
      });
    }

    if (op === "setup_get") return deps.json(200, { profile: saved });

    if (op === "setup_save") {
      const p = parseProfile(input.profile ?? input, saved ?? undefined);
      await store.saveProfile(user.id, p);
      return deps.json(200, { ok: true, profile: p });
    }

    if (op === "list") {
      const since = new Date(now.getTime() - 3 * 24 * 3_600_000).toISOString();
      const rows = await store.listOpportunities(user.id, { sinceIso: since, limit: 120 });
      const caps = capStateFrom(await store.listOpportunities(user.id, { status: ["approved", "sent", "published"], sinceIso: new Date(now.getTime() - 30 * 24 * 3_600_000).toISOString(), limit: 500 }), dayStartIso(now));
      return deps.json(200, { opportunities: rows.map(publicOpp), today: { replies: caps.repliesToday, replyCap, posts: caps.postsTodayByChannel, postCap } });
    }

    if (op === "radar") {
      if (!saved || (!profile.topics.length && !profile.niche)) return deps.json(400, { error: "setup_required" });
      const rl = await deps.rateLimit(user.id, "web_growth_radar", { max: cfg.maxRadarHour, windowSeconds: 3600, userEmail: user.email ?? null });
      if (!rl.ok) return deps.json(429, { error: "radar_rate_limited" });
      const wanted = (Array.isArray(input.channels) ? input.channels.map(normalizeChannel) : []).filter((c): c is GrowthChannel => !!c);
      const channels = (wanted.length ? wanted : profile.channels).filter((c) => profile.channels.includes(c) || wanted.includes(c));
      const terms = (Array.isArray(input.terms) ? input.terms.map((t) => String(t).trim()).filter(Boolean).slice(0, 6) : []).length
        ? (input.terms as string[]).map(String).slice(0, 6) : radarTerms(profile);
      const reads: ChannelRead[] = [];
      let trends: Array<{ title: string; url: string; traffic: string | null }> = [];
      await Promise.all(channels.map(async (c) => {
        if (c === "x") { reads.push(await readX(deps, cfg, user.id, profile, terms)); return; }
        if (c === "web") {
          trends = await readTrends(deps, profile);
          const w = await webSignals(deps, "web", [...terms, ...trends.map((t) => t.title)].slice(0, 3));
          reads.push({ channel: "web", via: "web+rss", signals: w.signals });
          return;
        }
        const w = await webSignals(deps, c, terms);
        reads.push({ channel: c, via: "web", signals: w.signals, note: "sem métricas públicas (busca)" });
      }));
      const all = reads.flatMap((r) => r.signals);
      // Nada achado = nada cobrado (a cobrança só acontece depois que o radar leu algo).
      if (!all.length && !trends.length) return deps.json(200, { ok: true, opportunities: [], reads: reads.map(({ signals, ...r }) => ({ ...r, count: signals.length })), trends, credits: 0, empty: true });
      const charge = cfg.charge && cfg.radarCredits > 0 ? await deps.deduct(cfg.radarCredits, { op: "radar", signals: all.length }, idempotencyKey ?? null) : { ok: true as const, charged: false };
      if (charge.ok === false) {
        const st = (charge as { status?: number }).status ?? 402;
        return deps.json(st, { error: st === 402 ? "insufficient_credits" : (charge as { error: string }).error });
      }
      // Pontua por canal (mediana do próprio canal: métricas do X não afogam a busca das comunidades).
      const scored: ScoredSignal[] = [];
      for (const r of reads) scored.push(...scoreSignals(r.signals, terms, now));
      scored.sort((a, b) => b.score - a.score);
      const recent = await store.listOpportunities(user.id, { status: ["approved", "sent", "published", "skipped"], sinceIso: new Date(now.getTime() - 14 * 24 * 3_600_000).toISOString(), limit: 500 });
      const decided = new Set(recent.map((r) => r.source_url.toLowerCase()));
      const top: ScoredSignal[] = [];
      const perChannel: Record<string, number> = {};
      for (const s of scored) {
        if (decided.has(s.url.toLowerCase())) continue;
        if (s.channel !== "web" && s.ageHours !== null && s.ageHours > 72) continue;
        if ((perChannel[s.channel] ?? 0) >= 6) continue;
        perChannel[s.channel] = (perChannel[s.channel] ?? 0) + 1;
        top.push(s);
        if (top.length >= GROWTH_LIMITS.maxOpportunitiesPerRun) break;
      }
      let rows = await store.upsertOpportunities(user.id, top.map((s) => oppFromSignal(s, lang)));
      // Rascunha as melhores respostas já (o resto sob demanda, card a card).
      const lessons = learnFromMetrics(await store.listMetrics(user.id, new Date(now.getTime() - 30 * 24 * 3_600_000).toISOString())).text;
      const draftTop = Math.max(0, Math.min(5, Number(input.draftTop ?? 3) || 0));
      const toDraft = rows.filter((r) => r.kind === "reply" && r.status === "new" && !(r.draft as Record<string, unknown>)?.angles).slice(0, draftTop);
      const drafted = await Promise.all(toDraft.map(async (r) => {
        try { return await store.updateOpportunity(user.id, r.id, { draft: await draftReplyFor(deps, profile, r, lang, lessons) }); } catch { return null; }
      }));
      rows = rows.map((r) => drafted.find((d) => d?.id === r.id) ?? r).sort((a, b) => b.score - a.score);
      return deps.json(200, {
        ok: true,
        opportunities: rows.map(publicOpp),
        reads: reads.map(({ signals, ...r }) => ({ ...r, count: signals.length })),
        trends,
        research: researchBlock(top, trends),
        credits: cfg.charge && (charge as { charged?: boolean }).charged !== false ? cfg.radarCredits : 0,
      });
    }

    if (op === "draft_reply") {
      if (!isUuid(input.id)) return deps.json(400, { error: "invalid_input" });
      const o = await store.getOpportunity(user.id, String(input.id));
      if (!o || o.kind !== "reply") return deps.json(404, { error: "opportunity_not_found" });
      const lessons = learnFromMetrics(await store.listMetrics(user.id, new Date(now.getTime() - 30 * 24 * 3_600_000).toISOString())).text;
      const draft = await draftReplyFor(deps, profile, o, lang, lessons);
      const u = await store.updateOpportunity(user.id, o.id, { draft });
      return deps.json(200, { ok: true, opportunity: publicOpp(u ?? { ...o, draft }) });
    }

    if (op === "approve_reply") {
      if (input.approved !== true) return deps.json(403, { error: "approval_required" });
      if (!isUuid(input.id)) return deps.json(400, { error: "invalid_input" });
      const o = await store.getOpportunity(user.id, String(input.id));
      if (!o || o.kind !== "reply") return deps.json(404, { error: "opportunity_not_found" });
      if (o.status === "approved" || o.status === "sent") return deps.json(200, { ok: true, opportunity: publicOpp(o), already: true });
      const text = String(input.text ?? "").trim();
      const caps = capStateFrom(await store.listOpportunities(user.id, { status: ["approved", "sent", "published"], sinceIso: new Date(now.getTime() - 30 * 24 * 3_600_000).toISOString(), limit: 500 }), dayStartIso(now));
      const blocked = replyBlocked(caps, replyCap, { url: o.source_url, author: o.source_author, text, channel: o.channel });
      if (blocked) return deps.json(blocked === "daily_reply_cap" || blocked === "author_cap" ? 429 : 400, { error: blocked, cap: replyCap, today: caps.repliesToday });
      const u = await store.updateOpportunity(user.id, o.id, { status: "approved", final_text: text, decided_at: now.toISOString() });
      const row = u ?? { ...o, status: "approved" as const, final_text: text, decided_at: now.toISOString() };
      return deps.json(200, { ok: true, opportunity: publicOpp(row), intent: replyIntentUrl(o.channel, { postId: o.source_post_id, url: o.source_url, text }), today: caps.repliesToday + 1, cap: replyCap });
    }

    if (op === "mark_sent" || op === "skip") {
      if (!isUuid(input.id)) return deps.json(400, { error: "invalid_input" });
      const o = await store.getOpportunity(user.id, String(input.id));
      if (!o) return deps.json(404, { error: "opportunity_not_found" });
      if (op === "mark_sent" && o.status !== "approved") return deps.json(409, { error: "not_approved" });
      const sentUrl = typeof input.url === "string" && /^https:\/\/\S{5,500}$/.test(input.url) ? input.url : null;
      const u = await store.updateOpportunity(user.id, o.id, op === "skip" ? { status: "skipped", decided_at: now.toISOString() } : { status: "sent", sent_url: sentUrl });
      return deps.json(200, { ok: true, opportunity: publicOpp(u ?? o) });
    }

    if (op === "drafts") {
      const channel = normalizeChannel(input.channel) ?? "x";
      if (!CHANNELS[channel].socialNetwork && channel !== "communities") return deps.json(400, { error: "channel_has_no_posts" });
      const count = Math.max(1, Math.min(5, Number(input.count ?? 3) || 3));
      const recent = await store.listOpportunities(user.id, { sinceIso: new Date(now.getTime() - 48 * 3_600_000).toISOString(), limit: 40 });
      const signals = recent.filter((r) => r.kind !== "post").map(signalOf).sort((a, b) => b.score - a.score);
      const research = researchBlock(signals);
      const lessons = learnFromMetrics(await store.listMetrics(user.id, new Date(now.getTime() - 30 * 24 * 3_600_000).toISOString())).text;
      const msgs = buildPostMessages({ profile, channel, lang, research, lessons, count });
      let posts;
      try { posts = parsePostDrafts(await deps.model(msgs), channel, signals.map((s) => s.url)); } catch (e) {
        if (!(e instanceof GrowthOutputError)) throw e;
        posts = parsePostDrafts(await deps.model(msgs), channel, signals.map((s) => s.url));
      }
      return deps.json(200, { ok: true, channel, posts, usedRadar: signals.length, learned: !!lessons });
    }

    if (op === "publish") {
      if (input.approved !== true) return deps.json(403, { error: "approval_required" });
      const channel = normalizeChannel(input.channel);
      const network = channel ? CHANNELS[channel].socialNetwork : null;
      if (!channel || !network) return deps.json(400, { error: "channel_has_no_posts" });
      const text = String(input.text ?? "").trim();
      const caps = capStateFrom(await store.listOpportunities(user.id, { status: ["published"], kind: ["post"], sinceIso: new Date(now.getTime() - 2 * 24 * 3_600_000).toISOString(), limit: 200 }), dayStartIso(now));
      const blocked = postBlocked(caps, postCap, channel, text);
      if (blocked) return deps.json(blocked === "daily_post_cap" ? 429 : 400, { error: blocked, cap: postCap });
      const via = input.via === "browser" ? "browser" : undefined;
      const r = await deps.socialPublish({
        op: "publish", approved: true, network, text,
        ...(typeof input.imageUrl === "string" ? { imageUrl: input.imageUrl } : {}),
        ...(input.target && typeof input.target === "object" ? { target: input.target } : {}),
        ...(via ? { via } : {}),
        ...(typeof input.chargeKey === "string" ? { chargeKey: input.chargeKey } : {}),
      });
      if (r.status >= 300 || r.body.ok === false) return deps.json(r.status >= 300 ? r.status : 502, { error: String(r.body.error ?? "publish_failed"), ...(r.body.message ? { message: r.body.message } : {}), ...(r.body.hint ? { hint: r.body.hint } : {}) });
      const url = typeof r.body.url === "string" && /^https:\/\//.test(r.body.url) ? r.body.url : `https://vertal.dev/crescer#post-${crypto.randomUUID()}`;
      const [row] = await store.upsertOpportunities(user.id, [{
        channel, kind: "post", source_url: url, source_post_id: url.match(/\/status\/(\d+)/)?.[1] ?? null, source_author: profile.handles[channel] ?? null,
        source_text: text.slice(0, 1200), signal: { angle: String(input.angle ?? "").slice(0, 60), format: String(input.format ?? "").slice(0, 40), sources: Array.isArray(input.sources) ? input.sources.slice(0, 4) : [] },
        score: 0, draft: {}, lang, status: "published", final_text: text, sent_url: url, decided_at: now.toISOString(),
      }]);
      return deps.json(200, { ok: true, url, opportunity: row ? publicOpp(row) : null, social: r.body });
    }

    if (op === "articles") {
      if (!profile.channels.includes("web") && !input.force) return deps.json(400, { error: "web_channel_off" });
      const count = Math.max(1, Math.min(6, Number(input.count ?? 3) || 3));
      const trends = await readTrends(deps, profile);
      const w = await webSignals(deps, "web", [...radarTerms(profile), ...trends.map((t) => t.title)].slice(0, 3));
      const scored = scoreSignals(w.signals, radarTerms(profile), now);
      const research = researchBlock(scored, trends);
      if (!research) return deps.json(200, { ok: true, articles: [], empty: true });
      const urls = [...scored.map((s) => s.url), ...trends.map((t) => t.url)];
      const msgs = buildArticleMessages({ profile, lang, research, count });
      let articles;
      try { articles = parseArticleIdeas(await deps.model(msgs), urls); } catch { articles = parseArticleIdeas(await deps.model(msgs), urls); }
      return deps.json(200, { ok: true, articles, trends, site: profile.siteUrl });
    }

    if (op === "indexnow") {
      if (input.approved !== true) return deps.json(403, { error: "approval_required" });
      if (!profile.siteUrl) return deps.json(400, { error: "site_required" });
      const body = indexNowBody(profile.siteUrl, String(input.key ?? ""), Array.isArray(input.urls) ? input.urls.map(String) : []);
      if (!body) return deps.json(400, { error: "invalid_input" });
      // A chave precisa estar publicada no site do usuário (prova de que o site é dele), como manda o protocolo.
      const k = await deps.fetch(body.keyLocation, { redirect: "manual" }).catch(() => null);
      const kt = k && k.ok ? (await k.text().catch(() => "")).trim() : "";
      if (kt !== body.key) return deps.json(400, { error: "indexnow_key_not_found", keyLocation: body.keyLocation });
      const r = await deps.fetch("https://api.indexnow.org/indexnow", { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(body) }).catch(() => null);
      return deps.json(200, { ok: !!r && (r.status === 200 || r.status === 202), status: r?.status ?? 0, urls: body.urlList.length });
    }

    if (op === "metrics_sync") {
      const handle = profile.handles.x;
      if (!handle) return deps.json(400, { error: "handle_required" });
      if (!deps.navigatorRead) return deps.json(503, { error: "navigator_unavailable" });
      const r = await deps.navigatorRead(user.id, { op: "x_profile", handle });
      if (!r.ok) return deps.json(r.errorClass === "login_required" || r.errorClass === "challenge" ? 409 : 502, { error: r.errorClass ?? "navigator_failed", message: r.message ?? null });
      const own = normalizeSignals(r.items, "x", "navigator").filter((s) => (s.author ?? "").toLowerCase() === handle.toLowerCase());
      const rows: Array<MetricRow & { source: "navigator" }> = own.map((s) => ({
        channel: "x", post_url: s.url, posted_at: s.createdAt ?? null, captured_at: now.toISOString(), source: "navigator",
        impressions: s.metrics?.views ?? null, likes: s.metrics?.likes ?? null, replies: s.metrics?.replies ?? null, reposts: s.metrics?.reposts ?? null, bookmarks: s.metrics?.bookmarks ?? null,
      }));
      const published = await store.listOpportunities(user.id, { status: ["published"], kind: ["post"], sinceIso: new Date(now.getTime() - 30 * 24 * 3_600_000).toISOString(), limit: 200 });
      for (const row of rows) {
        const match = published.find((p) => p.source_url.replace(/[?#].*$/, "") === row.post_url.replace(/[?#].*$/, ""));
        if (match) Object.assign(row, { opportunity_id: match.id, angle: (match.signal.angle as string) || null, format: (match.signal.format as string) || null });
      }
      const followers = Number(r.profile?.followers ?? 0);
      if (followers > 0) rows.push({ channel: "x", post_url: `https://x.com/${handle}`, captured_at: now.toISOString(), source: "navigator", followers });
      const n = await store.insertMetrics(user.id, rows);
      return deps.json(200, { ok: true, saved: n, posts: own.length, followers: followers || null });
    }

    if (op === "metrics_add") {
      const channel = normalizeChannel(input.channel) ?? "x";
      const url = String(input.url ?? "").trim();
      if (!/^https:\/\/\S{5,600}$/.test(url)) return deps.json(400, { error: "invalid_input" });
      const nums = typeof input.text === "string" ? parsePastedMetrics(input.text) : {};
      for (const k of ["impressions", "likes", "replies", "reposts", "bookmarks", "clicks", "followers"] as const) {
        const v = Number((input as Record<string, unknown>)[k]);
        if (Number.isFinite(v) && v >= 0) nums[k] = Math.floor(v);
      }
      if (!Object.keys(nums).length) return deps.json(400, { error: "no_numbers" });
      const postedAt = typeof input.postedAt === "string" && !Number.isNaN(Date.parse(input.postedAt)) ? new Date(input.postedAt).toISOString() : null;
      await store.insertMetrics(user.id, [{ channel, post_url: url, posted_at: postedAt, captured_at: now.toISOString(), source: "manual", ...nums }]);
      return deps.json(200, { ok: true, saved: nums });
    }

    if (op === "report") {
      const metrics = await store.listMetrics(user.id, new Date(now.getTime() - 9 * 24 * 3_600_000).toISOString());
      const start = dayStartIso(now);
      const today = await store.listOpportunities(user.id, { sinceIso: new Date(now.getTime() - 30 * 24 * 3_600_000).toISOString(), limit: 500 });
      const decidedToday = today.filter((o) => o.decided_at && o.decided_at >= start);
      const report = buildReport({
        lang, now, metrics, replyCap, goals: profile.goals,
        repliesApproved: decidedToday.filter((o) => o.kind === "reply" && (o.status === "approved" || o.status === "sent")).length,
        repliesSent: decidedToday.filter((o) => o.kind === "reply" && o.status === "sent").length,
        postsPublished: decidedToday.filter((o) => o.kind === "post" && o.status === "published").length,
        opportunitiesFound: today.filter((o) => o.created_at >= start && o.kind !== "post").length,
      });
      const lessons = learnFromMetrics(metrics);
      return deps.json(200, { ok: true, report, lessons: lessons.text ? lessons : null });
    }

    return deps.json(400, { error: "invalid_input" });
  } catch (e) {
    if (e instanceof GrowthInputError) return deps.json(400, { error: e.code, detail: e.detail ?? null });
    if (e instanceof GrowthOutputError) return deps.json(502, { error: "invalid_model_output" });
    console.error("[web_growth] erro", e instanceof Error ? e.message.slice(0, 200) : "erro");
    return deps.json(500, { error: "web_growth_error" });
  }
}

/**
 * Ponte para o Esquadrão de Marketing: o bloco de DADOS que um agente recebe quando o Crescer na internet está
 * liberado para a conta (espião/tendências = radar; atendimento = respostas; analista = relatório; publicador = tetos).
 * Ausente/erro = "" (o Esquadrão segue como antes).
 */
export async function webGrowthSquadContext(
  user: { id: string },
  agentId: string,
  deps: Pick<WebGrowthDeps, "env" | "store" | "now">,
): Promise<string> {
  const kind = SQUAD_GROWTH_FEEDS[agentId];
  if (!kind) return "";
  const env = webGrowthEnvFrom(deps.env);
  if (!webGrowthAllowed(env, user.id)) return "";
  try {
    const now = deps.now?.() ?? new Date();
    const profile = await deps.store.getProfile(user.id);
    if (!profile) return "";
    const cfg = webGrowthConfig(env);
    if (kind === "radar") {
      const rows = await deps.store.listOpportunities(user.id, { sinceIso: new Date(now.getTime() - 72 * 3_600_000).toISOString(), kind: ["reply", "article"], limit: 40 });
      return squadGrowthBlock("radar", { research: researchBlock(rows.map(signalOf).sort((a, b) => b.score - a.score)) });
    }
    if (kind === "replies") {
      const rows = await deps.store.listOpportunities(user.id, { kind: ["reply"], sinceIso: new Date(now.getTime() - 72 * 3_600_000).toISOString(), limit: 40 });
      const replies = rows.map((r) => ({ channel: r.channel, url: r.source_url, status: r.status, reply: r.final_text ?? String(((r.draft?.angles as Array<{ reply: string }> | undefined) ?? [])[0]?.reply ?? "") })).filter((r) => r.reply);
      return squadGrowthBlock("replies", { replies });
    }
    if (kind === "report") {
      const metrics = await deps.store.listMetrics(user.id, new Date(now.getTime() - 9 * 24 * 3_600_000).toISOString());
      if (!metrics.length) return "";
      const report = buildReport({ lang: profile.langs[0] ?? "pt-BR", now, metrics, replyCap: effectiveReplyCap(cfg, profile), goals: profile.goals, repliesApproved: 0, repliesSent: 0, postsPublished: 0, opportunitiesFound: 0 });
      const lessons = learnFromMetrics(metrics).text;
      return `${squadGrowthBlock("report", { report })}${lessons ? `\nO QUE FUNCIONOU:\n${lessons}` : ""}`;
    }
    return squadGrowthBlock("publish", { caps: { replies: effectiveReplyCap(cfg, profile), posts: effectivePostCap(cfg, profile) } });
  } catch {
    return "";
  }
}

/** Para o chat: o pedido de crescimento falso é recusado antes de qualquer chamada. */
export { forbiddenGrowthAsk };
