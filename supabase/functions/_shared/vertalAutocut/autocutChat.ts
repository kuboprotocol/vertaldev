// VERTAL_AUTOCUT — ferramenta "video_autocut" dos agentes da Vertal: vídeo falado gravado no celular → corte profissional
// (tira silêncios, "né", "ahn", frases de enchimento; zoom alternado; cor; áudio -14 LUFS; legenda que salta com
// palavras-chave em destaque; cartão final com título). Motor: app Modal "vertal-autocut" (só CPU, sem GPU).
// Parte pura (sem Deno), testada em src/test/vertal-autocut-chat.test.ts.
//
// Liga por conta: VERTAL_AUTOCUT_ENABLED (=false desliga tudo) e VERTAL_AUTOCUT_USER_IDS (vazio = só a conta do
// Laércio; "*" = todos — decisão dele). Lidos do segredo avulso, do VERTAL_GPU_CONFIG ou do Supabase Vault
// (video_autocut_enabled / _user_ids / _url / _token; o projeto está no teto de segredos). Cobrança: DESLIGADA.

import { editorToolPrompt, parseEditorChatFields, type EditorChatFields } from "../vertalEditor/editor.ts"; // VERTAL_EDITOR

type Env = Record<string, string | undefined>;

export const VERTAL_AUTOCUT_DEFAULT_USER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"] as const;
export const VERTAL_AUTOCUT_KEYS = ["VERTAL_AUTOCUT_ENABLED", "VERTAL_AUTOCUT_USER_IDS", "VERTAL_AUTOCUT_URL", "VERTAL_AUTOCUT_TOKEN"] as const;
/** Preço proposto (NÃO ativo): custo medido × 1,69 ÷ US$0,03, arredondado para cima — ver docs/VERTAL-AI-AUTOCUT.md. */
export const VERTAL_AUTOCUT_PRICE_LABEL = "sem cobrança nesta fase de teste (leva cerca de 1 a 3 min)";

const falsy = (v: string | undefined) => /^(0|false|no|off|nao|não)$/i.test((v ?? "").trim());
const clean = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const fold = (t: string) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Junta segredo avulso (vence) + VERTAL_GPU_CONFIG + Vault (vault: {enabled,user_ids,url,token}). */
export function vertalAutocutEnvFrom(env: Env, vault?: Record<string, unknown> | null): Env {
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  let cfg: Record<string, unknown> = {};
  if (raw.startsWith("{")) { try { cfg = JSON.parse(raw); } catch { cfg = {}; } }
  const v = vault ?? {};
  const fromVault: Record<string, unknown> = {
    VERTAL_AUTOCUT_ENABLED: v.enabled, VERTAL_AUTOCUT_USER_IDS: v.user_ids, VERTAL_AUTOCUT_URL: v.url, VERTAL_AUTOCUT_TOKEN: v.token,
  };
  const out: Env = { ...env };
  for (const k of VERTAL_AUTOCUT_KEYS) {
    if ((out[k] ?? "") !== "") continue;
    if (typeof cfg[k] === "string" && cfg[k] !== "") out[k] = cfg[k] as string;
    else if (typeof fromVault[k] === "string" && fromVault[k] !== "") out[k] = fromVault[k] as string;
  }
  return out;
}

/** Conta liberada para a ferramenta video_autocut. */
export function vertalAutocutAllowed(env: Env, userId: string | null | undefined): boolean {
  if (!userId || falsy(env.VERTAL_AUTOCUT_ENABLED)) return false;
  const raw = (env.VERTAL_AUTOCUT_USER_IDS ?? "").trim();
  if (raw === "*") return true;
  const ids = raw.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return (ids.length ? ids : [...VERTAL_AUTOCUT_DEFAULT_USER_IDS]).includes(userId.toLowerCase());
}

