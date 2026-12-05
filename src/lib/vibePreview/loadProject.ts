import { supabase } from "@/integrations/supabase/client";
import { latestFiles, type PreviewFile } from "./buildPreview";

const FILES = "vibe_project_files" as never;
const MAX_ROWS = 1500;

export interface ProjectSnapshot {
  projectId: string;
  title: string;
  files: PreviewFile[];
  generatedCode: string;
  /** Muda quando qualquer arquivo ou o app salvo muda (para recarregar só quando precisa). */
  stamp: string;
}

/**
 * Lê o projeto atual com a sessão do usuário (RLS): última versão de cada arquivo do cofre
 * e o app salvo (projects.generated_code). Primeiro lista ids/versões, depois baixa só o conteúdo
 * da versão mais nova de cada caminho.
 */
export async function loadProjectSnapshot(projectId: string): Promise<ProjectSnapshot> {
  const [{ data: proj, error: projErr }, { data: rows, error: rowsErr }] = await Promise.all([
    supabase.from("projects").select("id, title, generated_code, updated_at").eq("id", projectId).maybeSingle(),
    supabase.from(FILES).select("id, path, version, created_at").eq("project_id", projectId).order("version", { ascending: false }).limit(MAX_ROWS),
  ]);
  if (projErr) throw new Error(projErr.message);
  if (rowsErr) throw new Error((rowsErr as { message?: string }).message ?? "cofre indisponível");
  const list = (rows ?? []) as unknown as Array<{ id: string; path: string; version: number; created_at: string }>;
  const newest = new Map<string, { id: string; version: number; created_at: string }>();
  for (const r of list) {
    const cur = newest.get(r.path);
    if (!cur || r.version > cur.version) newest.set(r.path, r);
  }
  const ids = [...newest.values()].map((r) => r.id);
  const contents: Array<{ path: string; content: string; version: number }> = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from(FILES).select("path, content, version").in("id", ids.slice(i, i + 100));
    if (error) throw new Error((error as { message?: string }).message ?? "cofre indisponível");
    contents.push(...((data ?? []) as unknown as Array<{ path: string; content: string; version: number }>));
  }
  const p = (proj ?? null) as { title?: string; generated_code?: string | null; updated_at?: string } | null;
  const stamp = [p?.updated_at ?? "", ...[...newest.values()].map((r) => `${r.id}`).sort()].join("|");
  return {
    projectId,
    title: String(p?.title ?? "Projeto"),
    files: latestFiles(contents),
    generatedCode: typeof p?.generated_code === "string" ? p.generated_code : "",
    stamp,
  };
}
