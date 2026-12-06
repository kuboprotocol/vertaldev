// @vitest-environment node
// Vertal Dev · Importar memória: engine guard — o motor (creative-router, vibe-code-agent) e o App só ganham
// linhas NOVAS marcadas MEMORY_IMPORT; nenhuma linha existente muda. Lista fechada no scripts/vertal-code-ai/engine-guard.mjs.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error módulo .mjs sem tipos
import { MEMORY_IMPORT_FLAGGED, MEMORY_IMPORT_LINE, memoryImportAllow } from "../../scripts/vertal-code-ai/engine-guard.mjs";

const root = path.resolve(__dirname, "../..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const touched = (f: string) => read(f).split("\n").filter((l) => MEMORY_IMPORT_LINE.test(l));

describe("engine guard (motor só ganha linhas do Importar memória)", () => {
  it("lista fechada", () => {
    expect(MEMORY_IMPORT_FLAGGED).toEqual([
      "supabase/functions/creative-router/index.ts",
      "supabase/functions/vibe-code-agent/index.ts",
      "src/App.tsx",
    ]);
  });
  it("creative-router: import + rota da tela + 2 linhas de DADOS no Vertal Chat", () => {
    const lines = touched("supabase/functions/creative-router/index.ts");
    expect(lines).toHaveLength(4);
    expect(lines.some((l) => l.includes('body?.tool === "memory_import"'))).toBe(true);
    expect(lines.some((l) => l.includes("brain.window = [memoryImportMsg, ...brain.window]"))).toBe(true);
    // nunca no prompt de sistema
    for (const l of lines) expect(/system\s*[:=+]|buildAgentSystemPrompt|withPersonaV3/.test(l.split("//")[0])).toBe(false);
  });
  it("vibe-code-agent: import + carga + mensagem de DADOS (nada no SYSTEM)", () => {
    const lines = touched("supabase/functions/vibe-code-agent/index.ts");
    expect(lines).toHaveLength(3);
    expect(lines.some((l) => l.trim().startsWith("...memoryImportMsgs,"))).toBe(true);
    const src = read("supabase/functions/vibe-code-agent/index.ts");
    const sys = src.slice(src.indexOf("const system ="), src.indexOf("const tier = classifyComplexity"));
    expect(sys).not.toContain("memoryImport");
  });
  it("vertal-code-ai: import + 1 linha no histórico", () => {
    const lines = touched("supabase/functions/vertal-code-ai/index.ts");
    expect(lines).toHaveLength(2);
    expect(lines.some((l) => l.includes("history.splice(0, history.length, ...(await memoryImportVcaHistory("))).toBe(true);
  });
  it("memoryImportAllow só tira linhas do recurso nos arquivos da lista", () => {
    const v = [
      "supabase/functions/creative-router/index.ts: linha nova fora do x: const memoryImportMsg = 1",
      "supabase/functions/creative-router/index.ts: linha nova fora do x: const outra = 1",
      "supabase/functions/_shared/chatAgent.ts: linha nova fora do x: const memoryImportMsg = 1",
      "supabase/functions/creative-router/index.ts: linha existente removida/alterada: const memoryImportMsg = 1",
    ];
    expect(memoryImportAllow([...v])).toEqual([v[1], v[2], v[3]]);
  });
});
