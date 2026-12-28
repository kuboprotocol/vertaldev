// PICUCHO_OPEN (2026-12-14): VERTAL_PICUCHO_OPEN="all" abre o Picucho para todas as contas, sem ligar o Chat Plus para elas.
import { describe, expect, it } from "vitest";
import { isChatPlusEnabled, isPicuchoEnabled, isPicuchoListed, isPicuchoOpenAll } from "../../supabase/functions/_shared/picucho/config";

const base = { VERTAL_PICUCHO_ENABLED: "true", VERTAL_PICUCHO_USER_IDS: "listed-1", VERTAL_PICUCHO_CHAT_PLUS: "true" };
describe("Picucho aberto a todos", () => {
  it("sem OPEN: só a lista", () => {
    expect(isPicuchoEnabled(base, "listed-1")).toBe(true);
    expect(isPicuchoEnabled(base, "other")).toBe(false);
  });
  it("OPEN=all: todos entram; Chat Plus segue só a lista", () => {
    const e = { ...base, VERTAL_PICUCHO_OPEN: "all" };
    expect(isPicuchoOpenAll(e)).toBe(true);
    expect(isPicuchoEnabled(e, "other")).toBe(true);
    expect(isPicuchoListed(e, "other")).toBe(false);
    expect(isChatPlusEnabled(e, "other")).toBe(false);
    expect(isChatPlusEnabled(e, "listed-1")).toBe(true);
    expect(isPicuchoEnabled(e, null)).toBe(false);
  });
  it("Picucho desligado vence o OPEN", () => {
    expect(isPicuchoEnabled({ ...base, VERTAL_PICUCHO_ENABLED: "false", VERTAL_PICUCHO_OPEN: "all" }, "other")).toBe(false);
  });
});
