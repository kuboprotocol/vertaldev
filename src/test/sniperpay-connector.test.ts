// @vitest-environment node
// Conector nativo SniperPay (Pix e boleto) — flag VERTAL_SNIPERPAY_ENABLED.
// Cobre: configuração/allowlist, formato da chave e modo teste x produção, detecção de app brasileiro,
// estado por pedido (off/pending/active), prompts sem fornecedores, requisitos, arquivos do app,
// webhook (assinatura HMAC-SHA256 base64), Dona Maria Pix (ordem, chave, mapeamento sem migração)
// e engine guard.
import { readFileSync } from "node:fs";
import path from "node:path";
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  SNIPERPAY_DEFAULT_BASE_URL,
  SNIPERPAY_PATHS,
  SNIPERPAY_WEBHOOK_PUBLIC_KEY,
  applySniperPayToRequirements,
  buildSniperPayFiles,
  checkSniperPayKey,
  detectBrazilMarket,
  explicitlyAsksOtherPayment,
  fromDbOrder,
  isSniperPayPath,
  isSniperPayTestKey,
  loadSniperPayConfig,
  resolveSniperPayState,
  sniperpayAllowed,
  sniperpayChatBlock,
  sniperpayFilesFor,
  sniperpayModeFromHint,
  sniperpayPriceLine,
  sniperpayPromptBlock,
  sniperpaySteps,
  sniperpayUrl,
  toDbOrderProvider,
  toDbOrderRef,
  toDbStoreProvider,
  verifySniperPaySignature,
  withSniperPayHint,
  type RequirementLike,
} from "../../supabase/functions/_shared/sniperpay";
import {
  DONA_MARIA_PAYMENT_PROVIDERS,
  checkPaymentKey,
  choosePaymentProvider,
  donaMariaPixBlock,
  isTestKey,
} from "../../supabase/functions/_shared/donaMariaPix";
import { SNIPERPAY_FLAGGED, SNIPERPAY_LINE, sniperpayAllow } from "../../scripts/vertal-code-ai/engine-guard.mjs";

const LAERCIO = "5441b397-7be8-44fc-87e8-8057fdb79a0e";
const OTHER = "11111111-2222-4333-8444-555555555555";
const ON_ALL = { VERTAL_SNIPERPAY_ENABLED: "true", VERTAL_SNIPERPAY_USER_IDS: "*" };
const BR_SHOP = "Crie uma loja de bolos em São Paulo com pagamento por Pix, preços em R$";

describe("configuração", () => {
  it("desligada por padrão", () => {
    const cfg = loadSniperPayConfig({});
    expect(cfg.enabled).toBe(false);
    expect(sniperpayAllowed(cfg, LAERCIO)).toBe(false);
    expect(cfg.baseUrl).toBe(SNIPERPAY_DEFAULT_BASE_URL);
  });
  it("ligada sem lista: só o Laércio; \"*\" = todos", () => {
    const only = loadSniperPayConfig({ VERTAL_SNIPERPAY_ENABLED: "true" });
    expect(sniperpayAllowed(only, LAERCIO)).toBe(true);
    expect(sniperpayAllowed(only, OTHER)).toBe(false);
    const all = loadSniperPayConfig(ON_ALL);
    expect(sniperpayAllowed(all, OTHER)).toBe(true);
    expect(sniperpayAllowed(all, null)).toBe(false);
  });
  it("lê de dentro do VERTAL_GPU_CONFIG (avulso vence) e normaliza a base URL", () => {
    const gpu = JSON.stringify({ VERTAL_SNIPERPAY_ENABLED: true, VERTAL_SNIPERPAY_USER_IDS: [OTHER], VERTAL_SNIPERPAY_BASE_URL: "https://x.example.com/v2/" });
    const cfg = loadSniperPayConfig({ VERTAL_GPU_CONFIG: gpu });
    expect(sniperpayAllowed(cfg, OTHER)).toBe(true);
    expect(sniperpayAllowed(cfg, LAERCIO)).toBe(false);
    expect(cfg.baseUrl).toBe("https://x.example.com");
    expect(sniperpayUrl(cfg, "/transparents/create")).toBe("https://x.example.com/v2/transparents/create");
    expect(sniperpayAllowed(loadSniperPayConfig({ VERTAL_GPU_CONFIG: gpu, VERTAL_SNIPERPAY_ENABLED: "false" }), OTHER)).toBe(false);
    expect(loadSniperPayConfig({ VERTAL_SNIPERPAY_BASE_URL: "http://inseguro" }).baseUrl).toBe(SNIPERPAY_DEFAULT_BASE_URL);
  });
  it("preço para o Dev: Pix R$ 0,99 e boleto R$ 3,49, só quando pago", () => {
    const line = sniperpayPriceLine(loadSniperPayConfig({}));
    expect(line).toContain("Pix R$ 0,99");
    expect(line).toContain("boleto R$ 3,49");
    expect(line).toMatch(/só quando o pagamento é pago/);
  });
});

