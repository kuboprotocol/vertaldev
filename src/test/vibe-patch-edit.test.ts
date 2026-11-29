// @vitest-environment node
//
// Vibe Code · edição por trechos (VERTAL_VIBE_PATCH_EDIT_ENABLED, desligada por padrão).
// Prova, só com mocks (zero chamada real a modelo):
//   (1) flag off / outro usuário → nada muda (mensagens idênticas, funções no-op);
//   (2) patch casa / não casa / ambíguo / tolerância de espaços;
//   (3) app de ~25 mil caracteres editado por trechos preserva TODAS as seções, resto byte a byte igual;
//   (4) trecho que não casa → UMA nova chamada só com a correção; ainda falhou → arquivo original preservado;
//   (5) reescrita completa que perde seção ou vem cortada é barrada;
//   (6) ponto de partida do Chat vai inteiro (sem corte em 16k) e o original nunca se perde;
//   (7) engine guard: o motor só ganha as linhas do modo, listadas no PR.

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  applyPatchEdits,
  editFilePaths,
  loadVibePatchEditConfig,
  locateUnique,
  lostSections,
  parsePatchActions,
  rewriteProblem,
  sectionKeys,
  VIBE_PATCH_EDIT_OWNER_IDS,
  vibePatchEditAfterTurn,
  vibePatchEditBeforeTurn,
  vibePatchEditFor,
  vibePatchEditMessages,
  vibePatchEditObservations,
  vibePatchEditRepairHint,
  vibePatchEditSeed,
  viewForModel,
} from "../../supabase/functions/_shared/vibePatchEdit";
import { parseAgentTurn } from "../../supabase/functions/_shared/vibeAgentCore";
import { checkEngine, VIBE_PATCH_EDIT_FLAGGED, VIBE_PATCH_EDIT_LINE, VIBE_WEB_LINE, VERTAL_HALLMARK_DESIGN_LINE, VERTAL_KARPATHY_RULES_LINE, VERTAL_AI_LINE, vibePatchEditAllow } from "../../scripts/vertal-code-ai/engine-guard.mjs";

const ROOT = path.resolve(__dirname, "../..");
const LAERCIO = "5441b397-7be8-44fc-87e8-8057fdb79a0e";
const OTHER = "11111111-2222-4333-8444-555555555555";
const ON = { VERTAL_VIBE_PATCH_EDIT_ENABLED: "true" };
type Msg = { role: "system" | "user" | "assistant"; content: string };

/** App parecido com o SunkAI: ~25 mil caracteres, 12 seções com id, script e estilos. */
function bigApp(): string {
  const sections = Array.from({ length: 12 }, (_, i) => {
    const body = Array.from({ length: 18 }, (_, j) => `      <p class="txt">Seção ${i + 1}, parágrafo ${j + 1}: conteúdo do app SunkAI para teste de edição por trechos.</p>`).join("\n");
    return `    <section id="secao-${i + 1}" class="block">\n      <h2>Título ${i + 1}</h2>\n${body}\n    </section>`;
  }).join("\n");
  const fns = Array.from({ length: 8 }, (_, i) => `    function acao${i + 1}() {\n      return document.getElementById("secao-${i + 1}");\n    }`).join("\n");
  return `<!doctype html>\n<html lang="pt-BR">\n  <head>\n    <meta charset="utf-8" />\n    <title>SunkAI</title>\n    <style>\n      .block { padding: 24px; }\n      .txt { color: #222; }\n    </style>\n  </head>\n  <body>\n    <header id="topo"><h1>SunkAI</h1></header>\n    <main>\n${sections}\n    </main>\n    <footer id="rodape">© SunkAI</footer>\n    <script>\n${fns}\n    </script>\n  </body>\n</html>\n`;
}

const turn = (actions: unknown[], extra: Record<string, unknown> = {}) => JSON.stringify({ thought: "ok", summary: "feito", actions, final: true, ...extra });

/** Espelha o loop do motor para edit_file (index.ts): parseAgentTurn → proposed.set. */
function engineApplyEdits(raw: string, proposed: Map<string, { content: string; reason?: string }>) {
  const parsed = parseAgentTurn(raw);
  for (const a of parsed.actions) if (a.type === "edit_file" && a.path && typeof a.content === "string") proposed.set(a.path, { content: a.content, reason: a.reason });
  return parsed;
}

