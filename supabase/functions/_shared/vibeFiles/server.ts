// Vibe Code · Arquivos — ligação com o vibe-code-agent (banco e storage injetados → testável no Vitest).
//
// Pontos no motor (só linhas novas, todas marcadas VIBE_FILES; lista fechada no engine-guard.mjs):
//   vibeFilesForRequest  → carrega os anexos do pedido (só do próprio usuário) e decide importação/URLs
//   vibeFilesPatchStore  → read_file de "@anexos/…" devolve o texto do anexo (só leitura)
//   vibeFilesMessages    → mensagem de DADOS separada (nunca no prompt de sistema)
//   vibeFilesSeedImport  → arquivos do ZIP entram como propostas (mesmo fluxo de prévia/aplicar)
//   vibeFilesDropVirtual → nenhum "@anexos/…" chega a ser gravado no projeto
// Flag desligada / conta fora da lista / pedido sem anexos → VIBE_FILES_OFF e nada muda no agente.
import { loadVibeFilesConfig, vibeFilesAllowed } from "./config.ts";
import {
  anexoPath, anexoSegment, isAnexoPath, joinChunks, parseVibeFilesRequest, planImport, VIBE_ANEXO_PREFIX, VIBE_FILES_LIMITS,
  vibeFilesPromptBlock, vibeFilesStepDetail, wantsAssets, wantsImport, type VibeArchiveFile, type VibeAttachment,
} from "./core.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Env = Record<string, string | undefined>;
type Send = (e: Loose) => void;

export interface VibeFilesState {
  enabled: boolean;
  items: VibeAttachment[];
  /** "@anexos/…" → texto (só leitura). */
  virtual: Map<string, string>;
  /** Arquivos que entram no projeto como propostas. */
  imports: VibeArchiveFile[];
  block: string;
}

export const VIBE_FILES_OFF: VibeFilesState = { enabled: false, items: [], virtual: new Map(), imports: [], block: "" };

const FILES = "vertal_chat_files";
const CHUNKS = "vertal_chat_file_chunks";
const CHAT_BUCKET = "chat-files";
const PUBLIC_BUCKET = "public-assets";
/** Tipos aceitos pelo bucket público (ver migration 20261201050000). Outros recebem link assinado de 1 ano. */
const PUBLIC_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm"]);
const ASSET_CATS = new Set(["image", "audio", "video", "font", "pdf"]);
const SIGNED_SECONDS = 365 * 24 * 3600;
const COLS = "id,parent_id,name,ext,mime,category,size_bytes,storage_path,status,meta,text_chars,chunk_count,excerpt";

interface Row {
  id: string;
  parent_id: string | null;
  name: string;
  ext: string;
  mime: string;
  category: string;
  size_bytes: number;
  storage_path: string | null;
  status: string;
  meta: Record<string, unknown> | null;
  text_chars: number;
  chunk_count: number;
  excerpt: string | null;
}

async function readAllText(admin: Loose, userId: string, fileId: string, maxChars: number): Promise<string> {
  const { data, error } = await admin.from(CHUNKS).select("idx,content").eq("file_id", fileId).eq("user_id", userId).order("idx").limit(Math.ceil(maxChars / 1_000) + 4);
  if (error || !Array.isArray(data)) return "";
  return joinChunks(data.map((c: { content: string }) => c.content)).slice(0, maxChars);
}

