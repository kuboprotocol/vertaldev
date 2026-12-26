// @vitest-environment node
// Vertal Apps · limites do #465: bibliotecas de CDN offline + notificações com o app fechado (lado do navegador).
// docs/VERTAL-APPS-INSTALAR.md
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null } })) } } }));

import {
  absolutizeCssUrls,
  extractDeps,
  inlineDeps,
  libsCacheName,
  offlineLibsEnabled,
  OFFLINE_LIMITS,
  precacheDeps,
  type CacheLike,
  type CachesLike,
} from "@/lib/vertalApps/offlineDeps";
import { b64urlToBytes, sendPushToInstalls, vertalAppsPushEnabled } from "@/lib/vertalApps/push";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const ID = "11111111-2222-4333-8444-555555555555";

function memCaches() {
  const all = new Map<string, Map<string, Response>>();
  const caches: CachesLike = {
    open: async (n) => {
      if (!all.has(n)) all.set(n, new Map());
      const m = all.get(n)!;
      return { match: async (u: string) => m.get(u)?.clone(), put: async (u: string, r: Response) => void m.set(u, r) } as CacheLike;
    },
    keys: async () => [...all.keys()],
    delete: async (n) => all.delete(n),
  };
  return { caches, all };
}

const HTML = `<html><head>
<script src="https://cdn.tailwindcss.com"></script>
<script defer src='https://unpkg.com/chart.js@4/dist/chart.umd.js'></script>
<script type="module" src="https://esm.sh/react@18"></script>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/x@1/x.css" media="screen">
<script src="/js/local.js"></script>
<script src="http://insecure.example/a.js"></script>
</head><body></body></html>`;

describe("bibliotecas offline · o que entra", () => {
  it("só <script src> clássico e stylesheet https (módulo, relativo e http ficam de fora)", () => {
    expect(extractDeps(HTML).map((d) => `${d.kind} ${d.url}`)).toEqual([
      "script https://cdn.tailwindcss.com/",
      "script https://unpkg.com/chart.js@4/dist/chart.umd.js",
      "style https://cdn.jsdelivr.net/npm/x@1/x.css",
    ]);
  });
  it("flag desligada por padrão", () => {
    expect(offlineLibsEnabled({})).toBe(false);
    expect(offlineLibsEnabled({ VITE_VERTAL_APPS_OFFLINE_LIBS: "true" })).toBe(true);
  });
});

describe("bibliotecas offline · guardar e usar", () => {
  const fetcher = vi.fn(async (u: RequestInfo | URL) => {
    const s = String(u);
    if (s.endsWith(".css")) return new Response("b{background:url(img/x.png)}");
    if (s.includes("chart")) return new Response("window.Chart=1");
    return new Response("window.tw=1;</script>");
  }) as unknown as typeof fetch;

  it("guarda na instalação, abre offline com o conteúdo guardado (cache-first), mantém defer/media", async () => {
    const { caches } = memCaches();
    expect(await precacheDeps(ID, "v1", HTML, { fetch: fetcher, caches })).toEqual({ saved: 3, skipped: 0 });
    // Segunda vez: nada é baixado de novo.
    vi.mocked(fetcher).mockClear();
    await precacheDeps(ID, "v1", HTML, { fetch: fetcher, caches });
    expect(fetcher).not.toHaveBeenCalled();
    // "Sem internet": só o cache.
    const out = await inlineDeps(HTML, await caches.open(libsCacheName(ID, "v1")));
    expect(out.inlined).toBe(3);
    expect(out.html).not.toContain('src="https://cdn.tailwindcss.com"');
    expect(out.html).toMatch(/<script defer src="data:text\/javascript;base64,[^"]+"><\/script>/);
    expect(out.html).toMatch(/<link rel="stylesheet" href="data:text\/css;base64,[^"]+" media="screen">/);
    expect(out.html).toContain('<script type="module" src="https://esm.sh/react@18"></script>');
    const css = /href="data:text\/css;base64,([^"]+)"/.exec(out.html)![1];
    expect(atob(css)).toBe("b{background:url(https://cdn.jsdelivr.net/npm/x@1/img/x.png)}");
    // O "</script>" dentro da biblioteca não quebra o documento (vai em base64).
    expect(out.html.match(/<\/script>/g)!.length).toBe(HTML.match(/<\/script>/g)!.length);
  });

  it("versão nova = cache novo; o da versão antiga é apagado", async () => {
    const { caches, all } = memCaches();
    await precacheDeps(ID, "v1", HTML, { fetch: fetcher, caches });
    await precacheDeps(ID, "v2", HTML, { fetch: fetcher, caches });
    expect([...all.keys()]).toEqual([libsCacheName(ID, "v2")]);
  });

  it("respeita integrity (SRI): conteúdo diferente não é guardado", async () => {
    const { caches } = memCaches();
    const html = `<script src="https://cdn.x/a.js" integrity="sha256-AAAA"></script>`;
    expect(await precacheDeps(ID, "v1", html, { fetch: fetcher, caches })).toEqual({ saved: 0, skipped: 1 });
    const bytes = new TextEncoder().encode("window.tw=1;</script>");
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const ok = `<script src="https://cdn.x/a.js" integrity="sha256-${btoa(String.fromCharCode(...d))}"></script>`;
    expect(await precacheDeps(ID, "v2", ok, { fetch: fetcher, caches })).toEqual({ saved: 1, skipped: 0 });
    const out = await inlineDeps(ok, await caches.open(libsCacheName(ID, "v2")));
    expect(out.html).not.toContain("integrity"); // conferido ao guardar
  });

  it("limite por arquivo e total", async () => {
    const { caches } = memCaches();
    const big = vi.fn(async () => new Response(new Uint8Array(OFFLINE_LIMITS.maxFileBytes + 1))) as unknown as typeof fetch;
    expect(await precacheDeps(ID, "v1", `<script src="https://cdn.x/big.js"></script>`, { fetch: big, caches })).toEqual({ saved: 0, skipped: 1 });
  });

  it("url() do CSS vira absoluto; data:, http(s) e # ficam", () => {
    expect(absolutizeCssUrls("a{b:url('../f.woff')}c{d:url(data:x)}e{f:url(#g)}", "https://cdn.x/css/a.css")).toBe("a{b:url('https://cdn.x/f.woff')}c{d:url(data:x)}e{f:url(#g)}");
  });

  it("AppShell: flag desligada usa o HTML de sempre; app removido apaga também as bibliotecas", () => {
    const shell = readFileSync(`${ROOT}src/vertal-apps/AppShell.tsx`, "utf8");
    expect(shell).toContain("const baseHtml = offlineLibsEnabled() ? frameHtml : snap.html;");
    const snap = readFileSync(`${ROOT}src/lib/vertalApps/snapshot.ts`, "utf8");
    expect(snap).toContain("vertal-apps-libs-${id}-");
  });
});