const noRead = async () => ({ content: "", sha: undefined });

describe("config (flag + allowlist)", () => {
  it("desligada por padrão", () => {
    expect(loadVibePatchEditConfig({}).enabled).toBe(false);
    expect(vibePatchEditFor({}, { userId: LAERCIO }).enabled).toBe(false);
  });
  it("ligada sem lista = só a conta do Laércio", () => {
    expect(VIBE_PATCH_EDIT_OWNER_IDS).toEqual([LAERCIO]);
    expect(vibePatchEditFor(ON, { userId: LAERCIO }).enabled).toBe(true);
    expect(vibePatchEditFor(ON, { userId: OTHER }).enabled).toBe(false);
    expect(vibePatchEditFor(ON, { userId: null }).enabled).toBe(false);
  });
  it("lê de dentro do VERTAL_GPU_CONFIG; secret avulso vence; '*' = todos", () => {
    const gpu = JSON.stringify({ VERTAL_VIBE_PATCH_EDIT_ENABLED: true, VERTAL_VIBE_PATCH_EDIT_USER_IDS: [OTHER], VERTAL_VIBE_PATCH_EDIT_MIN_CHARS: 5000, OTHER_KEY: "x" });
    const s = vibePatchEditFor({ VERTAL_GPU_CONFIG: gpu }, { userId: OTHER });
    expect(s.enabled).toBe(true);
    expect(s.cfg.minChars).toBe(5000);
    expect(vibePatchEditFor({ VERTAL_GPU_CONFIG: gpu }, { userId: LAERCIO }).enabled).toBe(false);
    expect(vibePatchEditFor({ VERTAL_GPU_CONFIG: gpu, VERTAL_VIBE_PATCH_EDIT_ENABLED: "false" }, { userId: OTHER }).enabled).toBe(false);
    expect(vibePatchEditFor({ ...ON, VERTAL_VIBE_PATCH_EDIT_USER_IDS: "*" }, { userId: OTHER }).enabled).toBe(true);
    expect(vibePatchEditFor({ VERTAL_GPU_CONFIG: "{quebrado" }, { userId: LAERCIO }).enabled).toBe(false);
  });
});

describe("flag off = igual ao atual", () => {
  it("todas as funções viram no-op e as mensagens ficam byte a byte iguais", async () => {
    for (const st of [vibePatchEditFor({}, { userId: LAERCIO }), vibePatchEditFor(ON, { userId: OTHER })]) {
      const send = vi.fn();
      const system = { role: "system" as const, content: "SYSTEM" };
      const user = { role: "user" as const, content: "pedido + árvore" };
      const today = [system, user];
      const withLine = [system, ...vibePatchEditMessages(st, send), user];
      expect(withLine).toEqual(today);
      const msgs: Msg[] = [{ role: "user", content: "Resultado das leituras: X" }];
      expect(vibePatchEditObservations(st, msgs, [{ path: "a.ts", found: true, content: "x".repeat(30_000) }])).toBe(false);
      expect(vibePatchEditRepairHint(st, msgs)).toBe(false);
      expect(msgs[0].content).toBe("Resultado das leituras: X");
      const proposed = new Map([["index.html", { content: "abc" }]]);
      const userClient = { from: vi.fn() };
      expect(await vibePatchEditSeed(st, { userClient, projectId: "p", chatAppSeed: "S", messages: msgs, proposed, prompt: "x" })).toBe(false);
      expect(userClient.from).not.toHaveBeenCalled();
      expect(vibePatchEditBeforeTurn(st, proposed)).toBeNull();
      const retry = vi.fn();
      expect(await vibePatchEditAfterTurn(st, null, { raw: turn([{ type: "patch_file", path: "index.html", edits: [{ search: "abc", replace: "xyz" }] }]), proposed, read: noRead, retry })).toBe(0);
      expect(proposed.get("index.html")!.content).toBe("abc");
      expect(retry).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    }
  });
  it("o parser do motor continua ignorando patch_file (nada muda no fluxo antigo)", () => {
    const p = parseAgentTurn(turn([{ type: "patch_file", path: "index.html", edits: [{ search: "a", replace: "b" }] }, { type: "message", reason: "oi" }]));
    expect(p.actions.map((a) => a.type)).toEqual(["message"]);
  });
});

