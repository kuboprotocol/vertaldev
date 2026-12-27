// Posts automáticos nas redes do PRÓPRIO usuário (Vertal Chat).
//
// Regras puras (sem rede, sem banco): catálogo de redes, limites de caracteres,
// contagem do X (link = 23), menções/hashtags, rodízio de produtos, próxima execução,
// classificação de erro (tentar de novo / parar a série) e preço proposto.
// O envio usa as conexões do Vertal Fluxos (fluxos_connections): nada de OAuth novo.
//
// FLAG: SOCIAL_POSTS_ENABLED=true + SOCIAL_POSTS_USER_IDS (ids/e-mails, ou "*"). Desligado por padrão.
//
// Modo "via navegador" (delivery "browser"): em vez da API, o post sai pelo Vertal Navigator com a sessão
// que o PRÓPRIO usuário abriu na rede (infra/vertal-browser/navd_social.py). Só para quem tem a flag do
// Navigator/KYC (VERTAL_KYC_HANDOFF_*) além da flag dos posts, e o Worker precisa de NAVIGATOR_SOCIAL=on.

export type SocialNetwork = "x" | "instagram" | "facebook" | "linkedin" | "threads" | "bluesky" | "tiktok" | "youtube";

/** ready = funciona com a conexão do Vertal Fluxos; os outros estados dizem o que falta. */
export type NetworkStatus = "ready" | "needs_engine_app" | "not_supported";

export interface NetworkSpec {
  key: SocialNetwork;
  name: string;
  /** App do Vertal Fluxos que guarda a conexão do usuário (null = não há). */
  fluxosApp: string | null;
  status: NetworkStatus;
  /** Limite de caracteres do texto (X conta pesos; Bluesky conta grafemas). */
  maxChars: number;
  maxMentions: number;
  maxHashtags: number;
  /** Instagram só publica com foto (JPEG público). */
  needsImage: boolean;
  /** Campo de destino que a ação pede (Página do Facebook, conta do Instagram). */
  target?: { param: string; optionsKey: string; label: string };
  /** O que falta / o que a API permite (texto curto para o usuário e para o relatório). */
  note: string;
}

export const SOCIAL_LIMITS = {
  /** Pedido do produto: no máximo 3 @menções por post (todas as redes). */
  maxMentions: 3,
  /** Intervalo mínimo entre posts de uma série (horas). Menos que isso parece spam. */
  minEveryHours: 1,
  maxEveryHours: 24 * 7,
  maxItems: 30,
  maxSeriesPerUser: 5,
  /** Teto diário por usuário e rede (o X permite 100/15 min por usuário, mas spam derruba a conta). */
  maxPostsPerDay: 12,
  /** Novas tentativas por execução (pedido: no máximo 2). */
  maxRetries: 2,
  /** Quantos textos anteriores o gerador evita repetir. */
  recentToAvoid: 12,
  /** Séries processadas por rodada do cron. */
  tickBatch: 20,
  /**
   * Anti-bloqueio do modo navegador (pedido do Laércio, 26/12/2026: "para não ser pego pelo X, a cada 4 horas").
   * Série pelo navegador: intervalo mínimo e padrão de 4 h; entre DOIS posts da mesma conta na mesma rede pelo
   * navegador, no mínimo 4 h (vale entre séries diferentes e para o "publicar agora"); teto de 6 por dia.
   */
  minEveryHoursBrowser: 4,
  defaultEveryHoursBrowser: 4,
  browserMinGapHours: 4,
  maxBrowserPostsPerDay: 6,
  /** Folga aleatória (minutos) somada a cada horário da série pelo navegador: nunca no mesmo minuto exato. */
  browserJitterMinMinutes: 3,
  browserJitterMaxMinutes: 17,
} as const;

