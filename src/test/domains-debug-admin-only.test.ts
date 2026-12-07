import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));

import { ADMIN_ONLY_DOMAINS_TABS, initialDomainsTab, visibleDomainsTab } from "@/lib/entri";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

// Bug (2026-12-07, lançamento): a aba Debug de /domains (logs internos do IONOS) aparecia
// para todo usuário, e /creative mostrava o controle "Simulate failure" para todos.
describe("/domains Debug tab is admin-only", () => {
  it("?tab=debug opens Debug only for admins; everyone else gets the page default", () => {
    expect(ADMIN_ONLY_DOMAINS_TABS).toContain("debug");
    expect(visibleDomainsTab("debug", true)).toBe("debug");
    expect(visibleDomainsTab("debug", false)).toBeNull();
    expect(visibleDomainsTab("DEBUG", false)).toBeNull();
  });

  it("other tabs behave the same for admins and non-admins", () => {
    for (const t of ["mine", "buy", "transfer", "connect", "dns"]) {
      expect(visibleDomainsTab(t, false)).toBe(t);
      expect(visibleDomainsTab(t, true)).toBe(t);
    }
    expect(visibleDomainsTab("nope", true)).toBeNull();
    expect(visibleDomainsTab(null, false)).toBeNull();
    // ?tab= parsing itself is unchanged (links from Vertal Chat keep working).
    expect(initialDomainsTab("debug")).toBe("debug");
  });

  it("DomainsPage renders the Debug trigger and content only for admins and uses visibleDomainsTab", () => {
    const src = read("src/pages/DomainsPage.tsx");
    expect(src).toMatch(/const \{ isAdmin \} = useAuth\(\)/);
    expect(src).toMatch(/visibleDomainsTab\(tab, isAdmin\)/);
    expect(src).toMatch(/\{isAdmin && <TabsTrigger value="debug">/);
    expect(src).toMatch(/\{isAdmin && <TabsContent value="debug">/);
    expect(src).not.toMatch(/^\s*<TabsTrigger value="debug">/m);
  });
});

describe("/creative 'Simulate failure' is admin-only", () => {
  it("the control is wrapped in isAdmin and the simulated failures never fire for non-admins", () => {
    const src = read("src/pages/CreativePage.tsx");
    expect(src).toMatch(/const \{ user, isAdmin \} = useAuth\(\)/);
    const label = src.indexOf("Simulate failure");
    const guard = src.lastIndexOf("{isAdmin && (", label);
    expect(guard).toBeGreaterThan(-1);
    expect(label - guard).toBeLessThan(400);
    expect(src).toContain('isAdmin && simulationMode === "selection"');
    expect(src).toContain('isAdmin && simulationMode === "execution"');
    expect(src).not.toMatch(/if \(simulationMode === /);
  });
});

describe("Vertal AI connector points to the real keys page", () => {
  it("no user-facing '/keys' route (it does not exist); keys live in /vertal-code-ai", () => {
    const src = read("supabase/functions/_shared/vertalAiConnector.ts");
    expect(src).not.toMatch(/em \/keys/);
    expect(src).not.toContain('connectPath: "/keys"');
    expect(src).toContain('connectPath: "/vertal-code-ai"');
    expect(src).toContain("Revogue em /vertal-code-ai.");
  });
});
