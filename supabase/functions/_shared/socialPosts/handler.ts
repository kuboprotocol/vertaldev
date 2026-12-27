// Posts automáticos · operações (chat) e rodada do cron. Rede, banco, IA e créditos
// entram por `deps` (o Vitest usa dublês; edge.ts liga no Supabase e no Vertal Fluxos).
//
// Aprovação: o servidor nunca publica nem liga uma série sem `approved: true`, que o
// Vertal Chat só manda depois do "Permitir" no cartão (rascunho real + plano da série).
// A partir daí a série roda sozinha até o usuário pausar/cancelar ou a rede reclamar.
import {
  BROWSER_FLOWS, BROWSER_TESTED_LABEL, browserJitterMinutes as browserJitter, cleanFacebookPageUrl, normalizeDelivery, pausesSeries, type Delivery,
  classifyPublishError, cleanHandle, cleanModelText, cleanTag, cleanUrl, composeSystemPrompt, composeUserPrompt, fallbackText, fitDraft,
  isNearDuplicate, NETWORK_KEYS, NETWORKS, nextBrowserRunAt, nextRunAt, normalizeNetwork, normalizeSeriesSpec, pickItem, postCredits, retryable, socialPostsFree, retryDelayMs,
  SOCIAL_LIMITS, stopsSeries, validateDraft, type ErrorClass, type SeriesItem, type SeriesSpec, type SocialNetwork,
} from "./core.ts";
import { browserFallbackHint, needsBrowserFallback, SERIES_STOP_FALLBACK_NOTE, type PaymentOrigin } from "./browserFallback.ts";

export type SeriesStatus = "pending_approval" | "active" | "paused" | "stopped" | "cancelled" | "done";

