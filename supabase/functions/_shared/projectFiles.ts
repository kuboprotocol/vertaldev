// Arquivos de um projeto do usuário, compartilhado por GitHub e GitMoon.
import { filesFromGeneratedCode, projectDisplayTitle, type ExportFile } from "./githubExportProject.ts";

/**
 * Arquivos de um projeto do usuário: Vibe Code (vibe_project_files, última versão de cada caminho)
 * ou app de arquivo único do Dev Code (projects.generated_code). Sempre filtrado pelo dono.
 */
export async function loadProjectFiles(admin: any, userId: string, projectId: string): Promise<{ title: string; files: ExportFile[] } | null> {
  const { data: rows } = await admin
    .from('vibe_project_files').select('path, content, version')
    .eq('user_id', userId).eq('project_id', projectId)
    .order('version', { ascending: false }).limit(2000)
  const { data: proj } = await admin
    .from('projects').select('title, generated_code')
    .eq('id', projectId).eq('user_id', userId).maybeSingle()
  // Última versão de cada caminho; versão vazia = arquivo apagado (não volta uma versão antiga).
  const seen = new Set<string>()
  const latest = new Map<string, string>()
  for (const r of (rows ?? []) as Array<{ path: string; content: string | null }>) {
    if (seen.has(r.path)) continue
    seen.add(r.path)
    if (typeof r.content === 'string' && r.content !== '') latest.set(r.path, r.content)
  }
  const title = projectDisplayTitle(String(proj?.title ?? ''))
  if (latest.size) return { title, files: [...latest].map(([path, content]) => ({ path, content })) }
  if (proj && typeof proj.generated_code === 'string' && proj.generated_code.trim()) {
    return { title, files: filesFromGeneratedCode(title, proj.generated_code) }
  }
  return proj || (rows ?? []).length ? { title, files: [] } : null
}

