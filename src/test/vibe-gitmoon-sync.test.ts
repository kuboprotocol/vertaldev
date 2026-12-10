// @vitest-environment node
// VIBE_GITMOON (10/12/2026): apps do Vibe Code (só arquivos no cofre) também sincronizam com o GitMoon.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cleanRepoPath, gitmoonNameSource, gitmoonPayload } from "../../supabase/functions/_shared/gitmoonVibeFiles";

const ROOT = path.resolve(__dirname, "../..");
const read = (f: string) => readFileSync(path.join(ROOT, f), "utf8");

describe("pacote do commit no GitMoon", () => {
  it("app do Vibe Code sem generated_code: versão mais nova de cada arquivo, em ordem", () => {
    const rows = [
      { path: "src/App.tsx", content: "v2", version: 2 },
      { path: "index.html", content: "<title>Tarefas — app</title>", version: 1 },
      { path: "src/App.tsx", content: "v1", version: 1 },
      { path: "/package.json", content: "{}", version: 1 },
    ];
    expect(gitmoonPayload(null, rows)).toEqual([
      { path: "index.html", content: "<title>Tarefas — app</title>" },
      { path: "package.json", content: "{}" },
      { path: "src/App.tsx", content: "v2" },
    ]);
  });

  it("sem código nenhum = nada a enviar", () => {
    expect(gitmoonPayload("", [])).toEqual([]);
    expect(gitmoonPayload(null, null)).toEqual([]);
  });

  it("app do Chat: generated_code vira index.html quando o cofre não tem", () => {
    expect(gitmoonPayload("<html>chat</html>", [])).toEqual([{ path: "index.html", content: "<html>chat</html>" }]);
    expect(gitmoonPayload("<html>chat</html>", [{ path: "index.html", content: "cofre", version: 3 }])).toEqual([{ path: "index.html", content: "cofre" }]);
  });

  it("arquivo desfeito (versão mais nova vazia) e caminho perigoso ficam de fora", () => {
    const rows = [
      { path: "src/new.ts", content: "x", version: 1 },
      { path: "src/new.ts", content: "", version: 2 },
      { path: "../etc/passwd", content: "no", version: 1 },
      { path: "a.ts", content: "ok", version: 1 },
    ];
    expect(gitmoonPayload(null, rows)).toEqual([{ path: "a.ts", content: "ok" }]);
    expect(cleanRepoPath("a//b")).toBeNull();
    expect(cleanRepoPath("\\src\\x.ts")).toBe("src/x.ts");
  });

  it("nome do repositório vem do generated_code, senão do index.html do cofre", () => {
    const payload = gitmoonPayload(null, [{ path: "index.html", content: "<title>Loja</title>", version: 1 }]);
    expect(gitmoonNameSource(null, payload)).toBe("<title>Loja</title>");
    expect(gitmoonNameSource("<title>Chat</title>", payload)).toBe("<title>Chat</title>");
  });
});

describe("gatilho e função", () => {
  it("cada checkpoint do cofre de um projeto pede um sync (mesma pausa e segredo do gatilho antigo)", () => {
    const sql = read("supabase/migrations/20261210200000_gitmoon_sync_vibe_checkpoints.sql");
    expect(sql).toContain("after insert on public.vibe_checkpoints");
    expect(sql).toContain("'^cofre:");
    expect(sql).toContain("p.user_id = new.user_id");
    expect(sql).toContain("auto_sync = false");
    expect(sql).toContain("'x-gitmoon-sync-secret', secret");
    expect(sql).toContain("revoke execute on function public.gitmoon_sync_enqueue_vibe() from public, anon, authenticated");
  });
  it("gitmoon-sync não pula app sem generated_code e só lê arquivos do dono", () => {
    const src = read("supabase/functions/gitmoon-sync/index.ts");
    expect(src).not.toContain('if (!html.trim()) return { ok: true, skipped: "no_code" };');
    expect(src).toContain("gitmoonPayload(html, vfiles ?? [])");
    expect(src).toContain('.eq("user_id", project.user_id)');
  });
});
