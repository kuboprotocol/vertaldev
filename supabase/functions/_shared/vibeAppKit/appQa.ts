// Vertal Dev · Fase 7 (absorção do Game Kit) · QA visual de QUALQUER app do Vibe Code (creative-router tool "app_qa").
// Ver docs/TECNOLOGIAS-ABSORVIDAS.md.
//
// Veio do Vertal Game Kit (game_qa, v3.6–v3.6.2): a mesma visão própria (Vertal Omni, GPU própria; reserva paga
// desligada), o mesmo formato confiança + gravidade, e a mesma regra: só o que é grave E com confiança alta vai sozinho
// para "Corrigir erros"; o resto aparece como nota. Aqui o "motor" que manda os fatos da cena é o próprio Preview:
// ele abre o app em 390 px (celular) e 1440 px (computador), tira até 4 telas e mede o DOM (largura que estoura,
// contraste, texto sobreposto, imagem quebrada, tela vazia). Esses fatos entram no prompt de cada tela.
//
// Cota diária própria (app_qa_vision, padrão 12 rodadas/dia, até 4 telas cada) e interruptor VERTAL_VGK_KILL "app_qa".

export const APP_QA_MAX_SHOTS = 4;
export const APP_QA_AUTO_CONFIDENCE = 0.7;
/** "Parece feito por IA" mexe no design do app: só vai sozinho para "Corrigir erros" com confiança bem alta. */
export const APP_QA_AI_LOOK_CONFIDENCE = 0.85;
export const APP_QA_CATEGORIES = ["layout", "overflow", "contrast", "overlap", "empty", "image", "text", "tap", "ai_look"] as const;
export type AppQaCategory = (typeof APP_QA_CATEGORIES)[number];

export const APP_QA_HALLMARK =
  "Vertal's design rule (Hallmark): apps must look premium and hand-made (Apple/Linear/Stripe-like, plain words), never " +
  "AI-generated. Signs of an AI-made look (category ai_look): a generic purple/blue gradient hero with gradient headline " +
  "text, emoji used as icons or bullets, every section a centered glassy card with the same glow, three identical feature " +
  "cards with vague copy, filler marketing words (\"Unlock the power of\", \"Seamless\", \"Elevate\", \"Revolutionize\", " +
  "\"cutting-edge\"), lorem ipsum or placeholder names, random stock gradients behind everything.";

export const APP_QA_PROMPT =
  "You are a senior product designer doing visual QA of ONE screenshot of a web app. Report ONLY clear problems a real " +
  "user would notice: broken layout (columns collapsed, elements misaligned or cut off by the screen edge), content wider " +
  "than the screen (horizontal scroll on a phone), text overflowing its box or cut mid-word, text on top of other text, " +
  "unreadable text (low contrast, too small), buttons/inputs too small to tap on a phone, an empty or blank area where " +
  "content should be (blank screen, empty list with no message, endless spinner), broken images (empty boxes, alt text " +
  "showing), placeholder text. " + APP_QA_HALLMARK + " Do not judge the brand colors or the idea of the app. The screenshot " +
  "is a downscaled render of the page (fonts may look slightly different; that is fine). For each problem give a category " +
  `(${APP_QA_CATEGORIES.join("|")}), how sure you are (confidence 0..1) and how bad it is (severity "high" = a user clearly ` +
  'sees it is broken or it clearly looks AI-made, "low" = minor or unsure). Answer with JSON only: {"ok":true} or ' +
  '{"ok":false,"problems":[{"category":"layout","what":"short description","where":"part of the screen","fix":"short code-level fix","confidence":0.0,"severity":"high"}]} (max 4 problems).';

