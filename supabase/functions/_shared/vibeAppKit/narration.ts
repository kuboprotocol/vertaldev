// Vertal Dev · Fase 7 (absorção do Game Kit) · Narração para QUALQUER app do Vibe Code / Vertal Chat. Módulo puro.
// Ver docs/TECNOLOGIAS-ABSORVIDAS.md.
//
// Veio do Asset Studio dos jogos (vibeGameKit/voices.ts + dublagem dubs.ts, v3.1–v3.6): as mesmas vozes prontas do
// Vertal (Kokoro-82M, Apache-2.0; en / pt-BR / es, feminina/masculina), gravadas pelo mesmo motor (creative-music
// voice_chat_*, como o usuário → preço de sempre da voz do chat: 1 crédito a cada 1.500 caracteres), a mesma cota
// diária voice_lines e o mesmo bucket público de áudio (kubo-music, pasta app-voices/<usuário>/<projeto>/<língua>/).
//
// Como o app usa:
//   1. o agente escreve src/narration.ts:
//        export const narration = { "pt-BR": { label: "Português (BR)", voice: "female", lines: { welcome: "Olá…" } },
//                                   "en": { label: "English", lines: { welcome: "Hi…" } } };
//   2. o Vertal grava cada fala e escreve src/narration.audio.ts (do Vertal; língua → id → { url, k })
//   3. o app chama narrate("welcome") / stopNarration() / readAloud(texto) de src/lib/vertalNarration.ts (do Vertal):
//      toca a gravação; sem gravação (ainda não gravou, cota, offline) cai na voz do aparelho (speechSynthesis).
import { dubVoiceLang, lineKey, VOICE_PRESETS, type VoiceGender, type VoiceLang, type VoiceLine } from "../vibeGameKit/voices.ts";

export const NARRATION_PATH = "src/narration.ts";
export const NARRATION_AUDIO_PATH = "src/narration.audio.ts";
export const NARRATION_RUNTIME_PATH = "src/lib/vertalNarration.ts";
export const NARRATION_MANAGED_PATHS = [NARRATION_AUDIO_PATH, NARRATION_RUNTIME_PATH];
export const NARRATION_MAX_LINES = 120;
export const NARRATION_MAX_LINE_CHARS = 600;

export interface NarrationLang { lang: string; label?: string; voice: VoiceGender; lines: Record<string, string> }
/** língua → id → { url, k } (k = lineKey(língua, texto): texto mudou → grava de novo). */
export type NarrationAudio = Record<string, Record<string, { url: string; k: string }>>;

