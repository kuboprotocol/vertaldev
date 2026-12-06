// Vertal Dev · Importar memória — servidor (edge functions). Sem Deno.* aqui: env, banco, storage, fetch e
// limite de requisições chegam por parâmetro, então tudo é testado no Vitest (src/test/memory-import-server.test.ts).
//
// Onde fica a memória importada: um JSON por usuário no bucket PRIVADO que já existe "chat-files", na pasta do
// próprio usuário: chat-files/<user_id>/_vertal/memory-import.json. Nenhuma tabela nova, nenhuma migration.
// (O "Meus arquivos" do chat lista a tabela vertal_chat_files, não o bucket, então este arquivo não aparece lá.)
// O usuário poderia sobrescrever o arquivo pela própria pasta; por isso a leitura passa pela mesma limpeza.
//
// Quem chama:
//   creative-router  tool "memory_import" (tela Configurações → Memória) + mensagem de DADOS no Vertal Chat
//   vibe-code-agent  mensagem de DADOS no Vibe Code
//   vertal-code-ai   1º turno de DADOS no histórico do VERTAL Code AI
// Fora da allowlist (VERTAL_MEMORY_IMPORT_*): a tela recebe 404 e os motores não leem nada (nem o storage).

import {
  MEMORY_IMPORT_LIMITS,
  buildMemory,
  chatMemoryCopiesOf,
  countItems,
  exportMemoryText,
  importPromptText,
  libraryBatch,
  librarySyncOn,
  loadMemoryImportConfig,
  memoryDataMessage,
  memoryImportAllowed,
  memoryLang,
  memorySubjectHash,
  parseStoredMemory,
  sanitizeImportText,
  sanitizeSections,
  withMemoryHistory,
  type ImportedMemory,
  type MemoryImportConfig,
} from "./core.ts";

type Env = Record<string, string | undefined>;

export const MEMORY_IMPORT_BUCKET = "chat-files";
export const memoryImportPath = (userId: string) => `${userId}/_vertal/memory-import.json`;

/** O pedaço do cliente Supabase (service role) que usamos. */
// deno-lint-ignore no-explicit-any
export type MemoryAdmin = any;

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
// Arquivo
// ---------------------------------------------------------------------------

export async function readImportedMemory(admin: MemoryAdmin, userId: string): Promise<ImportedMemory | null> {
  if (!UUID_RE.test(userId)) return null;
  const { data, error } = await admin.storage.from(MEMORY_IMPORT_BUCKET).download(memoryImportPath(userId));
  if (error || !data) return null;
  const text = typeof data === "string" ? data : typeof data.text === "function" ? await data.text() : await new Response(data).text();
  if (text.length > 64_000) return null;
  return parseStoredMemory(text);
}

async function writeImportedMemory(admin: MemoryAdmin, userId: string, mem: ImportedMemory): Promise<boolean> {
  const body = JSON.stringify(mem);
  const { error } = await admin.storage.from(MEMORY_IMPORT_BUCKET).upload(memoryImportPath(userId), body, {
    upsert: true,
    contentType: "application/json",
    cacheControl: "no-store",
  });
  return !error;
}

async function removeImportedMemory(admin: MemoryAdmin, userId: string): Promise<boolean> {
  const { error } = await admin.storage.from(MEMORY_IMPORT_BUCKET).remove([memoryImportPath(userId)]);
  return !error;
}

// ---------------------------------------------------------------------------
// Data Library (livro vertal-dev)
// ---------------------------------------------------------------------------

export type LibraryStatus = "ok" | "off" | "failed";

/**
 * Deixa o livro igual à memória atual: apaga os registros da memória do titular (namespace próprio) e, se ainda
 * existe memória, manda os itens de novo. Nunca lança; timeout curto; nada do conteúdo vai para os logs.
 */
export async function syncLibrary(cfg: MemoryImportConfig, userId: string, mem: ImportedMemory | null, fetchImpl: FetchLike, warn?: (m: string) => void): Promise<LibraryStatus> {
  if (!librarySyncOn(cfg) || !cfg.library) return "off";
  const lib = cfg.library;
  const headers = { "Content-Type": "application/json", "X-Vertal-Ingest-Key": lib.key };
  const signal = () => (typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(lib.timeoutMs) : undefined);
  try {
    const subject = await memorySubjectHash(userId);
    const erase = await fetchImpl(`${lib.endpoint}/api/collect/vertal-dev/erase`, { method: "POST", headers, body: JSON.stringify({ subject_hash: subject }), signal: signal() });
    await erase.body?.cancel().catch(() => {});
    if (!erase.ok && erase.status !== 404) {
      warn?.(`[memory-import] data-library: apagar falhou (${erase.status})`);
      return "failed";
    }
    if (!mem || countItems(mem.sections) === 0) return "ok";
    const batch = await libraryBatch(userId, mem, lib.policy);
    const r = await fetchImpl(`${lib.endpoint}/api/collect/vertal-dev/events`, { method: "POST", headers, body: JSON.stringify(batch), signal: signal() });
    await r.body?.cancel().catch(() => {});
    if (!r.ok) {
      warn?.(`[memory-import] data-library: envio falhou (${r.status})`);
      return "failed";
    }
    return "ok";
  } catch {
    warn?.("[memory-import] data-library: sem resposta");
    return "failed";
  }
}

