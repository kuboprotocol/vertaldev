// Vertal Chat · Arquivos — operações do servidor (lógica pura; banco, storage e visão injetados → testável no Vitest).
//
// Rota: creative-router, body { tool: "chat_files", files: { op, … } }. Grátis (nenhum crédito), com limite por usuário.
// Ops: config | register | describe_image | transcribe | attach | list | search | read | get | delete
// transcribe (2026-12-09): áudio/vídeo guardado → Whisper (Groq) → texto pesquisável. Grátis para o usuário.
//
// Divisão do trabalho (ver docs/VERTAL-CHAT-ARQUIVOS.md):
//   • O navegador lê o texto de PDF/Office/ZIP/EPUB com as bibliotecas que o app já usa (pdfjs, xlsx, jszip,
//     importadores do Vertal Office). Edge functions têm teto de CPU/memória por pedido; um PDF grande ou um ZIP
//     estouraria esse teto, e o navegador faz isso de graça.
//   • O servidor NÃO confia no navegador para segurança: confere dono do caminho, tamanho real no storage,
//     primeiros bytes (programa disfarçado → apaga), cota por conta, limites de texto e de arquivos dentro do ZIP.
//     Formatos de texto (txt/código/html/eml/rtf) ele mesmo lê quando o navegador não mandou texto.
//   • Imagens: o navegador reduz para JPEG e o servidor manda à Vertal Visão (descrição + texto da imagem/OCR).
import { chatFilesAllowed, publicChatFilesConfig, type ChatFilesConfig } from "./config.ts";
import { describeChatFile, isTranscribable } from "./catalog.ts";
import { verdictFor } from "./sniff.ts";
import { chunkText, cleanText, queryTerms, rankChunks, READ, readParts, snippetAround, tsQueryFor, type ChunkCandidate } from "./text.ts";
import { emailToText, htmlToText, parseEml, rtfToText } from "./archive.ts";
import { formatFileList, formatRead, formatSearchHits, isChatFileId, type ChatFileListItem } from "./prompt.ts";

export type ChatFileSource = "upload" | "chat_generated";
export type ChatFileStatus = "pending" | "ready" | "stored_only" | "failed" | "blocked";

export interface ChatFileRow {
  id: string;
  user_id: string;
  conversation_id: string | null;
  parent_id: string | null;
  source: ChatFileSource;
  artifact_id: string | null;
  name: string;
  ext: string;
  mime: string;
  category: string;
  size_bytes: number;
  storage_path: string | null;
  status: ChatFileStatus;
  status_detail: string | null;
  meta: Record<string, unknown>;
  text_chars: number;
  chunk_count: number;
  excerpt: string | null;
  created_at: string;
}

export interface ChatFilesStore {
  /** Tamanho real e primeiros bytes do objeto no bucket (null = não existe). */
  head(path: string): Promise<{ size: number; head: Uint8Array } | null>;
  download(path: string, maxBytes: number): Promise<Uint8Array | null>;
  remove(paths: string[]): Promise<void>;
  signedUrl(path: string, seconds: number, downloadName?: string): Promise<string | null>;
  usedBytes(userId: string): Promise<number>;
  insertFile(row: Omit<ChatFileRow, "id" | "created_at">): Promise<ChatFileRow>;
  updateFile(id: string, userId: string, patch: Partial<ChatFileRow>): Promise<void>;
  getFile(id: string, userId: string): Promise<ChatFileRow | null>;
  findGenerated(userId: string, conversationId: string | null, artifactId: string): Promise<ChatFileRow | null>;
  countChildren(parentId: string, userId: string): Promise<number>;
  replaceChunks(fileId: string, userId: string, chunks: string[]): Promise<void>;
  listFiles(userId: string, o: { conversationId?: string; nameLike?: string; parentId?: string | null; limit: number; offset: number }): Promise<ChatFileRow[]>;
  searchChunks(userId: string, o: { tsquery: string; terms: string[]; fileId?: string; limit: number }): Promise<ChunkCandidate[]>;
  readChunks(fileId: string, userId: string, from: number, count: number): Promise<Array<{ idx: number; content: string }>>;
  deleteFile(id: string, userId: string): Promise<ChatFileRow | null>;
}

