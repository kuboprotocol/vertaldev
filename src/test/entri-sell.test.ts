import { describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) } },
}));

import { ENTRI_APPLICATION_IDS, entriApplicationId, entriLocale, fetchEntriToken, isEntriSuccessReturn, normalizeDomainQuery, purchasedDomainsFromParams, syncEntriPurchases } from "@/lib/entri";

describe("Entri Sell helpers", () => {
  it("uses the public Entri application IDs", () => {
    expect(ENTRI_APPLICATION_IDS).toEqual({
      production: "vertal_dev",
      staging: "vertal_dev_staging",
      development: "vertal_dev_dev",
    });
    expect(Object.values(ENTRI_APPLICATION_IDS)).toContain(entriApplicationId());
  });

  it("opens the flow in Brazilian Portuguese for pt users or a Brazilian time zone, English otherwise", () => {
    expect(entriLocale("pt-BR", "Europe/Lisbon")).toBe("pt-br");
    expect(entriLocale("pt", "UTC")).toBe("pt-br");
    expect(entriLocale("en-US", "America/Sao_Paulo")).toBe("pt-br");
    expect(entriLocale("en-US", "America/New_York")).toBe("en");
    expect(entriLocale("es-ES", "Europe/Madrid")).toBe("en");
  });

  it("reads Entri's return URL: success flag and deduped domains", () => {
    const p = new URLSearchParams("tab=buy&domain=vertalcompany.com&domain=vertalcompany.com&result=success");
    expect(isEntriSuccessReturn(p)).toBe(true);
    expect(purchasedDomainsFromParams(p)).toEqual(["vertalcompany.com"]);
    expect(purchasedDomainsFromParams(new URLSearchParams("domain=a.com,B.com&domain=b.com"))).toEqual(["a.com", "b.com"]);
    expect(purchasedDomainsFromParams(new URLSearchParams("domain=semtld"))).toEqual([]);
    expect(isEntriSuccessReturn(new URLSearchParams("tab=buy&domain=a.com"))).toBe(false);
  });

  it("syncs purchases through entri-token and never throws", async () => {
    invoke.mockResolvedValueOnce({ data: { domains: ["a.com"], added: ["a.com"] }, error: null });
    await expect(syncEntriPurchases()).resolves.toEqual({ domains: ["a.com"], added: ["a.com"] });
    expect(invoke).toHaveBeenLastCalledWith("entri-token", { body: { action: "sync" } });

    invoke.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    await expect(syncEntriPurchases()).resolves.toBeNull();
    invoke.mockRejectedValueOnce(new Error("network"));
    await expect(syncEntriPurchases()).resolves.toBeNull();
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