// ---------------------------------------------------------------------------
// Motores: mensagem de DADOS (nunca prompt de sistema). Nunca lançam.
// ---------------------------------------------------------------------------

/** Memória do usuário, só se a flag cobre a conta. Fora dela: null sem tocar no storage. */
export async function loadImportedMemoryFor(admin: MemoryAdmin, env: Env, userId: string | null | undefined): Promise<{ mem: ImportedMemory; cfg: MemoryImportConfig } | null> {
  try {
    const cfg = loadMemoryImportConfig(env);
    if (!userId || !memoryImportAllowed(cfg, userId)) return null;
    const mem = await readImportedMemory(admin, userId);
    return mem ? { mem, cfg } : null;
  } catch {
    return null;
  }
}

/** Vertal Chat (creative-router): uma mensagem user de DADOS, ou null. */
export async function memoryImportChatMessage(admin: MemoryAdmin, env: Env, userId: string | null | undefined): Promise<{ role: "user"; content: string } | null> {
  const got = await loadImportedMemoryFor(admin, env, userId);
  return got ? memoryDataMessage(got.mem, got.cfg.injectChars, "chat") : null;
}

/** Vibe Code (vibe-code-agent): lista com a mensagem de DADOS, ou vazia. */
export async function memoryImportVibeMessages(admin: MemoryAdmin, env: Env, userId: string | null | undefined): Promise<Array<{ role: "user"; content: string }>> {
  const got = await loadImportedMemoryFor(admin, env, userId);
  const msg = got ? memoryDataMessage(got.mem, got.cfg.injectChars, "vibe") : null;
  return msg ? [msg] : [];
}

/** VERTAL Code AI: histórico com a memória como 1º turno (cabe nos 8 turnos do motor). Sem memória = o mesmo array. */
export async function memoryImportVcaHistory<T extends { role: string; content: string }>(admin: MemoryAdmin, env: Env, userId: string | null | undefined, history: T[]): Promise<Array<T | { role: "user"; content: string }>> {
  const got = await loadImportedMemoryFor(admin, env, userId);
  return got ? withMemoryHistory(history, got.mem, got.cfg.injectChars) : history;
}

// ---------------------------------------------------------------------------
// Tela Configurações → Memória (creative-router, tool "memory_import"). Grátis: não cobra créditos.
// ---------------------------------------------------------------------------

export interface MemoryImportEdgeDeps {
  env: Env;
  admin: MemoryAdmin;
  rateLimit: (userId: string, bucket: string, o: { max: number; windowSeconds: number; userEmail?: string | null }) => Promise<{ ok: boolean; error?: string }>;
  json: (status: number, body: unknown) => Response;
  fetch?: FetchLike;
  now?: () => string;
  warn?: (m: string) => void;
}

function publicMemory(mem: ImportedMemory | null) {
  if (!mem) return null;
  return {
    sections: mem.sections,
    items: countItems(mem.sections),
    imported_at: mem.imported_at,
    updated_at: mem.updated_at,
    source: mem.source ?? null,
    library: mem.library?.status ?? null,
  };
}

const OPS = ["status", "prompt", "save", "update", "delete", "export"] as const;