export interface ChatFilesDeps {
  store: ChatFilesStore;
  cfg: ChatFilesConfig;
  /** Vertal Visão: imagem (data URL) → texto. null = indisponível. */
  vision?: (imageDataUrl: string, prompt: string) => Promise<{ text: string; costUsd: number; source: string; ms?: number } | null>;
  /** Transcrição de áudio/vídeo (bytes do arquivo → texto). null = indisponível. */
  transcribe?: (bytes: Uint8Array, name: string, mime: string) => Promise<{ text: string; costUsd: number; source: string; lang?: string; seconds?: number } | null>;
  rateLimit?: (bucket: string, max: number, windowSeconds: number) => Promise<boolean>;
  log?: (m: string) => void;
  /** Vibe Code · Arquivos: a conta também pode usar o "+" do Vibe Code? (só entra no op "config"). */
  vibeAllowed?: (userId: string) => boolean;
}

export type ChatFilesReply = [number, Record<string, unknown>];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ARTIFACT = /^a\d{1,6}$/;
const DATA_IMAGE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_DATA_URL = 4_000_000;
/** Até quanto o servidor lê sozinho um arquivo de texto (o resto vem do navegador). */
export const SERVER_TEXT_MAX = 2 * 1024 * 1024;

/** Nome aceito pela API (ela decide o formato pela extensão). */
export function transcribeUploadName(name: string): string {
  const base = (name.split(/[\\/]/).pop() ?? "audio").replace(/[^\w.-]+/g, "_").slice(0, 80) || "audio";
  const m = /\.([a-z0-9]+)$/i.exec(base);
  const ext = (m?.[1] ?? "").toLowerCase();
  const map: Record<string, string> = { opus: "ogg", oga: "ogg", weba: "webm", wave: "wav", m4v: "mp4", mpg: "mpeg" };
  const out = map[ext] ?? ext;
  return m ? `${base.slice(0, -ext.length)}${out}` : `${base}.mp3`;
}

export const TRANSCRIBE_PROMPT =
  "Transcreva fielmente TODA a fala deste arquivo, no idioma original, em texto simples, sem comentários, sem resumo e sem marcação. Se não houver fala, responda exatamente: [sem fala]";

/** Parte da mensagem multimodal para transcrever: áudio como input_audio; vídeo (e webm) como video_url. */
export function transcribeMediaPart(name: string, mime: string, base64: string): Record<string, unknown> | null {
  const t = describeChatFile(name, mime);
  const audioFmt: Record<string, string> = { mp3: "mp3", mpga: "mp3", wav: "wav", wave: "wav", flac: "flac", ogg: "ogg", oga: "ogg", opus: "ogg", m4a: "m4a" };
  if (audioFmt[t.ext]) return { type: "input_audio", input_audio: { data: base64, format: audioFmt[t.ext] } };
  const videoMime: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mpeg: "video/mpeg", mpg: "video/mpeg", webm: "video/webm", weba: "video/webm" };
  if (videoMime[t.ext]) return { type: "video_url", video_url: { url: `data:${videoMime[t.ext]};base64,${base64}` } };
  return null;
}

export const VISION_PROMPT =
  "Descreva esta imagem para que outra IA possa responder perguntas sobre ela sem vê-la. Responda em português, em texto simples, com: 1) uma descrição objetiva (o que aparece, pessoas/objetos, cores, layout); 2) TODO o texto visível na imagem, transcrito fielmente (OCR), incluindo números, tabelas e legendas; 3) se for documento, nota fiscal, print de tela, gráfico ou tabela, os dados principais. Não invente o que não dá para ver.";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const uuidOrNull = (v: unknown) => (UUID.test(str(v, 40)) ? str(v, 40).toLowerCase() : null);

/** Nome seguro para mostrar/guardar (sem caminho, sem controle). */
export function safeDisplayName(name: string): string {
  const base = String(name ?? "").split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const s = base.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
  return s || "arquivo";
}