/** Publica uma cópia do anexo para o app usar (bucket público quando o tipo cabe; senão link assinado). */
async function publishAsset(admin: Loose, userId: string, row: Row): Promise<{ url: string; signed: boolean } | null> {
  if (!row.storage_path || !row.storage_path.startsWith(`${userId}/`)) return null;
  if (PUBLIC_MIMES.has(row.mime) && row.size_bytes <= 50 * 1024 * 1024) {
    const { data: blob, error } = await admin.storage.from(CHAT_BUCKET).download(row.storage_path);
    if (!error && blob) {
      const path = `${userId}/vibe-files/${row.id}/${anexoSegment(row.name)}`;
      const up = await admin.storage.from(PUBLIC_BUCKET).upload(path, blob, { contentType: row.mime, upsert: true });
      if (!up.error) {
        const { data } = admin.storage.from(PUBLIC_BUCKET).getPublicUrl(path);
        if (data?.publicUrl) return { url: data.publicUrl, signed: false };
      }
    }
  }
  const { data } = await admin.storage.from(CHAT_BUCKET).createSignedUrl(row.storage_path, SIGNED_SECONDS);
  return data?.signedUrl ? { url: data.signedUrl, signed: true } : null;
}

const mediaInfo = (meta: Record<string, unknown> | null): string | undefined => {
  const m = meta ?? {};
  const out: string[] = [];
  if (typeof m.info === "string") out.push(m.info);
  else {
    if (typeof m.seconds === "number") out.push(`${Math.floor(m.seconds / 60)}:${String(Math.round(m.seconds % 60)).padStart(2, "0")}`);
    if (typeof m.width === "number" && typeof m.height === "number") out.push(`${m.width}×${m.height}`);
    if (typeof m.pages === "number") out.push(`${m.pages} página(s)`);
  }
  return out.join(", ") || undefined;
};

/** Espera padrão por uma descrição de imagem em andamento (no teste ao vivo a Vertal Visão levou ~47 s). */
export const VISION_WAIT_MS = 75_000;
const VISION_POLL_MS = 1_500;

/**
 * Relê as imagens "pending" até a Vertal Visão terminar (status sai de pending) ou o tempo acabar.
 * Devolve as linhas atualizadas (só as que mudaram ou a última leitura).
 */
