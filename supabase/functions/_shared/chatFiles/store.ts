// Vertal Chat · Arquivos — implementação do ChatFilesStore com o cliente service role do Supabase.
// Toda consulta filtra por user_id (o service role ignora RLS, então o filtro é obrigatório aqui).
import type { ChatFileRow, ChatFilesStore } from "./handler.ts";
import type { ChunkCandidate } from "./text.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

export const CHAT_FILES_BUCKET = "chat-files";
const FILES = "vertal_chat_files";
const CHUNKS = "vertal_chat_file_chunks";
const COLS = "id,user_id,conversation_id,parent_id,source,artifact_id,name,ext,mime,category,size_bytes,storage_path,status,status_detail,meta,text_chars,chunk_count,excerpt,created_at";
const likeEscape = (s: string) => s.replace(/[%_\\]/g, (c) => `\\${c}`);

export function supabaseChatFilesStore(admin: Loose, fetchFn: typeof fetch = fetch, bucket = CHAT_FILES_BUCKET): ChatFilesStore {
  const storage = () => admin.storage.from(bucket);
  const ranged = async (path: string, last: number) => {
    const { data } = await storage().createSignedUrl(path, 60);
    if (!data?.signedUrl) return null;
    const r = await fetchFn(data.signedUrl, { headers: { Range: `bytes=0-${last}` } });
    if (!r.ok) {
      await r.body?.cancel();
      return null;
    }
    return r;
  };
  return {
    async head(path) {
      const r = await ranged(path, 4095);
      if (!r) return null;
      const head = new Uint8Array(await r.arrayBuffer()).subarray(0, 4096);
      const range = r.headers.get("content-range");
      const total = range ? Number(range.split("/")[1]) : Number(r.headers.get("content-length"));
      return { size: Number.isFinite(total) && total >= 0 ? total : head.length, head };
    },
    async download(path, maxBytes) {
      const r = await ranged(path, maxBytes - 1);
      return r ? new Uint8Array(await r.arrayBuffer()).subarray(0, maxBytes) : null;
    },
    async remove(paths) {
      const list = paths.filter(Boolean);
      if (list.length) await storage().remove(list);
    },
    async signedUrl(path, seconds, downloadName) {
      const { data } = await storage().createSignedUrl(path, seconds, downloadName ? { download: downloadName } : undefined);
      return data?.signedUrl ?? null;
    },
    async usedBytes(userId) {
      const { data, error } = await admin.from(FILES).select("size_bytes").eq("user_id", userId).eq("source", "upload").is("parent_id", null).limit(50_000);
      if (error) throw new Error(error.message);
      return (data ?? []).reduce((s: number, r: { size_bytes: number }) => s + Number(r.size_bytes || 0), 0);
    },
    async insertFile(row) {
      const { data, error } = await admin.from(FILES).insert(row).select(COLS).single();
      if (error) throw new Error(error.message);
      return data as ChatFileRow;
    },
    async updateFile(id, userId, patch) {
      const { error } = await admin.from(FILES).update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId);
      if (error) throw new Error(error.message);
    },
    async getFile(id, userId) {
      const { data, error } = await admin.from(FILES).select(COLS).eq("id", id).eq("user_id", userId).maybeSingle();
      if (error) throw new Error(error.message);
      return (data as ChatFileRow) ?? null;
    },
    async findGenerated(userId, conversationId, artifactId) {
      let q = admin.from(FILES).select(COLS).eq("user_id", userId).eq("source", "chat_generated").eq("artifact_id", artifactId);
      q = conversationId ? q.eq("conversation_id", conversationId) : q.is("conversation_id", null);
      const { data, error } = await q.limit(1).maybeSingle();
      if (error) throw new Error(error.message);
      return (data as ChatFileRow) ?? null;
    },
    async countChildren(parentId, userId) {
      const { count, error } = await admin.from(FILES).select("id", { count: "exact", head: true }).eq("user_id", userId).eq("parent_id", parentId);
      if (error) throw new Error(error.message);
      return count ?? 0;
    },
    async replaceChunks(fileId, userId, chunks) {
      const del = await admin.from(CHUNKS).delete().eq("file_id", fileId).eq("user_id", userId);
      if (del.error) throw new Error(del.error.message);
      for (let i = 0; i < chunks.length; i += 100) {
        const rows = chunks.slice(i, i + 100).map((content, j) => ({ file_id: fileId, user_id: userId, idx: i + j, content }));
        const { error } = await admin.from(CHUNKS).insert(rows);
        if (error) throw new Error(error.message);
      }
    },
    async listFiles(userId, o) {
      let q = admin.from(FILES).select(COLS).eq("user_id", userId);
      q = o.parentId ? q.eq("parent_id", o.parentId) : q.is("parent_id", null);
      if (o.conversationId) q = q.eq("conversation_id", o.conversationId);
      if (o.nameLike) q = q.ilike("name", `%${likeEscape(o.nameLike)}%`);
      const { data, error } = await q.order("created_at", { ascending: false }).range(o.offset, o.offset + o.limit - 1);
      if (error) throw new Error(error.message);
      return (data ?? []) as ChatFileRow[];
    },
    async searchChunks(userId, o) {
      let rows: Array<{ file_id: string; idx: number; content: string }> = [];
      if (o.tsquery) {
        let q = admin.from(CHUNKS).select("file_id,idx,content").eq("user_id", userId).textSearch("tsv", o.tsquery, { config: "simple" });
        if (o.fileId) q = q.eq("file_id", o.fileId);
        const { data, error } = await q.limit(o.limit);
        if (error) throw new Error(error.message);
        rows = data ?? [];
      }
      if (!rows.length && o.terms.length) {
        // Reserva: palavra no meio (parte de código, número) que o índice não pega.
        let q = admin.from(CHUNKS).select("file_id,idx,content").eq("user_id", userId).ilike("content", `%${likeEscape(o.terms[0])}%`);
        if (o.fileId) q = q.eq("file_id", o.fileId);
        const { data, error } = await q.limit(o.limit);
        if (error) throw new Error(error.message);
        rows = data ?? [];
      }
      if (!rows.length) return [];
      const ids = [...new Set(rows.map((r) => r.file_id))];
      const { data: files } = await admin.from(FILES).select("id,name").eq("user_id", userId).in("id", ids);
      const names = new Map<string, string>((files ?? []).map((f: { id: string; name: string }) => [f.id, f.name]));
      return rows.map((r): ChunkCandidate => ({ ...r, name: names.get(r.file_id) ?? "" }));
    },
    async readChunks(fileId, userId, from, count) {
      const { data, error } = await admin.from(CHUNKS).select("idx,content").eq("file_id", fileId).eq("user_id", userId).gte("idx", from).order("idx").limit(count);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    async deleteFile(id, userId) {
      const { data, error } = await admin.from(FILES).delete().eq("id", id).eq("user_id", userId).select(COLS).maybeSingle();
      if (error) throw new Error(error.message);
      return (data as ChatFileRow) ?? null;
    },
  };
}
