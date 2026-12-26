import { describe, expect, it } from "vitest";
import { humanError, rejectionReasons, simulationReason, WALLET_PATH } from "../src/lib/messages";
import { renderMarkdown, safeUrl } from "../src/lib/markdown";
import { proposalView } from "../src/lib/trade";

const CODE_LIKE = /\b[a-z]+(_[a-z0-9]+)+\b/;

describe("1) erros do servidor viram frases claras", () => {
  it("wallet_not_connected pede para conectar a carteira e traz o botão para vertal.dev/trade?tab=wallet (pt/en/es)", () => {
    for (const lang of ["pt", "en", "es"] as const) {
      const h = humanError("wallet_not_connected", lang);
      expect(h.text).not.toMatch(/wallet_not_connected/);
      expect(h.text).not.toMatch(CODE_LIKE);
      expect(h.action?.path).toBe(WALLET_PATH);
      expect(h.action?.label).toMatch(/vertal\.dev/);
    }
    expect(humanError("wallet_not_connected", "pt").text).toMatch(/Conecte a sua carteira/);
    expect(WALLET_PATH).toBe("/trade?tab=wallet");
  });
  it("códigos conhecidos e desconhecidos nunca aparecem crus no texto principal", () => {
    const codes = ["mainnet_blocked", "kill_switch_on", "price_unavailable", "no_route", "daily_limit_reached", "quote_expired_requote", "migration_pending", "network_error", "insufficient_credits", "rate_limit_minute", "invalid_token", "algo_que_nao_existe_ainda", "", undefined];
    for (const lang of ["pt", "en", "es"] as const) {
      for (const c of codes) {
        const h = humanError(c, lang);
        expect(h.text.length).toBeGreaterThan(10);
        expect(h.text).not.toMatch(CODE_LIKE);
        if (c) expect(h.text).not.toContain(c);
      }
    }
    expect(humanError("insufficient_credits", "pt").action?.path).toBe("/pricing");
    expect(humanError("invalid_token", "pt").text).toMatch(/sessão expirou/);
  });
});

describe("2) proposta recusada mostra o porquê", () => {
  it("vetos de risco viram razões simples", () => {
    const v = proposalView({ id: "p1", state: "rejected", chain: "solana-devnet", side: "buy", asset: "USDC", amount_in: "5", risk: { allowed: false, score: 40, vetoes: ["over_max_trade", "spread_too_wide"], warnings: [] }, simulation: {} });
    const r = rejectionReasons(v, "pt")!;
    expect(r.title).toMatch(/controle de risco/);
    expect(r.reasons).toEqual(["O valor passa do máximo por operação", "A diferença entre compra e venda (spread) está larga demais"]);
  });
  it("falta de SOL de devnet para taxa (simulação) aparece em palavras", () => {
    const v = proposalView({ id: "p2", state: "rejected", chain: "solana-devnet", side: "buy", asset: "USDC", amount_in: "0.05", risk: { allowed: true, vetoes: [] }, simulation: { ok: false, error: '"InsufficientFundsForFee"' } });
    const r = rejectionReasons(v, "pt")!;
    expect(r.title).toMatch(/simulação/);
    expect(r.reasons[0]).toMatch(/taxa da rede/);
    expect(rejectionReasons(v, "en")!.reasons[0]).toMatch(/network fee/);
    // erros reais vistos em produção (2026-12-09): Solana devnet sem SOL e Base Sepolia sem ETH
    expect(simulationReason('"InvalidAccountForFee"', "pt")).toMatch(/taxa da rede/);
    expect(simulationReason("rpc_error:EVM error: OutOfFunds", "pt")).toMatch(/taxa da rede/);
    expect(simulationReason('"AccountNotFound"', "pt")).toMatch(/ainda não existe nesta testnet/);
    expect(simulationReason("insufficient funds for gas * price + value", "es")).toMatch(/comisión de la red/);
    expect(simulationReason('{"InstructionError":[2,{"Custom":6001}]}', "pt")).toMatch(/revertida/);
    expect(simulationReason("qualquer coisa", "pt")).toBe("a simulação da transação falhou");
  });
  it("mainnet recusada e veto desconhecido têm texto claro; proposta boa não mostra recusa", () => {
    const m = proposalView({ id: "p3", state: "rejected", risk: { allowed: false, vetoes: ["mainnet_blocked_phase1", "regra_nova_xyz"] } });
    const r = rejectionReasons(m, "pt")!;
    expect(r.reasons[0]).toMatch(/dinheiro real/);
    expect(r.reasons[1]).toMatch(/regra de segurança/);
    for (const t of r.reasons) expect(t).not.toMatch(CODE_LIKE);
    expect(rejectionReasons(proposalView({ id: "ok", state: "awaiting_approval", risk: { allowed: true, vetoes: [] }, simulation: { ok: true } }), "pt")).toBeNull();
    expect(rejectionReasons(proposalView({ id: "x", state: "rejected" }), "pt")!.reasons).toHaveLength(1);
  });
});

