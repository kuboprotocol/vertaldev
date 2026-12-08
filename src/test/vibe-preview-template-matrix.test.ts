// @vitest-environment node
//
// VIBE_PREVIEW_ENV (2026-12-07) — matriz de regressão do Preview instantâneo do Vibe Code.
//
// Caso real (Laércio, 07/12 21:46): "O app parou com um erro: Uncaught Error: supabaseUrl is required" depois de
// integrar uma rota de servidor. O preview montava import.meta.env só com MODE/DEV/PROD. Regra pedida por ele (21:57):
// QUALQUER app/landing do Vibe Code ou do Vertal Chat tem que abrir no Preview sem quebrar.
//
// Para cada modelo de projeto: planPreview → bundleProject (o mesmo esbuild do esbuild-wasm) → o bundle roda de
// verdade num DOM (jsdom), com os imports do esm.sh trocados pelos pacotes locais, e o teste confere que a tela
// apareceu e que não houve erro não tratado.

import { createRequire } from "node:module";
import path from "node:path";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { applyBundle, planPreview, type PreviewFile } from "@/lib/vibePreview/buildPreview";
import { bundleProject } from "@/lib/vibePreview/bundle";
import { isPreviewEnvError, planPreviewEnv, PREVIEW_STUB_URL } from "@/lib/vibePreview/env";

const ROOT = path.resolve(__dirname, "../..");
const rootRequire = createRequire(path.join(ROOT, "package.json"));
function loadEsbuild() {
  try {
    return rootRequire("esbuild");
  } catch {
    return createRequire(rootRequire.resolve("vite"))("esbuild");
  }
}
const esbuild = loadEsbuild();

/** Firebase não é dependência do Vertal Dev: módulo falso com a MESMA regra que derruba apps (apiKey vazia → erro). */
const FAKE_FIREBASE = {
  "firebase/app": `export function initializeApp(cfg){ if(!cfg||!cfg.projectId) throw new Error('Firebase: Error (app/no-options).'); return { options: cfg }; }`,
  "firebase/auth": `export function getAuth(app){ if(!app.options.apiKey) throw new Error('Firebase: Error (auth/invalid-api-key).'); return { app, currentUser: null }; } export function onAuthStateChanged(a, cb){ setTimeout(() => cb(null), 0); return () => {}; }`,
  "firebase/firestore": `export function getFirestore(app){ return { app }; }`,
};

/** Troca https://esm.sh/<pacote>@<versão>/<sub>?deps=… pelo pacote instalado (ou pelo Firebase falso). */
async function runnable(js: string): Promise<string> {
  const res = await esbuild.build({
    stdin: { contents: js, loader: "js", resolveDir: ROOT, sourcefile: "preview.js" },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    target: "es2020",
    define: { "process.env.NODE_ENV": '"development"' },
    logLevel: "silent",
    plugins: [
      {
        name: "esm-sh-local",
        setup(build: { onResolve: (o: object, cb: (a: { path: string }) => unknown) => void; onLoad: (o: object, cb: (a: { path: string }) => unknown) => void }) {
          build.onResolve({ filter: /^https:\/\/esm\.sh\// }, (a) => {
            const spec = a.path.replace("https://esm.sh/", "").split("?")[0];
            const parts = spec.split("/");
            const n = spec.startsWith("@") ? 2 : 1;
            const name = parts.slice(0, n).map((p, i) => (i === n - 1 ? p.split("@")[0] : p)).join("/");
            const bare = name + (parts.length > n ? `/${parts.slice(n).join("/")}` : "");
            if (bare in FAKE_FIREBASE) return { path: bare, namespace: "fake" };
            return { path: rootRequire.resolve(bare) };
          });
          build.onLoad({ filter: /.*/, namespace: "fake" } as object, (a) => ({ contents: FAKE_FIREBASE[a.path as keyof typeof FAKE_FIREBASE], loader: "js" }));
        },
      },
    ],
  });
  if (res.errors?.length) throw new Error(res.errors.map((e: { text: string }) => e.text).join("\n"));
  return res.outputFiles[0].text;
}