/** Fatos medidos no DOM pelo Preview para UMA tela (só campos conhecidos e curtos; nunca texto livre confiável). */
export interface AppQaContext {
  viewport?: "mobile" | "desktop";
  width?: number;
  screen?: number;
  title?: string;
  headings?: string[];
  overflowX?: number;
  wide?: string[];
  lowContrast?: Array<{ text: string; ratio: number }>;
  overlaps?: string[];
  tinyText?: number;
  brokenImages?: number;
  textChars?: number;
  /** O Preview mediu o contraste do texto desta tela (lista vazia = nenhum texto com contraste baixo). */
  contrastMeasured?: boolean;
}
export interface AppQaShotIn { label: string; image: string; context?: AppQaContext }
export interface AppQaProblem {
  shot: string; category: AppQaCategory; what: string; where?: string | null; fix?: string; confidence?: number; severity?: "high" | "low"; shots?: string[];
}
export type AppQaSource = "own" | "fallback";
export interface AppQaDeps {
  vision: (image: string, prompt: string, opts?: { warm?: boolean }) => Promise<{ text: string; source?: AppQaSource; model?: string } | null>;
  take: () => Promise<{ ok: boolean; limit: number }>;
  killed: boolean;
}

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_CHARS = 400_000;
const clean = (s: string) => Array.from(s, (ch) => (ch.charCodeAt(0) < 32 || ch === '"' || ch === "`" ? " " : ch)).join("");
const str = (v: unknown, n = 60) => (typeof v === "string" && v.trim() ? clean(v).replace(/\s+/g, " ").trim().slice(0, n) : undefined);
const int = (v: unknown, max = 100_000) => { const x = Number(v); return v !== null && v !== undefined && Number.isFinite(x) ? Math.round(Math.max(0, Math.min(max, x))) : undefined; };

export function parseAppContext(raw: unknown): AppQaContext | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>; const c: AppQaContext = {};
  if (o.viewport === "mobile" || o.viewport === "desktop") c.viewport = o.viewport;
  const w = int(o.width, 4000); if (w) c.width = w;
  const sc = int(o.screen, 9); if (sc) c.screen = sc;
  const t = str(o.title, 80); if (t) c.title = t;
  if (Array.isArray(o.headings)) { const h = o.headings.map((x) => str(x, 60)).filter(Boolean).slice(0, 6) as string[]; if (h.length) c.headings = h; }
  const ox = int(o.overflowX, 10_000); if (ox !== undefined) c.overflowX = ox;
  if (Array.isArray(o.wide)) { const h = o.wide.map((x) => str(x, 60)).filter(Boolean).slice(0, 4) as string[]; if (h.length) c.wide = h; }
  if (Array.isArray(o.lowContrast)) {
    c.contrastMeasured = true;
    const l = o.lowContrast.slice(0, 5).map((x) => x as Record<string, unknown>).filter((x) => x && str(x.text, 40) && Number.isFinite(Number(x.ratio)))
      .map((x) => ({ text: str(x.text, 40)!, ratio: Math.round(Number(x.ratio) * 100) / 100 }));
    if (l.length) c.lowContrast = l;
  }
  if (Array.isArray(o.overlaps)) { const h = o.overlaps.map((x) => str(x, 80)).filter(Boolean).slice(0, 4) as string[]; if (h.length) c.overlaps = h; }
  for (const k of ["tinyText", "brokenImages", "textChars"] as const) { const n = int(o[k]); if (n !== undefined) c[k] = n; }
  return Object.keys(c).length ? c : undefined;
}

export function parseAppShots(raw: unknown): AppQaShotIn[] {
  const list = Array.isArray((raw as { shots?: unknown })?.shots) ? (raw as { shots: unknown[] }).shots : [];
  const out: AppQaShotIn[] = [];
  for (const s of list) {
    const o = s as Record<string, unknown>;
    if (typeof o?.image !== "string" || o.image.length > MAX_IMAGE_CHARS || !DATA_URL.test(o.image)) continue;
    const context = parseAppContext(o.context);
    out.push({ label: str(o.label, 60) ?? `tela ${out.length + 1}`, image: o.image, ...(context ? { context } : {}) });
    if (out.length >= APP_QA_MAX_SHOTS) break;
  }
  return out;
}

