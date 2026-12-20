// deno-lint-ignore-file no-explicit-any
// VERTAL AI EDITOR — o "Opus" da Vertal: vídeo falado bruto do celular → até 3 vídeos prontos (limpeza de vícios,
/* eslint-disable @typescript-eslint/no-explicit-any -- entrada livre de API/chat/MCP, validada campo a campo */
// pausas e respirações; legenda com estilo; gancho nos primeiros segundos; números falados viram gráfico animado;
// B-roll do motor PRÓPRIO de imagem; formatos 9:16 · 1:1 · 16:9; receitas salvas; copiar estilo de um vídeo de
// referência). Motor: app Modal "vertal-autocut" (rotas /edit e /analyze; só CPU; núcleo editor_core.py).
//
// Parte PURA (sem Deno), testada em src/test/vertal-editor.test.ts. Usada pela API pública (vertal-ai-api/editor.ts),
// pelo Vertal Chat (creative-video {mode:"agent_edit"}) e pelo MCP (ferramentas video_edit*).
//
// Liga/desliga:
//   • API pública: por CHAVE (vertal_ai_api_keys.features.video_edit = true). VERTAL_EDITOR_API_ENABLED=false desliga tudo.
//   • Vertal Chat / MCP: mesma lista de contas do Autocut (VERTAL_AUTOCUT_USER_IDS; vazio = só a conta do Laércio).
// Cobrança: DESLIGADA (preço proposto em docs/VERTAL-AI-EDITOR.md, aprovação do Laércio).

type Env = Record<string, string | undefined>;

export const EDITOR_FORMATS = ["9:16", "1:1", "16:9", "4:5", "original"] as const;
export const EDITOR_CAPTION_STYLES = ["pop", "karaoke", "box", "minimal", "none"] as const;
export const EDITOR_CAPTION_POS = ["bottom", "middle"] as const;
export const EDITOR_HOOKS = ["pergunta", "alerta", "numero", "segredo", "lista"] as const;
export const EDITOR_PACES = ["rapido", "normal", "calmo"] as const;
export const EDITOR_COLORS = ["vivo", "natural", "cinema"] as const;
export const EDITOR_HIGHLIGHT = ["amarelo", "verde", "roxo", "ciano", "laranja", "branco"] as const;
export const EDITOR_MAX_VARIANTS = 3;
export const EDITOR_BUCKET = "video-autocut";
/** Preço proposto (NÃO ativo). Ver docs/VERTAL-AI-EDITOR.md. */
export const EDITOR_PRICE_LABEL = "sem cobrança nesta fase de teste (leva cerca de 2 a 5 min)";

const falsy = (v: string | undefined) => /^(0|false|no|off|nao|não)$/i.test((v ?? "").trim());
const clean = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\r\n\t{}\\]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");
const pick = <T extends readonly string[]>(v: unknown, list: T): T[number] | undefined => {
  const s = typeof v === "string" ? v.trim().toLowerCase().replace("rápido", "rapido").replace("número", "numero") : "";
  return (list as readonly string[]).includes(s) ? (s as T[number]) : undefined;
};
const bool = (v: unknown): boolean | undefined => {
  if (typeof v === "boolean") return v;
  if (typeof v === "string" && v.trim()) return /^(1|true|yes|on|sim)$/i.test(v.trim());
  return undefined;
};

export interface EditorRecipe {
  format?: string;
  captions?: { style?: string; position?: string; highlight_color?: string };
  hook?: { enabled?: boolean; template?: string; text?: string };
  numbers?: boolean;
  broll?: { enabled?: boolean; max?: number };
  pace?: string;
  zoom?: number;
  color?: string;
  cleanup?: { fillers?: boolean; pauses?: boolean; breaths?: boolean };
  end_card?: boolean;
  variants?: number;
}