describe("aplicar trechos", () => {
  it("casa exato e substitui só o trecho", () => {
    const r = applyPatchEdits("a\nb\nc\n", [{ search: "b", replace: "B" }]);
    expect(r).toEqual({ content: "a\nB\nc\n", applied: 1, failed: [] });
  });
  it("não casa → failed com dica do trecho parecido, conteúdo intacto", () => {
    const base = "function soma(a, b) {\n  return a + b;\n}\n";
    const r = applyPatchEdits(base, [{ search: "function soma(x, y) {\n  return x - y;", replace: "z" }]);
    expect(r.applied).toBe(0);
    expect(r.content).toBe(base);
    expect(r.failed[0].reason).toBe("not_found");
    expect(r.failed[0].hint).toContain("function soma(a, b)");
  });
  it("ambíguo nunca casa", () => {
    expect(locateUnique("x\ny\nx\n", "x")).toEqual({ error: "ambiguous" });
    expect(applyPatchEdits("x\ny\nx\n", [{ search: "x", replace: "z" }]).failed[0].reason).toBe("ambiguous");
  });
  it("tolera só espaço nas pontas das linhas e CRLF", () => {
    const base = "<div>\n    <p>Olá</p>\n</div>\n";
    const r = applyPatchEdits(base, [{ search: "  <p>Olá</p>  ", replace: "    <p>Oi</p>" }]);
    expect(r.content).toBe("<div>\n    <p>Oi</p>\n</div>\n");
    expect(applyPatchEdits("a\r\nb\r\n", [{ search: "a\nb", replace: "c" }]).content).toBe("c\n");
  });
  it("search vazio falha", () => {
    expect(applyPatchEdits("abc", [{ search: "  ", replace: "x" }]).failed[0].reason).toBe("empty_search");
  });
  it("saída cortada: o último patch_file (pela metade) é descartado", () => {
    const raw = turn([
      { type: "patch_file", path: "a.ts", edits: [{ search: "1", replace: "2" }] },
      { type: "patch_file", path: "b.ts", edits: [{ search: "3", replace: "4" }] },
    ]);
    const cut = raw.slice(0, raw.lastIndexOf('"4"') + 2);
    expect(parsePatchActions(raw).map((a) => a.path)).toEqual(["a.ts", "b.ts"]);
    expect(parsePatchActions(cut).map((a) => a.path)).toEqual(["a.ts"]);
  });
  it("aceita apelidos find/old e new/replacement", () => {
    const a = parsePatchActions(turn([{ type: "patch_file", path: "a.ts", edits: [{ find: "x", new: "y" }, { old: "p", replacement: "" }] }]));
    expect(a[0].edits).toEqual([{ search: "x", replace: "y" }, { search: "p", replace: "" }]);
  });
});