export async function waitForVision(
  admin: Loose,
  userId: string,
  ids: string[],
  o: { maxMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<Map<string, Row>> {
  const maxMs = o.maxMs ?? VISION_WAIT_MS;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const out = new Map<string, Row>();
  let left = [...ids];
  let waited = 0;
  while (left.length && waited < maxMs) {
    await sleep(VISION_POLL_MS);
    waited += VISION_POLL_MS;
    const { data, error } = await admin.from(FILES).select(COLS).eq("user_id", userId).in("id", left);
    if (error || !Array.isArray(data)) continue;
    for (const r of data as Row[]) {
      out.set(r.id, r);
      if (r.status !== "pending") left = left.filter((id) => id !== r.id);
    }
  }
  return out;
}

/** Carrega os anexos do pedido. Fora da lista ou sem anexos → VIBE_FILES_OFF. */
export async function vibeFilesForRequest(
  admin: Loose,
  env: Env,
  o: {
    userId: string; prompt: string; raw: unknown; treeLength: number; send?: Send; log?: (m: string) => void;
    /** Quanto esperar por descrições de imagem ainda em andamento (padrão VISION_WAIT_MS). */ visionWaitMs?: number;
    /** Para testes. */ sleep?: (ms: number) => Promise<void>;
  },
): Promise<VibeFilesState> {
  const req = parseVibeFilesRequest(o.raw);
  if (!req.ids.length) return VIBE_FILES_OFF;
  const cfg = loadVibeFilesConfig(env);
  if (!vibeFilesAllowed(cfg, o.userId)) return VIBE_FILES_OFF;
  const log = o.log ?? ((m: string) => console.warn(m));

  const { data, error } = await admin.from(FILES).select(COLS).eq("user_id", o.userId).in("id", req.ids);
  if (error) throw new Error(error.message);
  const byId = new Map<string, Row>((data ?? []).map((r: Row) => [r.id, r]));
  let rows = req.ids.map((id) => byId.get(id)).filter((r): r is Row => !!r);
  if (!rows.length) return VIBE_FILES_OFF;

  // Imagem enviada antes de a Vertal Visão terminar (o chip fica "Pronto" assim que o arquivo está guardado):
  // espera a descrição aqui, com limite, antes de montar os dados do agente.
  const pendingImages = rows.filter((r) => r.category === "image" && r.status === "pending").map((r) => r.id);
  if (pendingImages.length) {
    const fresh = await waitForVision(admin, o.userId, pendingImages, { maxMs: o.visionWaitMs, sleep: o.sleep });
    rows = rows.map((r) => fresh.get(r.id) ?? r);
    const still = rows.filter((r) => r.category === "image" && r.status === "pending").length;
    o.send?.({ kind: "memory", status: "success", title: still ? "Imagem sem descrição a tempo (Vertal Visão): sigo com o nome e a URL" : "Imagem descrita pela Vertal Visão" });
  }

  const assets = cfg.assets && wantsAssets(o.prompt);
  const importAsked = wantsImport(o.prompt);
  const taken = new Set<string>();
  const virtual = new Map<string, string>();
  const imports: VibeArchiveFile[] = [];
  const importedPaths = new Set<string>();
  const items: VibeAttachment[] = [];

  for (const r of rows) {
    const vpath = anexoPath(r.name, taken);
    const item: VibeAttachment = { id: r.id, name: r.name, cat: r.category, size: Number(r.size_bytes) || 0, status: r.status, info: mediaInfo(r.meta) };
    if (r.status === "blocked") {
      items.push({ ...item, note: "bloqueado por segurança: não use este arquivo" });
      continue;
    }

    if (r.category === "archive") {
      // Compactado: árvore + arquivos de texto (do navegador, exatos; senão os filhos indexados).
      const tree = Array.isArray(r.meta?.tree) ? (r.meta!.tree as Array<{ path?: string; read?: boolean; reason?: string }>).map((e) => `${e.path ?? ""}${e.read === false ? ` [não lido${e.reason ? `: ${e.reason}` : ""}]` : ""}`).filter(Boolean) : [];
      let files = req.archives.get(r.id) ?? [];
      if (!files.length) {
        const { data: kids } = await admin.from(FILES).select(COLS).eq("user_id", o.userId).eq("parent_id", r.id).limit(VIBE_FILES_LIMITS.maxArchiveFiles);
        for (const k of (kids ?? []) as Row[]) {
          if (k.status !== "ready" || k.category === "image") continue;
          const text = await readAllText(admin, o.userId, k.id, VIBE_FILES_LIMITS.maxFileChars);
          const zp = typeof k.meta?.zip_path === "string" ? (k.meta!.zip_path as string) : k.name;
          if (text) files.push({ path: zp, content: text });
        }
        if (files.length) item.note = "texto reconstruído do índice (pode diferir em espaços em branco)";
      }
      for (const f of files) virtual.set(`${vpath}/${f.path.replace(/^\/+/, "")}`, f.content.slice(0, VIBE_FILES_LIMITS.virtualChars));
      const plan = planImport(files);
      const doImport = files.length > 0 && (importAsked || (o.treeLength === 0 && plan.looksLikeProject));
      if (doImport) {
        const fresh = plan.files.filter((f) => !importedPaths.has(f.path));
        for (const f of fresh) {
          importedPaths.add(f.path);
          imports.push(f);
        }
        item.imported = fresh.map((f) => f.path);
        item.importSkipped = plan.skipped.length + (plan.files.length - fresh.length);
      }
      items.push({ ...item, virtualPath: vpath, tree: tree.length ? tree : files.map((f) => f.path), archiveTextFiles: files.length });
      continue;
    }

    if (r.category === "image") {
      const desc = r.status === "ready" ? await readAllText(admin, o.userId, r.id, 3_000) : "";
      item.excerpt = desc.replace(/^\[Descrição da imagem pela Vertal Visão\]\s*/, "") || undefined;
      if (!item.excerpt) item.note = "sem descrição da Vertal Visão";
    } else if (r.status === "ready" && Number(r.chunk_count) > 0) {
      const text = await readAllText(admin, o.userId, r.id, VIBE_FILES_LIMITS.virtualChars);
      if (text) {
        virtual.set(vpath, text);
        item.virtualPath = vpath;
        item.excerpt = text.slice(0, VIBE_FILES_LIMITS.excerptChars);
      }
    } else if (r.category === "audio" || r.category === "video") {
      item.note = "sem transcrição (só metadados)";
    }

    if (assets && ASSET_CATS.has(r.category)) {
      try {
        const pub = await publishAsset(admin, o.userId, r);
        if (pub) {
          item.assetUrl = pub.url;
          if (pub.signed) item.note = [item.note, "link assinado válido por 1 ano (tipo não aceito no bucket público)"].filter(Boolean).join("; ");
        }
      } catch (e) {
        log(`[vibe-files] asset ${r.category} falhou: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200));
      }
    }
    items.push(item);
  }

  const state: VibeFilesState = { enabled: true, items, virtual, imports, block: vibeFilesPromptBlock(items) };
  o.send?.({ kind: "memory", status: "success", title: `Usando ${items.length} anexo(s)`, detail: vibeFilesStepDetail(items) });
  return state;
}

interface ReadableStore {
  read: (path: string) => Promise<{ content: string; sha?: string }>;
}

/** read_file de "@anexos/…" devolve o anexo; importados devolvem a versão do usuário; o resto segue para o cofre/GitHub. */
export function vibeFilesPatchStore(store: ReadableStore, state: VibeFilesState, tree?: string[]): void {
  if (!state.enabled || (!state.virtual.size && !state.imports.length)) return;
  // Importados aparecem na árvore do projeto (o agente vê e lê; projeto deixa de contar como "vazio").
  if (tree) for (const f of state.imports) if (!tree.includes(f.path)) tree.push(f.path);
  const original = store.read.bind(store);
  const imported = new Map(state.imports.map((f) => [f.path, f.content]));
  store.read = async (path: string) => {
    if (isAnexoPath(path)) {
      const content = state.virtual.get(path);
      return content !== undefined ? { content, sha: "anexo" } : { content: "", sha: undefined };
    }
    // Arquivo importado do ZIP: o agente lê a versão do usuário (ela entra no projeto no fim do pedido).
    const mine = imported.get(path);
    if (mine !== undefined) return { content: mine, sha: undefined };
    return original(path);
  };
}

/** Mensagem de DADOS (separada do pedido). Sem anexos → nada. */
export function vibeFilesMessages(state: VibeFilesState): Array<{ role: "user"; content: string }> {
  return state.enabled && state.block ? [{ role: "user", content: state.block }] : [];
}

/**
 * Arquivos do ZIP entram como propostas no projeto, DEPOIS do loop do agente: são código do próprio usuário, então
 * não passam pela auto-revisão de código gerado (um "TODO" dele não pode virar rodada de reparo nem ser recusado).
 * O que o agente já reescreveu (proposto) vence.
 */
export function vibeFilesSeedImport(state: VibeFilesState, proposed: Map<string, { content: string; reason?: string }>, send?: Send): number {
  if (!state.enabled || !state.imports.length) return 0;
  for (const f of state.imports) if (!proposed.has(f.path)) proposed.set(f.path, { content: f.content, reason: "importado do anexo" });
  send?.({ kind: "memory", status: "success", title: `Importando ${state.imports.length} arquivo(s) do anexo para o projeto` });
  return state.imports.length;
}

/** Nenhum caminho "@anexos/…" é gravado no projeto. */
export function vibeFilesDropVirtual(proposed: Map<string, unknown>): void {
  for (const p of [...proposed.keys()]) if (p.startsWith(VIBE_ANEXO_PREFIX)) proposed.delete(p);
}
