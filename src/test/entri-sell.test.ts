import { describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) } },
}));

import { ENTRI_APPLICATION_IDS, entriApplicationId, entriLocale, fetchEntriToken, normalizeDomainQuery } from "@/lib/entri";

describe("Entri Sell helpers", () => {
  it("uses the public Entri application IDs", () => {
    expect(ENTRI_APPLICATION_IDS).toEqual({
      production: "vertal_dev",
      staging: "vertal_dev_staging",
      development: "vertal_dev_dev",
    });
    expect(Object.values(ENTRI_APPLICATION_IDS)).toContain(entriApplicationId());
  });

  it("opens the flow in Portuguese for pt users and English otherwise", () => {
    expect(entriLocale("pt-BR")).toBe("pt");
    expect(entriLocale("pt")).toBe("pt");
    expect(entriLocale("en-US")).toBe("en");
    expect(entriLocale("es-ES")).toBe("en");
  });

  it("cleans what the user typed before prefilling it", () => {
    expect(normalizeDomainQuery("  https://www.MyBrand.com/path ")).toBe("mybrand.com");
    expect(normalizeDomainQuery("mybrand")).toBe("mybrand");
    expect(normalizeDomainQuery("")).toBeUndefined();
    expect(normalizeDomainQuery("bad name!")).toBeUndefined();
  });

  it("gets the token from the entri-token edge function, never a secret", async () => {
    invoke.mockResolvedValueOnce({ data: { token: "jwt" }, error: null });
    await expect(fetchEntriToken()).resolves.toBe("jwt");
    expect(invoke).toHaveBeenCalledWith("entri-token", { body: {} });

    invoke.mockResolvedValueOnce({ data: { error: "entri_not_configured" }, error: null });
    await expect(fetchEntriToken()).rejects.toThrow("entri_not_configured");
  });
});
