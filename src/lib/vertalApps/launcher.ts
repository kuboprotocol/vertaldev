/** Vertal Apps · onde o botão "Instalar como app" aparece e qual projeto está aberto (sem tocar no motor). */
import { isAppId } from "./core";

/** Telas onde o botão aparece (apps gerados ou salvos). */
export const LAUNCHER_PATHS = [/^\/builder(\/|$)/, /^\/vibe-code(\/|$)/, /^\/creative\/chat(\/|$)/, /^\/dashboard(\/|$)/, /^\/m(obile)?(\/|$)/];

export function launcherVisibleOn(pathname: string): boolean {
  return LAUNCHER_PATHS.some((re) => re.test(pathname));
}

/** Projeto aberto na tela, se der para saber sem tocar no motor. */
export function currentProjectId(loc: { pathname: string; search: string }, storage: Pick<Storage, "getItem"> | null): string | null {
  const m = /^\/builder\/([0-9a-fA-F-]{36})/.exec(loc.pathname);
  if (m && isAppId(m[1])) return m[1].toLowerCase();
  const q = new URLSearchParams(loc.search).get("project");
  if (isAppId(q)) return q.toLowerCase();
  if (/^\/(vibe-code|m|mobile)(\/|$)/.test(loc.pathname)) {
    try {
      const ws = JSON.parse(storage?.getItem("kubo:workspace:v1") || "{}") as { projectId?: string };
      if (isAppId(ws.projectId)) return ws.projectId.toLowerCase();
    } catch {
      /* ignore */
    }
  }
  return null;
}
