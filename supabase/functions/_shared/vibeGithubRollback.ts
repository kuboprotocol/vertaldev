// VIBE_GH_ROLLBACK (10/12/2026, revisão ao vivo do Vibe Code): no modo GitHub cada arquivo aplicado vira UM commit
// (API de contents), e o checkpoint guarda só o commit do ÚLTIMO arquivo (commit_sha) + a lista files_changed.
// O rollback revertia só esse commit = só o último arquivo. Agora, como no cofre (vibeVaultRollback.ts), todo arquivo
// de files_changed volta ao conteúdo de antes do checkpoint: anda para trás na cadeia de commits a partir do commit
// do checkpoint, acha o commit do checkpoint que gravou cada caminho e lê o arquivo no pai desse commit.
// Arquivo que nasceu no checkpoint volta vazio, como antes. Sem tabela nova, sem SQL.

import { checkpointPaths } from "./vibeVaultRollback.ts";

export interface GhCommit {
  sha: string;
  parents: string[];
  files: string[];
}

export interface GithubRollbackDeps {
  /** Commit pelo sha: pais + arquivos que ele tocou. */
  getCommit(sha: string): Promise<GhCommit>;
  /** Conteúdo do caminho num ref ("" se não existia). */
  contentAt(path: string, ref: string): Promise<string>;
  /** Grava o conteúdo (novo commit). */
  write(path: string, content: string): Promise<void>;
}

/** Commits extras que aceitamos atravessar além do tamanho do checkpoint (escritas de outra aba no meio). */
const SLACK = 10;

/**
 * Desfaz o checkpoint inteiro no GitHub. `lastSha` = commit_sha do checkpoint (commit do último arquivo).
 * Devolve os caminhos que voltaram.
 */
export async function githubRollbackCheckpoint(lastSha: string, filesChanged: unknown, deps: GithubRollbackDeps): Promise<string[]> {
  const head = await deps.getCommit(lastSha);
  const paths = checkpointPaths(head.files[0] ?? "", filesChanged).filter(Boolean);
  // Para cada caminho, o pai do commit do checkpoint que o gravou (o mais novo, a partir de lastSha).
  const parentOf = new Map<string, string | null>();
  let commit: GhCommit | null = head;
  let steps = 0;
  const maxSteps = paths.length + SLACK;
  while (commit && steps < maxSteps && parentOf.size < paths.length) {
    const parent = commit.parents[0] ?? null;
    for (const f of commit.files) if (paths.includes(f) && !parentOf.has(f)) parentOf.set(f, parent);
    steps++;
    if (!parent || parentOf.size >= paths.length) break;
    commit = await deps.getCommit(parent);
  }
  const restored: string[] = [];
  for (const path of paths) {
    if (!parentOf.has(path)) continue; // listado mas não achado na cadeia: não mexe
    const parent = parentOf.get(path);
    const previous = parent ? await deps.contentAt(path, parent) : "";
    await deps.write(path, previous);
    restored.push(path);
  }
  return restored;
}