describe("app de 25 mil caracteres", () => {
  const app = bigApp();
  it("o fixture tem ~25k caracteres e 12 seções", () => {
    expect(app.length).toBeGreaterThan(20_000);
    expect(app.length).toBeLessThan(32_000);
    expect([...sectionKeys(app)].filter((k) => k.startsWith("id:secao-"))).toHaveLength(12);
  });

  it("editado por trechos: todas as seções preservadas, resto byte a byte igual, saída minúscula", async () => {
    const st = vibePatchEditFor(ON, { userId: LAERCIO, prompt: "troque o título da seção 7 e a cor do texto" });
    const proposed = new Map([["index.html", { content: app, reason: "seed" }]]);
    const before = vibePatchEditBeforeTurn(st, proposed)!;
    const raw = turn([
      { type: "patch_file", path: "index.html", reason: "título e cor", edits: [
        { search: '      .txt { color: #222; }', replace: '      .txt { color: #0b3d91; }' },
        { search: '<section id="secao-7" class="block">\n      <h2>Título 7</h2>', replace: '<section id="secao-7" class="block">\n      <h2>Planos e preços</h2>' },
      ] },
    ]);
    engineApplyEdits(raw, proposed);
    const retry = vi.fn();
    const send = vi.fn();
    expect(await vibePatchEditAfterTurn(st, before, { raw, proposed, read: noRead, retry, send })).toBe(1);
    const out = proposed.get("index.html")!.content;
    expect(lostSections(app, out)).toEqual([]);
    expect(out).toContain("<h2>Planos e preços</h2>");
    expect(out).toContain(".txt { color: #0b3d91; }");
    expect(out.replace("Planos e preços", "Título 7").replace("#0b3d91", "#222")).toBe(app);
    expect(retry).not.toHaveBeenCalled();
    expect(raw.length).toBeLessThan(app.length / 20); // a resposta do modelo é ~5% do arquivo
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ status: "success", title: "Editado por trechos: index.html (2 trecho(s))" }));
  });

  it("trecho que não casa → 1 nova chamada só com a correção; aplicado", async () => {
    const st = vibePatchEditFor(ON, { userId: LAERCIO, prompt: "mude o rodapé e a seção 3" });
    const proposed = new Map([["index.html", { content: app }]]);
    const before = vibePatchEditBeforeTurn(st, proposed)!;
    const raw = turn([{ type: "patch_file", path: "index.html", edits: [
      { search: '<footer id="rodape">© SunkAI</footer>', replace: '<footer id="rodape">© 2026 SunkAI</footer>' },
      { search: "<h2>Titulo 3</h2>", replace: "<h2>Sobre</h2>" }, // sem acento: não casa
    ] }]);
    const retry = vi.fn(async (extra: Msg[]) => {
      expect(extra).toHaveLength(2);
      expect(extra[1].content).toContain("edição 2");
      expect(extra[1].content).toContain("<h2>Título 3</h2>"); // dica do trecho parecido
      expect(extra[1].content).not.toContain("edição 1");
      return JSON.stringify({ actions: [{ type: "patch_file", path: "index.html", edits: [{ search: "<h2>Título 3</h2>", replace: "<h2>Sobre</h2>" }] }] });
    });
    expect(await vibePatchEditAfterTurn(st, before, { raw, proposed, read: noRead, retry })).toBe(1);
    expect(retry).toHaveBeenCalledTimes(1);
    const out = proposed.get("index.html")!.content;
    expect(out).toContain("© 2026 SunkAI");
    expect(out).toContain("<h2>Sobre</h2>");
    expect(lostSections(app, out)).toEqual([]);
    expect(st.stats.retries).toBe(1);
  });

  it("correção também falha → arquivo inteiro preservado (nada de patch pela metade)", async () => {
    const st = vibePatchEditFor(ON, { userId: LAERCIO, prompt: "x" });
    const proposed = new Map([["index.html", { content: app }]]);
    const before = vibePatchEditBeforeTurn(st, proposed)!;
    const raw = turn([{ type: "patch_file", path: "index.html", edits: [
      { search: '<footer id="rodape">© SunkAI</footer>', replace: "<footer>novo</footer>" },
      { search: "não existe", replace: "y" },
    ] }]);
    const retry = vi.fn(async () => JSON.stringify({ actions: [{ type: "patch_file", path: "index.html", edits: [{ search: "ainda não existe", replace: "y" }] }] }));
    const send = vi.fn();
    expect(await vibePatchEditAfterTurn(st, before, { raw, proposed, read: noRead, retry, send })).toBe(0);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(proposed.get("index.html")!.content).toBe(app);
    expect(st.stats.failedFiles).toBe(1);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ status: "failed", title: "Não consegui aplicar os trechos em index.html; arquivo original preservado" }));
  });

  it("nova chamada que lança (provedor fora) → original preservado, sem exceção", async () => {
    const st = vibePatchEditFor(ON, { userId: LAERCIO, prompt: "x" });
    const proposed = new Map([["index.html", { content: app }]]);
    const before = vibePatchEditBeforeTurn(st, proposed)!;
    const raw = turn([{ type: "patch_file", path: "index.html", edits: [{ search: "nada", replace: "y" }] }]);
    await expect(vibePatchEditAfterTurn(st, before, { raw, proposed, read: noRead, retry: async () => { throw new Error("gateway"); } })).resolves.toBe(0);
    expect(proposed.get("index.html")!.content).toBe(app);
  });

  it("reescrita completa que perde seções é barrada; a correção por trechos entra", async () => {
    const st = vibePatchEditFor(ON, { userId: LAERCIO, prompt: "deixe o título principal maior" });
    const proposed = new Map([["index.html", { content: app }]]);
    const before = vibePatchEditBeforeTurn(st, proposed)!;
    // Modelo ignorou o modo e reescreveu, mas só até a seção 5 (o resto "sumiu").
    const cutApp = app.slice(0, app.indexOf('<section id="secao-6"')) + "    </main>\n  </body>\n</html>\n";
    const raw = turn([{ type: "edit_file", path: "index.html", reason: "título", content: cutApp.replace("<h1>SunkAI</h1>", '<h1 class="big">SunkAI</h1>') }]);
    engineApplyEdits(raw, proposed);
    expect(proposed.get("index.html")!.content).not.toBe(app); // o motor gravaria isso
    const retry = vi.fn(async (extra: Msg[]) => {
      expect(extra[1].content).toContain("reescrita completa");
      return JSON.stringify({ actions: [{ type: "patch_file", path: "index.html", edits: [{ search: "<h1>SunkAI</h1>", replace: '<h1 class="big">SunkAI</h1>' }] }] });
    });
    await vibePatchEditAfterTurn(st, before, { raw, proposed, read: noRead, retry });
    const out = proposed.get("index.html")!.content;
    expect(lostSections(app, out)).toEqual([]);
    expect(out).toBe(app.replace("<h1>SunkAI</h1>", '<h1 class="big">SunkAI</h1>'));
    expect(st.stats.blocked).toBe(1);
  });

  it("reescrita barrada e sem correção → volta ao original", async () => {
    const st = vibePatchEditFor(ON, { userId: LAERCIO, prompt: "melhore" });
    const proposed = new Map([["index.html", { content: app }]]);
    const before = vibePatchEditBeforeTurn(st, proposed)!;
    const raw = turn([{ type: "edit_file", path: "index.html", content: "<html><body><!-- ... --></body></html>" }]);
    engineApplyEdits(raw, proposed);
    await vibePatchEditAfterTurn(st, before, { raw, proposed, read: noRead, retry: async () => "lixo" });
    expect(proposed.get("index.html")!.content).toBe(app);
  });

  it("reescrita completa que mantém tudo é aceita; arquivo pequeno nunca é barrado", async () => {
    const st = vibePatchEditFor(ON, { userId: LAERCIO, prompt: "mude a cor" });
    const proposed = new Map([["index.html", { content: app }], ["small.ts", { content: "export const A = 1;\n" }]]);
    const before = vibePatchEditBeforeTurn(st, proposed)!;
    const raw = turn([
      { type: "edit_file", path: "index.html", content: app.replace("#222", "#333") },
      { type: "edit_file", path: "small.ts", content: "x" },
    ]);
    engineApplyEdits(raw, proposed);
    const retry = vi.fn();
    await vibePatchEditAfterTurn(st, before, { raw, proposed, read: noRead, retry });
    expect(proposed.get("index.html")!.content).toBe(app.replace("#222", "#333"));
    expect(proposed.get("small.ts")!.content).toBe("x");
    expect(retry).not.toHaveBeenCalled();
  });

  it("arquivo do cofre (fora do proposed) é a base do patch", async () => {
    const st = vibePatchEditFor(ON, { userId: LAERCIO, prompt: "x" });
    const proposed = new Map<string, { content: string }>();
    const before = vibePatchEditBeforeTurn(st, proposed)!;
    const read = vi.fn(async (p: string) => (p === "src/App.tsx" ? { content: app, sha: "v1" } : { content: "", sha: undefined }));
    const raw = turn([
      { type: "patch_file", path: "src/App.tsx", edits: [{ search: "<title>SunkAI</title>", replace: "<title>SunkAI Pro</title>" }] },
      { type: "patch_file", path: "nao/existe.ts", edits: [{ search: "a", replace: "b" }] },
      { type: "patch_file", path: "../.env", edits: [{ search: "a", replace: "b" }] },
    ]);
    expect(await vibePatchEditAfterTurn(st, before, { raw, proposed, read, retry: async () => "" })).toBe(1);
    expect(proposed.get("src/App.tsx")!.content).toBe(app.replace("SunkAI</title>", "SunkAI Pro</title>"));
    expect(proposed.has("nao/existe.ts")).toBe(false);
    expect(proposed.has("../.env")).toBe(false);
  });
});