export const NETWORKS: Record<SocialNetwork, NetworkSpec> = {
  x: {
    key: "x", name: "X (Twitter)", fluxosApp: "twitter", status: "ready", maxChars: 280,
    maxMentions: 3, maxHashtags: 3, needsImage: false,
    note: "Funciona com a conexão X do Vertal Fluxos. A API do X é paga por uso pelo dono do app: US$ 0,015 por post sem link e US$ 0,20 por post com link.",
  },
  facebook: {
    key: "facebook", name: "Página do Facebook", fluxosApp: "facebook", status: "ready", maxChars: 5000,
    maxMentions: 3, maxHashtags: 5, needsImage: false,
    target: { param: "pageId", optionsKey: "listPages", label: "Página" },
    note: "Publica em Página (não em perfil pessoal). Para clientes de fora: app da Meta em modo Live + análise de pages_manage_posts.",
  },
  instagram: {
    key: "instagram", name: "Instagram", fluxosApp: "instagram", status: "ready", maxChars: 2200,
    maxMentions: 3, maxHashtags: 10, needsImage: true,
    target: { param: "igUserId", optionsKey: "listIgAccounts", label: "Conta do Instagram" },
    note: "Só conta profissional e só com foto (link no texto não é clicável). Para clientes de fora: análise de instagram_business_content_publish.",
  },
  linkedin: {
    key: "linkedin", name: "LinkedIn", fluxosApp: "linkedin", status: "ready", maxChars: 3000,
    maxMentions: 3, maxHashtags: 5, needsImage: false,
    note: "Perfil pessoal com \"Share on LinkedIn\" (w_member_social, sem análise). Página de empresa exige Community Management API (análise).",
  },
  bluesky: {
    key: "bluesky", name: "Bluesky", fluxosApp: "bluesky", status: "needs_engine_app", maxChars: 300,
    maxMentions: 3, maxHashtags: 3, needsImage: false,
    note: "Senha de app do Bluesky (grátis, sem análise). Precisa do app bluesky no motor do Vertal Fluxos (PR rascunho no fork).",
  },
  threads: {
    key: "threads", name: "Threads", fluxosApp: "threads", status: "needs_engine_app", maxChars: 500,
    maxMentions: 3, maxHashtags: 1, needsImage: false,
    note: "API do Threads (threads_basic + threads_content_publish) exige o caso de uso Threads no app da Meta e análise para clientes de fora; app threads ainda não existe no motor.",
  },
  tiktok: {
    key: "tiktok", name: "TikTok", fluxosApp: null, status: "not_supported", maxChars: 2200,
    maxMentions: 3, maxHashtags: 5, needsImage: false,
    note: "Content Posting API só publica vídeo/foto; app sem auditoria do TikTok só posta como privado (SELF_ONLY). Texto puro não existe.",
  },
  youtube: {
    key: "youtube", name: "YouTube", fluxosApp: null, status: "not_supported", maxChars: 5000,
    maxMentions: 3, maxHashtags: 3, needsImage: false,
    note: "Não há API para posts da Comunidade. Shorts = upload de vídeo (videos.insert); projeto sem verificação do Google sobe vídeo como privado.",
  },
};

export const NETWORK_KEYS = Object.keys(NETWORKS) as SocialNetwork[];

/** Apelidos que o modelo/usuário usam → chave. */
export function normalizeNetwork(v: unknown): SocialNetwork | null {
  const s = String(v ?? "").trim().toLowerCase().replace(/[^a-z]/g, "");
  const map: Record<string, SocialNetwork> = {
    x: "x", twitter: "x", tweet: "x", xcom: "x",
    instagram: "instagram", insta: "instagram", ig: "instagram",
    facebook: "facebook", fb: "facebook", face: "facebook", pagina: "facebook",
    linkedin: "linkedin", threads: "threads", bluesky: "bluesky", bsky: "bluesky",
    tiktok: "tiktok", youtube: "youtube", yt: "youtube", shorts: "youtube",
  };
  return map[s] ?? null;
}

// ─── Contagem de caracteres ──────────────────────────────────────────────

const URL_RE = /\bhttps?:\/\/[^\s<>"]+|\bwww\.[^\s<>"]+/gi;

export function extractUrls(text: string): string[] {
  return (text.match(URL_RE) ?? []).map((u) => u.replace(/[.,;:!?)\]]+$/, ""));
}

/** Faixas que o X conta com peso 1 (twitter-text v3); o resto (CJK, emoji…) pesa 2. */
function xWeight(cp: number): number {
  if (cp <= 4351) return 1;
  if (cp >= 8192 && cp <= 8205) return 1;
  if (cp >= 8208 && cp <= 8223) return 1;
  if (cp >= 8242 && cp <= 8247) return 1;
  return 2;
}

/** Comprimento como o X conta: cada link vale 23; emoji e CJK valem 2. */
export function xLength(text: string): number {
  let n = 0;
  let rest = text.normalize("NFC");
  for (const u of extractUrls(rest)) {
    rest = rest.replace(u, "");
    n += 23;
  }
  for (const ch of rest) {
    const cp = ch.codePointAt(0) ?? 0;
    // Seletor de variação e ZWJ não contam sozinhos.
    if (cp === 0xfe0f || cp === 0x200d) continue;
    n += xWeight(cp);
  }
  return n;
}

/** Grafemas (Bluesky conta assim). */
export function graphemes(text: string): number {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<unknown> } }).Segmenter;
  if (Seg) return [...new Seg(undefined, { granularity: "grapheme" }).segment(text)].length;
  return [...text].length;
}

export function lengthFor(network: SocialNetwork, text: string): number {
  if (network === "x") return xLength(text);
  if (network === "bluesky") return graphemes(text);
  return [...text].length;
}

export function mentionsOf(text: string): string[] {
  return [...text.matchAll(/(^|[^\w@])@([A-Za-z0-9_.]{1,30})/g)].map((m) => m[2]);
}

