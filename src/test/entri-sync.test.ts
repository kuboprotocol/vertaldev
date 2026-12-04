import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { planSync, sellDomainsUrl, tldOf } from "../../supabase/functions/entri-token/sync";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const USER = "11111111-2222-3333-4444-555555555555";

describe("Entri purchases → Mine (entri-token sync)", () => {
  it("lists only this user's purchases", () => {
    const url = new URL(sellDomainsUrl(USER));
    expect(url.origin + url.pathname).toBe("https://api.goentri.com/sell/domains");
    expect(url.searchParams.get("userId")).toBe(USER);
    expect(url.searchParams.get("limit")).toBe("100");
  });

  it("inserts missing domains as pending and ignores other users and junk", () => {
    const plan = planSync(
      USER,
      [
        { domain: "VertalCompany.com", userId: USER, provider: "GODADDY", purchaseId: "p1", purchaseDate: "2026-12-04 20:40:00" },
        { domain: "vertalcompany.com", userId: USER, purchaseId: "p1-dup" },
        { domain: "someoneelse.com", userId: "other" },
        { domain: "not a domain", userId: USER },
      ],
      [],
    );
    expect(plan.domains).toEqual(["vertalcompany.com"]);
    expect(plan.inserts).toHaveLength(1);
    expect(plan.inserts[0]).toMatchObject({
      user_id: USER, domain_name: "vertalcompany.com", tld: "com", source: "purchase", status: "pending", credits_spent: 0,
      metadata: { via: "entri", registrar: "godaddy", entri_purchase_id: "p1", confirmed_by_entri: true },
    });
    expect(plan.confirms).toEqual([]);
  });

  it("confirms rows the browser saved, and leaves other rows alone", () => {
    const plan = planSync(
      USER,
      [{ domain: "a.com.br", userId: USER, purchaseId: "p2" }, { domain: "b.com", userId: USER }],
      [
        { id: "r1", domain_name: "a.com.br", metadata: { via: "entri", job_id: "j" } },
        { id: "r2", domain_name: "b.com", metadata: { via: "ionos" } },
      ],
    );
    expect(plan.inserts).toEqual([]);
    expect(plan.confirms).toEqual([{ id: "r1", metadata: expect.objectContaining({ job_id: "j", confirmed_by_entri: true, entri_purchase_id: "p2" }) }]);
    expect(tldOf("a.com.br")).toBe("com.br");
  });

  it("entri-token keeps the plain token path and adds the sync action", () => {
    const src = read("supabase/functions/entri-token/index.ts");
    expect(src).toContain('if (action !== "sync") return json({ token });');
    expect(src).toContain("planSync(user.id, items, existing ?? [])");
    expect(src).not.toMatch(/console\.(log|error)\([^)]*secret\b/);
  });
});

describe("Login keeps the domain purchase link", () => {
  it("/auth and the GitHub callback allow /domains as a redirect", () => {
    expect(read("src/pages/AuthPage.tsx")).toContain("'/domains',");
    expect(read("supabase/functions/github-signin-callback/index.ts")).toContain("'/domains'");
  });

  it("the Buy tab passes userId and Brazilian locale, and handles result=success", () => {
    const page = read("src/pages/DomainsPage.tsx");
    expect(page).toContain("userId: auth?.user?.id");
    expect(page).toContain("locale: entriLocale()");
    expect(page).toContain("isEntriSuccessReturn(params)");
    expect(page).toContain("syncEntriPurchases()");
  });
});