interface RunResult {
  text: string;
  errors: string[];
}

/** Monta o preview como o VibeInstantPreview faz e roda o app num DOM. */
async function renderPreview(files: PreviewFile[], opts: { env?: boolean } = { env: true }): Promise<RunResult & { plan: ReturnType<typeof planPreviewEnv> }> {
  const plan = planPreview(files);
  const envPlan = planPreviewEnv(files);
  let html: string;
  let code = "";
  if (plan.kind === "bundle") {
    const out = await bundleProject([...files, ...(plan.extraFiles ?? [])], plan.moduleEntries, esbuild, opts.env === false ? undefined : { env: envPlan.env });
    html = applyBundle(plan, out).replace(/<script type="module" data-vibe-bundle>[\s\S]*?<\/script>/, "");
    code = await runnable(out.js);
  } else if (plan.kind === "html") {
    html = plan.html;
  } else {
    throw new Error("preview vazio");
  }
  // O runtime do preview (data-vibe-runtime) não roda aqui: queremos ver o erro cru do app, sem a rede de segurança.
  html = html.replace(/<script data-vibe-runtime>[\s\S]*?<\/script>/, "").replace(/<script src="https:\/\/cdn\.tailwindcss\.com"><\/script>/, "");
  const errors: string[] = [];
  const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "https://preview.vertal.test/" });
  const w = dom.window as unknown as Window & typeof globalThis & { eval: (s: string) => unknown; fetch?: unknown };
  w.addEventListener("error", (e: ErrorEvent) => errors.push(String(e.error?.message ?? e.message)));
  w.addEventListener("unhandledrejection", (e: PromiseRejectionEvent) => errors.push(String((e.reason as Error)?.message ?? e.reason)));
  // fetch do jsdom não existe: igual ao navegador sem servidor, a chamada falha (o app tem que tratar).
  (w as { fetch: unknown }).fetch = () => Promise.reject(new TypeError("Failed to fetch"));
  (w as { MessageChannel: unknown }).MessageChannel = undefined; // React usa setTimeout no jsdom
  if (code) {
    try {
      w.eval(code);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  await new Promise((r) => setTimeout(r, 120));
  const text = (w.document.body.textContent ?? "").replace(/\s+/g, " ").trim();
  dom.window.close();
  return { text, errors, plan: envPlan };
}

const pkg = (deps: Record<string, string>) => ({ path: "package.json", content: JSON.stringify({ dependencies: { react: "^18.3.1", "react-dom": "^18.3.1", ...deps } }) });
const VITE_HTML = { path: "index.html", content: `<!doctype html><html><head><meta charset="utf-8"/><title>App</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>` };
const MAIN = { path: "src/main.tsx", content: `import { createRoot } from "react-dom/client";\nimport App from "./App";\ncreateRoot(document.getElementById("root")!).render(<App />);` };

const TEMPLATES: Record<string, { files: PreviewFile[]; expectText: string; serverRoutes?: number; stubbed?: string[] }> = {
  "React/Vite": {
    files: [pkg({}), VITE_HTML, MAIN, { path: "src/App.tsx", content: `import { useState } from "react";\nexport default function App(){ const [n] = useState(3); return <main><h1>Tarefas</h1><p>{n} itens</p></main>; }` }],
    expectText: "Tarefas3 itens",
  },
  // O caso do Laércio: cliente Supabase criado no carregamento do módulo, sem .env.
  "Vite + Supabase (sem .env)": {
    files: [
      pkg({ "@supabase/supabase-js": "^2.98.0" }),
      VITE_HTML,
      MAIN,
      { path: "src/lib/supabase.ts", content: `import { createClient } from "@supabase/supabase-js";\nconst url = import.meta.env.VITE_SUPABASE_URL as string | undefined;\nconst anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;\nexport const supabase = createClient(url ?? "", anonKey ?? "", { auth: { persistSession: false } });` },
      { path: "src/App.tsx", content: `import { useEffect, useState } from "react";\nimport { supabase } from "./lib/supabase";\nexport default function App(){ const [err, setErr] = useState(""); useEffect(() => { supabase.functions.invoke("generate-video", { body: { prompt: "x" } }).then(({ error }) => setErr(error ? "falhou" : "ok")).catch(() => setErr("falhou")); }, []); return <main><h1>SunkAI Studio</h1><p>{err}</p></main>; }` },
      { path: "supabase/functions/generate-video/index.ts", content: `Deno.serve(async () => new Response(JSON.stringify({ ok: true })));` },
    ],
    expectText: "SunkAI Studio",
    serverRoutes: 1,
    stubbed: ["VITE_SUPABASE_ANON_KEY", "VITE_SUPABASE_URL"],
  },
  "Vite + Supabase (com .env)": {
    files: [
      pkg({ "@supabase/supabase-js": "^2.98.0" }),
      { path: ".env", content: `VITE_SUPABASE_URL=https://abc.supabase.co\nVITE_SUPABASE_ANON_KEY="anon123"\nSUPABASE_SERVICE_ROLE_KEY=nunca-vai-pro-navegador` },
      VITE_HTML,
      MAIN,
      { path: "src/App.tsx", content: `import { createClient } from "@supabase/supabase-js";\nconst sb = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);\nexport default function App(){ return <p>{sb ? import.meta.env.VITE_SUPABASE_URL : "-"}</p>; }` },
    ],
    expectText: "https://abc.supabase.co",
    stubbed: [],
  },
  "Vite + rotas de API (api/ + Express)": {
    files: [
      pkg({}),
      VITE_HTML,
      MAIN,
      { path: "src/App.tsx", content: `import { useEffect, useState } from "react";\nconst API = import.meta.env.VITE_API_URL ?? "";\nexport default function App(){ const [m, setM] = useState("carregando"); useEffect(() => { fetch(new URL("/api/hello", API || location.origin).toString()).then((r) => r.json()).then((j) => setM(j.msg)).catch(() => setM("sem servidor")); }, []); return <main><h1>Painel</h1><p>{m}</p></main>; }` },
      { path: "api/hello.ts", content: `export default function handler(req, res){ res.json({ msg: "oi" }); }` },
      { path: "server.js", content: `import express from "express";\nconst app = express();\napp.get("/api/hello", (_q, r) => r.json({ msg: "oi" }));\napp.listen(3000);` },
    ],
    expectText: "Painelsem servidor",
    serverRoutes: 2,
    stubbed: ["VITE_API_URL"],
  },
  "Landing estática (HTML/CSS/JS)": {
    files: [
      { path: "index.html", content: `<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><header><h1>Padaria Pão Quente</h1></header><a href="#contato">Contato</a><section id="contato"><p id="ano"></p></section><script src="app.js"></script></body></html>` },
      { path: "style.css", content: `h1{color:#b45309}` },
      { path: "app.js", content: `document.getElementById("ano").textContent = "Desde 1998";` },
    ],
    expectText: "Padaria Pão Quente Contato Desde 1998",
  },
  "Estilo Next (app/page.tsx, next/link, next/image, next/font, NEXT_PUBLIC_)": {
    files: [
      pkg({ next: "14.2.5" }),
      { path: "app/layout.tsx", content: `export default function RootLayout({ children }){ return <html><body>{children}</body></html>; }` },
      { path: "app/globals.css", content: `body{margin:0}` },
      { path: "app/page.tsx", content: `"use client";\nimport Link from "next/link";\nimport Image from "next/image";\nimport { Inter } from "next/font/google";\nimport { useRouter } from "next/navigation";\nimport { Hero } from "@/components/Hero";\nconst inter = Inter({ subsets: ["latin"] });\nconst api = process.env.NEXT_PUBLIC_API_URL;\nexport default function Page(){ const r = useRouter(); return <main className={inter.className}><Hero /><Link href="/precos">Preços</Link><Image src="/logo.png" alt="logo" width={10} height={10} /><button onClick={() => r.push("/x")}>{api ? "api" : "sem api"}</button></main>; }` },
      { path: "components/Hero.tsx", content: `export function Hero(){ return <h1>Agência Aurora</h1>; }` },
      { path: "app/api/contato/route.ts", content: `export async function POST(){ return Response.json({ ok: true }); }` },
    ],
    expectText: "Agência AuroraPreçosapi",
    serverRoutes: 1,
    stubbed: ["NEXT_PUBLIC_API_URL"],
  },
  "Vite + Firebase (sem .env)": {
    files: [
      pkg({ firebase: "^10.12.0" }),
      VITE_HTML,
      MAIN,
      { path: "src/firebase.ts", content: `import { initializeApp } from "firebase/app";\nimport { getAuth } from "firebase/auth";\nconst app = initializeApp({ apiKey: import.meta.env.VITE_FIREBASE_API_KEY, authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN, projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID, appId: import.meta.env.VITE_FIREBASE_APP_ID });\nexport const auth = getAuth(app);` },
      { path: "src/App.tsx", content: `import { auth } from "./firebase";\nexport default function App(){ return <h1>{auth.currentUser ? "logado" : "Entrar"}</h1>; }` },
    ],
    expectText: "Entrar",
    stubbed: ["VITE_FIREBASE_API_KEY", "VITE_FIREBASE_APP_ID", "VITE_FIREBASE_AUTH_DOMAIN", "VITE_FIREBASE_PROJECT_ID"],
  },
  "CRA (public/index.html + src/index.js + REACT_APP_)": {
    files: [
      pkg({}),
      { path: "public/index.html", content: `<!doctype html><html><head><title>CRA</title></head><body><div id="root"></div></body></html>` },
      { path: "src/index.js", content: `import React from "react";\nimport ReactDOM from "react-dom/client";\nReactDOM.createRoot(document.getElementById("root")).render(<h1>{process.env.REACT_APP_TITLE || "Loja"} online</h1>);` },
    ],
    expectText: "Loja online",
    stubbed: [],
  },
};

describe("matriz de modelos: o Preview monta e mostra a tela sem erro não tratado", () => {
  for (const [name, t] of Object.entries(TEMPLATES)) {
    it(name, async () => {
      const r = await renderPreview(t.files);
      expect(r.errors).toEqual([]);
      expect(r.text.replace(/\s+/g, "")).toContain(t.expectText.replace(/\s+/g, ""));
      if (t.serverRoutes !== undefined) expect(r.plan.serverRoutes.length).toBe(t.serverRoutes);
      if (t.stubbed) expect(r.plan.stubbed).toEqual(t.stubbed);
    }, 30_000);
  }
});

describe("antes da correção (regressão)", () => {
  it("sem as variáveis no build, o app Supabase quebra com 'supabaseUrl is required' — o erro que ele viu", async () => {
    const r = await renderPreview(TEMPLATES["Vite + Supabase (sem .env)"].files, { env: false });
    expect(r.errors.join(" ")).toMatch(/supabaseUrl is required/);
    expect(isPreviewEnvError(r.errors[0])).toBe(true);
  }, 30_000);
  it("segredo de servidor nunca entra no bundle; substituto só para o que falta", async () => {
    const files = TEMPLATES["Vite + Supabase (com .env)"].files;
    const plan = planPreview(files);
    if (plan.kind !== "bundle") throw new Error("esperava bundle");
    const out = await bundleProject(files, plan.moduleEntries, esbuild, { env: planPreviewEnv(files).env });
    expect(out.js).toContain("https://abc.supabase.co");
    expect(out.js).not.toContain("nunca-vai-pro-navegador");
    expect(out.js).not.toContain(PREVIEW_STUB_URL);
  }, 30_000);
});
