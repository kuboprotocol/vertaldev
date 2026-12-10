// @vitest-environment node
// VIBE_ROLLBACK (10/12/2026): rollback do cofre volta TODOS os arquivos do checkpoint, não só o último.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkpointPaths, vaultRollbackCheckpoint, type VaultRow } from "../../supabase/functions/_shared/vibeVaultRollback";
import * as guard from "../../scripts/vertal-code-ai/engine-guard.mjs";

const ROOT = path.resolve(__dirname, "../..");

function fakeVault(rows: Array<VaultRow & { content: string }>) {
  const writes: Array<{ path: string; content: string }> = [];
  return {
    writes,
    deps: {
      rowById: async (id: string) => rows.find((r) => r.id === id) ?? null,
      latestAtOrBefore: async (p: string, at: string) =>
        rows.filter((r) => r.path === p && r.created_at <= at).sort((a, b) => b.version - a.version)[0] ?? null,
      contentOf: async (p: string, v: number) => rows.find((r) => r.path === p && r.version === v)?.content ?? "",
      write: async (p: string, content: string) => {
        writes.push({ path: p, content });
      },
    },
  };
}

describe("rollback do checkpoint no cofre", () => {
  const rows = [
    { id: "a1", path: "src/App.tsx", version: 1, created_at: "2026-12-10T10:00:00Z", content: "app v1" },
    { id: "b1", path: "index.html", version: 1, created_at: "2026-12-10T10:00:01Z", content: "html v1" },
    // checkpoint 2 grava 3 arquivos; o último (c1, novo) é o commit_sha
    { id: "a2", path: "src/App.tsx", version: 2, created_at: "2026-12-10T11:00:00Z", content: "app v2" },
    { id: "b2", path: "index.html", version: 2, created_at: "2026-12-10T11:00:01Z", content: "html v2" },
    { id: "c1", path: "src/new.ts", version: 1, created_at: "2026-12-10T11:00:02Z", content: "new" },
    // depois do checkpoint, outra edição do App (não é deste checkpoint)
    { id: "a3", path: "src/App.tsx", version: 3, created_at: "2026-12-10T12:00:00Z", content: "app v3" },
  ];

  it("volta todos os arquivos de files_changed para a versão anterior à do checkpoint", async () => {
    const v = fakeVault(rows);
    const files = await vaultRollbackCheckpoint("vault:c1", ["src/App.tsx", "index.html", "src/new.ts"], v.deps);
    expect(files.sort()).toEqual(["index.html", "src/App.tsx", "src/new.ts"]);
    expect(v.writes).toContainEqual({ path: "src/App.tsx", content: "app v1" });
    expect(v.writes).toContainEqual({ path: "index.html", content: "html v1" });
    expect(v.writes).toContainEqual({ path: "src/new.ts", content: "" });
  });

  it("sem files_changed faz o de antes (só o último arquivo)", async () => {
    const v = fakeVault(rows);
    expect(await vaultRollbackCheckpoint("vault:b2", [], v.deps)).toEqual(["index.html"]);
    expect(v.writes).toEqual([{ path: "index.html", content: "html v1" }]);
  });

  it("checkpoint inexistente falha", async () => {
    await expect(vaultRollbackCheckpoint("vault:zz", ["x"], fakeVault(rows).deps)).rejects.toThrow("checkpoint_not_found");
  });

  it("caminhos únicos, só texto", () => {
    expect(checkpointPaths("a", ["a", "b", 3, "", "b"])).toEqual(["a", "b"]);
  });
});

describe("motor", () => {
  it("o rollback por checkpoint usa o checkpoint inteiro no cofre", () => {
    const src = readFileSync(path.join(ROOT, "supabase/functions/vibe-code-agent/index.ts"), "utf8");
    expect(src).toContain('.select("id, commit_sha, files_changed") // VIBE_ROLLBACK');
    expect(src).toContain("vaultRollbackCheckpoint(sha, vibeRollbackFiles");
  });
  it("engine guard: só as linhas VIBE_ROLLBACK entram", () => {
    const other = ["supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector: const y = 2;"];
    expect(guard.vibeRollbackAllow([...other], null)).toEqual(other);
    let res: { violations: string[] } | null = null;
    try {
      res = guard.checkEngine("origin/main");
    } catch {
      return;
    }
    expect(res!.violations).toEqual([]);
  });
});
