// VIBE_GITMOON (10/12/2026, revisão ao vivo do Vibe Code): o gitmoon-sync só seguia projects.generated_code (apps
// do Chat/Builder, um index.html). Apps do Vibe Code (Vite+React, vários arquivos no cofre vibe_project_files) não
// têm generated_code e nunca iam para o GitMoon. Agora o pacote do commit é montado daqui: arquivos do cofre (a
// versão mais nova de cada caminho) + generated_code como index.html quando existe e o cofre não tem index.html.
// Puro (sem Deno/npm) para os testes.

export interface VaultFileRow {
  path?: unknown;
  content?: unknown;
  version?: unknown;
}

export interface GitmoonFile {
  path: string;
  content: string;
}

const MAX_FILES = 1000;

/** Caminho seguro para o repositório (sem "/" inicial, sem "..", sem vazio). */
export function cleanRepoPath(p: unknown): string | null {
  const s = String(p ?? "").replace(/\\/g, "/").replace(/^\/+/, "").trim();
  if (!s || s.length > 500) return null;
  if (s.split("/").some((part) => part === ".." || part === "." || part === "")) return null;
  return s;
}

/**
 * Arquivos do commit, ordenados por caminho. `rows` pode vir em qualquer ordem: vale a maior versão de cada caminho.
 * Arquivo cuja versão mais nova é vazia (ex.: arquivo criado e depois desfeito no rollback) fica de fora.
 * Devolve [] quando não há nada para enviar.
 */
export function gitmoonPayload(generatedCode: string | null | undefined, rows: ReadonlyArray<VaultFileRow> | null | undefined): GitmoonFile[] {
  const latest = new Map<string, { version: number; content: string }>();
  for (const r of rows ?? []) {
    const path = cleanRepoPath(r.path);
    if (!path || typeof r.content !== "string") continue;
    const version = typeof r.version === "number" ? r.version : Number(r.version) || 0;
    const cur = latest.get(path);
    if (!cur || version >= cur.version) latest.set(path, { version, content: r.content });
  }
  const files = new Map<string, string>();
  for (const [path, v] of latest) if (v.content.trim()) files.set(path, v.content);
  const html = String(generatedCode ?? "");
  if (html.trim() && !files.has("index.html")) files.set("index.html", html);
  return [...files.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, MAX_FILES)
    .map(([path, content]) => ({ path, content }));
}

/** HTML usado para dar nome ao repositório: generated_code, senão o index.html do cofre. */
export function gitmoonNameSource(generatedCode: string | null | undefined, payload: ReadonlyArray<GitmoonFile>): string {
  const html = String(generatedCode ?? "");
  if (html.trim()) return html;
  return payload.find((f) => f.path === "index.html")?.content ?? "";
}