/** Receita limpa: só chaves e valores conhecidos (o motor completa o resto com o padrão). Aceita campos soltos. */
export function cleanRecipe(raw: unknown): EditorRecipe {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const out: EditorRecipe = {};
  const fmt = typeof r.format === "string" && (EDITOR_FORMATS as readonly string[]).includes(r.format.trim()) ? r.format.trim() : undefined;
  if (fmt) out.format = fmt;
  const capObj = r.captions && typeof r.captions === "object" ? r.captions : {};
  const capStyle = pick(typeof r.captions === "string" ? r.captions : capObj.style ?? r.caption_style, EDITOR_CAPTION_STYLES)
    ?? (r.captions === false ? "none" : undefined);
  const cap: EditorRecipe["captions"] = {};
  if (capStyle) cap.style = capStyle;
  const pos = pick(capObj.position ?? r.caption_position, EDITOR_CAPTION_POS);
  if (pos) cap.position = pos;
  const hc = pick(capObj.highlight_color ?? r.highlight_color, EDITOR_HIGHLIGHT);
  if (hc) cap.highlight_color = hc;
  if (Object.keys(cap).length) out.captions = cap;
  const hookObj = r.hook && typeof r.hook === "object" ? r.hook : {};
  const hook: EditorRecipe["hook"] = {};
  const he = bool(typeof r.hook === "boolean" || typeof r.hook === "string" && !pick(r.hook, EDITOR_HOOKS) ? r.hook : hookObj.enabled);
  if (he !== undefined) hook.enabled = he;
  const ht = pick(hookObj.template ?? r.hook_template ?? (typeof r.hook === "string" ? r.hook : undefined), EDITOR_HOOKS);
  if (ht) { hook.template = ht; if (hook.enabled === undefined) hook.enabled = true; }
  const htext = clean(hookObj.text ?? r.hook_text, 70);
  if (htext) hook.text = htext;
  if (Object.keys(hook).length) out.hook = hook;
  const nums = bool(r.numbers);
  if (nums !== undefined) out.numbers = nums;
  const brObj = r.broll && typeof r.broll === "object" ? r.broll : {};
  const be = bool(typeof r.broll === "object" ? brObj.enabled : r.broll);
  if (be !== undefined || brObj.max !== undefined) {
    out.broll = {};
    if (be !== undefined) out.broll.enabled = be;
    const m = Number(brObj.max);
    if (Number.isFinite(m)) out.broll.max = Math.max(0, Math.min(4, Math.round(m)));
  }
  const pace = pick(r.pace, EDITOR_PACES);
  if (pace) out.pace = pace;
  const z = Number(r.zoom);
  if (r.zoom !== undefined && Number.isFinite(z)) out.zoom = Math.max(1, Math.min(1.3, z));
  const color = pick(r.color, EDITOR_COLORS);
  if (color) out.color = color;
  const clObj = r.cleanup && typeof r.cleanup === "object" ? r.cleanup : {};
  const cl: Record<string, boolean> = {};
  for (const k of ["fillers", "pauses", "breaths"] as const) {
    const v = bool(clObj[k] ?? r[k]);
    if (v !== undefined) cl[k] = v;
  }
  if (Object.keys(cl).length) out.cleanup = cl;
  const ec = bool(r.end_card);
  if (ec !== undefined) out.end_card = ec;
  const nv = Number(r.variants);
  if (r.variants !== undefined && Number.isFinite(nv)) out.variants = Math.max(1, Math.min(EDITOR_MAX_VARIANTS, Math.round(nv)));
  return out;
}

/** Junta a receita salva (base) com o que veio no pedido (vence). */
export function mergeRecipe(base: EditorRecipe, over: EditorRecipe): EditorRecipe {
  const out: Record<string, any> = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object") out[k] = { ...out[k], ...v };
    else if (v !== undefined) out[k] = v;
  }
  return out as EditorRecipe;
}