const norm = (t: string) => t.replace(/\s+/g, " ").trim();
function literal(q: string, body: string): string | null {
  if (q === "`" && body.includes("${")) return null;
  return body.replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (_m, c: string) => c[0] === "u" && c.length === 5 ? String.fromCharCode(parseInt(c.slice(1), 16)) : c[0] === "x" && c.length === 3 ? String.fromCharCode(parseInt(c.slice(1), 16)) : c === "n" ? "\n" : c === "t" ? "\t" : c);
}
function balanced(src: string, i: number): string {
  let d = 0;
  for (let k = i; k < src.length; k++) { const c = src[k]; if (c === "{") d++; else if (c === "}" && --d === 0) return src.slice(i, k + 1); }
  return src.slice(i);
}
const ID_PAIR_RE = /(?:["'`]([\w.-]{1,60})["'`]|([A-Za-z_$][\w$]{0,59}))\s*:\s*(["'`])((?:\\.|(?!\3)[^\\])*)\3/g;

/** Lê src/narration.ts sem executar. Ids iguais em todas as línguas; língua en / pt / es (outras ficam de fora). */
export function readNarration(src: string | null | undefined): NarrationLang[] {
  if (!src) return [];
  const out: NarrationLang[] = [];
  const start = /narration\s*(?::[^=]+)?=\s*\{/.exec(src);
  const body = start ? balanced(src, start.index + start[0].length - 1) : src;
  for (const m of body.matchAll(/["']?([a-z]{2}(?:-[A-Za-z]{2})?)["']?\s*:\s*\{/g)) {
    if (!dubVoiceLang(m[1])) continue;
    const blk = balanced(body, (m.index ?? 0) + m[0].length - 1);
    const li = /lines\s*:\s*\{/.exec(blk); if (!li) continue;
    const lines: Record<string, string> = {};
    for (const p of balanced(blk, li.index + li[0].length - 1).matchAll(ID_PAIR_RE)) {
      const id = p[1] ?? p[2]; const text = literal(p[3], p[4]);
      if (id && text && norm(text).length >= 2 && norm(text).length <= NARRATION_MAX_LINE_CHARS) lines[id] = norm(text);
    }
    const head = blk.slice(0, li.index);
    const label = /label\s*:\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/.exec(head);
    const voice = /voice\s*:\s*["'](female|male)["']/.exec(head)?.[1] as VoiceGender | undefined;
    if (Object.keys(lines).length && !out.some((o) => o.lang === m[1])) out.push({ lang: m[1], label: label ? literal(label[1], label[2]) ?? undefined : undefined, voice: voice ?? "female", lines });
  }
  return out;
}

/** Lê o src/narration.audio.ts que o Vertal escreveu (JSON dentro do export). */
export function readNarrationAudio(src: string | null | undefined): NarrationAudio {
  const m = /narrationAudio[^=]*=\s*(\{[\s\S]*\})\s*;?\s*$/m.exec(String(src ?? ""));
  if (!m) return {};
  try { const j = JSON.parse(m[1]); return j && typeof j === "object" ? j as NarrationAudio : {}; } catch { return {}; }
}

export function renderNarrationAudio(audio: NarrationAudio): string {
  return `// Vertal: gravações da narração (vozes prontas do Vertal). Arquivo do Vertal: não edite; ele é refeito quando src/narration.ts muda.\n` +
    `export const narrationAudio: Record<string, Record<string, { url: string; k: string }>> = ${JSON.stringify(audio, null, 1)};\n`;
}

/** Falas que ainda não têm gravação (ou cujo texto mudou), no formato das falas do jogo (key = lineKey(língua, texto)). */
export function pendingNarration(langs: NarrationLang[], audio: NarrationAudio): Array<{ lang: NarrationLang; vlang: VoiceLang; lines: Array<VoiceLine & { id: string }> }> {
  const out: Array<{ lang: NarrationLang; vlang: VoiceLang; lines: Array<VoiceLine & { id: string }> }> = [];
  let total = 0;
  for (const l of langs) {
    const vlang = dubVoiceLang(l.lang); if (!vlang) continue;
    const have = audio[l.lang] ?? {};
    const lines = Object.entries(l.lines).map(([id, text]) => ({ id, who: "narrator", text, key: lineKey(l.lang, text) }))
      .filter((x) => have[x.id]?.k !== x.key).slice(0, Math.max(0, NARRATION_MAX_LINES - total));
    total += lines.length;
    if (lines.length) out.push({ lang: l, vlang, lines });
  }
  return out;
}

export function narrationPreset(l: NarrationLang): string {
  const v = dubVoiceLang(l.lang) ?? "en";
  return VOICE_PRESETS[v][l.voice] ?? VOICE_PRESETS[v].female;
}

/** Só as falas que ainda existem (id removido do narration.ts some do áudio também). */
export function pruneNarrationAudio(langs: NarrationLang[], audio: NarrationAudio): NarrationAudio {
  const out: NarrationAudio = {};
  for (const l of langs) {
    const have = audio[l.lang]; if (!have) continue;
    const keep: Record<string, { url: string; k: string }> = {};
    for (const [id, text] of Object.entries(l.lines)) if (have[id] && have[id].k === lineKey(l.lang, text)) keep[id] = have[id];
    if (Object.keys(keep).length) out[l.lang] = keep;
  }
  return out;
}

/** Runtime do app (arquivo do Vertal, sem dependências; funciona em React, Vue ou JS puro). */
export const NARRATION_RUNTIME = `// Vertal: narração do app (vozes prontas do Vertal + voz do aparelho como reserva). Arquivo do Vertal: não edite.
// narrate("id") toca a fala gravada na língua do app; sem gravação usa a voz do aparelho (speechSynthesis).
// readAloud(texto) lê qualquer texto em voz alta com a voz do aparelho (acessibilidade, grátis, sem internet).
import * as narrationModule from "../narration";
import * as audioModule from "../narration.audio";

type Lines = { label?: string; voice?: string; lines: Record<string, string> };
// import * : o app continua compilando mesmo se src/narration.ts sair fora do formato (sem export "narration")
const table = (((narrationModule as Record<string, unknown>).narration ?? {}) as Record<string, Lines>);
const narrationAudio = (((audioModule as Record<string, unknown>).narrationAudio ?? {}) as Record<string, Record<string, { url: string }>>);
let current: HTMLAudioElement | null = null;
let lang: string | null = null;
const listeners = new Set<(playing: boolean) => void>();
const emit = (p: boolean) => listeners.forEach((f) => { try { f(p); } catch { /* ok */ } });

/** Línguas da narração (ex.: ["pt-BR", "en"]) com o nome de cada uma. */
export function narrationLangs(): Array<{ code: string; label: string }> {
  return Object.keys(table).map((code) => ({ code, label: table[code]?.label ?? code }));
}
/** Língua atual: a escolhida com setNarrationLang, senão a do aparelho (pt → pt-BR), senão a primeira. */
export function narrationLang(): string {
  const codes = Object.keys(table);
  if (lang && codes.includes(lang)) return lang;
  const nav = (typeof navigator !== "undefined" ? navigator.language : "en").toLowerCase();
  return codes.find((c) => c.toLowerCase() === nav) ?? codes.find((c) => c.toLowerCase().slice(0, 2) === nav.slice(0, 2)) ?? codes[0] ?? "en";
}
export function setNarrationLang(code: string) { lang = code; }
export function onNarration(fn: (playing: boolean) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }

export function stopNarration() {
  if (current) { current.pause(); current = null; }
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  emit(false);
}

/** Lê um texto com a voz do aparelho (sem custo). */
export function readAloud(text: string, code: string = narrationLang()): Promise<void> {
  stopNarration();
  return new Promise((resolve) => {
    if (typeof speechSynthesis === "undefined" || !text) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = code; u.rate = 1;
    u.onend = () => { emit(false); resolve(); }; u.onerror = () => { emit(false); resolve(); };
    emit(true); speechSynthesis.speak(u);
  });
}

/** Toca a fala "id" (gravação do Vertal; reserva: voz do aparelho). Chame depois de um toque/clique do usuário. */
export function narrate(id: string, code: string = narrationLang()): Promise<void> {
  stopNarration();
  const rec = (narrationAudio as Record<string, Record<string, { url: string }>>)[code]?.[id];
  const text = table[code]?.lines?.[id] ?? (/\\s/.test(id) ? id : ""); // fase 8: recebeu o texto em vez do ID → lê o texto (voz do aparelho), não fica mudo
  if (!rec?.url) return readAloud(text, code);
  return new Promise((resolve) => {
    const a = new Audio(rec.url); current = a;
    const done = () => { if (current === a) current = null; emit(false); resolve(); };
    a.onended = done;
    a.onerror = () => { if (current === a) current = null; void readAloud(text, code).then(resolve); };
    emit(true);
    a.play().catch(() => { if (current === a) current = null; void readAloud(text, code).then(resolve); });
  });
}

/** Toca várias falas em sequência (ex.: o passo a passo do onboarding). */
export async function narrateAll(ids: string[], code: string = narrationLang()) { for (const id of ids) await narrate(id, code); }
`;

/** Pedido que quer narração / leitura em voz alta / áudio multilíngue num app (não jogo). */
const WANTS = /(narra[çc][ãa]o|narrar|narrate|narration|narrator|ler em voz alta|leitura em voz alta|read[- ]aloud|text[- ]to[- ]speech|tts\b|locu[çc][ãa]o|voice[- ]?over|voz (do|no|para o) (app|onboarding|tutorial)|[áa]udio (do|no) (onboarding|tutorial)|acessibilidade (com|por) (voz|[áa]udio)|audio guide|guia (de|em) [áa]udio)/i;
export function wantsNarration(prompt: string, tree: string[] = []): boolean {
  if (tree.some((p) => p.replace(/^\.?\//, "") === NARRATION_PATH)) return true;
  return WANTS.test(String(prompt ?? ""));
}

/** Bloco do prompt do agente do Vibe Code (só quando o pedido quer narração ou o projeto já tem src/narration.ts). */
export function narrationPromptBlock(): string {
  return [
    "",
    "## Narração com as vozes do Vertal (opcional; use quando o pedido pedir narração, leitura em voz alta, áudio do onboarding/tutorial ou acessibilidade por voz)",
    `- Escreva \`${NARRATION_PATH}\` com: \`export const narration = { "pt-BR": { label: "Português (BR)", voice: "female", lines: { welcome: "…", "step-1": "…" } }, "en": { label: "English", voice: "female", lines: { welcome: "…", "step-1": "…" } } };\``,
    "  Mesmos ids em todas as línguas (traduza você mesmo; pt-BR e en por padrão, es se pedirem), frases curtas e naturais (até 400 caracteres), no máximo 40 falas. voice: \"female\" ou \"male\".",
    `- No app: \`import { narrate, narrateAll, stopNarration, readAloud, narrationLangs, setNarrationLang, onNarration } from "./lib/vertalNarration";\` (caminho relativo a partir do arquivo).`,
    "  narrate(id) toca a fala gravada na língua do app (cai na voz do aparelho se ainda não houver gravação); readAloud(texto) lê qualquer texto da tela (acessibilidade).",
    "- Botão visível de ouvir/pausar com aria-label, seletor de língua quando houver mais de uma; nunca toque áudio sozinho antes de um toque/clique do usuário.",
    `- NUNCA escreva \`${NARRATION_AUDIO_PATH}\` nem \`${NARRATION_RUNTIME_PATH}\`: o Vertal grava as falas e escreve esses dois arquivos depois de você (créditos de voz de sempre).`,
  ].join("\n");
}

// ---------- flag ----------
type Env = Record<string, string | undefined>;
const OFF = /^(0|false|no|off|nao|não|desligado)$/i;
function gpuKey(env: Env, key: string): string {
  const own = String(env[key] ?? "").trim(); if (own) return own;
  try { const v = (JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>)?.[key]; return v === undefined || v === null ? "" : String(v); } catch { return ""; }
}
/** VERTAL_VIBE_APP_NARRATION_ENABLED: vazio/all = todos; "false" = ninguém (o app usa só a voz do aparelho). */
export function narrationEnabled(env: Env): boolean { return !OFF.test(gpuKey(env, "VERTAL_VIBE_APP_NARRATION_ENABLED")); }
