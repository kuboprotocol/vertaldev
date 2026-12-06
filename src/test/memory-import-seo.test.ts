// Vertal Dev · Importar memória: páginas públicas de SEO (en + pt-BR).
import { describe, expect, it } from "vitest";
import { MEMORY_IMPORT_DOCS, MEMORY_IMPORT_DOCS_PATHS, isMemoryImportSeoEnabled, memoryImportDocsLive } from "../config/memoryImportDocs";
import { memoryImportDocsFile, memoryImportDocsUrls, renderMemoryImportDocsPage, renderMemoryImportDocsPages } from "../../vite-plugins/memoryImportDocs";
import { DESCRIPTION_MAX, TITLE_MAX } from "../config/seo";

describe("Importar memória · SEO", () => {
  it("en (x-default) e pt-BR, com caminhos estáveis e arquivos .html", () => {
    expect(MEMORY_IMPORT_DOCS_PATHS).toEqual({ en: "/docs/import-memory-from-chatgpt-claude", "pt-BR": "/docs/importar-memoria-do-chatgpt-claude" });
    const pages = renderMemoryImportDocsPages({ origin: "https://vertal.dev" });
    expect([...pages.keys()]).toEqual(["docs/import-memory-from-chatgpt-claude.html", "docs/importar-memoria-do-chatgpt-claude.html"]);
    expect(memoryImportDocsUrls("https://vertal.dev")).toEqual(["https://vertal.dev/docs/import-memory-from-chatgpt-claude", "https://vertal.dev/docs/importar-memoria-do-chatgpt-claude"]);
    expect(memoryImportDocsFile(MEMORY_IMPORT_DOCS[1])).toBe("docs/importar-memoria-do-chatgpt-claude.html");
  });
  it("texto inteiro no HTML, canonical, hreflang, JSON-LD e quem procura 'import memory from ChatGPT/Claude' acha", () => {
    for (const c of MEMORY_IMPORT_DOCS) {
      const html = renderMemoryImportDocsPage(c, { origin: "https://vertal.dev" });
      expect(html).toContain(`<link rel="canonical" href="https://vertal.dev${c.path}" />`);
      expect(html).toContain('hreflang="x-default" href="https://vertal.dev/docs/import-memory-from-chatgpt-claude"');
      expect(html).toContain('"@type":"HowTo"');
      expect(html).toContain('"@type":"FAQPage"');
      expect(html).toMatch(/ChatGPT/);
      expect(html).toMatch(/Claude/);
      expect(html).not.toMatch(/<script src=/);
      expect(c.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    }
    expect(MEMORY_IMPORT_DOCS[0].title.toLowerCase()).toContain("import your memory from chatgpt");
    expect(MEMORY_IMPORT_DOCS[1].title.toLowerCase()).toContain("importar memória do chatgpt");
    const title = /<title>(.*?)<\/title>/.exec(renderMemoryImportDocsPage(MEMORY_IMPORT_DOCS[0]))![1];
    expect(title.length).toBeLessThanOrEqual(TITLE_MAX);
  });
  it("selo Em breve até VITE_VERTAL_MEMORY_IMPORT_PUBLIC; interruptor VERTAL_MEMORY_IMPORT_SEO", () => {
    expect(renderMemoryImportDocsPage(MEMORY_IMPORT_DOCS[1], { live: false })).toContain("Em breve");
    expect(renderMemoryImportDocsPage(MEMORY_IMPORT_DOCS[1], { live: true })).toContain(">Disponível<");
    expect(renderMemoryImportDocsPage(MEMORY_IMPORT_DOCS[0], { live: false })).toContain("Coming soon");
    expect(memoryImportDocsLive({})).toBe(false);
    expect(memoryImportDocsLive({ VITE_VERTAL_MEMORY_IMPORT_PUBLIC: "true" })).toBe(true);
    expect(isMemoryImportSeoEnabled({})).toBe(true);
    expect(isMemoryImportSeoEnabled({ VERTAL_MEMORY_IMPORT_SEO: "false" })).toBe(false);
  });
  it("nunca promete o que não é verdade: sem 'grátis para sempre', sem nome de modelo", () => {
    const all = JSON.stringify(MEMORY_IMPORT_DOCS);
    expect(all).not.toMatch(/gpt-?\d|claude[- ]?\d|sonnet|opus|gemini[- ]?\d/i);
    expect(all).not.toMatch(/forever|para sempre/i);
  });
});
