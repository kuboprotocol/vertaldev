// Entri Sell → kubo_domains reconciliation, used by entri-token { action: "sync" }.
//
// Why: the browser only learns about a purchase from Entri's onSuccess event. When the
// GoDaddy popup closes on a blank page, or Entri's "Finish" reloads /domains, that event
// is lost and the domain never shows under Mine. Entri keeps the purchase with the userId
// we pass in the purchaseDomain config, so the server can read it back:
//   GET https://api.goentri.com/sell/domains?userId=…   (token minted with product "sell")
//   https://developers.entri.com/sell/sdk#list-purchased-domains
//
// Kept free of Deno/npm imports so it can be unit-tested with Vitest.

export const ENTRI_SELL_DOMAINS_URL = "https://api.goentri.com/sell/domains";

export type EntriSellDomain = {
  purchaseId?: string;
  domain?: string;
  userId?: string;
  purchaseDate?: string;
  status?: string;
  provider?: string;
};

export type ExistingDomainRow = { id: string; domain_name: string; metadata: Record<string, unknown> | null };

export type SyncPlan = {
  /** Every domain Entri says this user bought (lowercase, deduped). */
  domains: string[];
  /** Rows to insert (missing under Mine). */
  inserts: Array<{
    user_id: string; domain_name: string; tld: string; source: "purchase"; status: "pending";
    credits_spent: 0; metadata: Record<string, unknown>;
  }>;
  /** Existing Entri rows to mark as confirmed by Entri. */
  confirms: Array<{ id: string; metadata: Record<string, unknown> }>;
};

export function tldOf(d: string): string {
  const parts = d.toLowerCase().split(".");
  if (parts.length >= 3 && parts[parts.length - 2] === "com" && parts[parts.length - 1] === "br") return "com.br";
  return parts[parts.length - 1] ?? "com";
}

/** Build the list URL for one user. */
export function sellDomainsUrl(userId: string, page = 0): string {
  const q = new URLSearchParams({ userId, page: String(page), limit: "100" });
  return `${ENTRI_SELL_DOMAINS_URL}?${q.toString()}`;
}

/**
 * Decide what to write. Only items whose userId matches the signed-in user are used,
 * even though the request already filters by userId.
 */
export function planSync(userId: string, items: EntriSellDomain[], existing: ExistingDomainRow[]): SyncPlan {
  const byName = new Map(existing.map((r) => [r.domain_name.toLowerCase(), r]));
  const seen = new Map<string, EntriSellDomain>();
  for (const it of items) {
    const name = String(it.domain ?? "").trim().toLowerCase();
    if (!name || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) continue;
    if (String(it.userId ?? "") !== userId) continue;
    if (!seen.has(name)) seen.set(name, it);
  }
  const plan: SyncPlan = { domains: [...seen.keys()], inserts: [], confirms: [] };
  for (const [name, it] of seen) {
    const entri = {
      via: "entri",
      registrar: String(it.provider ?? "godaddy").toLowerCase(),
      entri_purchase_id: it.purchaseId ?? null,
      entri_purchase_date: it.purchaseDate ?? null,
      confirmed_by_entri: true,
    };
    const row = byName.get(name);
    if (!row) {
      plan.inserts.push({
        user_id: userId, domain_name: name, tld: tldOf(name), source: "purchase", status: "pending",
        credits_spent: 0, metadata: entri,
      });
    } else {
      const meta = row.metadata ?? {};
      if (meta.via === "entri" && meta.confirmed_by_entri !== true) {
        plan.confirms.push({ id: row.id, metadata: { ...meta, ...entri } });
      }
    }
  }
  return plan;
}