describe("guarda de seções", () => {
  it("rewriteProblem: corte, seção perdida, encolhimento; remoção pedida é aceita", () => {
    const app = bigApp();
    const noSec = app.replace(/<section id="secao-12"[\s\S]*?<\/section>\n/, "");
    expect(rewriteProblem(app, noSec, "mude a cor")).toMatch(/perderia/);
    expect(rewriteProblem(app, noSec, "remova a seção 12")).toBeNull();
    expect(rewriteProblem(app, app.replace("</html>", ""), "x")).toMatch(/cortada/);
    expect(rewriteProblem(app, app + "\n<!-- ... -->", "x")).toMatch(/cortada/);
    expect(rewriteProblem(app, app, "x")).toBeNull();
  });
  it("editFilePaths lê os edit_file da resposta crua", () => {
    expect(editFilePaths(turn([{ type: "edit_file", path: "a" }, { type: "patch_file", path: "b" }]))).toEqual(["a"]);
  });
});

describe("ponto de partida do Vertal Chat (sem corte em 16k)", () => {
  const app = bigApp();
  const CHAT_APP_SEED_MAX = 16_000; // igual ao motor
  const engineSeed = `\n\nEste projeto já tem um app gerado no Vertal Chat ("SunkAI")...\n<<<APP\n${app.slice(0, CHAT_APP_SEED_MAX)}\n<!-- … cortado -->\nAPP>>>`;
  const client = (code: string) => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { title: "SunkAI", generated_code: code } }) }) }) }),
  });

  it("o app inteiro vai ao modelo e vira o index.html base", async () => {
    const st = vibePatchEditFor(ON, { userId: LAERCIO, prompt: "adicione um botão de contato" });
    const messages: Msg[] = [{ role: "system", content: "S" }, { role: "user", content: `adicione um botão de contato${engineSeed}` }];
    const proposed = new Map<string, { content: string; reason?: string }>();
    const send = vi.fn();
    expect(app.slice(0, CHAT_APP_SEED_MAX)).not.toContain('id="secao-12"'); // hoje a seção 12 se perde
    expect(await vibePatchEditSeed(st, { userClient: client(app), projectId: "6c8b09cb", chatAppSeed: engineSeed, messages, proposed, prompt: "adicione um botão de contato", send })).toBe(true);
    expect(messages[1].content).toContain('id="secao-12"');
    expect(messages[1].content).toContain('<footer id="rodape">');
    expect(messages[1].content).not.toContain("… cortado");
    expect(messages[1].content).toContain("patch_file");
    expect(messages[1].content.startsWith("adicione um botão de contato")).toBe(true);
    expect(st.originals.get("index.html")).toBe(app);
    expect(proposed.size).toBe(0); // só entra no diff se o modelo mudar algo
    expect(send).toHaveBeenCalled();
    // Pergunta sem edição: nada proposto (igual a hoje).
    const before = vibePatchEditBeforeTurn(st, proposed)!;
    const q = turn([{ type: "message", reason: "O app tem 12 seções." }]);
    engineApplyEdits(q, proposed);
    await vibePatchEditAfterTurn(st, before, { raw: q, proposed, read: noRead, retry: async () => "" });
    expect(proposed.size).toBe(0);
    // read_file do index.html (cofre vazio) devolve o app inteiro, não "arquivo não existe".
    const obsMsgs: Msg[] = [{ role: "user", content: "Resultado das leituras" }];
    vibePatchEditObservations(st, obsMsgs, [{ path: "index.html", found: false, content: "" }]);
    expect(obsMsgs[0].content).toContain('<footer id="rodape">');
    expect(obsMsgs[0].content).not.toContain("arquivo não existe");
    // Edição por trechos: index.html = app inteiro + a mudança.
    const before2 = vibePatchEditBeforeTurn(st, proposed)!;
    const raw = turn([{ type: "patch_file", path: "index.html", edits: [{ search: '<footer id="rodape">© SunkAI</footer>', replace: '<footer id="rodape">© SunkAI · <a href="#contato">Contato</a></footer>' }] }]);
    await vibePatchEditAfterTurn(st, before2, { raw, proposed, read: noRead, retry: async () => "" });
    const out = proposed.get("index.html")!.content;
    expect(lostSections(app, out)).toEqual([]);
    expect(out.length).toBeGreaterThan(app.length);
  });

  it("acima do teto: índice + trechos para o modelo, original inteiro guardado no servidor", async () => {
    const st = vibePatchEditFor({ ...ON, VERTAL_VIBE_PATCH_EDIT_SEED_MAX_CHARS: "8000" }, { userId: LAERCIO, prompt: "mude o rodapé" });
    const messages: Msg[] = [{ role: "user", content: `mude o rodapé${engineSeed}` }];
    const proposed = new Map<string, { content: string }>();
    await vibePatchEditSeed(st, { userClient: client(app), projectId: "p", chatAppSeed: engineSeed, messages, proposed, prompt: "mude o rodapé" });
    expect(messages[0].content).toContain("ÍNDICE");
    expect(messages[0].content.length).toBeLessThan(12_000);
    expect(st.originals.get("index.html")).toBe(app);
    // E um patch numa seção não mostrada ainda é aplicado contra o original inteiro.
    const before = vibePatchEditBeforeTurn(st, proposed)!;
    const raw = turn([{ type: "patch_file", path: "index.html", edits: [{ search: "<h2>Título 11</h2>", replace: "<h2>FAQ</h2>" }] }]);
    await vibePatchEditAfterTurn(st, before, { raw, proposed, read: noRead, retry: async () => "" });
    expect(proposed.get("index.html")!.content).toBe(app.replace("<h2>Título 11</h2>", "<h2>FAQ</h2>"));
  });

  it("falha ao carregar o projeto → nada muda (fica o seed de hoje)", async () => {
    const st = vibePatchEditFor(ON, { userId: LAERCIO });
    const messages: Msg[] = [{ role: "user", content: `x${engineSeed}` }];
    const proposed = new Map<string, { content: string }>();
    expect(await vibePatchEditSeed(st, { userClient: client(""), projectId: "p", chatAppSeed: engineSeed, messages, proposed, prompt: "x" })).toBe(false);
    expect(messages[0].content).toBe(`x${engineSeed}`);
    expect(proposed.size).toBe(0);
  });

  it("viewForModel: arquivo que cabe vai inteiro", () => {
    expect(viewForModel(app, "x", 200_000)).toEqual({ text: app, full: true });
  });
});