/** Prompt de uma tela = checklist + os fatos do DOM desta tela (o modelo confia neles). */
export function appFramePrompt(ctx?: AppQaContext): string {
  if (!ctx) return APP_QA_PROMPT;
  const f: string[] = [];
  if (ctx.viewport) f.push(`This is the ${ctx.viewport === "mobile" ? "phone" : "computer"} view, ${ctx.width ?? (ctx.viewport === "mobile" ? 390 : 1440)} px wide${ctx.screen && ctx.screen > 1 ? `, screen ${ctx.screen} (scrolled down)` : ", first screen"}.`);
  if (ctx.title) f.push(`App: "${ctx.title}".`);
  if (ctx.headings?.length) f.push(`Headings on the page: ${ctx.headings.map((h) => `"${h}"`).join(", ")}.`);
  if (ctx.overflowX !== undefined) f.push(ctx.overflowX > 4 ? `Measured: the page is ${ctx.overflowX} px wider than the screen${ctx.wide?.length ? ` (too wide: ${ctx.wide.join("; ")})` : ""}.` : "Measured: nothing is wider than the screen.");
  if (ctx.lowContrast?.length) f.push(`Measured low-contrast text: ${ctx.lowContrast.map((l) => `"${l.text}" ${l.ratio}:1`).join("; ")}.`);
  else if (ctx.contrastMeasured) f.push("Measured: every visible text has enough contrast with its background.");
  if (ctx.overlaps?.length) f.push(`Measured overlapping text: ${ctx.overlaps.join("; ")}.`);
  if (ctx.tinyText) f.push(`Measured: ${ctx.tinyText} text element(s) smaller than 11 px.`);
  if (ctx.brokenImages) f.push(`Measured: ${ctx.brokenImages} image(s) failed to load.`);
  if (ctx.textChars !== undefined && ctx.textChars < 20) f.push("Measured: almost no visible text on this screen.");
  return `${APP_QA_PROMPT}\nFacts measured in the page for THIS screenshot (trust them; do not report horizontal overflow when they say nothing is wider than the screen): ${f.join(" ")}`;
}

const CAT_ALIASES: Record<string, AppQaCategory> = { design: "ai_look", ai: "ai_look", "ai-look": "ai_look", style: "ai_look", readability: "contrast", spacing: "layout", alignment: "layout", typography: "text", button: "tap", blank: "empty" };
function category(v: unknown, what: string): AppQaCategory {
  const s = String(v ?? "").toLowerCase().trim();
  if ((APP_QA_CATEGORIES as readonly string[]).includes(s)) return s as AppQaCategory;
  if (CAT_ALIASES[s]) return CAT_ALIASES[s];
  if (/ai[- ]?(made|generated|look)|gradient|emoji|generic/i.test(what)) return "ai_look";
  if (/overflow|horizontal scroll|wider than/i.test(what)) return "overflow";
  if (/contrast|unreadable|hard to read/i.test(what)) return "contrast";
  if (/overlap/i.test(what)) return "overlap";
  return "layout";
}

/** Lê o JSON do modelo (aceita cercas de código / texto em volta). */
export function parseAppVerdict(text: string, shot: string): AppQaProblem[] {
  const m = /\{[\s\S]*\}/.exec(String(text ?? ""));
  if (!m) return [];
  try {
    const j = JSON.parse(m[0]) as { ok?: boolean; problems?: Array<Record<string, unknown>> };
    if (j.ok === true || !Array.isArray(j.problems)) return [];
    return j.problems.slice(0, 4).filter((p) => typeof p?.what === "string" && String(p.what).trim()).map((p) => {
      const what = String(p.what).slice(0, 160);
      const out: AppQaProblem = { shot, category: category(p.category, what), what, where: typeof p.where === "string" && p.where.trim() && p.where !== "null" ? p.where.slice(0, 60) : null, fix: typeof p.fix === "string" ? p.fix.slice(0, 200) : undefined };
      const c = Number(p.confidence);
      if (p.confidence !== undefined && Number.isFinite(c)) out.confidence = Math.max(0, Math.min(1, c > 1 ? c / 100 : c));
      if (p.severity === "high" || p.severity === "low") out.severity = p.severity;
      return out;
    });
  } catch { return []; }
}

/**
 * Descarta o que os fatos medidos desmentem: "rolagem horizontal / mais largo que a tela" quando o DOM mediu 0 px a mais.
 * "keep" = achado real; "drop" = desmentido pelos fatos.
 */