describe("chave do Dev e modo teste x produção", () => {
  it("formato", () => {
    expect(checkSniperPayKey("sp_test_abcdEFGH1234")).toBe("ok");
    expect(checkSniperPayKey("sp_live_abcdEFGH1234")).toBe("ok");
    expect(checkSniperPayKey("")).toBe("empty");
    expect(checkSniperPayKey("pk_123456789")).toBe("publishable");
    expect(checkSniperPayKey("abc_dev_123456789")).toBe("wrong_provider");
    expect(checkSniperPayKey("sk_test_123456789")).toBe("wrong_provider");
    expect(checkSniperPayKey("qualquer")).toBe("unknown_format");
  });
  it("teste x produção sai do prefixo (trocar = colar outra chave, sem código)", () => {
    expect(isSniperPayTestKey("sp_test_abcdEFGH1234")).toBe(true);
    expect(isSniperPayTestKey("sp_live_abcdEFGH1234")).toBe(false);
    expect(sniperpayModeFromHint("sp_t••••1234")).toBe("test");
    expect(sniperpayModeFromHint("sp_l••••1234")).toBe("live");
    expect(sniperpayModeFromHint(null)).toBeNull();
  });
});

describe("detecção de app brasileiro com pagamento", () => {
  it("sinais fortes", () => {
    for (const p of [BR_SHOP, "app de assinatura com boleto", "checkout com CNPJ 12.345.678/0001-90", "e-commerce for Brazil with payments", "loja em Belo Horizonte"]) {
      const m = detectBrazilMarket(p);
      expect(m.br && m.payments, p).toBe(true);
    }
  });
  it("português sem sinal forte também conta (pt-BR)", () => {
    const m = detectBrazilMarket("quero uma loja para vender minha arte com carrinho e você paga no final");
    expect(m.br).toBe(true);
    expect(m.signals).toContain("pt");
  });
  it("sem pagamento, ou app de outro país em inglês → não liga", () => {
    expect(detectBrazilMarket("um app de lista de tarefas para minha equipe").payments).toBe(false);
    const us = detectBrazilMarket("Build an online store for my bakery in Chicago with card payments");
    expect(us.br).toBe(false);
  });
  it("Dev que pede outro meio de pagamento manda", () => {
    expect(explicitlyAsksOtherPayment("loja com Pix usando a Stripe")).toBe(true);
    expect(explicitlyAsksOtherPayment("integrar com AbacatePay")).toBe(true);
    expect(explicitlyAsksOtherPayment(BR_SHOP)).toBe(false);
  });
});

