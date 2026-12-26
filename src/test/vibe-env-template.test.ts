// @vitest-environment node
// VIBE_ENV_TEMPLATE + IA do app no Preview (07/12/2026, Laércio: "Está dando erro ao pedir para criar um desenho cantando").
// Caso real (SunkAI, conversa ee4e41c9, 23:03–23:07 BRT): cada volta do Vibe Code terminava em
// "arquivo_recusado:.env.example: caminho não permitido" (o próprio agente entregava .env.example, PR #496),
// o conector Vertal AI sumia em pedidos sem a palavra "IA" e o proxy do app recusava o Preview (Origin: null).
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ENV_TEMPLATE_RE, envTemplateValued, isSafePath, lintGeneratedFile } from "../../supabase/functions/_shared/vibeAgentCore";
import { formatVertalAiForPrompt, originAllowed, sandboxedPreviewOrigin, CONNECTOR_DEFAULTS } from "../../supabase/functions/_shared/vertalAiConnector";
import { projectUsesVertalAi, vertalAiForRequest } from "../../supabase/functions/_shared/vertalAiConnectorStore";
import { checkEngine } from "../../scripts/vertal-code-ai/engine-guard.mjs";

const ROOT = path.resolve(__dirname, "../..");
const LAERCIO = "5441b397-7be8-44fc-87e8-8057fdb79a0e";

describe("modelo .env (.env.example) no projeto", () => {
  it.each([".env.example", "web/.env.example", ".env.local.example", ".env.sample", ".env.template", ".env.production.example"])("aceita %s", (p) => {
    expect(ENV_TEMPLATE_RE.test(p)).toBe(true);
    expect(isSafePath(p)).toBe(true);
  });
  it.each([".env", ".env.local", "src/.env.production", ".env.example.bak", "../.env.example", "keys/x.pem", ".git/config"])("continua recusando %s", (p) => {
    expect(isSafePath(p)).toBe(false);
  });
  it("entrega do SunkAI (só nomes) passa no lint", () => {
    const content = "# Variáveis públicas do app (vão para o navegador).\n# Nunca coloque aqui chave secreta.\nVITE_SUPABASE_ANON_KEY=\nVITE_SUPABASE_URL=\nVITE_VERTAL_AI_PROXY_URL=\n";
    expect(lintGeneratedFile(".env.example", content)).toEqual([]);
  });
  it("valores de exemplo passam; valor real é barrado", () => {
    expect(envTemplateValued("API_URL=http://localhost:3000\nNAME=your-app\nPORT=5173\nKEY=<sua chave>\nDEBUG=false")).toEqual([]);
    expect(envTemplateValued("VITE_SUPABASE_URL=https://abcd.supabase.co\nX=")).toEqual(["VITE_SUPABASE_URL"]);
    expect(lintGeneratedFile(".env.example", "OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz123456")).not.toEqual([]);
    expect(lintGeneratedFile(".env.example", "DB_PASSWORD=hunter2hunter2")[0]).toContain("valor real");
  });
  it("'Aplicar' deixa caminho proibido de fora com aviso em vez de parar o pedido", () => {
    const src = readFileSync(path.join(ROOT, "supabase/functions/vibe-code-agent/index.ts"), "utf8");
    const i = src.indexOf("const applyFiles = async");
    const body = src.slice(i, i + 2500);
    expect(body).toMatch(/VIBE_ENV_TEMPLATE \*\/ const refusedPaths = files\.filter\(\(f\) => !isSafePath\(f\.path\)\)/);
    expect(body).toMatch(/refusedPaths\.length === files\.length\) throw new UserFacingError/);
    expect(body).toMatch(/if \(refusedPaths\.length\) files = files\.filter\(\(f\) => isSafePath\(f\.path\)\)/);
    // o filtro vem ANTES do throw antigo "arquivo_recusado:…: caminho não permitido"
    expect(body.indexOf("refusedPaths.length) files =")).toBeLessThan(body.indexOf("arquivo_recusado:${f.path}: caminho não permitido"));
  });
});