/** O caminho no bucket pertence a este usuário? (<user_id>/…, sem "..") */
export function ownsPath(userId: string, path: string): boolean {
  // eslint-disable-next-line no-control-regex
  return typeof path === "string" && path.length < 600 && path.startsWith(`${userId}/`) && !path.split("/").some((s) => s === ".." || s === "" || s === ".") && !/[\u0000-\u001f\\]/.test(path);
}

function listItem(r: ChatFileRow): ChatFileListItem {
  return { id: r.id, name: r.name, cat: r.category, size: r.size_bytes, source: r.source, status: r.status, created_at: r.created_at, parts: r.chunk_count, info: typeof r.meta?.info === "string" ? r.meta.info : undefined };
}

/** Linha pública para a tela (sem user_id). */
export function publicRow(r: ChatFileRow) {
  const { user_id: _u, ...rest } = r;
  return rest;
}

/** Texto que o próprio servidor sabe ler (formatos de texto), quando o navegador não mandou. */
export function serverTextFor(name: string, bytes: Uint8Array): string {
  const t = describeChatFile(name);
  const raw = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (t.extract === "text") return raw;
  if (t.extract === "html") return htmlToText(raw);
  if (t.extract === "eml") return emailToText(parseEml(raw));
  if (t.extract === "rtf") return rtfToText(raw);
  return "";
}

/** Metadados vindos do navegador: só JSON simples e pequeno. */
function safeMeta(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  try {
    const s = JSON.stringify(v);
    if (s.length > 60_000) {
      const { tree: _t, ...rest } = v as Record<string, unknown>;
      const r = JSON.stringify(rest);
      return r.length > 60_000 ? {} : JSON.parse(r);
    }
    return JSON.parse(s);
  } catch {
    return {};
  }
}

async function indexText(deps: ChatFilesDeps, file: { id: string; user_id: string }, rawText: string) {
  const text = cleanText(rawText).slice(0, deps.cfg.maxTextChars);
  const chunks = chunkText(text);
  await deps.store.replaceChunks(file.id, file.user_id, chunks);
  return { text_chars: text.length, chunk_count: chunks.length, excerpt: text.slice(0, 1_500) || null };
}