export function hashtagsOf(text: string): string[] {
  return [...text.matchAll(/(^|\s)#([\p{L}\p{N}_]{1,60})/gu)].map((m) => m[2]);
}

// ─── Rascunho: validar e ajustar ─────────────────────────────────────────

export interface DraftInput {
  text: string;
  link?: string | null;
  imageUrl?: string | null;
}

export type DraftProblem =
  | "empty" | "too_long" | "too_many_mentions" | "too_many_hashtags" | "missing_link" | "needs_image" | "duplicate" | "bad_link";

export function normalizeForCompare(text: string): string {
  return text.toLowerCase().replace(URL_RE, "").replace(/[#@]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Parecido demais com um post anterior (o X recusa duplicado; repetição também parece spam). */
export function isNearDuplicate(text: string, previous: string[], threshold = 0.85): boolean {
  const a = normalizeForCompare(text);
  if (!a) return false;
  const wa = new Set(a.split(" "));
  for (const p of previous) {
    const b = normalizeForCompare(p);
    if (!b) continue;
    if (a === b) return true;
    const wb = new Set(b.split(" "));
    let inter = 0;
    for (const w of wa) if (wb.has(w)) inter++;
    if (inter / (wa.size + wb.size - inter) >= threshold) return true;
  }
  return false;
}

export function validateDraft(network: SocialNetwork, d: DraftInput, previous: string[] = []): DraftProblem[] {
  const spec = NETWORKS[network];
  const text = (d.text ?? "").trim();
  const out: DraftProblem[] = [];
  if (!text) return ["empty"];
  if (lengthFor(network, text) > spec.maxChars) out.push("too_long");
  if (mentionsOf(text).length > Math.min(spec.maxMentions, SOCIAL_LIMITS.maxMentions)) out.push("too_many_mentions");
  if (hashtagsOf(text).length > spec.maxHashtags) out.push("too_many_hashtags");
  if (d.link) {
    if (!/^https?:\/\/[^\s]+\.[^\s]+/i.test(d.link)) out.push("bad_link");
    // Instagram: link no texto não é clicável, então não exigimos.
    else if (network !== "instagram" && !text.includes(d.link)) out.push("missing_link");
  }
  if (spec.needsImage && !d.imageUrl) out.push("needs_image");
  if (isNearDuplicate(text, previous)) out.push("duplicate");
  return out;
}

/**
 * Ajusta o que dá sem IA: corta menções extras, hashtags extras, garante o link
 * no fim e encurta o texto (por palavra) até caber.
 */
export function fitDraft(network: SocialNetwork, d: DraftInput): string {
  const spec = NETWORKS[network];
  let text = (d.text ?? "").replace(/\s+\n/g, "\n").trim();
  const link = d.link && network !== "instagram" ? d.link.trim() : "";
  if (link) text = text.split(link).join("").replace(/[ \t]+/g, " ").trim();
  // Menções além do limite viram texto sem @.
  let m = 0;
  const maxM = Math.min(spec.maxMentions, SOCIAL_LIMITS.maxMentions);
  text = text.replace(/(^|[^\w@])@([A-Za-z0-9_.]{1,30})/g, (all, pre, name) => (++m <= maxM ? all : `${pre}${name}`));
  // Hashtags além do limite saem.
  let h = 0;
  text = text.replace(/(^|\s)#([\p{L}\p{N}_]{1,60})/gu, (all) => (++h <= spec.maxHashtags ? all : "")).replace(/[ \t]{2,}/g, " ").trim();
  const join = (t: string) => (link ? `${t}${t ? "\n" : ""}${link}` : t);
  const out = join(text);
  if (lengthFor(network, out) <= spec.maxChars) return out;
  const words = text.split(/(\s+)/);
  while (words.length && lengthFor(network, join(`${words.join("").trimEnd()}…`)) > spec.maxChars) words.pop();
  return join(`${words.join("").trimEnd().replace(/[,;:\-–]$/, "")}…`);
}

// ─── Série (rodízio) ─────────────────────────────────────────────────────

export interface SeriesItem {
  name: string;
  url?: string | null;
  description?: string | null;
  imageUrl?: string | null;
}

export interface SeriesSpec {
  networks: SocialNetwork[];
  items: SeriesItem[];
  everyHours: number | null; // null = uma vez só
  startAt: string; // ISO
  endAt?: string | null;
  maxRuns?: number | null;
  mentions: string[];
  hashtags: string[];
  lang: string;
  tone?: string | null;
  /** Texto fixo (agendar uma vez); recorrente gera texto novo a cada vez. */
  fixedText?: string | null;
  /** Rascunho do 1º post que o usuário viu e aprovou no cartão (por rede). */
  firstTexts?: Partial<Record<SocialNetwork, string>>;
  /** Destino por rede (pageId, igUserId…; no navegador, pageUrl da Página do Facebook). */
  targets: Partial<Record<SocialNetwork, Record<string, string>>>;
  /** "api" (Vertal Fluxos, padrão) ou "browser" (Vertal Navigator, sessão do próprio usuário). */
  delivery?: Delivery;
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export function cleanHandle(v: unknown): string | null {
  const s = str(v, 40).replace(/^@+/, "");
  return /^[A-Za-z0-9_.]{1,30}$/.test(s) ? s : null;
}

export function cleanTag(v: unknown): string | null {
  const s = str(v, 60).replace(/^#+/, "").replace(/\s+/g, "");
  return /^[\p{L}\p{N}_]{1,60}$/u.test(s) ? s : null;
}

export function cleanUrl(v: unknown): string | null {
  const s = str(v, 500);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export type SpecResult = { ok: true; spec: SeriesSpec } | { ok: false; error: string };

/** Valida o pedido de série/agendamento vindo do chat (nada de confiar no modelo). */
export function normalizeSeriesSpec(raw: Record<string, unknown>, now: Date): SpecResult {
  const nets = (Array.isArray(raw.networks) ? raw.networks : [raw.network]).map(normalizeNetwork).filter((n): n is SocialNetwork => !!n);
  const networks = [...new Set(nets)];
  if (!networks.length) return { ok: false, error: "network_required" };
  const delivery = normalizeDelivery(raw.via ?? raw.delivery);
  if (delivery === "browser") {
    const nob = networks.find((n) => !BROWSER_FLOWS[n]);
    if (nob) return { ok: false, error: `browser_not_available:${nob}` };
  } else {
    const blocked = networks.find((n) => NETWORKS[n].status === "not_supported");
    if (blocked) return { ok: false, error: `network_not_supported:${blocked}` };
  }
  const items: SeriesItem[] = [];
  for (const it of (Array.isArray(raw.items) ? raw.items : []).slice(0, SOCIAL_LIMITS.maxItems)) {
    const o = (it && typeof it === "object" ? it : { name: it }) as Record<string, unknown>;
    const name = str(o.name ?? o.title, 120);
    if (name) items.push({ name, url: cleanUrl(o.url ?? o.link), description: str(o.description, 400) || null, imageUrl: cleanUrl(o.imageUrl ?? o.image) });
  }
  const fixedText = str(raw.text, 5000) || null;
  if (!items.length && !fixedText) return { ok: false, error: "items_or_text_required" };
  let everyHours: number | null = null;
  if (raw.everyHours !== undefined && raw.everyHours !== null && raw.everyHours !== "") {
    const n = Number(raw.everyHours);
    if (!Number.isFinite(n)) return { ok: false, error: "bad_interval" };
    if (n < SOCIAL_LIMITS.minEveryHours || n > SOCIAL_LIMITS.maxEveryHours) return { ok: false, error: "interval_out_of_range" };
    everyHours = Math.round(n * 4) / 4;
  }
  // Pelo navegador: série com rodízio vale a cada 4 h por padrão e nunca menos (anti-bloqueio).
  if (delivery === "browser" && !str(raw.text, 5000)) {
    if (everyHours === null && raw.once !== true) everyHours = SOCIAL_LIMITS.defaultEveryHoursBrowser;
    if (everyHours !== null && everyHours < SOCIAL_LIMITS.minEveryHoursBrowser) everyHours = SOCIAL_LIMITS.minEveryHoursBrowser;
  }
  // Recorrente com texto fixo = o mesmo post várias vezes (o X recusa e parece spam).
  if (everyHours && fixedText) return { ok: false, error: "recurring_needs_items" };
  const start = raw.startAt ? new Date(String(raw.startAt)) : now;
  if (Number.isNaN(start.getTime())) return { ok: false, error: "bad_start" };
  if (start.getTime() < now.getTime() - 5 * 60_000) return { ok: false, error: "start_in_past" };
  if (start.getTime() > now.getTime() + 90 * 86400_000) return { ok: false, error: "start_too_far" };
  const end = raw.endAt ? new Date(String(raw.endAt)) : null;
  if (end && (Number.isNaN(end.getTime()) || end <= start)) return { ok: false, error: "bad_end" };
  const maxRuns = raw.maxRuns ? Math.max(1, Math.min(1000, Math.floor(Number(raw.maxRuns)) || 1)) : null;
  const mentions = [...new Set((Array.isArray(raw.mentions) ? raw.mentions : []).map(cleanHandle).filter((x): x is string => !!x))];
  if (mentions.length > SOCIAL_LIMITS.maxMentions) return { ok: false, error: "too_many_mentions" };
  const hashtags = [...new Set((Array.isArray(raw.hashtags) ? raw.hashtags : []).map(cleanTag).filter((x): x is string => !!x))].slice(0, 10);
  const targets: SeriesSpec["targets"] = {};
  const rawTargets = raw.targets && typeof raw.targets === "object" ? raw.targets as Record<string, unknown> : {};
  for (const n of networks) {
    if (delivery === "browser") {
      if (!BROWSER_FLOWS[n]?.target) continue;
      const rawUrl = (rawTargets[n] as Record<string, unknown> | undefined)?.pageUrl ?? rawTargets.pageUrl ?? raw.pageUrl;
      if (rawUrl === undefined || rawUrl === null || rawUrl === "") continue;
      const u = cleanFacebookPageUrl(rawUrl);
      if (!u) return { ok: false, error: `bad_target:${n}` };
      targets[n] = { pageUrl: u };
      continue;
    }
    const t = NETWORKS[n].target;
    if (!t) continue;
    const v = str((rawTargets[n] as Record<string, unknown> | undefined)?.[t.param] ?? rawTargets[t.param], 64);
    if (v) {
      if (!/^\d{3,30}$/.test(v)) return { ok: false, error: `bad_target:${n}` };
      targets[n] = { [t.param]: v };
    }
  }
  if (networks.includes("instagram") && !items.some((i) => i.imageUrl)) return { ok: false, error: "instagram_needs_image" };
  const firstTexts: Partial<Record<SocialNetwork, string>> = {};
  const rawFirst = raw.firstTexts && typeof raw.firstTexts === "object" ? raw.firstTexts as Record<string, unknown> : {};
  for (const n of networks) {
    const t = str(rawFirst[n], 5000);
    if (t) firstTexts[n] = t;
  }
  return {
    ok: true,
    spec: {
      networks, items, everyHours, startAt: start.toISOString(), endAt: end?.toISOString() ?? null, maxRuns,
      mentions, hashtags, lang: str(raw.lang, 12) || "pt-BR", tone: str(raw.tone, 120) || null, fixedText, targets, firstTexts,
      ...(delivery === "browser" ? { delivery } : {}),
    },
  };
}

/** Item da vez (rodízio em ordem; Instagram pula itens sem foto). */
export function pickItem(items: SeriesItem[], cursor: number, network?: SocialNetwork): { item: SeriesItem | null; index: number } {
  if (!items.length) return { item: null, index: 0 };
  for (let k = 0; k < items.length; k++) {
    const index = (cursor + k) % items.length;
    if (network === "instagram" && !items[index].imageUrl) continue;
    return { item: items[index], index };
  }
  return { item: null, index: cursor % items.length };
}

/** Próxima execução: soma o intervalo e pula horários já passados (sem rajada depois de pausa). */
export function nextRunAt(lastScheduled: Date, everyHours: number, now: Date): Date {
  const step = everyHours * 3600_000;
  let t = lastScheduled.getTime() + step;
  if (t <= now.getTime()) t += Math.ceil((now.getTime() - t + 1) / step) * step;
  return new Date(t);
}

/** Folga do modo navegador (minutos, entre browserJitterMin e Max), estável por série + execução (testável). */
export function browserJitterMinutes(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const span = SOCIAL_LIMITS.browserJitterMaxMinutes - SOCIAL_LIMITS.browserJitterMinMinutes + 1;
  return SOCIAL_LIMITS.browserJitterMinMinutes + (h % span);
}

/** Próxima execução da série pelo navegador: intervalo (≥ 4 h) + folga aleatória de alguns minutos. */
export function nextBrowserRunAt(lastScheduled: Date, everyHours: number, now: Date, seed: string): Date {
  const base = nextRunAt(lastScheduled, Math.max(everyHours, SOCIAL_LIMITS.minEveryHoursBrowser), now);
  return new Date(base.getTime() + browserJitterMinutes(seed) * 60_000);
}

/** Espera antes da nova tentativa: 5 min, depois 20 min. */
export function retryDelayMs(attempt: number): number {
  return attempt <= 1 ? 5 * 60_000 : 20 * 60_000;
}

// ─── Erros ───────────────────────────────────────────────────────────────

export type ErrorClass =
  | "duplicate" // texto repetido: gera outro e tenta de novo
  | "login_required" // navegador: deslogado, captcha ou 2FA → PAUSA a série e pede para entrar de novo
  | "uncertain" // navegador: cliquei em publicar e a rede não confirmou → não repete (pode ter saído), avisa
  | "rate_limited" // espera e tenta de novo
  | "transient" // rede/5xx: tenta de novo (máx. 2)
  | "auth" // conexão caiu/perdeu permissão: para e pede reconectar
  | "spam_or_restricted" // a rede marcou spam/restrição: PARA a série e avisa
  | "payment" // sem créditos (usuário) ou sem saldo na API paga (X): para e avisa
  | "invalid"; // pedido ruim: falha este post, sem repetir

export function classifyPublishError(message: string, status?: number): ErrorClass {
  const m = (message ?? "").toLowerCase();
  if (/browser_login_required|login_required|captcha|challenge/.test(m)) return "login_required";
  if (/duplicate|already (been )?(posted|said)|\b187\b/.test(m)) return "duplicate";
  if (/spam|automated|\b226\b|suspend|restrict|locked|temporarily blocked|\(#368\)|violat|abuse/.test(m)) return "spam_or_restricted";
  if (status === 402 || /creditsdepleted|credits ?depleted|does not have any credits|insufficient_credits|payment required|client-not-enrolled|billing/.test(m)) return "payment";
  if (status === 429 || /rate limit|too many requests|\(#4\)|\(#32\)|\(#613\)/.test(m)) return "rate_limited";
  if (status === 401 || status === 403 || /not_connected|não está conectado|expired|invalid_grant|unauthori[sz]ed|\(#190\)|session has been invalidated|forbidden|not permitted|\(#10\)|\(#200\)/.test(m)) return "auth";
  if (status && status >= 500) return "transient";
  if (/timeout|timed out|econn|network|fetch failed|unavailable|bad gateway|temporar/.test(m)) return "transient";
  return "invalid";
}

/** Pausa a série (o usuário entra de novo na rede pelo navegador e manda retomar). */
export function pausesSeries(c: ErrorClass): boolean {
  return c === "login_required";
}

/** Para a série inteira (e avisa o usuário) nestas classes. */
export function stopsSeries(c: ErrorClass): boolean {
  return c === "spam_or_restricted" || c === "auth" || c === "payment";
}

export function retryable(c: ErrorClass): boolean {
  return c === "duplicate" || c === "rate_limited" || c === "transient";
}

// ─── Créditos ────────────────────────────────────────────────────────────
// Navegador: 3 créditos por post publicado, devolvidos se falhar — PREÇO ATIVO (decisão do Laércio, 27/12/2026 02:21).
// API: 2 créditos segue só proposta (para quem não está em SOCIAL_POSTS_API_USER_IDS o post sai pelo navegador).

/**
 * Proposta: mesmo preço do Vertal Fluxos (2 créditos por post publicado, devolvidos
 * se falhar). Gerar o rascunho no chat é grátis (o turno do chat já é cobrado).
 * Override por env: SOCIAL_POSTS_CREDITS (todas) e SOCIAL_POSTS_CREDITS_X_LINK
 * (post do X com link custa US$ 0,20 na API — 13x o post sem link).
 */
export const SOCIAL_POST_DEFAULT_CREDITS = 2;

/** Post pelo navegador: 3 créditos (aprovado pelo Laércio em 27/12/2026; ~2–3 min de Navigator num valor fechado; sem custo de API). */
export const SOCIAL_POST_BROWSER_DEFAULT_CREDITS = 3;

export function postCredits(network: SocialNetwork, hasLink: boolean, env: (k: string) => string | undefined, delivery: Delivery = "api"): number {
  const n = (k: string) => {
    const raw = env(k);
    if (raw === undefined || raw === "") return null;
    const v = Number(raw);
    return Number.isFinite(v) && v >= 0 && v <= 1000 ? Math.floor(v) : null;
  };
  if (delivery === "browser") return n("SOCIAL_POSTS_CREDITS_BROWSER") ?? SOCIAL_POST_BROWSER_DEFAULT_CREDITS;
  const base = n("SOCIAL_POSTS_CREDITS") ?? SOCIAL_POST_DEFAULT_CREDITS;
  if (network === "x" && hasLink) return n("SOCIAL_POSTS_CREDITS_X_LINK") ?? base;
  return base;
}

/**
 * Contas que não pagam créditos pelos posts (SOCIAL_POSTS_FREE_USER_IDS, ids separados por vírgula; "*" = todas).
 * Uso: as contas admin do Laércio testam a série sem cobrança (pedido de 26/12/2026). Vazio = todos pagam.
 */
export function socialPostsFree(env: (k: string) => string | undefined, userId: string): boolean {
  const list = (env("SOCIAL_POSTS_FREE_USER_IDS") ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.includes("*") || list.includes(String(userId).toLowerCase());
}

/**
 * Quem pode publicar pela API (conexão do Vertal Fluxos). SOCIAL_POSTS_API_USER_IDS: vazio/ausente = todos os que
 * estão em SOCIAL_POSTS_USER_IDS (como antes); "*" = todos; lista = só essas contas (+ as isentas).
 * Uso (27/12/2026): aberto para todos só o modo navegador a 3 créditos (decisão do Laércio); o preço da API (2)
 * não foi decidido, então para os outros a postagem sai pelo navegador.
 */
export function socialApiAllowed(env: (k: string) => string | undefined, userId: string): boolean {
  const list = (env("SOCIAL_POSTS_API_USER_IDS") ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!list.length || list.includes("*")) return true;
  return list.includes(String(userId).toLowerCase()) || socialPostsFree(env, userId);
}

/** Modo de simulação (teste): para estas contas o post não vai à rede; "#falha-simulada" no texto simula falha. */
export function socialSimulated(env: (k: string) => string | undefined, userId: string): boolean {
  const list = (env("SOCIAL_POSTS_SIMULATE_USER_IDS") ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.includes(String(userId).toLowerCase()); // nunca "*": simulação é só para contas de teste listadas
}

/** Custo da API do X para o dono do app (US$), docs.x.com/x-api/getting-started/pricing (lido em 06/12/2026). */
export const X_API_COST_USD = { post: 0.015, postWithUrl: 0.2 } as const;

export function xApiCostUsd(text: string): number {
  return extractUrls(text).length ? X_API_COST_USD.postWithUrl : X_API_COST_USD.post;
}

// ─── Flag ────────────────────────────────────────────────────────────────

const SOCIAL_FLAG_KEY = /^(SOCIAL_POSTS_[A-Z_]+|VERTAL_SOCIAL_[A-Z_]+)$/;

/**
 * Flags dos posts automáticos: segredo avulso OU chave dentro de VERTAL_GPU_CONFIG (o avulso vence), como as outras
 * flags do Vertal (o projeto está no limite de segredos avulsos do Supabase). Devolve um leitor de env.
 */
export function socialEnvFrom(get: (k: string) => string | undefined): (k: string) => string | undefined {
  let cfg: Record<string, unknown> | null = null;
  try {
    const raw = (get("VERTAL_GPU_CONFIG") ?? "").trim();
    const parsed = raw ? JSON.parse(raw) : null;
    cfg = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    cfg = null;
  }
  return (k: string) => {
    const own = get(k);
    if (own !== undefined && own !== "") return own;
    if (!cfg || !SOCIAL_FLAG_KEY.test(k)) return own;
    const v = cfg[k];
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v);
    if (Array.isArray(v)) return v.filter((x) => typeof x === "string").join(",");
    return own;
  };
}

export function socialPostsAllowed(envIn: (k: string) => string | undefined, user: { id: string; email?: string | null }): boolean {
  const env = socialEnvFrom(envIn); // a flag pode estar em VERTAL_GPU_CONFIG
  if ((env("SOCIAL_POSTS_ENABLED") ?? "").toLowerCase() !== "true") return false;
  const list = (env("SOCIAL_POSTS_USER_IDS") ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (list.includes("*")) return true;
  return list.includes(user.id.toLowerCase()) || (!!user.email && list.includes(user.email.toLowerCase()));
}

// ─── Texto para o gerador ────────────────────────────────────────────────

export function composeSystemPrompt(network: SocialNetwork, lang: string): string {
  const spec = NETWORKS[network];
  const limit = network === "x" ? "280 (cada link conta 23)" : String(spec.maxChars);
  return [
    `Você escreve UM post para ${spec.name}, no idioma ${lang}. Devolva SÓ o texto do post, sem aspas e sem explicação.`,
    `Limite: ${limit} caracteres. No máximo ${Math.min(spec.maxMentions, SOCIAL_LIMITS.maxMentions)} @menções e ${spec.maxHashtags} hashtags.`,
    "Use só as @menções e hashtags fornecidas (pode usar menos). Se houver link, coloque-o exatamente como veio, uma vez, no fim.",
    "Texto natural, específico do produto, sem clichê de IA (nada de \"descubra\", \"eleve\", \"experiência única\", \"revolucione\").",
    "Nunca invente preço, desconto, prazo, número ou depoimento que não foi dado.",
    "Escreva algo DIFERENTE dos posts anteriores listados (outro ângulo, outra abertura).",
  ].join("\n");
}

export function composeUserPrompt(o: { item?: SeriesItem | null; topic?: string | null; link?: string | null; mentions: string[]; hashtags: string[]; tone?: string | null; previous: string[] }): string {
  const lines: string[] = [];
  if (o.item) {
    lines.push(`Produto: ${o.item.name}`);
    if (o.item.description) lines.push(`Sobre: ${o.item.description}`);
  }
  if (o.topic) lines.push(`Assunto: ${o.topic}`);
  if (o.link) lines.push(`Link: ${o.link}`);
  if (o.mentions.length) lines.push(`@menções permitidas: ${o.mentions.map((m) => `@${m}`).join(" ")}`);
  if (o.hashtags.length) lines.push(`Hashtags sugeridas: ${o.hashtags.map((h) => `#${h}`).join(" ")}`);
  if (o.tone) lines.push(`Tom: ${o.tone}`);
  if (o.previous.length) lines.push(`Posts anteriores (NÃO repita):\n${o.previous.slice(0, SOCIAL_LIMITS.recentToAvoid).map((p) => `- ${p.replace(/\s+/g, " ").slice(0, 300)}`).join("\n")}`);
  return lines.join("\n");
}

/** Texto do modelo → texto limpo (sem aspas/markdown). */
export function cleanModelText(s: string): string {
  return String(s ?? "").replace(/^```[a-z]*\n?|```$/g, "").replace(/\*\*|__/g, "").trim().replace(/^["“”']+|["“”']+$/g, "").trim();
}

/** Plano B sem IA: abertura variada + nome + descrição + menções + hashtags. */
export function fallbackText(o: { item?: SeriesItem | null; topic?: string | null; mentions: string[]; hashtags: string[]; variant: number }): string {
  const openers = ["Conheça", "Olha só:", "Para hoje:", "Vale conferir:", "Novidade por aqui:", "Dica do dia:", "Já viu?", "Separei para você:"];
  const name = o.item?.name ?? o.topic ?? "";
  const desc = o.item?.description ? ` ${o.item.description}` : "";
  const ment = o.mentions.length ? ` ${o.mentions.map((m) => `@${m}`).join(" ")}` : "";
  const tags = o.hashtags.length ? `\n${o.hashtags.slice(0, 3).map((h) => `#${h}`).join(" ")}` : "";
  return `${openers[o.variant % openers.length]} ${name}.${desc}${ment}${tags}`.trim();
}

// ─── Modo "via navegador" (Vertal Navigator) ─────────────────────────────

export type Delivery = "api" | "browser";

/** "pelo navegador", "navigator", "browser" → browser; o resto → api (padrão). */
export function normalizeDelivery(v: unknown): Delivery {
  const s = String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return /^(browser|navegador|navigator|nav|pelo navegador|via navegador)$/.test(s) ? "browser" : "api";
}

export interface BrowserFlowSpec {
  /** "simulated" = fluxo testado em página simulada (test_navd_social.py); "live" = testado publicando de verdade. */
  tested: "simulated" | "live";
  /** Página onde o usuário entra na conta (no cartão do Navigator; senha/2FA digitados por ele). */
  loginUrl: string;
  needsImage: boolean;
  target?: { param: "pageUrl"; label: string };
  note: string;
}

/** Redes com fluxo de post pelo navegador (espelho de FLOWS em infra/vertal-browser/navd_social.py). */
export const BROWSER_FLOWS: Partial<Record<SocialNetwork, BrowserFlowSpec>> = {
  x: { tested: "simulated", loginUrl: "https://x.com/i/flow/login", needsImage: false, note: "Sem custo de API do X (o post sai da sua sessão)." },
  instagram: { tested: "simulated", loginUrl: "https://www.instagram.com/accounts/login/", needsImage: true, note: "Só com foto (o Instagram não tem post de texto)." },
  facebook: {
    tested: "simulated", loginUrl: "https://www.facebook.com/login/", needsImage: false,
    target: { param: "pageUrl", label: "endereço da sua Página (https://www.facebook.com/…)" },
    note: "Publica na Página como ela (o navegador alterna para o perfil da Página se o Facebook pedir).",
  },
  linkedin: { tested: "simulated", loginUrl: "https://www.linkedin.com/login", needsImage: false, note: "Publica no seu perfil pessoal." },
  threads: { tested: "simulated", loginUrl: "https://www.threads.com/login", needsImage: false, note: "Sem API: só pelo navegador." },
};

export const BROWSER_TESTED_LABEL: Record<BrowserFlowSpec["tested"], string> = {
  simulated: "testado em página simulada; ainda não testado publicando numa conta real",
  live: "testado publicando numa conta real",
};

export function cleanFacebookPageUrl(v: unknown): string | null {
  const s = str(v, 300);
  if (!/^https:\/\/(www\.|m\.|web\.)?facebook\.com\/[^\s]{2,200}$/i.test(s)) return null;
  try {
    const u = new URL(s);
    if (/^\/(login|checkpoint|settings|dialog|sharer)/i.test(u.pathname)) return null;
    return `https://www.facebook.com${u.pathname}${u.search}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/** errorClass do navd (navd_social.py) ou do Worker → classe do servidor. */
export function browserErrorClass(raw: unknown): ErrorClass {
  switch (String(raw ?? "")) {
    case "login_required": case "challenge": return "login_required";
    case "spam_or_restricted": return "spam_or_restricted";
    case "duplicate": return "duplicate";
    case "rate_limited": return "rate_limited";
    case "unconfirmed": case "uncertain": return "uncertain";
    case "compose_mismatch": case "invalid": case "needs_image": case "target_required": case "bad_text": return "invalid";
    case "payment": case "insufficient_credits": return "payment";
    default: return "transient"; // ui_not_found, busy, capacity, sandbox_error… (antes do clique de publicar)
  }
}