export async function memoryImportEdge(user: { id: string; email?: string | null }, raw: unknown, deps: MemoryImportEdgeDeps): Promise<Response> {
  const cfg = loadMemoryImportConfig(deps.env);
  // Fora da allowlist: 404, como as outras ferramentas atrás de flag. Nada é lido nem gravado.
  if (!memoryImportAllowed(cfg, user?.id)) return deps.json(404, { error: "not_found" });
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const op = String(input.op ?? "");
  if (!(OPS as readonly string[]).includes(op)) return deps.json(400, { error: "invalid_input" });
  const limit = await deps.rateLimit(user.id, "memory_import", { max: 30, windowSeconds: 60, userEmail: user.email ?? null });
  if (!limit.ok) return deps.json(429, { error: limit.error ?? "rate_limited" });

  const lang = memoryLang(typeof input.lang === "string" ? input.lang : "pt");
  const now = deps.now ?? (() => new Date().toISOString());
  const fetchImpl: FetchLike = deps.fetch ?? ((u, i) => fetch(u, i));
  const sync = librarySyncOn(cfg);

  try {
    if (op === "prompt") return deps.json(200, { ok: true, text: importPromptText(lang) });

    if (op === "status") {
      const mem = await readImportedMemory(deps.admin, user.id);
      return deps.json(200, {
        ok: true,
        enabled: true,
        memory: publicMemory(mem),
        library_sync: sync,
        prompt: importPromptText(lang),
        limits: { maxPasteChars: MEMORY_IMPORT_LIMITS.maxPasteChars, itemChars: MEMORY_IMPORT_LIMITS.itemChars, perSection: MEMORY_IMPORT_LIMITS.perSection },
      });
    }

    if (op === "export") {
      const [mem, rows] = await Promise.all([
        readImportedMemory(deps.admin, user.id),
        Promise.resolve(
          deps.admin.from("vertal_chat_memories").select("kind,content").eq("user_id", user.id)
            .order("importance", { ascending: false }).order("updated_at", { ascending: false })
            .limit(MEMORY_IMPORT_LIMITS.exportChatMemories),
        ).then((r: { data: unknown; error: unknown }) => (r.error ? [] : (r.data ?? []) as Array<{ kind: string; content: string }>), () => []),
      ]);
      return deps.json(200, { ok: true, text: exportMemoryText(mem, rows, lang), empty: !mem && rows.length === 0 });
    }

    if (op === "save" || op === "update") {
      let clean;
      if (op === "save") {
        const text = typeof input.text === "string" ? input.text : "";
        if (!text.trim()) return deps.json(400, { error: "empty_text" });
        if (text.length > MEMORY_IMPORT_LIMITS.maxPasteChars * 2) return deps.json(413, { error: "text_too_long" });
        clean = sanitizeImportText(text);
      } else {
        clean = sanitizeSections(input.sections);
      }
      if (clean.items === 0) return deps.json(422, { error: op === "save" ? "nothing_found" : "empty_memory", neutralized: clean.neutralized, redacted: clean.redacted });
      const prev = op === "update" ? await readImportedMemory(deps.admin, user.id) : null;
      const mem = buildMemory(clean, { now: now(), importedAt: prev?.imported_at ?? null, source: op === "save" ? input.source : prev?.source });
      mem.library = { status: sync ? "pending" : "off", at: null };
      if (!(await writeImportedMemory(deps.admin, user.id, mem))) return deps.json(503, { error: "storage_unavailable" });
      if (sync) {
        const status = await syncLibrary(cfg, user.id, mem, fetchImpl, deps.warn);
        mem.library = { status, at: now() };
        await writeImportedMemory(deps.admin, user.id, mem);
      }
      return deps.json(200, {
        ok: true,
        memory: publicMemory(mem),
        neutralized: clean.neutralized,
        redacted: clean.redacted,
        dropped: clean.dropped,
      });
    }

    // delete: arquivo + cópias exatas na memória do Vertal Chat + livro da Data Library
    const mem = await readImportedMemory(deps.admin, user.id);
    let chatCopies = 0;
    if (mem) {
      const { data, error } = await deps.admin.from("vertal_chat_memories").select("id,content").eq("user_id", user.id).limit(400);
      const ids = error ? [] : chatMemoryCopiesOf(mem, (data ?? []) as Array<{ id: string; content: string }>);
      if (ids.length) {
        const del = await deps.admin.from("vertal_chat_memories").delete().eq("user_id", user.id).in("id", ids);
        if (!del.error) chatCopies = ids.length;
      }
    }
    const removed = await removeImportedMemory(deps.admin, user.id);
    // Apagar sempre tenta limpar o livro quando há config (mesmo que a sincronização tenha sido desligada depois).
    const library = await syncLibrary({ ...cfg, librarySync: !!cfg.library }, user.id, null, fetchImpl, deps.warn);
    if (!removed) return deps.json(503, { error: "storage_unavailable" });
    return deps.json(200, { ok: true, removed: { memory: !!mem, chat_copies: chatCopies, library } });
  } catch (e) {
    deps.warn?.(`[memory-import] ${op} falhou: ${e instanceof Error ? e.message.slice(0, 120) : "erro"}`);
    return deps.json(500, { error: "internal" });
  }
}
