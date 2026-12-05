import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));

import { domainsTabSearch, initialDomainsTab } from "@/lib/entri";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("/domains keeps the open tab in ?tab=", () => {
  it("reads the initial tab from ?tab= (unknown value = page default)", () => {
    expect(initialDomainsTab(new URLSearchParams("tab=mine").get("tab"))).toBe("mine");
    expect(initialDomainsTab(new URLSearchParams("tab=DNS").get("tab"))).toBe("dns");
    expect(initialDomainsTab(new URLSearchParams("tab=nope").get("tab"))).toBeNull();
    expect(initialDomainsTab(new URLSearchParams("").get("tab"))).toBeNull();
  });

  it("sets tab= when switching tabs, once, and keeps unrelated params", () => {
    expect(domainsTabSearch("", "mine").toString()).toBe("tab=mine");
    expect(domainsTabSearch("tab=buy", "transfer").toString()).toBe("tab=transfer");
    expect(domainsTabSearch("?tab=buy&tab=mine&utm_source=chat", "dns").toString()).toBe("utm_source=chat&tab=dns");
    expect(domainsTabSearch(new URLSearchParams("ref=x&tab=buy"), "buy").getAll("tab")).toEqual(["buy"]);
  });

  it("drops the one-shot domain= and result= so a reload never replays a search or purchase", () => {
    const next = domainsTabSearch("tab=buy&domain=a.com&domain=a.com&result=success", "mine");
    expect(next.has("domain")).toBe(false);
    expect(next.has("result")).toBe(false);
    expect(next.toString()).toBe("tab=mine");
  });

  it("removes tab= for an unknown tab instead of writing junk", () => {
    expect(domainsTabSearch("tab=buy&ref=x", "bogus").toString()).toBe("ref=x");
  });

  it("DomainsPage writes tab changes with replace (not push) and keeps Entri return + auto-search", () => {
    const page = read("src/pages/DomainsPage.tsx");
    expect(page).toContain("onValueChange={changeTab}");
    expect(page).toContain("setParams((prev) => domainsTabSearch(prev, value), { replace: true })");
    expect(page).toContain('onShowMine={() => changeTab("mine")}');
    expect(page).toContain('initialDomainsTab(params.get("tab"))');
    expect(page).toContain("isEntriSuccessReturn(params)");
    expect(page).toContain("Opened from Vertal Chat with ?domain=: search right away.");
  });
});