describe("estado por pedido", () => {
  const cfg = loadSniperPayConfig(ON_ALL);
  it("off com flag desligada/fora da lista/sem sinais/outro provedor", () => {
    expect(resolveSniperPayState({ cfg: loadSniperPayConfig({}), userId: LAERCIO, prompt: BR_SHOP, hasKey: true }).mode).toBe("off");
    expect(resolveSniperPayState({ cfg: loadSniperPayConfig({ VERTAL_SNIPERPAY_ENABLED: "true" }), userId: OTHER, prompt: BR_SHOP, hasKey: true }).mode).toBe("off");
    expect(resolveSniperPayState({ cfg, userId: OTHER, prompt: "app de notas", hasKey: true }).mode).toBe("off");
    expect(resolveSniperPayState({ cfg, userId: OTHER, prompt: `${BR_SHOP} usando a Stripe`, hasKey: true }).mode).toBe("off");
  });
  it("liga por padrão com a chave; sem chave fica pendente", () => {
    const a = resolveSniperPayState({ cfg, userId: OTHER, prompt: BR_SHOP, hasKey: true, testKey: true });
    expect(a).toMatchObject({ mode: "active", testMode: true });
    expect(resolveSniperPayState({ cfg, userId: OTHER, prompt: BR_SHOP, hasKey: false }).mode).toBe("pending");
  });
  it("projeto que já tem o helper continua ligado em pedidos seguintes", () => {
    expect(resolveSniperPayState({ cfg, userId: OTHER, prompt: "muda a cor do botão", hasKey: true, alreadyInApp: true }).mode).toBe("active");
  });
});

describe("prompts: sem fornecedores, sem chave no chat", () => {
  const cfg = loadSniperPayConfig(ON_ALL);
  const active = resolveSniperPayState({ cfg, userId: OTHER, prompt: BR_SHOP, hasKey: true, testKey: true });
  const pending = resolveSniperPayState({ cfg, userId: OTHER, prompt: BR_SHOP, hasKey: false });
  it("off → vazio (prompt de antes)", () => {
    expect(sniperpayPromptBlock({ mode: "off" }, cfg)).toBe("");
    expect(sniperpayChatBlock({ mode: "off" }, cfg)).toBe("");
    expect(withSniperPayHint(BR_SHOP, loadSniperPayConfig({}), LAERCIO)).toBe(BR_SHOP);
    expect(withSniperPayHint("app de notas", cfg, OTHER)).toBe("app de notas");
  });
  it("ativo/pendente usam o helper, falam de modo teste e nunca citam concorrentes", () => {
    const a = sniperpayPromptBlock(active, cfg);
    const p = sniperpayPromptBlock(pending, cfg);
    for (const s of [a, p, sniperpayChatBlock(active, cfg), sniperpayChatBlock(pending, cfg), withSniperPayHint(BR_SHOP, cfg, OTHER)]) {
      expect(s).toContain("Maria Pay");
      expect(s).not.toMatch(/SniperPay(?![A-Za-z])/);
      expect(s).not.toMatch(/abacate|stripe|mercado ?pago|asaas|woovi|pagseguro/i);
      expect(s).toMatch(/Nunca peça chave/);
    }
    expect(a).toContain(SNIPERPAY_PATHS.client);
    expect(a).toMatch(/TESTE/);
    expect(p).toMatch(/PENDENTE/);
    expect(p).toMatch(/Nunca invente chave/);
    expect(sniperpayChatBlock(pending, cfg)).toMatch(/equipe Vertal/);
  });
  it("passos: ligado (com modo teste) e pendente (como obter a chave)", () => {
    expect(sniperpaySteps(active)[0].title).toMatch(/Modo teste/);
    expect(sniperpaySteps(pending)[0].detail).toMatch(/sp_test_/);
    expect(sniperpaySteps({ mode: "off" })).toEqual([]);
  });
});

describe("requisitos", () => {
  const cfg = loadSniperPayConfig(ON_ALL);
  const req = (slug: string, secrets: string[] = [], label = slug): RequirementLike => ({ slug, label, kind: "api", description: "", reason: "", secrets, builtin: false, status: "needed" });
  const reqs = [req("supabase"), req("stripe", ["STRIPE_SECRET_KEY"]), req("mercadopago", ["MERCADOPAGO_ACCESS_TOKEN"]), req("custom:asaas", ["ASAAS_API_KEY"], "Asaas")];
  it("off não mexe", () => {
    expect(applySniperPayToRequirements(reqs, { mode: "off" }, cfg)).toBe(reqs);
  });
  it("tira outros meios e põe SniperPay (conectado/pendente) com o caminho do cartão", () => {
    const act = applySniperPayToRequirements(reqs, resolveSniperPayState({ cfg, userId: OTHER, prompt: BR_SHOP, hasKey: true, testKey: false }), cfg);
    expect(act.map((r) => r.slug)).toEqual(["sniperpay", "supabase"]);
    expect(act[0]).toMatchObject({ status: "connected", connectPath: "/connectors/sniperpay/setup", secrets: [] });
    const pen = applySniperPayToRequirements(reqs, resolveSniperPayState({ cfg, userId: OTHER, prompt: BR_SHOP, hasKey: false }), cfg);
    expect(pen[0].status).toBe("needed");
    expect(pen[0].reason).toMatch(/equipe Vertal/);
  });
});

