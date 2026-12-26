// @vitest-environment node
// Vertal Apps · código guardado no GitMoon (padrão, reaproveita gitmoon-sync) + GitHub opcional. docs/VERTAL-APPS-INSTALAR.md
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn(async () => ({ data: {}, error: null })) } } }));
vi.mock("@/lib/gitmoonConnector/client", () => ({ fetchGitMoonStatus: vi.fn(async () => null) }));
vi.mock("@/lib/github/client", () => ({ callGithubOp: vi.fn(async () => ({ ok: true, url: "https://github.com/x/y", message: "ok", data: {} })) }));

import { supabase } from "@/integrations/supabase/client";
import { fetchGitMoonStatus } from "@/lib/gitmoonConnector/client";
import { callGithubOp } from "@/lib/github/client";
import { ensureGitMoon, gitmoonBadge, ownRepoName, pushToGithub } from "@/lib/vertalApps/codeStore";

const P = "11111111-2222-4333-8444-555555555555";
const repo = (over: Record<string, unknown> = {}) => ({
  projectId: P, projectTitle: "Agenda", repositoryId: "r1", name: "agenda-11111111", headSha: "abcdef1234", fileCount: 3,
  lastSyncedAt: "2026-12-06T22:00:00Z", lastError: null, state: "synced", url: "https://gitmoon.dev/r/r1", ...over,
});
const status = (over: Record<string, unknown> = {}) => ({
  enabled: true, connected: true, mode: "automatic", autoSync: true, account: null, tokens: { remaining: 2500, grant: 2500 },
  repos: [repo()], appsWithCode: 1, notSynced: 0, gitmoonUrl: "https://gitmoon.dev", syncNowLimit: 25, ...over,
}) as never;

describe("Vertal Apps · selo do GitMoon", () => {
  it("guardado mostra sha curto e link", () => {
    expect(gitmoonBadge(status(), P)).toMatchObject({ state: "saved", sha: "abcdef1", url: "https://gitmoon.dev/r/r1" });
  });
  it("sem conector = indisponível; pausado; erro; pendente", () => {
    expect(gitmoonBadge(null, P).state).toBe("unavailable");
    expect(gitmoonBadge(status({ repos: [], autoSync: false }), P).state).toBe("paused");
    expect(gitmoonBadge(status({ repos: [repo({ state: "error", lastError: "x" })] }), P).state).toBe("error");
    expect(gitmoonBadge(status({ repos: [] }), P).state).toBe("pending");
  });

  it("reaproveita a função gitmoon-sync (mesmo caminho do dono, um app), sem sincronização nova", async () => {
    vi.mocked(fetchGitMoonStatus).mockResolvedValueOnce(status({ repos: [] })).mockResolvedValueOnce(status());
    const b = await ensureGitMoon(P);
    expect(supabase.functions.invoke).toHaveBeenCalledWith("gitmoon-sync", { body: { project_id: P } });
    expect(b.state).toBe("saved");
  });

  it("respeita a pausa da sincronização automática e não chama a função", async () => {
    vi.mocked(supabase.functions.invoke).mockClear();
    vi.mocked(fetchGitMoonStatus).mockResolvedValueOnce(status({ repos: [repo()], autoSync: false }));
    expect((await ensureGitMoon(P)).state).toBe("saved");
    vi.mocked(fetchGitMoonStatus).mockResolvedValueOnce(status({ repos: [], autoSync: false }));
    expect((await ensureGitMoon(P)).state).toBe("paused");
    expect(supabase.functions.invoke).not.toHaveBeenCalled();
  });
});

describe("Vertal Apps · repositório próprio (opcional)", () => {
  it("nome no padrão do GitMoon", () => {
    expect(ownRepoName("Controle de Gastos", P)).toBe("controle-de-gastos-11111111");
    expect(ownRepoName("!!!", P)).toBe("app-11111111");
  });
  it("GitHub: export_project privado pelo conector existente, com confirmação do clique", async () => {
    const r = await pushToGithub(P, "Agenda");
    expect(r.ok).toBe(true);
    expect(callGithubOp).toHaveBeenCalledWith(expect.objectContaining({ op: "export_project", projectId: P, private: true, name: "agenda-11111111" }), { confirmed: true });
  });
});