const NAME_RE = /^[\p{L}\p{N}_][\p{L}\p{N}_ .-]{0,39}$/u;
export function validRecipeName(n: unknown): n is string {
  return typeof n === "string" && NAME_RE.test(n.trim());
}

export interface EditRequest {
  recipe: EditorRecipe;
  recipe_name?: string;
  save_as?: string;
  context?: string;
  title?: string;
  subtitle?: string;
  highlight?: string[];
  language?: string;
  hook_text?: string;
  end_user: string;
  broll_urls: { url: string; at_s?: number; keyword?: string }[];
}

/** Pedido da API/chat/MCP → pedido limpo. A receita aceita objeto `recipe` e/ou campos soltos (format, captions…). */
export function parseEditRequest(body: Record<string, unknown>): EditRequest {
  const loose = cleanRecipe(body);
  const nested = cleanRecipe(body.recipe);
  const recipe = mergeRecipe(nested, loose);
  const hl = Array.isArray(body.highlight) ? body.highlight : typeof body.highlight === "string" ? body.highlight.split(",") : [];
  const br = Array.isArray(body.broll_urls) ? body.broll_urls : [];
  const str = (v: unknown, n: number) => clean(v, n) || undefined;
  return {
    recipe,
    recipe_name: validRecipeName(body.recipe_name) ? (body.recipe_name as string).trim() : undefined,
    save_as: validRecipeName(body.save_as) ? (body.save_as as string).trim() : undefined,
    context: str(body.context, 500),
    title: typeof body.title === "string" ? clean(body.title, 40) : undefined,
    subtitle: typeof body.subtitle === "string" ? clean(body.subtitle, 40) : undefined,
    highlight: hl.map((h) => clean(h, 30)).filter(Boolean).slice(0, 6),
    language: typeof body.language === "string" && /^[a-z]{2}(-[A-Za-z]{2})?$/.test(body.language) ? body.language.slice(0, 2) : undefined,
    hook_text: str(body.hook_text, 70),
    end_user: cleanEndUserId(body.end_user ?? body.user),
    broll_urls: br.filter((b: any) => b && typeof b.url === "string" && /^https:\/\//.test(b.url) && b.url.length < 4000).slice(0, 4)
      .map((b: any) => ({ url: b.url, at_s: Number.isFinite(Number(b.at_s)) ? Math.max(0, Number(b.at_s)) : undefined, keyword: clean(b.keyword, 24) || undefined })),
  };
}

export function cleanEndUserId(v: unknown): string {
  return typeof v === "string" ? v.trim().replace(/[^\w@.+:-]/g, "").slice(0, 80) : "";
}

/** Quantas variantes o pedido vai gerar. */
export function variantCount(r: EditorRecipe): number {
  return Math.max(1, Math.min(EDITOR_MAX_VARIANTS, r.variants ?? 1));
}

// ───────────────────────── liga/desliga ─────────────────────────

export function editorApiEnabledFor(env: Env, key: { id: string; features?: unknown }): boolean {
  if (falsy(env.VERTAL_EDITOR_API_ENABLED)) return false;
  const f = key.features && typeof key.features === "object" ? key.features as Record<string, unknown> : {};
  if (f.video_edit === true) return true;
  const ids = (env.VERTAL_EDITOR_API_KEY_IDS ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return ids.includes(key.id.toLowerCase());
}

// ───────────────────────── ids de trabalho (assinados, sem tabela) ─────────────────────────

export interface EditJobClaims {
  /** id do trabalho no motor (fc-…). */
  f: string;
  /** dono (conta Vertal). */
  o: string;
  /** chave da API (ou "chat"/"mcp"). */
  k: string;
  /** "edit" | "analyze". */
  t: "edit" | "analyze";
  /** variantes. */
  n: number;
  /** prefixo dos arquivos no bucket video-autocut. */
  p: string;
  /** usuário final do app (pasta/receitas). */
  u?: string;
  /** nome da receita a salvar quando terminar (analyze ou save_as). */
  s?: string;
  /** criado em (s). */
  c: number;
}

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("vertal-editor:" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)))).slice(0, 32);
}