describe("notificações com o app fechado · navegador", () => {
  it("flag desligada por padrão; chave VAPID decodificada em 65 bytes", () => {
    expect(vertalAppsPushEnabled({})).toBe(false);
    expect(vertalAppsPushEnabled({ VITE_VERTAL_APPS_PUSH: "true" })).toBe(true);
    const key = readFileSync(`${ROOT}wrangler.jsonc`, "utf8").match(/"VERTAL_APPS_VAPID_PUBLIC_KEY": "([^"]+)"/)![1];
    const bytes = b64urlToBytes(key);
    expect(bytes.length).toBe(65);
    expect(bytes[0]).toBe(4);
  });
  it("aviso do dono exige login", async () => {
    expect(await sendPushToInstalls(ID, "Oi", "")).toEqual({ ok: false, error: "login_required" });
  });
  it("opt-in: só assina com a permissão Notificações ligada; desligar desassina", () => {
    const shell = readFileSync(`${ROOT}src/vertal-apps/AppShell.tsx`, "utf8");
    expect(shell).toContain("if (perms.notifications) void ensurePushSubscription(id);");
    expect(shell).toContain("else void removePushSubscription(id);");
    expect(shell).toMatch(/entry\.source === "owner" && vertalAppsPushEnabled\(\)/); // só o dono vê o envio
  });
  it(".env.production e wrangler: ligados só para a conta dele (mesma lista do botão)", () => {
    const env = readFileSync(`${ROOT}.env.production`, "utf8");
    for (const k of ["VITE_VERTAL_APPS_PUSH", "VITE_VERTAL_APPS_OFFLINE_LIBS", "VITE_VERTAL_APPS_GITLAB_PUSH"]) expect(env).toMatch(new RegExp(`^${k}=true$`, "m"));
    expect(env).toMatch(/^VITE_VERTAL_APPS_INSTALL_USER_IDS=$/m);
    const w = readFileSync(`${ROOT}wrangler.jsonc`, "utf8");
    expect(w).toMatch(/"VERTAL_APPS_PUSH_ENABLED": "true"/);
    expect(w).toMatch(/"VERTAL_APPS_INSTALL_USER_IDS": ""/);
    expect(w).toMatch(/"binding": "VERTAL_APPS_PUSH"/);
    expect(w).not.toMatch(/VERTAL_APPS_VAPID_PRIVATE_KEY"\s*:/); // a privada é segredo do Worker, nunca no repositório
  });
});