describe("leituras e auto-reparo", () => {
  it("leitura de arquivo grande chega inteira (o motor corta em 12k)", () => {
    const app = bigApp();
    const st = vibePatchEditFor(ON, { userId: LAERCIO });
    const msgs: Msg[] = [{ role: "user", content: "Resultado das leituras: (cortado)" }];
    expect(vibePatchEditObservations(st, msgs, [{ path: "index.html", found: true, content: app }, { path: "novo.ts", found: false, content: "" }], ["Vertal Chat respondeu: ok"])).toBe(true);
    expect(msgs[0].content).toContain('<footer id="rodape">');
    expect(msgs[0].content).toContain("edite com patch_file");
    expect(msgs[0].content).toContain("novo.ts");
    expect(msgs[0].content).toContain("Vertal Chat respondeu: ok");
  });
  it("auto-reparo ganha a dica de corrigir por trechos", () => {
    const st = vibePatchEditFor(ON, { userId: LAERCIO });
    const msgs: Msg[] = [{ role: "user", content: "Sua entrega tem problemas" }];
    vibePatchEditRepairHint(st, msgs);
    expect(msgs[0].content).toContain("patch_file");
  });
  it("guia: mensagem separada com o formato do patch_file", () => {
    const st = vibePatchEditFor(ON, { userId: LAERCIO });
    const [m] = vibePatchEditMessages(st);
    expect(m.role).toBe("user");
    expect(m.content).toContain('"type":"patch_file"');
    expect(m.content.length).toBeLessThan(2_000);
  });
});