export interface SeriesRow {
  id: string;
  user_id: string;
  conversation_id: string | null;
  title: string;
  spec: SeriesSpec;
  status: SeriesStatus;
  cursor: number;
  run_count: number;
  attempts: number;
  next_run_at: string | null;
  last_run_at: string | null;
  stop_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface PostRow {
  user_id: string;
  series_id: string | null;
  network: SocialNetwork;
  text: string;
  item_name: string | null;
  status: "posted" | "failed";
  external_id: string | null;
  error: string | null;
  error_class: ErrorClass | null;
  credits: number;
}

export interface SocialStore {
  connections(userId: string): Promise<Array<{ app_key: string; status: string; screen_name: string | null }>>;
  insertSeries(row: Omit<SeriesRow, "id" | "created_at" | "updated_at">): Promise<SeriesRow>;
  getSeries(userId: string, id: string): Promise<SeriesRow | null>;
  listSeries(userId: string): Promise<SeriesRow[]>;
  /** Atualiza; com `expectNextRunAt`, só se next_run_at ainda for esse (trava contra rodada dupla). */
  updateSeries(id: string, patch: Partial<SeriesRow>, expectNextRunAt?: string | null): Promise<boolean>;
  dueSeries(nowIso: string, limit: number): Promise<SeriesRow[]>;
  insertPost(row: PostRow): Promise<void>;
  recentTexts(userId: string, network: SocialNetwork, limit: number): Promise<string[]>;
  countPostedSince(userId: string, network: SocialNetwork, sinceIso: string): Promise<number>;
}

export type PublishResult =
  | { ok: true; id: string | null }
  | { ok: false; message: string; status?: number; code?: string; errorClass?: ErrorClass };

export interface SocialDeps {
  store: SocialStore;
  env: (k: string) => string | undefined;
  now: () => Date;
  /** IA: um texto curto. Erro = usa o plano B sem IA. */
  generate: (system: string, user: string) => Promise<string>;
  /** Publica com a conexão do usuário no Vertal Fluxos ("api") ou pela sessão dele no Vertal Navigator ("browser"). */
  publish: (userId: string, network: SocialNetwork, payload: { text: string; link: string | null; imageUrl: string | null; target: Record<string, string> }, delivery?: Delivery) => Promise<PublishResult>;
  /** Modo via navegador liberado para este usuário (flag do Navigator/KYC). Ausente = nunca. */
  browserAllowed?: (userId: string) => boolean | Promise<boolean>;
  /** Confere se o usuário está logado na rede no navegador dele (não publica nada). */
  browserCheck?: (userId: string, network: SocialNetwork) => Promise<{ ok: boolean; signedIn?: boolean; errorClass?: string; message?: string }>;
  /** Esta conta pode publicar pela API? Ausente = sim. Não pode (e tem o navegador) → o post sai pelo navegador. */
  apiAllowed?: (userId: string) => boolean;
  /** Saldo de créditos (null = não cobra / não deu para ler). Sem saldo para 1 post: nada é criado nem publicado. */
  balance?: (userId: string) => Promise<number | null>;
  charge: (userId: string, amount: number, key: string, meta: Record<string, unknown>) => Promise<{ ok: true } | { ok: false; error: string }>;
  refund: (userId: string, amount: number, key: string) => Promise<void>;
  notify: (userId: string, conversationId: string | null, text: string) => Promise<void>;
}

export type Reply = { status: number; body: Record<string, unknown> };
const ok = (body: Record<string, unknown>): Reply => ({ status: 200, body: { ok: true, ...body } });
const err = (status: number, error: string, extra: Record<string, unknown> = {}): Reply => ({ status, body: { ok: false, error, ...extra } });

const UUID_RE = /^[0-9a-f-]{36}$/i;

/** Status por rede: conectada? funciona? o que falta? */
export async function networksStatus(deps: SocialDeps, userId: string) {
  const conns = await deps.store.connections(userId);
  const browserOn = await browserAllowed(deps, userId);
  return NETWORK_KEYS.map((k) => {
    const spec = NETWORKS[k];
    const c = spec.fluxosApp ? conns.find((x) => x.app_key === spec.fluxosApp) : undefined;
    const b = BROWSER_FLOWS[k];
    return {
      network: k, name: spec.name, status: spec.status, connected: c?.status === "connected", account: c?.screen_name ?? null,
      maxChars: spec.maxChars, needsImage: spec.needsImage, target: spec.target ?? null, note: spec.note,
      connectApp: spec.fluxosApp ? `fluxos-${spec.fluxosApp}` : null,
      // Modo via navegador: só aparece para quem tem a flag do Navigator.
      browser: b && browserOn ? { available: true, tested: BROWSER_TESTED_LABEL[b.tested], needsImage: b.needsImage, target: b.target ?? null, note: b.note } : null,
    };
  });
}

async function browserAllowed(deps: SocialDeps, userId: string): Promise<boolean> {
  try {
    return deps.browserAllowed ? (await deps.browserAllowed(userId)) === true : false;
  } catch {
    return false;
  }
}

/** Houve post desta conta nesta rede nas últimas 4 h? (intervalo mínimo do modo navegador) */
async function browserGapBusy(deps: SocialDeps, userId: string, network: SocialNetwork): Promise<boolean> {
  const gapSince = new Date(deps.now().getTime() - SOCIAL_LIMITS.browserMinGapHours * 3600_000).toISOString();
  return (await deps.store.countPostedSince(userId, network, gapSince)) > 0;
}

/** API indisponível nesta rede (sem conexão, sem app, sem saldo): dá para oferecer o navegador? */
async function browserHint(deps: SocialDeps, userId: string, network: SocialNetwork): Promise<Record<string, unknown>> {
  return BROWSER_FLOWS[network] && (await browserAllowed(deps, userId))
    ? { browserAlternative: true, hint: `Dá para publicar pelo navegador (Vertal Navigator) com a sua própria sessão no ${NETWORKS[network].name}: peça "posta pelo navegador".` }
    : {};
}

/** Modo via navegador: flag do usuário + rede com fluxo. */
async function requireBrowser(deps: SocialDeps, userId: string, networks: SocialNetwork[]): Promise<Reply | null> {
  if (!(await browserAllowed(deps, userId))) return err(403, "browser_not_allowed", { message: "Postar pelo navegador ainda não está liberado para esta conta." });
  const nob = networks.find((n) => !BROWSER_FLOWS[n]);
  if (nob) return err(400, "browser_not_available", { network: nob, message: `${NETWORKS[nob].name} não tem fluxo pelo navegador.` });
  return null;
}

/**
 * Entrega de verdade: "browser" se pedida; "api" só para quem pode usar a API. Quem não pode e tem o navegador
 * liberado publica pelo navegador (preço aprovado: 3 créditos). O cartão mostra a entrega e o preço que o servidor devolve.
 */
export async function effectiveDelivery(deps: SocialDeps, userId: string, requested: Delivery): Promise<Delivery> {
  if (requested === "browser") return "browser";
  if (!deps.apiAllowed || deps.apiAllowed(userId)) return "api";
  return (await browserAllowed(deps, userId)) ? "browser" : "api";
}

/** Preço por post desta conta (0 = isenta). */
function perPostCredits(deps: SocialDeps, userId: string, network: SocialNetwork, hasLink: boolean, delivery: Delivery): number {
  return socialPostsFree(deps.env, userId) ? 0 : postCredits(network, hasLink, deps.env, delivery);
}

/** Antes de publicar/criar/retomar: saldo para pelo menos `needed` créditos. Sem saldo = 402 e nada acontece. */
async function creditGate(deps: SocialDeps, userId: string, needed: number, delivery: Delivery): Promise<Reply | null> {
  if (needed <= 0 || !deps.balance) return null;
  let b: number | null = null;
  try { b = await deps.balance(userId); } catch { b = null; }
  if (b === null || b >= needed) return null;
  return err(402, "insufficient_credits", {
    needed, balance: b,
    message: `Créditos insuficientes: ${delivery === "browser" ? "cada post pelo navegador" : "este post"} custa ${needed} créditos e você tem ${b}. Recarregue em vertal.dev/pricing e tente de novo. Nada foi publicado nem agendado.`,
  });
}

/** Mesma série pedida de novo (cartão "Permitir" repetido): mesma conta, conversa e rede nos últimos 15 min. */
export const DUPLICATE_SERIES_WINDOW_MS = 15 * 60_000;
function recentTwin(mine: SeriesRow[], conversationId: string | null, networks: SocialNetwork[], delivery: Delivery, now: Date): SeriesRow | null {
  for (const s of mine) {
    if (s.status !== "active" && s.status !== "paused" && s.status !== "pending_approval") continue;
    if ((s.conversation_id ?? null) !== conversationId) continue;
    if ((s.spec.delivery ?? "api") !== delivery) continue;
    if (!s.spec.networks.some((n) => networks.includes(n))) continue;
    const t = Date.parse(s.created_at);
    if (Number.isFinite(t) && now.getTime() - t >= 0 && now.getTime() - t < DUPLICATE_SERIES_WINDOW_MS) return s;
  }
  return null;
}

async function requireReady(deps: SocialDeps, userId: string, networks: SocialNetwork[], delivery: Delivery): Promise<Reply | null> {
  if (delivery === "browser") return await requireBrowser(deps, userId, networks);
  const gate = await requireConnected(deps, userId, networks);
  if (gate && typeof gate.body.network === "string") Object.assign(gate.body, await browserHint(deps, userId, gate.body.network as SocialNetwork));
  return gate;
}

async function requireConnected(deps: SocialDeps, userId: string, networks: SocialNetwork[]): Promise<Reply | null> {
  const st = await networksStatus(deps, userId);
  for (const n of networks) {
    const s = st.find((x) => x.network === n)!;
    if (s.status === "not_supported") return err(400, "network_not_supported", { network: n, note: s.note });
    if (s.status === "needs_engine_app") return err(400, "network_not_available", { network: n, note: s.note });
    if (!s.connected) return err(409, "not_connected", { network: n, connectApp: s.connectApp, message: `${s.name} não está conectado. Conecte em Conectores → ${s.name}.` });
  }
  return null;
}

/** Página do Facebook / conta do Instagram: o destino tem de vir (lista com fluxos options). */
function requireTargets(networks: SocialNetwork[], targets: Partial<Record<SocialNetwork, Record<string, string>>>, delivery: Delivery = "api"): Reply | null {
  if (delivery === "browser") {
    for (const n of networks) {
      const bt = BROWSER_FLOWS[n]?.target;
      if (bt && !targets[n]?.[bt.param]) return err(400, "target_required", { network: n, param: bt.param, message: `Me diga o ${bt.label}.` });
    }
    return null;
  }
  for (const n of networks) {
    const t = NETWORKS[n].target;
    if (t && !targets[n]?.[t.param]) {
      return err(400, "target_required", { network: n, param: t.param, optionsKey: t.optionsKey, app: NETWORKS[n].fluxosApp, message: `Escolha a ${t.label} (liste com fluxos options key=${t.optionsKey}).` });
    }
  }
  return null;
}

/** Gera um texto novo para a rede (IA + ajuste + checagem de repetição; plano B sem IA). */
export async function composeFor(
  deps: SocialDeps,
  userId: string,
  network: SocialNetwork,
  o: { item?: SeriesItem | null; topic?: string | null; link?: string | null; mentions: string[]; hashtags: string[]; tone?: string | null; lang: string; variant: number; extraAvoid?: string[] },
): Promise<{ text: string; problems: string[]; usedFallback: boolean }> {
  const previous = [...(o.extraAvoid ?? []), ...(await deps.store.recentTexts(userId, network, SOCIAL_LIMITS.recentToAvoid))];
  const link = o.link ?? o.item?.url ?? null;
  const imageUrl = o.item?.imageUrl ?? null;
  let usedFallback = false;
  let text = "";
  for (let i = 0; i < 2; i++) {
    try {
      const raw = await deps.generate(composeSystemPrompt(network, o.lang), composeUserPrompt({ ...o, link, previous: i && text ? [text, ...previous] : previous }));
      text = fitDraft(network, { text: cleanModelText(raw), link });
    } catch {
      text = "";
    }
    if (text && !isNearDuplicate(text, previous)) break;
  }
  if (!text || isNearDuplicate(text, previous)) {
    usedFallback = true;
    for (let v = 0; v < 8; v++) {
      text = fitDraft(network, { text: fallbackText({ ...o, variant: o.variant + previous.length + v }), link });
      if (!isNearDuplicate(text, previous)) break;
    }
  }
  const problems = validateDraft(network, { text, link, imageUrl }, previous);
  return { text, problems, usedFallback };
}

function seriesTitle(spec: SeriesSpec): string {
  const nets = spec.networks.map((n) => NETWORKS[n].name).join(" + ");
  if (!spec.everyHours) return `Post agendado · ${nets}`;
  return `${nets} a cada ${spec.everyHours}h · ${spec.items.length} ${spec.items.length === 1 ? "item" : "itens"}`;
}

function publicSeries(s: SeriesRow) {
  return {
    id: s.id, title: s.title, status: s.status, networks: s.spec.networks, everyHours: s.spec.everyHours,
    items: s.spec.items.map((i) => i.name), nextRunAt: s.next_run_at, lastRunAt: s.last_run_at, runCount: s.run_count,
    stopReason: s.stop_reason, via: s.spec.delivery === "browser" ? "browser" : "api",
  };
}

/** Publica um texto já aprovado numa rede, cobrando e devolvendo se falhar. */
async function publishOnce(
  deps: SocialDeps,
  userId: string,
  seriesId: string | null,
  network: SocialNetwork,
  p: { text: string; link: string | null; imageUrl: string | null; target: Record<string, string>; itemName: string | null; chargeKey: string; delivery?: Delivery },
): Promise<{ ok: true; id: string | null; credits: number } | { ok: false; errorClass: ErrorClass; message: string; origin?: PaymentOrigin }> {
  const since = new Date(deps.now().getTime() - 86400_000).toISOString();
  const delivery0: Delivery = p.delivery ?? "api";
  const dayCap = delivery0 === "browser" ? SOCIAL_LIMITS.maxBrowserPostsPerDay : SOCIAL_LIMITS.maxPostsPerDay;
  if (await deps.store.countPostedSince(userId, network, since) >= dayCap) {
    return { ok: false, errorClass: "rate_limited", message: "daily_cap" };
  }
  // Anti-bloqueio (navegador): no mínimo 4 h entre dois posts da mesma conta nesta rede, de qualquer série.
  if (delivery0 === "browser" && await browserGapBusy(deps, userId, network)) {
    return { ok: false, errorClass: "rate_limited", message: "min_gap" };
  }
  const delivery: Delivery = p.delivery ?? "api";
  const credits = socialPostsFree(deps.env, userId) ? 0 : postCredits(network, !!p.link && p.text.includes(p.link), deps.env, delivery);
  // Sem crédito a cobrar (conta isenta ou preço 0): não passa pelo débito.
  const ch: { ok: true } | { ok: false; error: string } = credits > 0 ? await deps.charge(userId, credits, p.chargeKey, { source: "social_posts", network, series_id: seriesId, via: delivery }) : { ok: true };
  if (!ch.ok) return { ok: false, errorClass: "payment", message: ch.error, origin: "charge" };
  let r: PublishResult;
  try {
    r = await deps.publish(userId, network, { text: p.text, link: p.link, imageUrl: p.imageUrl, target: p.target }, delivery);
  } catch (e) {
    r = { ok: false, message: String((e as Error)?.message ?? e) };
  }
  if (r.ok) {
    await deps.store.insertPost({ user_id: userId, series_id: seriesId, network, text: p.text, item_name: p.itemName, status: "posted", external_id: r.id, error: null, error_class: null, credits });
    return { ok: true, id: r.id, credits };
  }
  if (credits > 0) await deps.refund(userId, credits, p.chargeKey);
  const errorClass = r.errorClass ?? (r.code === "not_connected" ? "auth" : classifyPublishError(r.message, r.status));
  await deps.store.insertPost({ user_id: userId, series_id: seriesId, network, text: p.text, item_name: p.itemName, status: "failed", external_id: null, error: r.message.slice(0, 500), error_class: errorClass, credits: 0 });
  return { ok: false, errorClass, message: r.message.slice(0, 300), origin: "api" };
}

function sanitizeTarget(network: SocialNetwork, t: unknown, delivery: Delivery = "api"): Record<string, string> {
  if (delivery === "browser") {
    if (!BROWSER_FLOWS[network]?.target || !t || typeof t !== "object") return {};
    const u = cleanFacebookPageUrl((t as Record<string, unknown>).pageUrl);
    return u ? { pageUrl: u } : {};
  }
  const spec = NETWORKS[network].target;
  if (!spec || !t || typeof t !== "object") return {};
  const v = String((t as Record<string, unknown>)[spec.param] ?? "").trim();
  return /^\d{3,30}$/.test(v) ? { [spec.param]: v } : {};
}

function cleanList<T>(v: unknown, f: (x: unknown) => T | null): T[] {
  return [...new Set((Array.isArray(v) ? v : []).map(f).filter((x): x is T => x !== null))];
}

// ─── Operações do chat ───────────────────────────────────────────────────

export async function handleSocialOp(deps: SocialDeps, user: { id: string }, raw: Record<string, unknown>): Promise<Reply> {
  const op = String(raw.op ?? "");
  const now = deps.now();
  const conversationId = typeof raw.conversationId === "string" && UUID_RE.test(raw.conversationId) ? raw.conversationId : null;

  if (op === "networks") return ok({ networks: await networksStatus(deps, user.id) });

  if (op === "compose") {
    // Rascunho (grátis): o chat mostra e pede o "sim" antes de publicar/agendar.
    const nets = cleanList(Array.isArray(raw.networks) ? raw.networks : [raw.network], normalizeNetwork);
    if (!nets.length) return err(400, "network_required");
    const ri = (raw.item && typeof raw.item === "object" ? raw.item : null) as Record<string, unknown> | null;
    const item: SeriesItem | null = ri && typeof ri.name === "string" && ri.name.trim()
      ? { name: ri.name.trim().slice(0, 120), url: cleanUrl(ri.url), description: typeof ri.description === "string" ? ri.description.slice(0, 400) : null, imageUrl: cleanUrl(ri.imageUrl) }
      : null;
    const mentions = cleanList(raw.mentions, cleanHandle);
    if (mentions.length > SOCIAL_LIMITS.maxMentions) return err(400, "too_many_mentions");
    const hashtags = cleanList(raw.hashtags, cleanTag).slice(0, 10);
    const link = cleanUrl(raw.link) ?? item?.url ?? null;
    const drafts: Array<Record<string, unknown>> = [];
    for (const n of nets) {
      if (NETWORKS[n].status === "not_supported") { drafts.push({ network: n, error: "network_not_supported", note: NETWORKS[n].note }); continue; }
      const d = await composeFor(deps, user.id, n, {
        item, topic: typeof raw.topic === "string" ? raw.topic.slice(0, 500) : null, link, mentions, hashtags,
        tone: typeof raw.tone === "string" ? raw.tone.slice(0, 120) : null, lang: typeof raw.lang === "string" ? raw.lang.slice(0, 12) : "pt-BR", variant: 0,
      });
      const via = await effectiveDelivery(deps, user.id, normalizeDelivery(raw.via ?? raw.delivery));
      drafts.push({ network: n, text: d.text, problems: d.problems, via, credits: perPostCredits(deps, user.id, n, !!link && n !== "instagram", via) });
    }
    return ok({ drafts });
  }

  if (op === "quote") {
    // Preço e entrega antes do cartão (grátis): o cartão mostra o que o servidor vai cobrar.
    const nets = cleanList(Array.isArray(raw.networks) ? raw.networks : [raw.network], normalizeNetwork);
    if (!nets.length) return err(400, "network_required");
    const via = await effectiveDelivery(deps, user.id, normalizeDelivery(raw.via ?? raw.delivery));
    const hasLink = !!cleanUrl(raw.link) || raw.hasLink === true;
    const quotes = nets.map((n) => ({ network: n, via, credits: perPostCredits(deps, user.id, n, hasLink && n !== "instagram", via) }));
    const needed = quotes.reduce((a, q) => a + q.credits, 0);
    let balance: number | null = null;
    if (needed > 0 && deps.balance) { try { balance = await deps.balance(user.id); } catch { balance = null; } }
    return ok({ via, quotes, perRun: needed, balance, enough: balance === null || balance >= needed, minGapHours: SOCIAL_LIMITS.browserMinGapHours, maxPerDay: SOCIAL_LIMITS.maxBrowserPostsPerDay });
  }

  if (op === "browser_check" || op === "browser_login") {
    // Navegador: conferir o login (abre a rede, não publica) ou devolver a página de login para o cartão do Navigator.
    const network = normalizeNetwork(raw.network);
    if (!network) return err(400, "network_required");
    const gate = await requireBrowser(deps, user.id, [network]);
    if (gate) return gate;
    const flow = BROWSER_FLOWS[network]!;
    if (op === "browser_login") {
      return ok({ network, loginUrl: flow.loginUrl, tested: BROWSER_TESTED_LABEL[flow.tested],
        howTo: `Abra o navegador em ${flow.loginUrl} e entre com a sua conta (senha e código digitados por você no cartão seguro; eu não vejo nem guardo). O login fica salvo no seu navegador do Vertal para os próximos posts.` });
    }
    if (!deps.browserCheck) return err(503, "browser_unavailable");
    const r = await deps.browserCheck(user.id, network);
    if (!r.ok) return err(502, "browser_check_failed", { message: r.message ?? "" });
    return ok({ network, signedIn: r.signedIn === true, ...(r.signedIn ? {} : { loginUrl: flow.loginUrl, errorClass: r.errorClass ?? "login_required" }) });
  }

  if (op === "publish") {
    // Publicar agora um texto que o usuário viu e aprovou no cartão.
    if (raw.approved !== true) return err(403, "approval_required");
    const network = normalizeNetwork(raw.network);
    if (!network) return err(400, "network_required");
    const delivery = await effectiveDelivery(deps, user.id, normalizeDelivery(raw.via ?? raw.delivery));
    const gate = await requireReady(deps, user.id, [network], delivery);
    if (gate) return gate;
    const link = cleanUrl(raw.link);
    const imageUrl = typeof raw.imageUrl === "string" && /^https:\/\//.test(raw.imageUrl) ? raw.imageUrl.slice(0, 1000) : null;
    const text = fitDraft(network, { text: String(raw.text ?? ""), link });
    const previous = await deps.store.recentTexts(user.id, network, SOCIAL_LIMITS.recentToAvoid);
    const problems = validateDraft(network, { text, link, imageUrl }, previous);
    if (problems.length) return err(400, "draft_invalid", { problems, text });
    const target = sanitizeTarget(network, raw.target ?? (raw.pageUrl ? { pageUrl: raw.pageUrl } : undefined), delivery);
    const tgate = requireTargets([network], { [network]: target }, delivery);
    if (tgate) return tgate;
    if (delivery === "browser" && BROWSER_FLOWS[network]?.needsImage && !imageUrl) return err(400, "draft_invalid", { problems: ["needs_image"], text });
    const cgate = await creditGate(deps, user.id, perPostCredits(deps, user.id, network, !!link && text.includes(link), delivery), delivery);
    if (cgate) return cgate;
    const key = typeof raw.chargeKey === "string" && UUID_RE.test(raw.chargeKey) ? raw.chargeKey : crypto.randomUUID();
    const r = await publishOnce(deps, user.id, null, network, { text, link, imageUrl, target, itemName: null, chargeKey: `social:${key}`, delivery });
    if (!r.ok && r.message === "min_gap") {
      return err(429, "min_gap", { message: `Para proteger a sua conta, o Vertal publica no máximo 1 post a cada ${SOCIAL_LIMITS.browserMinGapHours} horas pelo navegador nesta rede. Tente de novo mais tarde ou agende.` });
    }
    if (!r.ok && (r as { origin?: PaymentOrigin }).origin === "charge") {
      const insufficient = r.message === "deduction_failed";
      const price = perPostCredits(deps, user.id, network, !!link && text.includes(link), delivery);
      return err(insufficient ? 402 : 409, insufficient ? "insufficient_credits" : "charge_failed", {
        via: delivery,
        message: insufficient
          ? `Créditos insuficientes: este post custa ${price} créditos. Recarregue em vertal.dev/pricing. Nada foi publicado.`
          : "Não consegui reservar os créditos deste post agora. Nada foi publicado nem cobrado; tente de novo em instantes.",
      });
    }
    if (!r.ok) {
      const f = r as { errorClass: ErrorClass; message: string; origin?: PaymentOrigin };
      // Sem saldo na API do X: o chat oferece publicar ESTE post pelo navegador, com o sim do usuário (um por vez).
      const fallback = delivery === "api" && needsBrowserFallback(network, f.errorClass, f.origin, deps.env) ? browserFallbackHint(text) : undefined;
      const extra = delivery === "api" && !fallback && (f.errorClass === "payment" || f.errorClass === "auth") ? await browserHint(deps, user.id, network) : {};
      const login = f.errorClass === "login_required" && BROWSER_FLOWS[network] ? { loginUrl: BROWSER_FLOWS[network]!.loginUrl } : {};
      return err(502, "publish_failed", { errorClass: f.errorClass, message: f.message, via: delivery, ...extra, ...login, ...(fallback ? { fallback } : {}) });
    }
    return ok({ network, id: r.id, url: r.id && /^https:\/\//.test(r.id) ? r.id : null, credits: r.credits, text, via: delivery });
  }

  if (op === "schedule") {
    // Uma vez (texto fixo) ou série recorrente (rodízio). Sem o "sim" fica pendente.
    const want = await effectiveDelivery(deps, user.id, normalizeDelivery(raw.via ?? raw.delivery));
    const n = normalizeSeriesSpec(want === "browser" ? { ...raw, via: "browser", delivery: "browser" } : raw, now);
    if (!n.ok) return err(400, n.error);
    const delivery: Delivery = n.spec.delivery ?? "api";
    const gate = await requireReady(deps, user.id, n.spec.networks, delivery) ?? requireTargets(n.spec.networks, n.spec.targets, delivery);
    if (gate) return gate;
    const mine = await deps.store.listSeries(user.id);
    // Cartão "Permitir" repetido (o mesmo pedido chegou 2x): devolve a série que já existe, sem criar outra.
    const twin = raw.approved === true ? recentTwin(mine, conversationId, n.spec.networks, delivery, now) : null;
    if (twin) {
      return err(409, "duplicate_series", { series: publicSeries(twin), message: `Esta série já foi criada agora há pouco ("${twin.title}"). Não criei outra. Para mudar, cancele ou pause a atual.` });
    }
    if (mine.filter((s) => s.status === "active" || s.status === "paused" || s.status === "pending_approval").length >= SOCIAL_LIMITS.maxSeriesPerUser) {
      return err(400, "too_many_series", { max: SOCIAL_LIMITS.maxSeriesPerUser });
    }
    // Os rascunhos do 1º post (já vistos no cartão) vão em spec.firstTexts; os seguintes são gerados de novo.
    const approved = raw.approved === true;
    const hasLinkS = n.spec.items.some((i) => !!i.url);
    if (approved) {
      const perRun = n.spec.networks.reduce((a, x) => a + perPostCredits(deps, user.id, x, hasLinkS && x !== "instagram", delivery), 0);
      const cgate = await creditGate(deps, user.id, perRun, delivery);
      if (cgate) return cgate;
    }
    // Pelo navegador, já aprovada: confere o login na rede. Deslogado → a série nasce PAUSADA esperando o usuário
    // entrar pelo cartão seguro do Navigator (browser_login) e mandar retomar. Falha na conferência = segue ativa
    // (a 1ª rodada pausa sozinha se a rede pedir login).
    let loginNeeded: SocialNetwork | null = null;
    if (approved && delivery === "browser" && raw.checkLogin !== false && deps.browserCheck) {
      for (const net of n.spec.networks) {
        try {
          const c = await deps.browserCheck(user.id, net);
          if (c.ok && c.signedIn !== true) { loginNeeded = net; break; }
        } catch { /* segue ativa */ }
      }
    }
    const row = await deps.store.insertSeries({
      user_id: user.id, conversation_id: conversationId, title: seriesTitle(n.spec), spec: n.spec,
      status: loginNeeded ? "paused" : approved ? "active" : "pending_approval", cursor: 0, run_count: 0, attempts: 0,
      next_run_at: approved && !loginNeeded ? n.spec.startAt : null, last_run_at: null,
      stop_reason: loginNeeded ? `${loginNeeded}: login_required` : null,
    });
    const hasLink = n.spec.items.some((i) => !!i.url);
    return ok({
      series: publicSeries(row), via: delivery, credits: n.spec.networks.map((x) => ({ network: x, perPost: perPostCredits(deps, user.id, x, hasLink && x !== "instagram", delivery) })),
      ...(loginNeeded ? {
        loginRequired: loginNeeded, loginUrl: BROWSER_FLOWS[loginNeeded]?.loginUrl ?? null,
        next: `A série está PAUSADA esperando o login: chame {"tool":"social","op":"browser_login","network":"${loginNeeded}"} para o usuário entrar no ${NETWORKS[loginNeeded].name} pelo cartão seguro do navegador; depois ele diz "retomar a série".`,
      } : {}),
    });
  }

  if (op === "list") {
    const rows = await deps.store.listSeries(user.id);
    return ok({ series: rows.filter((s) => s.status !== "cancelled").slice(0, 20).map(publicSeries) });
  }

  if (op === "approve" || op === "pause" || op === "resume" || op === "cancel") {
    const id = String(raw.id ?? "");
    if (!UUID_RE.test(id)) return err(400, "bad_id");
    const s = await deps.store.getSeries(user.id, id);
    if (!s) return err(404, "not_found");
    if (op === "approve") {
      if (raw.approved !== true) return err(403, "approval_required");
      if (s.status !== "pending_approval") return err(409, "not_pending");
      const start = new Date(s.spec.startAt) < now ? now.toISOString() : s.spec.startAt;
      await deps.store.updateSeries(s.id, { status: "active", next_run_at: start });
      return ok({ series: publicSeries({ ...s, status: "active", next_run_at: start }) });
    }
    if (op === "pause") {
      if (s.status !== "active") return err(409, "not_active");
      await deps.store.updateSeries(s.id, { status: "paused" });
      return ok({ series: publicSeries({ ...s, status: "paused" }) });
    }
    if (op === "resume") {
      if (s.status !== "paused" && s.status !== "stopped") return err(409, "not_paused");
      if (raw.approved !== true) return err(403, "approval_required");
      const gate = await requireReady(deps, user.id, s.spec.networks, s.spec.delivery ?? "api");
      if (gate) return gate;
      const rHasLink = s.spec.items.some((i) => !!i.url);
      const cgate = await creditGate(deps, user.id, s.spec.networks.reduce((a, x) => a + perPostCredits(deps, user.id, x, rHasLink && x !== "instagram", s.spec.delivery ?? "api"), 0), s.spec.delivery ?? "api");
      if (cgate) return cgate;
      const next = s.spec.everyHours && s.next_run_at ? nextRunAt(new Date(s.next_run_at), s.spec.everyHours, now) : now;
      await deps.store.updateSeries(s.id, { status: "active", next_run_at: next.toISOString(), attempts: 0, stop_reason: null });
      return ok({ series: publicSeries({ ...s, status: "active", next_run_at: next.toISOString() }) });
    }
    await deps.store.updateSeries(s.id, { status: "cancelled", next_run_at: null });
    return ok({ series: publicSeries({ ...s, status: "cancelled", next_run_at: null }) });
  }

  return err(400, "invalid_op");
}

// ─── Rodada do cron ──────────────────────────────────────────────────────

const STOP_TEXT: Record<string, string> = {
  spam_or_restricted: "a rede marcou a conta ou o post como spam/restrito",
  auth: "a conexão com a rede caiu ou perdeu permissão (reconecte em Conectores)",
  payment: "faltou saldo (seus créditos ou o saldo da API da rede)",
};

/** Série pelo navegador processadas por rodada do cron (cada uma abre um navegador; a VM tem poucas vagas). */
export const BROWSER_PER_TICK = 2;

export interface TickReport { claimed: number; posted: number; failed: number; stopped: number; retried: number }

export async function socialTick(deps: SocialDeps): Promise<TickReport> {
  const now = deps.now();
  const rep: TickReport = { claimed: 0, posted: 0, failed: 0, stopped: 0, retried: 0 };
  const due = await deps.store.dueSeries(now.toISOString(), SOCIAL_LIMITS.tickBatch);
  let browserClaimed = 0;
  for (const s of due) {
    if (s.status !== "active" || !s.next_run_at) continue;
    if (s.spec.delivery === "browser" && browserClaimed >= BROWSER_PER_TICK) continue; // fica para a próxima rodada
    if (s.spec.delivery === "browser") browserClaimed++;
    // Trava: empurra next_run_at 10 min antes de trabalhar (outra rodada não pega a mesma série).
    const lease = new Date(now.getTime() + 10 * 60_000).toISOString();
    if (!(await deps.store.updateSeries(s.id, { next_run_at: lease }, s.next_run_at))) continue;
    rep.claimed++;
    await runSeries(deps, s, now, rep).catch(async (e) => {
      console.error("[social] série falhou:", String((e as Error)?.message ?? e).slice(0, 200));
      await deps.store.updateSeries(s.id, { next_run_at: new Date(now.getTime() + retryDelayMs(1)).toISOString() });
    });
  }
  return rep;
}

async function runSeries(deps: SocialDeps, s: SeriesRow, now: Date, rep: TickReport) {
  const spec = s.spec;
  const scheduled = new Date(s.next_run_at!);
  const runNo = s.run_count + 1;
  const viaBrowser = spec.delivery === "browser";
  // Anti-bloqueio: outro post desta conta saiu há menos de 4 h (outra série ou "publicar agora") → adia sem gastar tentativa.
  if (viaBrowser) {
    for (const network of spec.networks) {
      if (await browserGapBusy(deps, s.user_id, network)) {
        const wait = (30 + browserJitter(`${s.id}:${runNo}:gap:${now.getTime()}`)) * 60_000;
        await deps.store.updateSeries(s.id, { next_run_at: new Date(now.getTime() + wait).toISOString() });
        return;
      }
    }
  }
  const outcomes: Array<{ network: SocialNetwork; ok: boolean; cls?: ErrorClass; message?: string; origin?: PaymentOrigin }> = [];
  let lastIndex = s.cursor;
  for (const network of spec.networks) {
    const { item, index } = pickItem(spec.items, s.cursor, network);
    lastIndex = index;
    const link = item?.url ?? null;
    const base = { mentions: spec.mentions, hashtags: spec.hashtags, tone: spec.tone, lang: spec.lang };
    const firstText = s.run_count === 0 && s.attempts === 0 ? spec.firstTexts?.[network] : undefined;
    let text: string;
    if (spec.fixedText) text = fitDraft(network, { text: spec.fixedText, link });
    else if (firstText) text = fitDraft(network, { text: firstText, link });
    else text = (await composeFor(deps, s.user_id, network, { ...base, item, link, variant: runNo })).text;
    const common = { link, imageUrl: item?.imageUrl ?? null, target: spec.targets[network] ?? {}, itemName: item?.name ?? null, delivery: spec.delivery ?? "api" as Delivery };
    let r = await publishOnce(deps, s.user_id, s.id, network, { ...common, text, chargeKey: `social:${s.id}:${runNo}:${network}:${s.attempts}` });
    // Texto repetido: um texto novo na hora (só série com rodízio; texto fixo não muda sozinho).
    if (!r.ok && r.errorClass === "duplicate" && !spec.fixedText) {
      const again = await composeFor(deps, s.user_id, network, { ...base, item, link, variant: runNo + 7, extraAvoid: [text] });
      r = await publishOnce(deps, s.user_id, s.id, network, { ...common, text: again.text, chargeKey: `social:${s.id}:${runNo}:${network}:${s.attempts}:dup` });
    }
    outcomes.push(r.ok ? { network, ok: true } : { network, ok: false, cls: r.errorClass, message: r.message, origin: r.origin });
    if (r.ok) rep.posted++;
    else rep.failed++;
  }

  const pause = outcomes.find((o) => !o.ok && o.cls && pausesSeries(o.cls));
  if (pause) {
    rep.stopped++;
    await deps.store.updateSeries(s.id, { status: "paused", next_run_at: null, stop_reason: `${pause.network}: login_required`, last_run_at: now.toISOString(), attempts: 0 });
    const login = BROWSER_FLOWS[pause.network]?.loginUrl ?? "";
    await deps.notify(s.user_id, s.conversation_id,
      `Pausei a série "${s.title}": o ${NETWORKS[pause.network].name} pediu para entrar de novo (sessão expirada, captcha ou código de verificação). Peça aqui "entrar no ${NETWORKS[pause.network].name} pelo navegador": o cartão seguro de login do navegador aparece (usuário/senha e depois o código, digitados só por você${login ? `; ${login}` : ""}). Depois diga "retomar a série". Nada foi publicado.`.slice(0, 1000));
    return;
  }
  const stop = outcomes.find((o) => !o.ok && o.cls && stopsSeries(o.cls));
  if (stop) {
    rep.stopped++;
    await deps.store.updateSeries(s.id, { status: "stopped", next_run_at: null, stop_reason: `${stop.network}: ${stop.cls}`, last_run_at: now.toISOString() });
    const noCredits = stop.cls === "payment" && stop.origin === "charge";
    await deps.notify(s.user_id, s.conversation_id,
      `Parei a série "${s.title}" no ${NETWORKS[stop.network].name}: ${noCredits ? `faltaram créditos (cada post ${spec.delivery === "browser" ? `pelo navegador custa ${postCredits(stop.network, false, deps.env, "browser")}` : "é cobrado"}; recarregue em vertal.dev/pricing)` : STOP_TEXT[stop.cls!] ?? stop.cls}. Nada mais será publicado até você mandar retomar.${spec.delivery !== "browser" && needsBrowserFallback(stop.network, stop.cls, stop.origin, deps.env) ? SERIES_STOP_FALLBACK_NOTE : ""} Detalhe: ${stop.message ?? ""}${spec.delivery !== "browser" && BROWSER_FLOWS[stop.network] && (await browserAllowed(deps, s.user_id)) && stop.cls !== "spam_or_restricted" ? ` Dica: posso postar pelo navegador com a sua própria sessão no ${NETWORKS[stop.network].name} (sem a API).` : ""}`.slice(0, 1000));
    return;
  }

  const failedRetryable = outcomes.filter((o) => !o.ok && o.cls && retryable(o.cls));
  const allFailed = outcomes.every((o) => !o.ok);
  if (allFailed && failedRetryable.length && s.attempts < SOCIAL_LIMITS.maxRetries) {
    rep.retried++;
    const wait = failedRetryable.some((o) => o.message === "daily_cap") ? 6 * 3600_000
      : failedRetryable.some((o) => o.message === "min_gap") ? SOCIAL_LIMITS.browserMinGapHours * 3600_000 / 4 : retryDelayMs(s.attempts + 1);
    await deps.store.updateSeries(s.id, { attempts: s.attempts + 1, next_run_at: new Date(now.getTime() + wait).toISOString() });
    return;
  }
  const uncertain = outcomes.find((o) => !o.ok && o.cls === "uncertain");
  if (uncertain) {
    await deps.notify(s.user_id, s.conversation_id,
      `No post da série "${s.title}" no ${NETWORKS[uncertain.network].name} eu cliquei em publicar, mas a rede não confirmou. Não vou repetir (pode ter saído). Confira no seu perfil; a série segue no próximo horário.`.slice(0, 1000));
  } else if (allFailed) {
    await deps.notify(s.user_id, s.conversation_id,
      `O post da série "${s.title}" não saiu (${outcomes.map((o) => `${NETWORKS[o.network].name}: ${o.message ?? o.cls}`).join("; ")}). Tentei ${s.attempts + 1} vez(es); sigo no próximo horário.`.slice(0, 1000));
  }

  // Avança: próximo item e próximo horário (ou termina).
  const runCount = s.run_count + 1;
  const nextCursor = spec.items.length ? (lastIndex + 1) % spec.items.length : 0;
  // Pelo navegador: conta a partir de agora (o post real) + folga aleatória, nunca menos de 4 h entre posts.
  let next: Date | null = spec.everyHours
    ? (viaBrowser ? nextBrowserRunAt(now, spec.everyHours, now, `${s.id}:${runCount}`) : nextRunAt(scheduled, spec.everyHours, now))
    : null;
  if (next && spec.endAt && next > new Date(spec.endAt)) next = null;
  if (next && spec.maxRuns && runCount >= spec.maxRuns) next = null;
  await deps.store.updateSeries(s.id, {
    status: next ? "active" : "done", next_run_at: next?.toISOString() ?? null, cursor: nextCursor, run_count: runCount,
    attempts: 0, last_run_at: now.toISOString(),
  });
}
