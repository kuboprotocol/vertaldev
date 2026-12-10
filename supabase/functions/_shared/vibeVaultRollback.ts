// VIBE_ROLLBACK (10/12/2026, revisão ao vivo do Vibe Code): o checkpoint guarda só o id do ÚLTIMO arquivo gravado no
// cofre (commit_sha = "vault:<id>") e a lista files_changed. O rollback do cofre lia só esse id e voltava UM arquivo;
// os outros arquivos do mesmo checkpoint ficavam como estavam. Agora todo arquivo de files_changed volta à versão
// anterior à que o checkpoint gravou (a versão do checkpoint = a mais nova do caminho até o instante do último arquivo).
// Arquivo que nasceu no checkpoint (versão 1) volta vazio, como antes. Sem tabela nova, sem SQL.

export interface VaultRow {
  id: string;
  path: string;
  version: number;
  created_at: string;
  content?: string;
}

export interface VaultRollbackDeps {
  /** Linha do cofre pelo id (do usuário). */
  rowById(id: string): Promise<VaultRow | null>;
  /** Versão mais nova do caminho criada até `at` (inclusive), no escopo do projeto. */
  latestAtOrBefore(path: string, at: string): Promise<VaultRow | null>;
  /** Conteúdo de uma versão exata do caminho, no escopo do projeto ("" se não existe). */
  contentOf(path: string, version: number): Promise<string>;
  /** Grava uma nova versão (o histórico nunca é apagado). */
  write(path: string, content: string): Promise<void>;
}

const MAX_FILES = 200;

/** Caminhos do checkpoint: os de files_changed (texto, únicos) + o do último arquivo. */
export function checkpointPaths(lastPath: string, filesChanged: unknown): string[] {
  const out: string[] = [];
  const add = (p: unknown) => {
    if (typeof p === "string" && p.trim() && p.length <= 500 && !out.includes(p)) out.push(p);
  };
  if (Array.isArray(filesChanged)) for (const p of filesChanged) add(p);
  add(lastPath);
  return out.slice(0, MAX_FILES);
}

/**
 * Desfaz o checkpoint inteiro no cofre. `sha` = commit_sha do checkpoint ("vault:<id>").
 * Devolve os caminhos que voltaram.
 */
export async function vaultRollbackCheckpoint(sha: string, filesChanged: unknown, deps: VaultRollbackDeps): Promise<string[]> {
  const id = sha.replace(/^vault:/, "");
  const last = await deps.rowById(id);
  if (!last) throw new Error("checkpoint_not_found");
  const restored: string[] = [];
  for (const path of checkpointPaths(last.path, filesChanged)) {
    const mine = path === last.path ? last : await deps.latestAtOrBefore(path, last.created_at);
    if (!mine) continue; // caminho listado mas nunca gravado no cofre deste projeto
    const previous = mine.version > 1 ? await deps.contentOf(path, mine.version - 1) : "";
    await deps.write(path, previous);
    restored.push(path);
  }
  return restored;
}

/** Dependências reais: tabela vibe_project_files com o cliente service role, no escopo do usuário + projeto. */
// deno-lint-ignore no-explicit-any
export function vibeVaultRollbackDeps(admin: any, userId: string, projectId: string | null, write: (path: string, content: string) => Promise<unknown>): VaultRollbackDeps {
  // deno-lint-ignore no-explicit-any
  const scope = (q: any) => (projectId ? q.eq("project_id", projectId) : q.is("project_id", null));
  return {
    async rowById(id) {
      const { data } = await admin.from("vibe_project_files").select("id, path, version, created_at").eq("id", id).eq("user_id", userId).maybeSingle();
      return (data as VaultRow | null) ?? null;
    },
    async latestAtOrBefore(path, at) {
      const { data } = await scope(
        admin.from("vibe_project_files").select("id, path, version, created_at").eq("user_id", userId).eq("path", path)
          .lte("created_at", at).order("version", { ascending: false }).limit(1),
      );
      return (data?.[0] as VaultRow | undefined) ?? null;
    },
    async contentOf(path, version) {
      const { data } = await scope(
        admin.from("vibe_project_files").select("content").eq("user_id", userId).eq("path", path).eq("version", version).limit(1),
      );
      return (data?.[0]?.content as string | undefined) ?? "";
    },
    async write(path, content) {
      await write(path, content);
    },
  };
}