/** O pedido é de editar/cortar/legendar um vídeo gravado? */
export function wantsVertalAutocut(text: string): boolean {
  const t = fold(text);
  if (/\bautocut\b|\bauto ?corte\b|\bopus ?clip\b|\bvertal ai editor\b/.test(t)) return true;
  const verb = /\b(edit|edita|edite|editar|edicao|editando|cort|corta|corte|cortar|legend|legenda|legende|legendar|limp[ae]|gancho|hook|variante|versoes|teste a\/?b|receita|estilo|b-?roll|copi[ae] o estilo|tira[r]? (os )?(silencio|pausa|ne\b|vicio)|deixa[r]? profissional|melhor[ae] (o|meu|esse|este) video|ajeit)/;
  const obj = /\b(video|videos|clipe|reel|reels|short|shorts|tiktok|gravacao|take|filmagem)\b/;
  return verb.test(t) && obj.test(t);
}

export interface VertalAutocutAction {
  tool: "video_autocut";
  file_id: string;
  title: string;
  subtitle: string;
  highlight: string[];
  context: string;
  fillers: boolean;
  captions: boolean;
  /** VERTAL_EDITOR: opções do editor novo (variantes, formato, gancho, números, B-roll, receita, referência). Vazio = Autocut. */
  editor?: EditorChatFields;
}

export function parseVertalAutocutAction(a: Record<string, unknown>): VertalAutocutAction {
  const hl = Array.isArray(a.highlight) ? a.highlight : typeof a.highlight === "string" ? a.highlight.split(",") : [];
  const fid = clean(a.file_id ?? a.fileId ?? a.video_file_id, 64);
  return {
    tool: "video_autocut",
    file_id: /^[0-9a-f-]{8,64}$/i.test(fid) ? fid : "",
    title: clean(a.title, 40),
    subtitle: clean(a.subtitle, 40),
    highlight: hl.map((h) => clean(h, 30)).filter(Boolean).slice(0, 6),
    context: clean(a.context, 400),
    fillers: a.fillers !== false,
    captions: a.captions !== false,
    ...(() => { const e = parseEditorChatFields(a); return Object.keys(e).length ? { editor: e } : {}; })(), // VERTAL_EDITOR
  };
}

export function vertalAutocutToolPrompt(): string {
  // VERTAL_EDITOR: a mesma ferramenta video_autocut, agora com as opções do editor (campos ausentes = corte de sempre).
  return [
    editorToolPrompt(),
    `Sem opções extras é a EDIÇÃO PROFISSIONAL de sempre (motor Vertal AI Autocut; ${VERTAL_AUTOCUT_PRICE_LABEL}): corta silêncios, "né", "ahn" e frases de enchimento, zoom alternado entre cortes, cor, áudio limpo e alto, legenda grande que salta com palavras-chave em destaque e cartão final com título.`,
    `Precisa de um VÍDEO enviado pelo "+" (gravação de celular, pessoa falando). Sem vídeo, peça o vídeo e não emita. Título, destaques e contexto são opcionais: se o usuário não disser, deixe vazio que o motor escolhe pelo texto falado. Não pergunte nada se o pedido já estiver claro.`,
  ].join(" ");
}

type AnyAction = { tool: string } & Record<string, unknown>;

/** Conta fora da lista nunca recebe a ação. */
export function filterVertalAutocut<T extends AnyAction>(actions: T[], allowed: boolean): T[] {
  return allowed ? actions : actions.filter((a) => a.tool !== "video_autocut");
}

export function vertalAutocutActionLabel(): string {
  return "Editando o vídeo (cortes, legenda e áudio · cerca de 1 a 3 min)";
}

/** Caminho do resultado no bucket video-autocut (sempre dentro da pasta do dono). */
export function autocutOutPath(userId: string, jobKey: string): string {
  return `${userId}/out/${jobKey.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64)}.mp4`;
}

export function autocutPathBelongsTo(path: unknown, userId: string): path is string {
  return typeof path === "string" && path.startsWith(`${userId}/`) && !path.includes("..") && /^[a-zA-Z0-9/_.-]{10,200}$/.test(path);
}