describe("arquivos do app", () => {
  const files = buildSniperPayFiles({ baseUrl: SNIPERPAY_DEFAULT_BASE_URL });
  const client = files.find((f) => f.path === SNIPERPAY_PATHS.client)!.content;
  const server = files.find((f) => f.path === SNIPERPAY_PATHS.server)!.content;
  it("cliente nunca tem chave; fala só com a função do app", () => {
    expect(client).not.toMatch(/sp_(test|live)_[A-Za-z0-9]/);
    expect(client).not.toMatch(/Authorization/);
    expect(client).toContain("/functions/v1/sniperpay");
    expect(client).toContain("createPix");
    expect(client).toContain("waitForPayment");
  });
  it("servidor lê a chave do ambiente, limita rotas (sem reembolso) e responde 503 sem chave", () => {
    expect(server).toContain('Deno.env.get("SNIPERPAY_API_KEY")');
    expect(server).toContain("503");
    expect(server).toContain('"/transparents/create": "POST"');
    expect(server).not.toMatch(/refund/);
    expect(server).toContain("x-webhook-signature");
  });
  it("só entra com o conector em jogo; caminhos protegidos", () => {
    expect(sniperpayFilesFor({ mode: "off" }, loadSniperPayConfig({}))).toEqual([]);
    expect(isSniperPayPath("./src/lib/sniperpay.ts")).toBe(true);
    expect(isSniperPayPath("src/lib/other.ts")).toBe(false);
  });
});

describe("webhook (HMAC-SHA256 base64 do corpo cru com a chave pública)", () => {
  it("aceita a assinatura certa e recusa a errada/ausente", async () => {
    const body = JSON.stringify({ id: "log_1", event: "transparent.completed", apiVersion: 2, devMode: true, data: { transparent: { id: "char_1" } } });
    const sig = createHmac("sha256", SNIPERPAY_WEBHOOK_PUBLIC_KEY).update(body).digest("base64");
    expect(await verifySniperPaySignature(body, sig)).toBe(true);
    expect(await verifySniperPaySignature(`${body} `, sig)).toBe(false);
    expect(await verifySniperPaySignature(body, null)).toBe(false);
  });
});

describe("Dona Maria Pix: SniperPay principal, AbacatePay e Stripe secundários", () => {
  it("ordem e escolha", () => {
    expect(DONA_MARIA_PAYMENT_PROVIDERS[0]).toBe("sniperpay");
    expect(choosePaymentProvider(["abacatepay", "sniperpay", "stripe"], null)).toBe("sniperpay");
    expect(choosePaymentProvider(["abacatepay", "sniperpay"], "abacatepay")).toBe("abacatepay");
    expect(choosePaymentProvider(["abacatepay", "sniperpay"], null, { sniperpay: false })).toBe("abacatepay");
    expect(choosePaymentProvider(["sniperpay"], "sniperpay", { sniperpay: false })).toBeNull();
  });
  it("chave e modo teste", () => {
    expect(checkPaymentKey("sniperpay", "sp_test_abcdEFGH1234")).toBe("ok");
    expect(checkPaymentKey("abacatepay", "sp_test_abcdEFGH1234")).toBe("wrong_provider");
    expect(isTestKey("sniperpay", "sp_test_abcdEFGH1234")).toBe(true);
    expect(isTestKey("sniperpay", "sp_live_abcdEFGH1234")).toBe(false);
  });
  it("mapeamento sem migração (CHECK abacatepay|stripe)", () => {
    expect(toDbOrderProvider("sniperpay")).toBe("abacatepay");
    expect(toDbOrderProvider("stripe")).toBe("stripe");
    expect(toDbOrderRef("sniperpay", "char_1")).toBe("sniperpay:char_1");
    expect(toDbOrderRef("abacatepay", "char_1")).toBe("char_1");
    expect(fromDbOrder({ provider: "abacatepay", provider_ref: "sniperpay:char_1" })).toEqual({ provider: "sniperpay", ref: "char_1" });
    expect(fromDbOrder({ provider: "abacatepay", provider_ref: "char_2" })).toEqual({ provider: "abacatepay", ref: "char_2" });
    expect(toDbStoreProvider("sniperpay")).toBeNull();
    expect(toDbStoreProvider("stripe")).toBe("stripe");
  });
  it("prompt da persona usa SniperPay quando conectada", () => {
    const b = donaMariaPixBlock({ connected: ["sniperpay", "abacatepay"], sniperpay: true });
    expect(b).toContain("Use Maria Pay (Pix e boleto) para cobrar.");
    const off = donaMariaPixBlock({ connected: ["sniperpay", "abacatepay"], sniperpay: false });
    expect(off).toContain("Use AbacatePay (Pix) para cobrar.");
    expect(off).not.toContain("Maria Pay (Pix e boleto): ");
  });
});