describe("3) markdown seguro no painel", () => {
  it("negrito, listas, títulos e código viram HTML (sem ** cru)", () => {
    const h = renderMarkdown("## Resumo\n**Vertal Dev** cria apps.\n\n- um\n- *dois*\n\n1. a\n2. b\n\n`npm i`\n\n```\n<b>x</b>\n```");
    expect(h).toContain("<h4>Resumo</h4>");
    expect(h).toContain("<strong>Vertal Dev</strong>");
    expect(h).toContain("<ul><li>um</li><li><em>dois</em></li></ul>");
    expect(h).toContain("<ol><li>a</li><li>b</li></ol>");
    expect(h).toContain("<code>npm i</code>");
    expect(h).toContain("<pre><code>&lt;b&gt;x&lt;/b&gt;</code></pre>");
    expect(h).not.toContain("**");
  });
  it("tabela vira <table> dentro de caixa com rolagem", () => {
    const h = renderMarkdown("| Ativo | Preço |\n|---|---:|\n| SOL | **US$ 140** |\n| ETH | 3.100 |");
    expect(h).toMatch(/^<div class="md-table"><table><thead><tr><th>Ativo<\/th><th>Preço<\/th><\/tr><\/thead><tbody>/);
    expect(h).toContain("<td><strong>US$ 140</strong></td>");
    expect(h).not.toContain("|---");
  });
  it("HTML do modelo nunca é injetado e links perigosos são recusados", () => {
    const h = renderMarkdown('<script>alert(1)</script> <img src=x onerror="alert(1)"> [clique](javascript:alert(1)) [ok](https://vertal.dev/a?b=1&c=2) https://example.com/x');
    expect(h).not.toMatch(/<script|<img|onerror="|href="javascript/i);
    expect(h).toContain("&lt;script&gt;");
    expect(h).toContain('<a href="https://vertal.dev/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">ok</a>');
    expect(h).toContain('<a href="https://example.com/x" target="_blank" rel="noopener noreferrer">https://example.com/x</a>');
    expect(h).toContain("clique");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("data:text/html,<b>")).toBeNull();
    expect(safeUrl('https://a.com/"onmouseover=')).toBeNull();
  });
  it("renderiza no DOM sem criar script nem atributo de evento", () => {
    const div = document.createElement("div");
    div.innerHTML = renderMarkdown("**a** <svg onload=alert(1)> [x](https://a.com) \n| a | b |\n|--|--|\n| <i>1</i> | 2 |");
    expect(div.querySelectorAll("script, svg, img, iframe, i").length).toBe(0);
    for (const el of Array.from(div.querySelectorAll("*"))) for (const a of Array.from(el.attributes)) expect(a.name.startsWith("on")).toBe(false);
    expect(div.querySelector("a")?.getAttribute("target")).toBe("_blank");
  });
});
