import { describe, expect, it } from "vitest";
import { detectLang, STRINGS } from "../src/i18n";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("idiomas", () => {
  it("pt, en e es têm as mesmas chaves, sem texto vazio", () => {
    const keys = Object.keys(STRINGS.pt).sort();
    for (const l of ["en", "es"] as const) {
      expect(Object.keys(STRINGS[l]).sort()).toEqual(keys);
      for (const k of keys) expect((STRINGS[l] as Record<string, string>)[k].trim(), `${l}.${k}`).not.toBe("");
    }
  });
  it("detecta o idioma do navegador", () => {
    expect(detectLang("pt-BR")).toBe("pt");
    expect(detectLang("en-US")).toBe("en");
    expect(detectLang("es-MX")).toBe("es");
    expect(detectLang(undefined)).toBe("pt");
  });
  it("_locales da loja existem nos três idiomas", () => {
    for (const l of ["en", "pt_BR", "es"]) {
      const m = JSON.parse(readFileSync(join(__dirname, "../public/_locales", l, "messages.json"), "utf8"));
      expect(m.extName.message).toBe("Vertal Chat");
      expect(m.extDescription.message.length).toBeLessThanOrEqual(132);
    }
  });
});
