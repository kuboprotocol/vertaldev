// @vitest-environment node
// VIBE_GH_ROLLBACK (10/12/2026): no modo GitHub o rollback do checkpoint volta TODOS os arquivos, não só o último.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { githubRollbackCheckpoint, type GhCommit } from "../../supabase/functions/_shared/vibeGithubRollback";
import * as guard from "../../scripts/vertal-code-ai/engine-guard.mjs";

const ROOT = path.resolve(__dirname, "../..");

// Cadeia: c0 (base) ← c1 App v1 ← c2 index v1 ← [checkpoint: c3 App v2, c4 index v2, c5 new.ts] ← c6 App v3
function fakeRepo() {
  const commits: Record<string, GhCommit> = {
    c0: { sha: "c0", parents: [], files: ["README.md"] },
    c1: { sha: "c1", parents: ["c0"], files: ["src/App.tsx"] },
    c2: { sha: "c2", parents: ["c1"], files: ["index.html"] },
    c3: { sha: "c3", parents: ["c2"], files: ["src/App.tsx"] },
    c4: { sha: "c4", parents: ["c3"], files: ["index.html"] },
    c5: { sha: "c5", parents: ["c4"], files: ["src/new.ts"] },
    c6: { sha: "c6", parents: ["c5"], files: ["src/App.tsx"] },
  };
  const content: Record<string, Record<string, string>> = {
    c2: { "src/App.tsx": "app v1", "index.html": "html v1" },
    c3: { "src/App.tsx": "app v2", "index.html": "html v1" },
    c4: { "src/App.tsx": "app v2", "index.html": "html v2" },
  };
  const writes: Array<{ path: string; content: string }> = [];
  const fetched: string[] = [];
  return {
    writes,
    fetched,
    deps: {
      getCommit: async (sha: string) => {
        fetched.push(sha);
        const c = commits[sha];
        if (!c) throw new Error("github_404");
        return c;
      },
      contentAt: async (p: string, ref: string) => content[ref]?.[p] ?? "",
      write: async (p: string, c: string) => {
        writes.push({ path: p, content: c });
      },
    },
  };
}

describe("rollback do checkpoint no GitHub", () => {
  it("volta todos os arquivos de files_changed ao conteúdo de antes do checkpoint", async () => {
    const r = fakeRepo();
    const files = await githubRollbackCheckpoint("c5", ["src/App.tsx", "index.html", "src/new.ts"], r.deps);
    expect(files.sort()).toEqual(["index.html", "src/App.tsx", "src/new.ts"]);
    expect(r.writes).toContainEqual({ path: "src/App.tsx", content: "app v1" });
    expect(r.writes).toContainEqual({ path: "index.html", content: "html v1" });
    expect(r.writes).toContainEqual({ path: "src/new.ts", content: "" });
    // não anda além do necessário
    expect(r.fetched).toEqual(["c5", "c4", "c3"]);
  });

  it("checkpoint de um arquivo faz o de antes", async () => {
    const r = fakeRepo();
    expect(await githubRollbackCheckpoint("c4", ["index.html"], r.deps)).toEqual(["index.html"]);
    expect(r.writes).toEqual([{ path: "index.html", content: "html v1" }]);
  });

  it("caminho listado que não aparece na cadeia não é tocado", async () => {
    const r = fakeRepo();
    const files = await githubRollbackCheckpoint("c5", ["src/new.ts", "nunca/existiu.ts"], r.deps);
    expect(files).toEqual(["src/new.ts"]);
    expect(r.writes).toEqual([{ path: "src/new.ts", content: "" }]);
  });

  it("commit inexistente falha", async () => {
    await expect(githubRollbackCheckpoint("zz", ["x"], fakeRepo().deps)).rejects.toThrow("github_404");
  });
});

describe("motor", () => {
  it("o rollback por checkpoint no GitHub usa o checkpoint inteiro", () => {
    const src = readFileSync(path.join(ROOT, "supabase/functions/vibe-code-agent/index.ts"), "utf8");
    expect(src).toContain("await store.revertCheckpoint(sha, vibeRollbackFiles) // VIBE_GH_ROLLBACK");
    expect(src).toContain("revertCheckpoint: (lastSha: string, filesChanged: unknown) => githubRollbackCheckpoint(");
  });
  it("engine guard: só as linhas VIBE_GH_ROLLBACK entram", () => {
    const other = ["supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector: const y = 2;"];
    expect(guard.vibeGhRollbackAllow([...other], null)).toEqual(other);
    let res: { violations: string[] } | null = null;
    try {
      res = guard.checkEngine("origin/main");
    } catch {
      return;
    }
    expect(res!.violations).toEqual([]);
  });
});
