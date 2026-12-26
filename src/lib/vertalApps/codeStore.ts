/**
 * Vertal Apps · onde o código do app fica guardado.
 *
 * GitMoon é o padrão e já é automático: gatilho projects_gitmoon_sync → edge function gitmoon-sync (um repositório
 * privado por app, um commit por versão salva; arquivos do Vibe Code + app salvo). Aqui NÃO há sincronização nova:
 * ao preparar/atualizar um app instalado, pedimos à MESMA função para conferir aquele app (`{ project_id }`, caminho do
 * dono; código igual é pulado) — isso cobre também versões do Vibe Code que mudaram só arquivos. Se a pessoa pausou a
 * sincronização automática em Conectores › GitMoon, respeitamos a pausa.
 *
 * Opcional: enviar também para o repositório da própria pessoa no GitHub (conector OAuth existente, op export_project
 * da edge function github-repos, só depois do clique dela).
 */
import { supabase } from "@/integrations/supabase/client";
import { fetchGitMoonStatus, type GitMoonConnectorStatus } from "@/lib/gitmoonConnector/client";
import { callGithubOp } from "@/lib/github/client";

export type GitMoonBadgeState = "saved" | "pending" | "error" | "paused" | "unavailable";

export interface GitMoonBadge {
  state: GitMoonBadgeState;
  sha: string | null;
  url: string | null;
  error: string | null;
  syncedAt: string | null;
}

/** Status do conector → selo do app (função pura). */
export function gitmoonBadge(status: GitMoonConnectorStatus | null | undefined, projectId: string): GitMoonBadge {
  const none = { sha: null, url: null, error: null, syncedAt: null };
  if (!status || status.enabled !== true) return { state: "unavailable", ...none };
  const repo = status.repos.find((r) => r.projectId === projectId.toLowerCase()) ?? null;
  if (repo?.state === "synced") return { state: "saved", sha: repo.headSha ? repo.headSha.slice(0, 7) : null, url: repo.url, error: null, syncedAt: repo.lastSyncedAt };
  if (!status.autoSync) return { state: "paused", ...none };
  if (repo?.state === "error") return { state: "error", sha: null, url: repo.url, error: repo.lastError, syncedAt: repo.lastSyncedAt };
  return { state: "pending", ...none };
}

/**
 * Garante que a versão atual do app está no GitMoon, reaproveitando a função de sempre.
 * Nunca lança: em qualquer falha devolve o selo do jeito que estiver.
 */
export async function ensureGitMoon(projectId: string): Promise<GitMoonBadge> {
  const before = await fetchGitMoonStatus().catch(() => null);
  const first = gitmoonBadge(before, projectId);
  if (first.state === "unavailable" || (first.state === "paused" && !before?.autoSync)) return first;
  if (before && !before.autoSync) return first;
  await supabase.functions.invoke("gitmoon-sync", { body: { project_id: projectId } }).catch(() => null);
  const after = await fetchGitMoonStatus().catch(() => null);
  return gitmoonBadge(after ?? before, projectId);
}

/** Nome do repositório no GitHub igual ao padrão do GitMoon: "<nome-do-app>-<8 primeiros do id>". */
export function ownRepoName(appName: string, projectId: string): string {
  const slug = appName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "app"}-${projectId.toLowerCase().slice(0, 8)}`;
}

/** Envia o código do app para um repositório PRIVADO na conta GitHub conectada. Só chamar depois do clique da pessoa. */
export async function pushToGithub(projectId: string, appName: string): Promise<{ ok: boolean; url?: string; message: string }> {
  const r = await callGithubOp(
    { op: "export_project", projectId: projectId.toLowerCase(), name: ownRepoName(appName, projectId), private: true, description: `${appName} · feito no Vertal Dev` },
    { confirmed: true },
  );
  return { ok: r.ok, url: r.url, message: r.message };
}
