// @vitest-environment node
//
// VIBE_PREVIEW_ENV (2026-12-07): variáveis do app e rotas de servidor no Preview instantâneo (unidades).
// A matriz que roda os apps de verdade está em vibe-preview-template-matrix.test.ts.

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { injectRuntime, planPreview, PREVIEW_RUNTIME, SYNTH_ENTRY } from "@/lib/vibePreview/buildPreview";
import { nextShim } from "@/lib/vibePreview/bundle";
import {
  detectBackends,
  detectServerRoutes,
  envDefines,
  injectPreviewNotice,
  isPreviewEnvError,
  parseDotEnv,
  planPreviewEnv,
  PREVIEW_STUB_URL,
  previewEnvNoticeText,
  projectEnvFromFiles,
  referencedPublicEnv,
  stubValueFor,
} from "@/lib/vibePreview/env";
import { normalizePreviewMessage } from "@/lib/vibeReview/previewErrors";

const ROOT = path.resolve(__dirname, "../..");

describe(".env do projeto e Cofre", () => {
  it("lê .env como o Vite (ordem, aspas, comentários) e só entrega variáveis públicas", () => {
    expect(parseDotEnv(`# c\nexport VITE_A="1 2"\nVITE_B=x # nota\nVITE_C='y'\nBAD LINE`)).toEqual({ VITE_A: "1 2", VITE_B: "x", VITE_C: "y" });
    const files = [
      { path: ".env", content: "VITE_URL=a\nSUPABASE_SERVICE_ROLE_KEY=segredo\nNEXT_PUBLIC_X=1" },
      { path: ".env.local", content: "VITE_URL=b\nVITE_EMPTY=" },
      { path: ".env.example", content: "VITE_FROM_EXAMPLE=nao-usa" },
    ];
    expect(projectEnvFromFiles(files)).toEqual({ VITE_URL: "b", NEXT_PUBLIC_X: "1" });
  });
  it("Cofre (provided) vale; .env do projeto vence; o que falta ganha substituto só de configuração", () => {
    const files = [
      { path: ".env", content: "VITE_SUPABASE_URL=https://real.supabase.co" },
      { path: "src/a.ts", content: "import.meta.env.VITE_SUPABASE_URL; import.meta.env.VITE_SUPABASE_ANON_KEY; import.meta.env.VITE_SLOGAN; process.env.NEXT_PUBLIC_API_URL; import.meta.env.MODE" },
    ];
    const plan = planPreviewEnv(files, { VITE_SUPABASE_URL: "https://cofre", VITE_SUPABASE_ANON_KEY: "anon-do-cofre", SECRET_KEY: "x" });
    expect(plan.env.VITE_SUPABASE_URL).toBe("https://real.supabase.co");
    expect(plan.env.VITE_SUPABASE_ANON_KEY).toBe("anon-do-cofre");
    expect(plan.env.SECRET_KEY).toBeUndefined();
    expect(plan.stubbed).toEqual(["NEXT_PUBLIC_API_URL"]);
    expect(plan.env.VITE_SLOGAN).toBeUndefined();
    expect(planPreviewEnv(files, {}, { stubs: false }).stubbed).toEqual([]);
    expect(stubValueFor("VITE_FIREBASE_AUTH_DOMAIN")).toBe("preview-sem-backend.vertal.invalid");
    expect(stubValueFor("VITE_API_BASE")).toBe(PREVIEW_STUB_URL);
    expect(stubValueFor("VITE_TITLE")).toBeNull();
    expect(referencedPublicEnv([{ path: "supabase/functions/x/index.ts", content: "process.env.VITE_ONLY_SERVER" }])).toEqual([]);
  });
  it("import.meta.env e process.env ganham as mesmas variáveis no build", () => {
    const d = envDefines({ VITE_A: "1" });
    expect(JSON.parse(d["import.meta.env"])).toMatchObject({ VITE_A: "1", MODE: "development", DEV: true });
    expect(JSON.parse(d["process.env"])).toEqual({ VITE_A: "1", NODE_ENV: "development" });
  });
});