describe("IA do app no Preview instantâneo (Origin: null)", () => {
  it("srcdoc sem allow-same-origin manda Origin null: aceito por padrão", () => {
    expect(originAllowed("null", [...CONNECTOR_DEFAULTS.allowedOrigins])).toBe(false); // a lista sozinha recusa
    expect(sandboxedPreviewOrigin("null", {})).toBe(true);
    expect(sandboxedPreviewOrigin("null", { VERTAL_AI_CONNECTOR_NULL_ORIGIN: "false" })).toBe(false);
    expect(sandboxedPreviewOrigin("https://evil.example.com", {})).toBe(false);
    expect(sandboxedPreviewOrigin(null, {})).toBe(false);
  });
  it("o proxy usa a exceção do Preview", () => {
    const src = readFileSync(path.join(ROOT, "supabase/functions/vertal-ai-api/connector.ts"), "utf8");
    expect(src).toMatch(/!originAllowed\(req\.headers\.get\("Origin"\), cfg\.allowedOrigins\) && !sandboxedPreviewOrigin\(/);
  });
});

describe("conector Vertal AI continua ativo em projeto que já usa a Vertal AI", () => {
  const active = { mode: "active" as const, needs: { any: true, text: true, image: false, video: true, voice: false }, connector: { keyId: "k", ref: "vapp_x", proxyUrl: "https://x/p/vapp_x", video: true } };
  it("regra no prompt: helper direto do front, sem rota de servidor própria; desenho cantando = sing (VERTAL_SING), vídeo sem voz = generateVideo", () => {
    const p = formatVertalAiForPrompt(active);
    expect(p).toContain("NÃO crie rota de servidor própria para IA");
    expect(p).toContain("functions.invoke('generate-video')");
    expect(p).toContain("desenho cantando");
    expect(p).toContain("use SEMPRE `sing`");
    expect(p).toContain("generateVideo");
  });

  /** Admin falso: vibe_project_files devolve o que o teste manda; o resto não existe. */
  const fakeAdmin = (rows: Array<{ path: string; content: string }>) => {
    const seen: string[] = [];
    const chain: Record<string, unknown> = {};
    for (const k of ["select", "eq", "or", "order"]) chain[k] = (...a: unknown[]) => { seen.push(`${k}:${a.join(",")}`); return chain; };
    chain.limit = async () => ({ data: rows, error: null });
    return { admin: { from: (t: string) => { seen.push(`from:${t}`); return chain; } }, seen };
  };

  it("SunkAI: rota generate-video lendo VERTAL_AI_API_KEY → usa (com vídeo)", async () => {
    const { admin, seen } = fakeAdmin([{ path: "supabase/functions/generate-video/index.ts", content: "const k = Deno.env.get('VERTAL_AI_API_KEY'); fetch(`${b}/videos/generations`)" }]);
    await expect(projectUsesVertalAi(admin, {}, LAERCIO, "36519244-4541-4fe2-98a3-bdac1630d624")).resolves.toEqual({ video: true });
    expect(seen).toContain("from:vibe_project_files");
    expect(seen).toContain(`eq:project_id,36519244-4541-4fe2-98a3-bdac1630d624`);
    expect(seen).toContain(`eq:user_id,${LAERCIO}`);
  });
  it("helper do conector no projeto → usa", async () => {
    const { admin } = fakeAdmin([{ path: "src/lib/vertalAi.ts", content: "export async function chat() {}" }]);
    await expect(projectUsesVertalAi(admin, {}, LAERCIO, "p1")).resolves.toEqual({ video: false });
  });
  it("sem projeto, sem uso, kill switch ou erro → null", async () => {
    const { admin } = fakeAdmin([{ path: "src/App.tsx", content: "nada de IA aqui" }]);
    await expect(projectUsesVertalAi(admin, {}, LAERCIO, "p1")).resolves.toBeNull();
    await expect(projectUsesVertalAi(admin, {}, LAERCIO, null)).resolves.toBeNull();
    const { admin: a2 } = fakeAdmin([{ path: "src/lib/vertalAi.ts", content: "" }]);
    await expect(projectUsesVertalAi(a2, { VERTAL_AI_CONNECTOR_KEEP_PROJECT: "false" }, LAERCIO, "p1")).resolves.toBeNull();
    const boom = { from: () => { throw new Error("x"); } };
    await expect(projectUsesVertalAi(boom, {}, LAERCIO, "p1")).resolves.toBeNull();
  });
  it("flag do conector desligada: nem consulta o banco (comportamento de antes)", async () => {
    const exploding = new Proxy({}, { get: () => { throw new Error("banco não deveria ser tocado"); } });
    await expect(vertalAiForRequest(exploding, {}, { userId: LAERCIO, projectId: "p1", prompt: "Arrume os erros", request: undefined })).resolves.toEqual({ state: { mode: "off" } });
  });
});

describe("engine guard", () => {
  it("só linhas novas marcadas VIBE_ENV_TEMPLATE no motor", () => {
    let res: { violations: string[] } | null = null;
    try {
      res = checkEngine("origin/main");
    } catch {
      return; // checkout raso sem origin/main: o job "engine guard" do CI roda o script direto
    }
    expect(res!.violations.filter((v) => /vibeAgentCore|vibe-code-agent/.test(v))).toEqual([]);
  });
});