describe("engine guard (motor só ganha linhas do SniperPay)", () => {
  it("lista fechada e linhas marcadas", () => {
    expect(SNIPERPAY_FLAGGED).toEqual([
      "supabase/functions/vibe-code-agent/index.ts",
      "supabase/functions/creative-router/index.ts",
      "supabase/functions/_shared/chatAgent.ts",
    ]);
    const src = readFileSync(path.resolve(__dirname, "../../supabase/functions/vibe-code-agent/index.ts"), "utf8");
    const touched = src.split("\n").filter((l) => /sniperpay|SniperPay|SNIPERPAY/.test(l));
    expect(touched.length).toBe(11); // +1: VIBE_FAST lista os arquivos gerados pelo conector para o plano rápido não reescrevê-los; +2: VIBE_STRICT_INTEGRATIONS (import de SNIPERPAY_PATHS e Maria Pay só quando o app cobra)
    for (const l of touched) expect(SNIPERPAY_LINE.test(l)).toBe(true);
    const v = ["supabase/functions/vibe-code-agent/index.ts: linha nova fora do x: const sniperpay = 1", "supabase/functions/vibe-code-agent/index.ts: linha nova fora do x: const outra = 1"];
    expect(sniperpayAllow([...v])).toEqual([v[1]]);
  });
});

describe("nome público Maria Pay (decisão 2026-11-29 17:31)", () => {
  const cfg = loadSniperPayConfig(ON_ALL);
  const states = [
    resolveSniperPayState({ cfg, userId: OTHER, prompt: BR_SHOP, hasKey: true, testKey: true }),
    resolveSniperPayState({ cfg, userId: OTHER, prompt: BR_SHOP, hasKey: false }),
  ];
  it("tudo que o Dev lê diz Maria Pay, nunca SniperPay", () => {
    const texts: string[] = [];
    for (const st of states) {
      texts.push(sniperpayPromptBlock(st, cfg), sniperpayChatBlock(st, cfg));
      for (const s of sniperpaySteps(st)) texts.push(s.title, s.detail);
      for (const r of applySniperPayToRequirements([], st, cfg)) texts.push(r.label, r.description, r.reason);
    }
    texts.push(withSniperPayHint(BR_SHOP, cfg, OTHER));
    for (const f of buildSniperPayFiles({ baseUrl: SNIPERPAY_DEFAULT_BASE_URL })) texts.push(f.reason);
    for (const t of texts) expect(t).not.toMatch(/SniperPay(?![A-Za-z])/);
    expect(texts.join(" ")).toContain("Maria Pay");
  });
  it("Dona Maria Pix usa o nome público", () => {
    expect(donaMariaPixBlock({ connected: ["sniperpay"], sniperpay: true })).toContain("Use Maria Pay (Pix e boleto) para cobrar.");
  });
});