export async function signEditJob(c: EditJobClaims, secret: string): Promise<string> {
  const body = b64u(new TextEncoder().encode(JSON.stringify(c)));
  return `ved_${body}.${await hmac(secret, body)}`;
}

export async function verifyEditJob(id: string, secret: string): Promise<EditJobClaims | null> {
  const m = /^ved_([A-Za-z0-9_-]{10,1500})\.([A-Za-z0-9_-]{32})$/.exec(id ?? "");
  if (!m || !secret) return null;
  if ((await hmac(secret, m[1])) !== m[2]) return null;
  try {
    const c = JSON.parse(new TextDecoder().decode(unb64u(m[1]))) as EditJobClaims;
    return typeof c.f === "string" && /^fc-[A-Za-z0-9]{6,40}$/.test(c.f) && typeof c.o === "string" ? c : null;
  } catch {
    return null;
  }
}

/** Pasta dos arquivos de um trabalho (sempre dentro da pasta do dono). */
export function editJobPrefix(owner: string, endUser: string, jobKey: string): string {
  const eu = endUser ? `u_${endUser.replace(/[^\w-]/g, "_").slice(0, 80)}/` : "";
  return `${owner}/edits/${eu}${jobKey.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40)}`;
}

export function variantPath(prefix: string, i: number): string {
  return `${prefix}/v${i}.mp4`;
}

/** Caminho de entrada (upload direto) aceito para o dono. */
export function inputPathOk(path: unknown, owner: string): path is string {
  return typeof path === "string" && path.startsWith(`${owner}/`) && !path.includes("..") && /^[a-zA-Z0-9/_.@+:-]{10,240}$/.test(path);
}

// ───────────────────────── respostas ─────────────────────────

export const EDITOR_ERRORS: Record<string, string> = {
  engine_paused: "O motor de edição está fora do ar no momento (pausado). Nada foi cobrado. Tente mais tarde.",
  engine_error: "O motor de edição falhou. Nada foi cobrado.",
  video_download_failed: "Não consegui abrir o vídeo enviado.",
  video_too_large: "O vídeo passou de 400 MB.",
  video_too_long: "O vídeo passou de 15 minutos.",
  no_speech: "Não encontrei fala no vídeo (o editor é para vídeos com alguém falando).",
  nothing_to_keep: "Não sobrou nada depois dos cortes.",
  upload_failed: "O vídeo ficou pronto, mas não consegui guardar. Peça de novo.",
  no_video: "Mande o vídeo (link https, upload direto ou arquivo do chat).",
  recipe_not_found: "Não achei uma receita com esse nome.",
  editor_disabled: "O editor de vídeo ainda não está liberado para esta conta/chave.",
};

/** Motor fora (Modal pausado por limite de gasto/workspace desativado) pelo texto da resposta. */
export function enginePausedText(status: number, txt: string): boolean {
  if (status >= 200 && status < 300) return false;
  if (status === 503) return true;
  const t = String(txt ?? "").slice(0, 2000);
  // O Modal parado responde 404/402/429 "modal-http: workspace … is disabled" (visto 20/12/2026) — não só 5xx.
  if (/^\s*modal-http:/i.test(t) && /disabled|stopped|spend|limit|billing|budget|suspended|not found/i.test(t)) return true;
  if (/workspace\s+\S+\s+(?:is|has been)\s+disabled|spend(?:ing)?[\s_-]*limit|billing\s+(?:limit|hold|suspended)/i.test(t)) return true;
  return status >= 500 && /is disabled|workspace|billing|budget|stopped|app .* not found/i.test(t);
}

const STAT_KEYS = ["duration", "source", "removed_s", "cuts", "size", "format", "frame_mode", "captions", "hook", "numbers", "broll", "pace", "label"] as const;

