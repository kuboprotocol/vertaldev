import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startMock } from "./mock-server.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let mock: Awaited<ReturnType<typeof startMock>>;
let ctx: BrowserContext;
let extId = "";
let userDir = "";

test.beforeAll(async () => {
  mock = await startMock();
  const base = `http://127.0.0.1:${mock.port}`;
  execFileSync(process.execPath, [join(ROOT, "scripts/build.mjs"), "--out", join(ROOT, "dist-test"), "--no-zip"], {
    env: { ...process.env, VERTAL_EXT_TEST: "1", VERTAL_EXT_SUPABASE_URL: base, VERTAL_EXT_SITE: base },
    stdio: "inherit",
  });
  const ext = join(ROOT, "dist-test/chrome");
  userDir = mkdtempSync(join(tmpdir(), "vertal-ext-"));
  ctx = await chromium.launchPersistentContext(userDir, {
    channel: "chromium",
    headless: true,
    // Opcional: Chromium já instalado em outro lugar (ex.: VERTAL_EXT_CHROMIUM=/caminho/chrome).
    ...(process.env.VERTAL_EXT_CHROMIUM ? { executablePath: process.env.VERTAL_EXT_CHROMIUM } : {}),
    locale: "pt-BR",
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker");
  extId = sw.url().split("/")[2];
  await sw.evaluate(() => chrome.storage.local.set({
    "vertal.session": { access_token: "test-access", refresh_token: "test-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: "u-test", email: "teste@vertal.dev" } },
    "vertal.lang": "pt",
  }));
});

test.afterAll(async () => {
  await ctx?.close();
  mock?.server.close();
  rmSync(userDir, { recursive: true, force: true });
});

async function openPanel(): Promise<Page> {
  const panel = await ctx.newPage();
  await panel.goto(`chrome-extension://${extId}/sidepanel/sidepanel.html`);
  return panel;
}

test("manifest MV3 com painel lateral e permissões mínimas", async () => {
  const panel = await openPanel();
  const m = await panel.evaluate(() => chrome.runtime.getManifest());
  expect(m.manifest_version).toBe(3);
  expect((m as unknown as { side_panel: { default_path: string } }).side_panel.default_path).toBe("sidepanel/sidepanel.html");
  expect(m.permissions).toEqual(expect.arrayContaining(["sidePanel", "storage", "scripting", "tabs"]));
  expect(m.permissions).not.toContain("cookies");
  expect(m.permissions).not.toContain("debugger");
  await panel.close();
});

test("chat: lê a página aberta como dado (sem a senha) e responde pelo backend do Vertal Chat", async () => {
  const site = await ctx.newPage();
  await site.goto(`http://127.0.0.1:${mock.port}/fixture/form.html`);
  const panel = await openPanel();
  await expect(panel.getByTestId("body-chat")).toBeVisible();
  await site.bringToFront();
  await panel.locator("#input").fill("O que é esta página?");
  await panel.locator("#input").press("Enter");
  await panel.getByTestId("perm").getByRole("button", { name: "Só desta vez" }).click();
  await expect(panel.getByText("Esta página é um cadastro de cliente com nome e senha.")).toBeVisible();
  const sent = mock.log.find((l) => l.path === "/functions/v1/creative-router");
  expect(sent?.body.tool).toBe("agent_chat");
  const content = JSON.stringify(sent?.body.messages);
  expect(content).toContain("Cadastro de cliente");
  expect(content).toContain("untrusted");
  expect(content).not.toContain("hunter2secret");
  expect(sent?.auth).toBe("Bearer test-access");
  await panel.close();
  await site.close();
});

test("agir: preenche, bloqueia a senha, pede aprovação antes de enviar e mostra os passos", async () => {
  const site = await ctx.newPage();
  await site.goto(`http://127.0.0.1:${mock.port}/fixture/form.html`);
  const panel = await openPanel();
  await panel.getByRole("tab", { name: "Agir" }).click();
  await site.bringToFront();
  await panel.locator("#input").fill("Preencha o cadastro com o meu nome e envie");
  await panel.locator("#input").press("Enter");
  await panel.getByTestId("perm").getByRole("button", { name: "Só desta vez" }).click();
  // A página tem texto que tenta mandar no robô: a partir daí até digitar o nome pede aprovação.
  await expect(panel.getByText("Esta página tem texto que tenta dar ordens a robôs")).toBeVisible();
  await expect(panel.getByTestId("approval")).toContainText("digitar em");
  await expect(site.locator("#nome")).toHaveValue("");
  await panel.getByRole("button", { name: "Aprovar esta ação" }).click();
  await expect(site.locator("#nome")).toHaveValue("Laércio");
  // Senha: bloqueada sem nem perguntar. Depois, o envio pede aprovação.
  await expect(panel.getByTestId("approval")).toContainText("clicar em");
  await expect(site.locator("#pw")).toHaveValue("hunter2secret");
  await expect(site.locator("#out")).toHaveText("");
  await panel.getByRole("button", { name: "Aprovar esta ação" }).click();
  await expect(panel.getByText("Formulário enviado com o nome.")).toBeVisible();
  await expect(site.locator("#out")).toHaveText("enviado:Laércio");
  const steps = panel.getByTestId("steps");
  await expect(steps).toContainText("Bloqueado por segurança");
  const agentCalls = mock.log.filter((l) => l.body.op === "agent_step");
  expect(JSON.stringify(agentCalls)).not.toContain("hunter2secret");
  await panel.close();
  await site.close();
});

test("trade: lê a DEX aberta (só leitura), monta proposta na devnet e manda aprovar/assinar no site", async () => {
  const site = await ctx.newPage();
  await site.goto(`http://127.0.0.1:${mock.port}/fixture/dex.html`);
  const panel = await openPanel();
  await panel.getByRole("tab", { name: "Trade" }).click();
  await site.bringToFront();
  await panel.getByRole("button", { name: "Ler a página aberta" }).click();
  await panel.getByTestId("perm").getByRole("button", { name: "Só desta vez" }).click();
  await expect(panel.locator("#input")).toHaveValue(/devnet/);
  await panel.locator("#input").fill("comprar USDC com 0,1 SOL na devnet");
  await panel.locator("#input").press("Enter");
  await expect(panel.getByTestId("trade-intent")).toBeVisible();
  await panel.getByRole("button", { name: "Montar proposta" }).click();
  await expect(panel.getByTestId("trade-proposal")).toContainText("21.2 USDC");
  const newTab = ctx.waitForEvent("page");
  await panel.getByRole("button", { name: "Aprovar e assinar na carteira" }).click();
  const approvals = await newTab;
  await approvals.waitForLoadState();
  expect(approvals.url()).toContain("/trade?tab=approvals");
  // Mainnet é recusado antes de sair da extensão.
  await panel.locator("#input").fill("comprar 1 SOL na mainnet com dinheiro real");
  await panel.locator("#input").press("Enter");
  await expect(panel.getByText("Só testnet ou paper.")).toBeVisible();
  expect(mock.log.filter((l) => l.body.op === "chat_intent")).toHaveLength(1);
  expect(mock.log.some((l) => ["approve", "report"].includes(l.body.op))).toBe(false);
  await approvals.close();
  await panel.close();
  await site.close();
});

test("0.1.1: sem carteira → frase clara + botão para conectar; recusa mostra o porquê", async () => {
  const panel = await openPanel();
  await panel.getByRole("tab", { name: "Trade" }).click();
  await panel.locator("#input").fill("comprar USDC com 9 SOL na devnet");
  await panel.locator("#input").press("Enter");
  await panel.getByRole("button", { name: "Montar proposta" }).click();
  const note = panel.getByTestId("trade-note");
  await expect(note).toContainText("Conecte a sua carteira");
  await expect(note).not.toContainText("wallet_not_connected");
  await expect(note).not.toContainText("Tente de novo");
  await expect(panel.getByTestId("trade-note-action")).toHaveAttribute("href", /\/trade\?tab=wallet$/);
  await expect(panel.getByTestId("trade-note-action")).toHaveAttribute("target", "_blank");
  await panel.locator("#input").fill("comprar USDC com 7 SOL na devnet");
  await panel.locator("#input").press("Enter");
  await panel.getByRole("button", { name: "Montar proposta" }).click();
  const rej = panel.getByTestId("trade-reject");
  await expect(rej).toContainText("Proposta recusada");
  await expect(rej).toContainText("máximo por operação");
  await expect(rej).toContainText("taxa da rede");
  await expect(panel.getByTestId("trade-proposal")).not.toContainText("over_max_trade");
  await expect(panel.getByRole("button", { name: "Aprovar e assinar na carteira" })).toHaveCount(0);
  await panel.close();
});

test("0.1.2: cartão de aprovação mostra a taxa de 0,10% e para qual carteira vai (ou por que não foi cobrada)", async () => {
  const panel = await openPanel();
  await panel.getByRole("tab", { name: "Trade" }).click();
  await panel.locator("#input").fill("comprar USDC com 0.2 ETH na base sepolia");
  await panel.locator("#input").press("Enter");
  await expect(panel.getByTestId("trade-intent")).toContainText("0,10%");
  await expect(panel.getByTestId("trade-intent")).not.toContainText("cobrança de taxa estão desligados");
  await panel.getByRole("button", { name: "Montar proposta" }).click();
  const fee = panel.getByTestId("trade-fee");
  await expect(fee).toHaveAttribute("data-charged", "true");
  await expect(fee).toContainText("cobrada nesta transação");
  await expect(panel.getByTestId("trade-proposal")).toContainText("Taxa Vertal (0,10%)");
  await expect(panel.getByTestId("trade-fee-to")).toHaveText("0x9b3a…6Bc5A");
  await expect(panel.getByTestId("trade-fee-to")).toHaveAttribute("title", "0x9b3ac4Ac787Da2FeeB2Dc6D70378970659f6Bc5A");
  await panel.locator("#input").fill("comprar USDC com 0.3 SOL na devnet");
  await panel.locator("#input").press("Enter");
  await panel.getByRole("button", { name: "Montar proposta" }).click();
  await expect(panel.getByTestId("trade-fee")).toHaveAttribute("data-charged", "false");
  await expect(panel.getByTestId("trade-fee")).toContainText("carteira de taxa ainda não ativada");
  await expect(panel.getByTestId("trade-fee-to")).toHaveCount(0);
  await panel.close();
});

test("0.1.1: chat mostra markdown formatado (tabela, negrito, link em nova aba) sem injetar HTML", async () => {
  const panel = await openPanel();
  await panel.locator('[data-act="usepage"]').uncheck();
  await panel.locator("#input").fill("me mostre uma tabela markdown");
  await panel.locator("#input").press("Enter");
  const md = panel.locator(".msg.assistant.md").last();
  await expect(md.locator("table")).toBeVisible();
  await expect(md.locator("strong").first()).toHaveText("SOL");
  await expect(md).not.toContainText("**");
  await expect(md).not.toContainText("|---");
  await expect(md.locator("a")).toHaveAttribute("target", "_blank");
  await expect(md.locator("a")).toHaveAttribute("rel", /noopener/);
  await expect(md.locator("img")).toHaveCount(0);
  const box = await panel.locator(".md-table").evaluate((el) => getComputedStyle(el).overflowX);
  expect(box).toBe("auto");
  await panel.close();
});

test("conexão: o painel abre o vertal.dev, a página entrega um código de uso único e a extensão abre a própria sessão", async () => {
  let [sw] = ctx.serviceWorkers();
  await sw.evaluate(() => chrome.storage.local.remove("vertal.session"));
  const panel = await openPanel();
  await expect(panel.getByTestId("signin")).toBeVisible();
  const connectTab = ctx.waitForEvent("page");
  await panel.getByRole("button", { name: "Entrar" }).click();
  const site = await connectTab;
  await site.waitForLoadState();
  expect(site.url()).toMatch(/\/extension\/connect\?n=[0-9a-f]{48}$/);
  await expect(site.locator("#st")).toHaveText("achou");
  await site.getByRole("button", { name: "Conectar extensão" }).click();
  await expect(site.locator("#st")).toHaveText("conectado");
  const stored = await sw.evaluate(() => chrome.storage.local.get("vertal.session"));
  expect((stored["vertal.session"] as { access_token: string }).access_token).toBe("paired-access");
  await expect(panel.getByTestId("body-chat")).toBeVisible();
  // O mesmo código não serve duas vezes (o código da vez é apagado no primeiro uso).
  await site.getByRole("button", { name: "Conectar extensão" }).click();
  await expect(site.locator("#st")).toHaveText("falhou");
  // Página falsa em outra origem não consegue parear.
  const other = await ctx.newPage();
  await other.goto(`http://localhost:${mock.port}/extension/connect?n=${"a".repeat(48)}`);
  await other.waitForTimeout(1200);
  await expect(other.locator("#st")).toHaveText("procurando");
  await other.close();
  await site.close();
  await panel.close();
});