describe("engine guard (vibe-code-agent)", () => {
  it("lista fechada: só o vibe-code-agent", () => {
    expect(VIBE_PATCH_EDIT_FLAGGED).toEqual(["supabase/functions/vibe-code-agent/index.ts"]);
  });

  it("o motor ganha exatamente as 8 linhas do modo, fora do prompt de sistema", () => {
    const src = readFileSync(path.join(ROOT, "supabase/functions/vibe-code-agent/index.ts"), "utf8");
    const touched = src.split("\n").map((l) => l.trim()).filter((l) => VIBE_PATCH_EDIT_LINE.test(l));
    expect(touched).toEqual([
      'import { vibePatchEditAfterTurn, vibePatchEditBeforeTurn, vibePatchEditFor, vibePatchEditMessages, vibePatchEditObservations, vibePatchEditRepairHint, vibePatchEditSeed } from "../_shared/vibePatchEdit.ts"; // VIBE_PATCH_EDIT: edição por trechos de arquivo grande (flag desligada por padrão)',
      "const vibePatchEdit = vibePatchEditFor(Deno.env.toObject(), { userId, prompt }); // VIBE_PATCH_EDIT: flag off → { enabled: false } e nada muda",
      "...vibePatchEditMessages(vibePatchEdit, send), // VIBE_PATCH_EDIT: regras do patch_file como mensagem separada (flag off → nada)",
      'if (vibePatchEdit.enabled && chatAppSeed && projectId) await vibePatchEditSeed(vibePatchEdit, { userClient, projectId, chatAppSeed, messages, proposed, prompt, send }).catch((e) => console.warn("[vibe-code-agent] vibePatchEdit seed:", e instanceof Error ? e.message : e)); // VIBE_PATCH_EDIT: app do Chat inteiro como index.html base (sem corte em 16k)',
      "const vibePatchEditTurn = vibePatchEditBeforeTurn(vibePatchEdit, proposed); // VIBE_PATCH_EDIT: foto antes das ações (flag off → null)",
      "if (vibePatchEditTurn) await vibePatchEditAfterTurn(vibePatchEdit, vibePatchEditTurn, { raw: llm.content, proposed, read: (p) => store.read(p), retry: async (extra) => { messages.push(...extra); try { return (await callModel(tier as AgentTier)).content; } finally { messages.splice(messages.length - extra.length, extra.length); } }, send }); // VIBE_PATCH_EDIT: guarda de reescrita + aplica patch_file (1 nova chamada se não casar)",
      "if (vibePatchEdit.enabled) vibePatchEditObservations(vibePatchEdit, messages, observations, chatAnswers); // VIBE_PATCH_EDIT: leitura inteira de arquivo grande (sem corte em 12k)",
      "if (vibePatchEdit.enabled) vibePatchEditRepairHint(vibePatchEdit, messages); // VIBE_PATCH_EDIT: arquivo grande se corrige por trechos",
    ]);
    // Nenhuma linha nova se confunde com as outras pistas do guard.
    expect(touched.some((l) => VIBE_WEB_LINE.test(l) || VERTAL_HALLMARK_DESIGN_LINE.test(l) || VERTAL_KARPATHY_RULES_LINE.test(l) || VERTAL_AI_LINE.test(l))).toBe(false);
    const systemStart = src.indexOf("const system =");
    const systemEnd = src.indexOf(";", src.indexOf("conv?.summary", systemStart));
    expect(src.slice(systemStart, systemEnd)).not.toMatch(/vibePatchEdit/);
    expect(src).toContain("Cada edit_file traz o arquivo FINAL COMPLETO: nunca diffs"); // prompt de sistema intacto
    expect(src).toContain("export const CHAT_APP_SEED_MAX = 16_000;"); // seed antigo intacto com a flag off
  });

  it("vibePatchEditAllow só tira as linhas novas do próprio modo no próprio arquivo", () => {
    const v = [
      "supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector Vertal AI / busca na web do Vibe Code / design Hallmark: if (vibePatchEdit.enabled) vibePatchEditRepairHint(vibePatchEdit, messages);",
      "supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector Vertal AI / busca na web do Vibe Code / design Hallmark: const evil = 1;",
      "supabase/functions/vibe-code-agent/index.ts: linha existente removida/alterada: vibePatchEditFor(x)",
      "supabase/functions/generate-code/index.ts: linha nova fora do conector Vertal AI / busca na web do Vibe Code / design Hallmark: vibePatchEditFor(x)",
      "arquivo do motor alterado: supabase/functions/_shared/llm.ts",
    ];
    expect(vibePatchEditAllow([...v])).toEqual(v.slice(1));
  });

  it("checkEngine: nenhuma linha existente do motor removida ou alterada", () => {
    let res: { violations: string[] } | null = null;
    try {
      res = checkEngine("origin/main");
    } catch {
      return; // checkout raso sem origin/main: o workflow "VERTAL Code AI guard" cobre
    }
    expect(res!.violations).toEqual([]);
  });
});
