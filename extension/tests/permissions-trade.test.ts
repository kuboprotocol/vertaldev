import { describe, expect, it } from "vitest";
import { decideAccess, loadPolicies, setPolicy } from "../src/lib/permissions";
import { detectDexContext, feePercent, MAINNET_REQUEST, proposalView, shortAddress, suggestionFromContext } from "../src/lib/trade";
import type { KV } from "../src/lib/auth";

const memKV = (): KV => {
  const m = new Map<string, unknown>();
  return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); }, remove: async (k) => { m.delete(k); } };
};

describe("permissão por site", () => {
  it("pergunta, lembra 'sempre' e 'nunca', e 'só desta vez' vale até liberar", async () => {
    const kv = memKV();
    expect(decideAccess("https://example.com/a", await loadPolicies(kv), new Set()).kind).toBe("ask");
    await setPolicy(kv, "https://example.com", "always");
    expect(decideAccess("https://example.com/b", await loadPolicies(kv), new Set()).kind).toBe("granted");
    await setPolicy(kv, "https://example.com", "never");
    expect(decideAccess("https://example.com/b", await loadPolicies(kv), new Set()).kind).toBe("denied");
    await setPolicy(kv, "https://example.com", null);
    const d = decideAccess("https://example.com/c", await loadPolicies(kv), new Set(["https://example.com"]));
    expect(d.kind === "granted" && d.scope).toBe("once");
  });
  it("site sensível é bloqueado mesmo com 'sempre'", async () => {
    const kv = memKV();
    await setPolicy(kv, "https://www.itau.com.br", "always");
    expect(decideAccess("https://www.itau.com.br/", await loadPolicies(kv), new Set()).kind).toBe("blocked");
    expect(decideAccess("chrome://extensions", {}, new Set()).kind).toBe("unsupported");
  });
});

describe("trade a partir da página", () => {
  it("lê Jupiter como Solana mainnet e sugere o equivalente na devnet sem inventar valor", () => {
    const c = detectDexContext("https://jup.ag/swap/SOL-USDC", "Swap SOL to USDC | Jupiter", "You're selling SOL / USDC");
    expect(c).toMatchObject({ venue: "Jupiter", network: "solana", mainnet: true, pair: { base: "SOL", quote: "USDC" } });
    expect(suggestionFromContext(c, "pt")).toBe("comprar USDC com … SOL na devnet");
  });
  it("página de testnet não é marcada como mainnet", () => {
    const c = detectDexContext("https://example.com/faucet", "Base Sepolia faucet", "Get testnet ETH on Base Sepolia");
    expect(c.mainnet).toBe(false);
    expect(c.network).toBe("base");
  });
  it("pedido de mainnet é recusado antes de sair da extensão", () => {
    expect(MAINNET_REQUEST.test("compra 1 SOL na mainnet")).toBe(true);
    expect(MAINNET_REQUEST.test("compra com dinheiro real")).toBe(true);
    expect(MAINNET_REQUEST.test("comprar USDC com 0,1 SOL na devnet")).toBe(false);
  });
  it("normaliza a proposta do trade_ai sem inventar campos", () => {
    const v = proposalView({ id: "p1", state: "awaiting_approval", chain: "solana-devnet", side: "buy", asset: "USDC", amount_in: "0.1", expires_at: "2026-12-09T15:00:00Z", costs: { totalCostUsd: 0.05, tradeValueUsd: 20, estimatedReceived: "19.9 USDC" }, risk: { allowed: true, score: 80, vetoes: [], warnings: ["single_source"] } });
    expect(v).toMatchObject({ id: "p1", amount: "0.1", totalCostUsd: 0.05, receive: "19.9 USDC", riskScore: 80, warnings: ["single_source"] });
    expect(proposalView({ id: "p2" })).toMatchObject({ totalCostUsd: null, riskScore: null, receive: null });
    expect(proposalView(null)).toBeNull();
  });
  it("taxa Vertal no cartão: 0,10%, cobrada nesta transação → carteira, ou o motivo (nada inventado)", () => {
    const charged = proposalView({ id: "f1", state: "awaiting_approval", costs: { vertalFeeBps: 10, vertalFeeUsd: 0.02, vertalFeeCollected: true, feeLeg: { recipient: "0x9b3ac4Ac787Da2FeeB2Dc6D70378970659f6Bc5A", amountBase: "10000000000000", bps: 10 }, feeOffReason: null } });
    expect(charged).toMatchObject({ feeBps: 10, feeUsd: 0.02, feeCharged: true, feeRecipient: "0x9b3ac4Ac787Da2FeeB2Dc6D70378970659f6Bc5A", feeOffReason: null });
    const off = proposalView({ id: "f2", state: "awaiting_approval", costs: { vertalFeeBps: 10, vertalFeeUsd: 0.01, vertalFeeCollected: false, feeLeg: null, feeOffReason: "recipient_not_activated" } });
    expect(off).toMatchObject({ feeCharged: false, feeRecipient: null, feeOffReason: "recipient_not_activated" });
    // "cobrada" sem destinatário válido nunca aparece como cobrada
    expect(proposalView({ id: "f3", costs: { vertalFeeCollected: true, feeLeg: { recipient: "<script>" } } })).toMatchObject({ feeCharged: false, feeRecipient: null });
    expect(proposalView({ id: "f4" })).toMatchObject({ feeBps: null, feeUsd: null, feeCharged: false, feeOffReason: null });
    expect(feePercent(10, "pt")).toBe("0,10%");
    expect(feePercent(10, "en")).toBe("0.10%");
    expect(feePercent(null, "es")).toBe("0,10%");
    expect(shortAddress("0x9b3ac4Ac787Da2FeeB2Dc6D70378970659f6Bc5A")).toBe("0x9b3a…6Bc5A");
  });
});