export async function handleChatFilesOp(user: { id: string }, raw: unknown, deps: ChatFilesDeps): Promise<ChatFilesReply> {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const op = typeof input.op === "string" ? input.op : "config";
  const allowed = chatFilesAllowed(deps.cfg, user.id);
  if (op === "config") return [200, { ...publicChatFilesConfig(deps.cfg, allowed), ...(allowed && deps.vibeAllowed?.(user.id) ? { vibe: true } : {}) }];
  // Fora da lista: mesma resposta de "desligado" (a tela não mostra nada).
  if (!allowed) return [404, { error: "chat_files_disabled" }];
  const heavy = op === "register" || op === "describe_image" || op === "transcribe" || op === "delete" || op === "attach";
  if (deps.rateLimit && !(await deps.rateLimit(heavy ? "chat_files_write" : "chat_files_read", heavy ? 120 : 240, 60))) {
    return [429, { error: "rate_limit_exceeded:chat_files" }];
  }
  const { store, cfg } = deps;
  const log = deps.log ?? (() => {});

  try {
    if (op === "register") {
      const source: ChatFileSource = input.source === "chat_generated" ? "chat_generated" : "upload";
      const name = safeDisplayName(str(input.name, 300));
      const t = describeChatFile(name, str(input.mime, 120));
      const conversationId = uuidOrNull(input.conversation_id);
      const parentId = uuidOrNull(input.parent_id);
      const artifactId = ARTIFACT.test(str(input.artifact_id, 10)) ? str(input.artifact_id, 10) : null;
      if (source === "chat_generated" && !artifactId) return [400, { error: "invalid_artifact" }];
      const meta = safeMeta(input.meta);
      const info = str(input.info, 160);
      if (info) meta.info = info;
      let size = Math.max(0, Math.floor(Number(input.size) || 0));
      let path: string | null = null;
      let openable = true;
      let note: string | undefined;
      let conv = conversationId;

      if (parentId) {
        // Arquivo de dentro de um compactado: sem objeto próprio (abre a partir do pai).
        const parent = await store.getFile(parentId, user.id);
        if (!parent || parent.parent_id) return [404, { error: "parent_not_found" }];
        if (parent.status === "blocked" || parent.meta?.bomb) return [400, { error: "archive_limit" }];
        if ((await store.countChildren(parentId, user.id)) >= cfg.zip.maxEntries) return [400, { error: "archive_limit" }];
        if (size > cfg.zip.maxTotalBytes) return [413, { error: "too_big" }];
        meta.zip_path = str(input.zip_path, 500) || name;
        conv = parent.conversation_id;
      } else {
        path = str(input.path, 600);
        if (!ownsPath(user.id, path)) return [403, { error: "invalid_path" }];
        const h = await store.head(path);
        if (!h) return [404, { error: "object_not_found" }];
        size = h.size;
        if (size > cfg.maxBytes) {
          await store.remove([path]);
          return [413, { error: "too_big", max_bytes: cfg.maxBytes }];
        }
        const v = verdictFor(name, h.head);
        if (!v.ok) {
          const reason = (v as { reason: string }).reason;
          await store.remove([path]);
          log(`[chat-files] bloqueado ${reason} ext=${t.ext} kind=${v.kind}`);
          return [422, { error: "blocked", reason }];
        }
        const okv = v as { openable: boolean; note?: string };
        openable = okv.openable;
        note = okv.note;
        meta.sniff = v.kind;
        if (source === "upload") {
          const used = await store.usedBytes(user.id);
          if (used + size > cfg.quotaBytes) {
            await store.remove([path]);
            return [413, { error: "quota_exceeded", quota_bytes: cfg.quotaBytes, used_bytes: used }];
          }
        }
      }
      meta.openable = openable;
      if (note) meta.note = note;

      // Texto: do navegador (PDF/Office/ZIP…) ou do próprio servidor (formatos de texto pequenos).
      let text = openable && typeof input.text === "string" ? input.text.slice(0, cfg.maxTextChars * 2) : "";
      if (!text.trim() && openable && path && size <= SERVER_TEXT_MAX && ["text", "html", "eml", "rtf"].includes(t.extract)) {
        const bytes = await store.download(path, SERVER_TEXT_MAX);
        if (bytes) text = serverTextFor(name, bytes);
      }
      const wantsVision = openable && t.extract === "vision" && cfg.vision && !text.trim();
      const status: ChatFileStatus = text.trim() ? "ready" : wantsVision ? "pending" : "stored_only";

      let row: ChatFileRow;
      const existing = source === "chat_generated" && artifactId ? await store.findGenerated(user.id, conversationId, artifactId) : null;
      if (existing) {
        // Edição de um artefato: a mesma linha recebe a versão nova (o objeto antigo sai do bucket).
        if (existing.storage_path && existing.storage_path !== path) await store.remove([existing.storage_path]);
        const p = { name, ext: t.ext, mime: t.mime, category: t.cat, size_bytes: size, storage_path: path, status, status_detail: null, meta };
        await store.updateFile(existing.id, user.id, p);
        row = { ...existing, ...p };
      } else {
        row = await store.insertFile({
          user_id: user.id, conversation_id: conv, parent_id: parentId, source, artifact_id: artifactId,
          name, ext: t.ext, mime: t.mime, category: t.cat, size_bytes: size, storage_path: path, status, status_detail: null,
          meta, text_chars: 0, chunk_count: 0, excerpt: null,
        });
      }
      if (text.trim()) {
        const idx = await indexText(deps, row, text);
        await store.updateFile(row.id, user.id, idx);
        row = { ...row, ...idx };
      } else if (existing) {
        await store.replaceChunks(row.id, user.id, []);
        await store.updateFile(row.id, user.id, { text_chars: 0, chunk_count: 0, excerpt: null });
        row = { ...row, text_chars: 0, chunk_count: 0, excerpt: null };
      }
      return [200, { file: publicRow(row), vision_pending: status === "pending" }];
    }

    if (op === "describe_image") {
      const id = str(input.file_id, 40);
      if (!isChatFileId(id)) return [400, { error: "invalid_file" }];
      const file = await store.getFile(id, user.id);
      if (!file) return [404, { error: "not_found" }];
      if (file.category !== "image") return [400, { error: "not_an_image" }];
      const image = typeof input.image === "string" ? input.image : "";
      if (!DATA_IMAGE.test(image) || image.length > MAX_IMAGE_DATA_URL) return [400, { error: "invalid_image" }];
      if (!cfg.vision || !deps.vision) {
        await store.updateFile(file.id, user.id, { status: "stored_only", status_detail: "vision_off" });
        return [200, { file: publicRow({ ...file, status: "stored_only", status_detail: "vision_off" }) }];
      }
      const r = await deps.vision(image, VISION_PROMPT);
      if (!r?.text?.trim()) {
        await store.updateFile(file.id, user.id, { status: "stored_only", status_detail: "vision_failed" });
        return [200, { file: publicRow({ ...file, status: "stored_only", status_detail: "vision_failed" }) }];
      }
      const text = `[Descrição da imagem pela Vertal Visão]\n${r.text.trim()}`;
      const idx = await indexText(deps, file, text);
      const meta = { ...file.meta, vision: { source: r.source, usd: Math.round(r.costUsd * 1e6) / 1e6, ...(typeof r.ms === "number" ? { ms: Math.round(r.ms) } : {}) } };
      await store.updateFile(file.id, user.id, { ...idx, status: "ready", status_detail: null, meta });
      log(`[chat-files] visão ${r.source} usd=${r.costUsd.toFixed(6)}${typeof r.ms === "number" ? ` ms=${Math.round(r.ms)}` : ""}`);
      return [200, { file: publicRow({ ...file, ...idx, status: "ready", status_detail: null, meta }) }];
    }

    if (op === "transcribe") {
      const id = str(input.file_id, 40);
      if (!isChatFileId(id)) return [400, { error: "invalid_file" }];
      const file = await store.getFile(id.toLowerCase(), user.id);
      if (!file) return [404, { error: "not_found" }];
      if (!isTranscribable(file.name)) return [400, { error: "not_transcribable" }];
      const done = file.meta?.transcribe;
      if (done && typeof done === "object") return [200, { file: publicRow(file) }];
      if (file.status === "blocked") return [400, { error: "not_transcribable" }];
      if (!file.storage_path || file.meta?.openable === false) return [400, { error: "not_transcribable" }];
      if (!cfg.transcribe || !deps.transcribe) return [200, { file: publicRow(file), skipped: "transcribe_off" }];
      if (file.size_bytes > cfg.transcribeMaxBytes) return [200, { file: publicRow(file), skipped: "too_big_for_transcription", max_bytes: cfg.transcribeMaxBytes }];
      const bytes = await store.download(file.storage_path, cfg.transcribeMaxBytes);
      if (!bytes) return [404, { error: "object_not_found" }];
      const r = await deps.transcribe(bytes, file.name, file.mime);
      if (!r?.text?.trim()) {
        const meta = { ...file.meta, transcribe: "failed" };
        await store.updateFile(file.id, user.id, { meta });
        return [200, { file: publicRow({ ...file, meta }), skipped: "transcribe_failed" }];
      }
      const label = file.category === "video" ? "Transcrição do áudio do vídeo" : "Transcrição do áudio";
      // A linha de metadados que o navegador mandou (duração, tamanho) fica no topo, sem o "(Sem transcrição.)".
      const head = typeof file.excerpt === "string" && /^Arquivo de (áudio|vídeo)/.test(file.excerpt) ? `${file.excerpt.split("\n")[0].replace(/\s*\(Sem transcrição\.\)\s*$/, "")}\n\n` : "";
      const idx = await indexText(deps, file, `${head}[${label}${r.lang ? ` · idioma ${r.lang}` : ""}]\n${r.text.trim()}`);
      const info = typeof file.meta?.info === "string" && file.meta.info ? file.meta.info : r.seconds ? `${Math.round(r.seconds)} s` : undefined;
      const meta = { ...file.meta, ...(info ? { info } : {}), transcribe: { source: r.source, usd: Math.round(r.costUsd * 1e6) / 1e6, ...(r.lang ? { lang: r.lang } : {}) } };
      await store.updateFile(file.id, user.id, { ...idx, status: "ready", status_detail: null, meta });
      log(`[chat-files] transcrição ${r.source} usd=${r.costUsd.toFixed(6)}`);
      return [200, { file: publicRow({ ...file, ...idx, status: "ready", status_detail: null, meta }) }];
    }

    if (op === "attach") {
      // Arquivos enviados antes de a conversa existir: ganham a conversa no primeiro envio.
      const conversationId = uuidOrNull(input.conversation_id);
      if (!conversationId) return [400, { error: "invalid_conversation" }];
      const ids = (Array.isArray(input.file_ids) ? input.file_ids : []).filter(isChatFileId).slice(0, 50) as string[];
      for (const id of ids) {
        const f = await store.getFile(id.toLowerCase(), user.id);
        if (f && !f.conversation_id) await store.updateFile(f.id, user.id, { conversation_id: conversationId });
      }
      return [200, { ok: true }];
    }

    if (op === "list") {
      const conversationId = uuidOrNull(input.conversation_id) ?? undefined;
      const parentId = uuidOrNull(input.parent_id);
      const limit = Math.min(100, Math.max(1, Math.floor(Number(input.limit) || 30)));
      const offset = Math.max(0, Math.floor(Number(input.offset) || 0));
      const nameLike = str(input.query, 120) || undefined;
      const rows = await store.listFiles(user.id, { conversationId, nameLike, parentId, limit, offset });
      return [200, { ok: true, files: rows.map(publicRow), summary: formatFileList(rows.map(listItem)) }];
    }

    if (op === "search") {
      const query = str(input.query, 300);
      const terms = queryTerms(query);
      if (terms.length === 0) return [200, { ok: false, hits: [], summary: "Busca vazia: diga palavras do que procurar." }];
      const fileId = isChatFileId(input.file_id) ? (input.file_id as string).toLowerCase() : undefined;
      const cands = await store.searchChunks(user.id, { tsquery: tsQueryFor(query), terms, fileId, limit: 200 });
      const ranked = rankChunks(query, cands, READ.maxHits);
      const hits = ranked.map((h) => ({ file_id: h.file_id, idx: h.idx, name: h.name, snippet: snippetAround(h.content, query) }));
      return [200, { ok: true, hits, summary: formatSearchHits(query, hits) }];
    }

    if (op === "read") {
      const id = str(input.file_id, 40);
      if (!isChatFileId(id)) return [400, { error: "invalid_file" }];
      const file = await store.getFile(id.toLowerCase(), user.id);
      if (!file) return [404, { ok: false, summary: "Arquivo não encontrado (ou de outra conta)." }];
      const part = Math.max(0, Math.floor(Number(input.part) || 0));
      const chunks = file.status === "ready" ? await store.readChunks(file.id, user.id, part, 8) : [];
      const r = readParts(chunks, part);
      return [200, { ok: file.status === "ready" && !!r.text, summary: formatRead({ id: file.id, name: file.name, status: file.status, parts: file.chunk_count }, r), next: r.next, text: r.text }];
    }

    if (op === "get") {
      const id = str(input.file_id, 40);
      if (!isChatFileId(id)) return [400, { error: "invalid_file" }];
      const file = await store.getFile(id.toLowerCase(), user.id);
      if (!file) return [404, { error: "not_found" }];
      const parent = file.parent_id ? await store.getFile(file.parent_id, user.id) : null;
      const objectPath = file.storage_path ?? parent?.storage_path ?? null;
      const url = objectPath ? await store.signedUrl(objectPath, 3600) : null;
      const download = file.storage_path ? await store.signedUrl(file.storage_path, 3600, file.name) : null;
      return [200, { file: publicRow(file), url, download_url: download, parent: parent ? publicRow(parent) : null }];
    }

    if (op === "delete") {
      const id = str(input.file_id, 40);
      if (!isChatFileId(id)) return [400, { error: "invalid_file" }];
      const row = await store.deleteFile(id.toLowerCase(), user.id);
      if (!row) return [404, { error: "not_found" }];
      if (row.storage_path) await store.remove([row.storage_path]);
      return [200, { ok: true }];
    }

    return [400, { error: "unknown_op" }];
  } catch (e) {
    log(`[chat-files] ${op} falhou: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
    return [500, { error: "chat_files_failed" }];
  }
}