export function appKnownFalsePositive(p: AppQaProblem, ctx?: AppQaContext): "keep" | "drop" {
  if (p.category === "overflow" && ctx?.overflowX !== undefined && ctx.overflowX <= 4 && /horizontal|wider than|off ?screen|overflow(s|ing)? the (screen|viewport|page)/i.test(p.what)) return "drop";
  if (p.category === "image" && ctx?.brokenImages === 0 && /fail(ed)? to load|broken image|alt text/i.test(p.what)) return "drop";
  return "keep";
}

const CONTRAST_CLAIM = /contrast|hard to read|unreadable|illegible|too (light|faint|pale)|barely visible|washed out/i;
const FOCUS_CLAIM = /focus|outline|\bring\b|glow|halo/i;
const SPILL_CLAIM = /overflow|cut off|clipped|spill|outside (its|the) (box|field|input|button|container)|beyond (its|the) (box|border|edge)|extends past|too wide/i;

/**
 * Achado da visão que os fatos medidos no DOM desmentem: não some (fica como nota), mas nunca vai sozinho para
 * "Corrigir erros". Teste ao vivo fase 7 (10/12): "low contrast" com lowContrast=[] medido e o anel de foco do campo
 * lido como "text overflowing its box" vieram com auto:true.
 * Devolve o motivo (para o log/nota) ou null quando o achado não contradiz nada.
 */
export function appContradictedByFacts(p: AppQaProblem, ctx?: AppQaContext): string | null {
  if (!ctx) return null;
  if ((p.category === "contrast" || CONTRAST_CLAIM.test(p.what)) && ctx.contrastMeasured && !ctx.lowContrast?.length) return "dom_contrast_ok";
  if (FOCUS_CLAIM.test(`${p.what} ${p.where ?? ""}`) && (p.category === "overflow" || p.category === "layout" || p.category === "text" || SPILL_CLAIM.test(p.what))) return "focus_ring";
  if ((p.category === "overflow" || SPILL_CLAIM.test(p.what)) && /\b(page|screen|viewport)\b/i.test(p.what) && ctx.overflowX !== undefined && ctx.overflowX <= 4) return "dom_no_overflow";
  return null;
}

/** Rebaixa (gravidade low, confiança ≤ 0.4) o que os fatos desmentem. */
export function downgradeContradicted(p: AppQaProblem, ctx?: AppQaContext): AppQaProblem & { contradicted?: string } {
  const why = appContradictedByFacts(p, ctx);
  return why ? { ...p, severity: "low", confidence: Math.min(p.confidence ?? 0.4, 0.4), contradicted: why } : p;
}

/** Vai sozinho para "Corrigir erros": grave + confiança ≥ 0.7 (ai_look: ≥ 0.85). */
export function isAppAutoFix(p: AppQaProblem): boolean {
  const need = p.category === "ai_look" ? APP_QA_AI_LOOK_CONFIDENCE : APP_QA_AUTO_CONFIDENCE;
  return (p.confidence ?? 0) >= need && p.severity !== "low";
}

export function appProblemText(p: AppQaProblem): string {
  const where = p.shots && p.shots.length > 1 ? p.shots.join(" + ") : p.shot;
  return `[visual-qa] ${where}${p.where ? ` · ${p.where}` : ""}: ${p.what}.${p.fix ? ` Fix: ${p.fix}.` : ""}`;
}

/** Mesmo achado em várias telas → um só (telas listadas). */
export function dedupeAppProblems(list: AppQaProblem[]): AppQaProblem[] {
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]+/g, " ").split(/\s+/)
    .filter((w) => w.length > 3 && !/^(the|with|into|from|page|screen|text)$/.test(w)).map((w) => w.replace(/(ing|ed|s)$/, "")).sort().join(" ");
  const seen = new Map<string, AppQaProblem>(); const out: AppQaProblem[] = [];
  for (const p of list) {
    const k = `${p.category}|${norm(p.what)}`; const had = seen.get(k);
    if (had) {
      const s = had.shots ?? [had.shot]; if (!s.includes(p.shot)) s.push(p.shot); had.shots = s;
      if ((p.confidence ?? 0) > (had.confidence ?? 0)) had.confidence = p.confidence;
      if (p.severity === "high") had.severity = "high";
      continue;
    }
    const c = { ...p }; seen.set(k, c); out.push(c);
  }
  return out;
}

