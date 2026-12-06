// Vertal Dev · Importar memória: cliente (flag de build, textos pt/en/es, limpeza da edição).
import { describe, expect, it } from "vitest";
import { MEMORY_SECTIONS, cleanEdited, emptySections, isMemoryImportEnabled, MEMORY_IMPORT_ROUTE, MEMORY_IMPORT_ROUTE_EN } from "../lib/memoryImport/client";
import { MEMORY_UI, fill, memoryUiLang } from "../lib/memoryImport/i18n";
import { MEMORY_SECTIONS as SERVER_SECTIONS } from "../../supabase/functions/_shared/memoryImport/core";

describe("flag de build", () => {
  it("desligada por padrão; liga só com VITE_VERTAL_MEMORY_IMPORT=true", () => {
    expect(isMemoryImportEnabled({})).toBe(false);
    expect(isMemoryImportEnabled({ VITE_VERTAL_MEMORY_IMPORT: "false" })).toBe(false);
    expect(isMemoryImportEnabled({ VITE_VERTAL_MEMORY_IMPORT: "true" })).toBe(true);
    expect(MEMORY_IMPORT_ROUTE).toBe("/configuracoes/memoria");
    expect(MEMORY_IMPORT_ROUTE_EN).toBe("/settings/memory");
  });
});

describe("textos da tela", () => {
  it("pt, en e es têm as mesmas chaves e as 7 seções do servidor", () => {
    expect([...MEMORY_SECTIONS]).toEqual([...SERVER_SECTIONS]);
    const keys = Object.keys(MEMORY_UI.pt).sort();
    for (const l of ["en", "es"] as const) expect(Object.keys(MEMORY_UI[l]).sort()).toEqual(keys);
    for (const l of ["pt", "en", "es"] as const) {
      for (const s of MEMORY_SECTIONS) expect(MEMORY_UI[l].sections[s].length).toBeGreaterThan(2);
      for (const v of Object.values(MEMORY_UI[l])) if (typeof v === "string") expect(v.trim().length).toBeGreaterThan(0);
    }
  });
  it("uma linha simples sobre a biblioteca, sem caixa de consentimento nova", () => {
    expect(MEMORY_UI.pt.libraryLine).toBe("Sua memória também vai para a sua biblioteca do Vertal.");
    expect(MEMORY_UI.en.libraryLine).toBe("Your memory also goes to your Vertal library.");
    expect(Object.keys(MEMORY_UI.pt).some((k) => /consent/i.test(k))).toBe(false);
  });
  it("sem nome de modelo de terceiros na tela (só os nomes dos chats nas instruções)", () => {
    const models = /\b(gpt-?\d|claude[- ]?\d|sonnet|opus|haiku|gemini[- ]?\d|deepseek[- ]?(v\d|r\d|chat)|llama|mistral|qwen|kimi)\b/i;
    for (const l of ["pt", "en", "es"] as const) expect(models.test(JSON.stringify(MEMORY_UI[l]))).toBe(false);
  });
  it("idioma: pt/es/en com pt como padrão", () => {
    expect(memoryUiLang("pt-BR")).toBe("pt");
    expect(memoryUiLang("es-419")).toBe("es");
    expect(memoryUiLang("de")).toBe("en");
    expect(memoryUiLang(null)).toBe("pt");
    expect(fill(MEMORY_UI.pt.doneItems, { n: 12 })).toBe("Pronto. 12 informações importadas.");
  });
});

describe("edição", () => {
  it("tira linhas vazias e respeita o limite por seção", () => {
    const e = emptySections();
    e.who = ["  Laércio ", "", "   "];
    e.skills = Array.from({ length: 20 }, (_, i) => `skill ${i}`);
    const out = cleanEdited(e, 15);
    expect(out.who).toEqual(["Laércio"]);
    expect(out.skills).toHaveLength(15);
    expect(Object.keys(out)).toEqual([...MEMORY_SECTIONS]);
  });
});
