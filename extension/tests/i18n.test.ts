import { describe, expect, it } from "vitest";
import { detectLang, STRINGS } from "../src/i18n";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("idiomas", () => {
  it("pt, en e es têm as mesmas chaves, sem texto vazio", () => {
    const keys = Object.keys(STRINGS.pt).sort();
    for (const l of ["en", "es"] as const) {
      expect(Object.keys(STRINGS[l]).sort()).toEqual(keys);
      for (const k of keys) {
        const v = (STRINGS[l] as Record<string, unknown>)[k];
        if (typeof v === "string") { expect(v.trim(), `${l}.${k}`).not.toBe(""); continue; }
        // mapas (motivos da taxa): mesmas chaves nos três idiomas, nenhum texto vazio
        const ptMap = (STRINGS.pt as Record<string, unknown>)[k] as Record<string, string>;
        expect(Object.keys(v as Record<string, string>).sort(), `${l}.${k}`).toEqual(Object.keys(ptMap).sort());
        for (const [kk, vv] of Object.entries(v as Record<string, string>)) expect(vv.trim(), `${l}.${k}.${kk}`).not.toBe("");
      }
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
  it("0.1.2: texto antigo de taxa desligada sumiu; a taxa de 0,10% na testnet é explicada nos três idiomas", () => {
    expect(STRINGS.en.tradeTestnetOnly).not.toMatch(/fee collection are off/i);
    expect(STRINGS.pt.tradeTestnetOnly).not.toMatch(/cobrança de taxa estão desligados/i);
    expect(STRINGS.es.tradeTestnetOnly).not.toMatch(/cobro de comisión están apagados/i);
    expect(STRINGS.pt.tradeTestnetOnly).toContain("0,10%");
    expect(STRINGS.en.tradeTestnetOnly).toContain("0.10%");
    expect(STRINGS.es.tradeTestnetOnly).toContain("0,10%");
    for (const l of ["pt", "en", "es"] as const) expect(STRINGS[l].tradeFee).toContain("{pct}");
  });
});