/** Roda a visão nas telas (a primeira sozinha para acordar a GPU própria, depois as outras juntas). */
export async function handleAppQa(raw: unknown, deps: AppQaDeps): Promise<[number, Record<string, unknown>]> {
  if (deps.killed) return [503, { error: "feature_paused" }];
  const shots = parseAppShots(raw);
  if (!shots.length) return [400, { error: "no_shots" }];
  const q = await deps.take();
  if (!q.ok) return [429, { error: "daily_quota", feature: "app_qa_vision", limit: q.limit }];
  const problems: AppQaProblem[] = []; let checked = 0, filtered = 0, downgraded = 0;
  const models = { own: 0, fallback: 0, none: 0 }; const names = new Set<string>();
  const one = async (s: AppQaShotIn, warm: boolean) => {
    const r = await deps.vision(s.image, appFramePrompt(s.context), { warm }).catch(() => null);
    if (!r) { models.none++; return []; }
    checked++; models[r.source === "fallback" ? "fallback" : "own"]++; if (r.model) names.add(r.model);
    const out: AppQaProblem[] = [];
    for (const p of parseAppVerdict(r.text, s.label)) {
      if (appKnownFalsePositive(p, s.context) === "drop") { filtered++; continue; }
      const d = downgradeContradicted(p, s.context); if (d !== p) downgraded++;
      out.push(d);
    }
    return out;
  };
  problems.push(...(await one(shots[0], true)));
  const rest = await Promise.all(shots.slice(1).map((s) => one(s, false)));
  for (const p of rest) problems.push(...p);
  const list = dedupeAppProblems(problems).map((p) => ({ ...p, auto: isAppAutoFix(p), text: appProblemText(p) }));
  return [200, { ok: true, checked, models: { ...models, names: [...names] }, auto: list.filter((p) => p.auto).length, filtered, downgraded, problems: list }];
}

// ---------- flag ----------
type Env = Record<string, string | undefined>;
const OFF = /^(0|false|no|off|nao|não|desligado)$/i;
function gpuKey(env: Env, key: string): string {
  const own = String(env[key] ?? "").trim(); if (own) return own;
  try { const v = (JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>)?.[key]; return v === undefined || v === null ? "" : String(v); } catch { return ""; }
}
/** VERTAL_VIBE_APP_QA_ENABLED: vazio/all = todos (pedido do Laércio 2026-12-10, "integrar ao Vertal Dev"); "false" = ninguém. */
export function appQaEnabled(env: Env): boolean { return !OFF.test(gpuKey(env, "VERTAL_VIBE_APP_QA_ENABLED")); }

/** Fase 8 (10/12): "Corrigir erros um a um" com erro sem arquivo (ex.: React #130 minificado) lia os 8 primeiros arquivos
 *  da conversa na ordem em que foram criados — package.json, index.html, vite/tailwind/postcss config — e nunca o App.tsx.
 *  Aqui o código vem primeiro: src/App|main, páginas, componentes, resto de src em ts/tsx/js/jsx, depois css/html e por
 *  último json/config. Ordem estável dentro de cada grupo. */
export function fixErrorsCodeFirst(paths: string[]): string[] {
  const score = (p: string) =>
    /^src\/(App|main|index)\.[jt]sx?$/.test(p) ? 0
    : /^(src\/)?(pages|app)\//.test(p) && /\.[jt]sx?$/.test(p) ? 1
    : /^src\/components\//.test(p) && /\.[jt]sx?$/.test(p) ? 2
    : /^src\//.test(p) && /\.(?:[jt]sx?|vue|svelte)$/.test(p) && !/\.d\.ts$/.test(p) ? 3
    : /\.(?:[jt]sx?|vue|svelte)$/.test(p) && !/(^|\/)[\w.-]+\.config\.[cm]?[jt]s$/.test(p) ? 4
    : /\.(?:css|html)$/.test(p) ? 5
    : 8;
  return paths.map((p, i) => ({ p, i, s: score(p) })).sort((a, b) => a.s - b.s || a.i - b.i).map((x) => x.p);
}