/** Variantes do status do motor → lista pública (sem caminhos internos). */
export function publicVariants(st: any): Record<string, unknown>[] {
  const vs = Array.isArray(st?.variants) ? st.variants : [];
  return vs.map((v: any) => {
    const o: Record<string, unknown> = {};
    for (const k of STAT_KEYS) if (v?.[k] !== undefined) o[k] = v[k];
    o.uploaded = v?.uploaded === true;
    return o;
  });
}

/** Preço proposto (NÃO cobrado): custo × 1,69 ÷ US$0,03, para cima; mínimo 1. */
export function proposedCredits(costUsd: number): number {
  return Math.max(1, Math.ceil((Number(costUsd) || 0) * 1.69 / 0.03 - 1e-9));
}

// ───────────────────────── Vertal Chat ─────────────────────────

export function editorToolPrompt(): string {
  return [
    `- {"tool":"video_autocut","file_id":"id do vídeo enviado pelo + (vazio = o último)","variants":1,"format":"9:16|1:1|16:9","caption_style":"pop|karaoke|box|minimal|none","hook":true,"hook_template":"pergunta|alerta|numero|segredo|lista","numbers":true,"broll":false,"pace":"rapido|normal|calmo","recipe_name":"nome de uma receita salva ou vazio","save_as":"nome para salvar este estilo ou vazio","reference_file_id":"id de um vídeo de REFERÊNCIA para copiar o estilo ou vazio","title":"","highlight":[],"context":"quem fala e nomes certos"}`,
    `→ VERTAL AI EDITOR (${EDITOR_PRICE_LABEL}): limpa vícios, pausas e respirações; legenda com estilo; GANCHO nos primeiros segundos; números falados viram gráfico animado; B-roll de imagens geradas pela Vertal; até 3 VARIANTES para teste A/B/C; formatos 9:16, 1:1 e 16:9; receitas salvas por nome; "copiar o estilo deste vídeo" com reference_file_id (só analisa e salva a receita com save_as).`,
    `Preencha só o que o usuário pediu (o resto o motor escolhe). "3 versões"/"teste A/B" = variants 3. Sem vídeo enviado pelo "+", peça o vídeo e não emita.`,
  ].join(" ");
}

export interface EditorChatFields {
  variants?: number;
  format?: string;
  caption_style?: string;
  hook?: boolean;
  hook_template?: string;
  numbers?: boolean;
  broll?: boolean;
  pace?: string;
  recipe_name?: string;
  save_as?: string;
  reference_file_id?: string;
}

/** Campos do editor na ação video_autocut (ausentes = Autocut de sempre). */
export function parseEditorChatFields(a: Record<string, unknown>): EditorChatFields {
  const r = cleanRecipe({ ...a, captions: a.caption_style ?? (a.captions === false ? false : undefined) });
  const out: EditorChatFields = {};
  if (r.variants) out.variants = r.variants;
  if (r.format) out.format = r.format;
  if (r.captions?.style) out.caption_style = r.captions.style;
  if (r.hook?.enabled !== undefined) out.hook = r.hook.enabled;
  if (r.hook?.template) out.hook_template = r.hook.template;
  if (r.numbers !== undefined) out.numbers = r.numbers;
  if (r.broll?.enabled !== undefined) out.broll = r.broll.enabled;
  if (r.pace) out.pace = r.pace;
  if (validRecipeName(a.recipe_name)) out.recipe_name = (a.recipe_name as string).trim();
  if (validRecipeName(a.save_as)) out.save_as = (a.save_as as string).trim();
  const ref = clean(a.reference_file_id, 64);
  if (/^[0-9a-f-]{8,64}$/i.test(ref)) out.reference_file_id = ref;
  return out;
}

/** A ação pede o editor novo (algum campo do editor presente)? */
export function usesEditor(f: EditorChatFields): boolean {
  return Object.keys(f).length > 0;
}