describe("rotas de servidor e backends", () => {
  it("detecta supabase/functions, api/, Express, rotas estilo Next; ignora _shared", () => {
    const files = [
      { path: "supabase/functions/generate-video/index.ts", content: "Deno.serve()" },
      { path: "supabase/functions/_shared/cors.ts", content: "" },
      { path: "api/hello.ts", content: "" },
      { path: "app/api/x/route.ts", content: "" },
      { path: "server.js", content: "const app = express(); app.listen(3000)" },
      { path: "src/App.tsx", content: `import { createClient } from "@supabase/supabase-js"; import { getAuth } from "firebase/auth";` },
    ];
    expect(detectServerRoutes(files)).toEqual(["api/hello.ts", "app/api/x/route.ts", "server.js", "supabase/functions/generate-video"]);
    expect(detectBackends(files).sort()).toEqual(["firebase", "supabase"]);
    expect(previewEnvNoticeText({ stubbed: ["VITE_SUPABASE_URL"], serverRoutes: ["supabase/functions/generate-video"] })).toMatch(/^As rotas de servidor \(supabase\/functions\/generate-video\) não rodam no Preview instantâneo; a variável VITE_SUPABASE_URL não está configurada/);
    expect(previewEnvNoticeText({ stubbed: [], serverRoutes: [] })).toBe("");
  });
  it("com rota de servidor, o iframe sabe disso (falha de rede vira aviso, não 'bug do app')", () => {
    const html = injectPreviewNotice("<html><body><div id=root></div></body></html>", { stubbed: [], serverRoutes: ["api/x.ts"] }, { banner: false });
    expect(html).toContain("window.__vibePreviewServer=1");
    expect(html).not.toContain("data-vibe-env-notice");
    expect(injectPreviewNotice("<body></body>", { stubbed: ["VITE_A"], serverRoutes: [] })).toContain("data-vibe-env-notice");
  });
});

describe("erro de configuração ausente nunca vai para a fila de correções", () => {
  it("classifica os erros que o Laércio viu e os parecidos (Supabase, Firebase, variável)", () => {
    for (const m of ["Uncaught Error: supabaseUrl is required.", "supabaseKey is required.", "Firebase: Error (auth/invalid-api-key).", "Missing VITE_API_URL", "process is not defined"]) expect(isPreviewEnvError(m)).toBe(true);
    for (const m of ["Cannot read properties of undefined (reading 'map')", "x is not a function"]) expect(isPreviewEnvError(m)).toBe(false);
  });
  it("o runtime do iframe manda 'vibe-preview-notice' (ignorado pela fila) e mostra aviso amigável", () => {
    expect(PREVIEW_RUNTIME).toContain("vibe-preview-notice");
    expect(PREVIEW_RUNTIME).toContain("não foi para a fila de correções");
    expect(normalizePreviewMessage({ type: "vibe-preview-notice", message: "supabaseUrl is required." })).toBeNull();
    expect(normalizePreviewMessage({ type: "vibe-preview-error", message: "x is not a function" })).toBe("x is not a function");
    // a regex embutida no runtime é válida e igual à do módulo
    const m = /var ENV=new RegExp\(("(?:[^"\\]|\\.)*"),"i"\)/.exec(injectRuntime("<p>x</p>"));
    expect(m).toBeTruthy();
    expect(new RegExp(JSON.parse(m![1]), "i").test("supabaseUrl is required")).toBe(true);
    const src = readFileSync(path.join(ROOT, "src/components/vibe-preview/VibeInstantPreview.tsx"), "utf8");
    expect(src).toContain("!isPreviewEnvError(text)");
  });
});

describe("projetos sem <script type=module>", () => {
  it("estilo Next: app/page.tsx vira entry sintético com globals.css", () => {
    const plan = planPreview([{ path: "app/page.tsx", content: "export default function P(){return <p/>}" }, { path: "app/globals.css", content: "" }]);
    expect(plan.kind).toBe("bundle");
    if (plan.kind !== "bundle") return;
    expect(plan.moduleEntries).toEqual([SYNTH_ENTRY]);
    expect(plan.extraFiles?.[0].content).toContain('import "/app/globals.css"');
    expect(plan.extraFiles?.[0].content).toContain('import Page from "/app/page.tsx"');
  });
  it("só src/main.tsx (sem index.html) e CRA (public/index.html sem script) também montam", () => {
    const main = { path: "src/main.tsx", content: "createRoot(document.getElementById('root')!).render(<p/>)" };
    expect(planPreview([main]).kind).toBe("bundle");
    const cra = planPreview([{ path: "public/index.html", content: '<html><body><div id="root"></div></body></html>' }, { path: "src/index.js", content: "ReactDOM.createRoot(x).render(<p/>)" }]);
    expect(cra.kind === "bundle" && cra.moduleEntries).toEqual(["src/index.js"]);
  });
  it("landing estática continua igual (HTML direto, sem bundle)", () => {
    expect(planPreview([{ path: "index.html", content: "<html><body><h1>Oi</h1></body></html>" }]).kind).toBe("html");
  });
  it("next/* vira shim leve; next/font exporta as fontes importadas", () => {
    expect(nextShim("next/link")).toContain('createElement("a"');
    expect(nextShim("next/navigation")).toContain("export function useRouter");
    const font = nextShim("next/font/google", [{ path: "app/page.tsx", content: `import { Inter, Roboto_Mono as Mono } from "next/font/google";` }]);
    expect(font).toContain("export const Inter = font;");
    expect(font).toContain("export const Roboto_Mono = font;");
  });
});
