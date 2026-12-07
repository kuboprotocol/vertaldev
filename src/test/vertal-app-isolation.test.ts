// @vitest-environment node
// Regression test: app publicado em /app/<id> rodava com a origem do vertal.dev (iframe srcdoc COM allow-same-origin),
// então o código do app conseguia ler a sessão de quem estava logado. docs/VERTAL-APP-ISOLATION.md
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  applyStorage,
  isolatePublicAppHtml,
  isolationScript,
  parseStorageMessage,
  PUBLIC_APP_ALLOW_ISOLATED,
  PUBLIC_APP_META_CSP,
  PUBLIC_APP_SANDBOX_ISOLATED,
  PUBLIC_APP_SANDBOX_LEGACY,
  publicAppDataKey,
  readPublicAppData,
  VERTAL_APP_ISOLATION_OWNER_IDS,
  vertalAppIsolationBuildEnabled,
  vertalAppIsolationFor,
  writePublicAppData,
} from "@/lib/vertalApps/isolation";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const read = (p: string) => readFileSync(`${ROOT}${p}`, "utf8");
const OWNER = VERTAL_APP_ISOLATION_OWNER_IDS[0];
const OTHER = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const APP = "11111111-2222-4333-8444-555555555555";

describe("isolamento do app publicado · flag", () => {
  it("desligada = ninguém isolado (página exatamente como antes)", () => {
    expect(vertalAppIsolationBuildEnabled({})).toBe(false);
    expect(vertalAppIsolationFor(OWNER, {})).toBe(false);
    expect(vertalAppIsolationFor(OWNER, { VITE_VERTAL_APP_ISOLATION: "false" })).toBe(false);
  });
  it("lista vazia = só a conta do Laércio", () => {
    const env = { VITE_VERTAL_APP_ISOLATION: "true", VITE_VERTAL_APP_ISOLATION_USER_IDS: "" };
    expect(vertalAppIsolationFor(OWNER, env)).toBe(true);
    expect(vertalAppIsolationFor(OTHER, env)).toBe(false);
    expect(vertalAppIsolationFor(null, env)).toBe(false);
  });
  it('"*" = todo visitante, inclusive sem login', () => {
    const env = { VITE_VERTAL_APP_ISOLATION: "true", VITE_VERTAL_APP_ISOLATION_USER_IDS: "*" };
    expect(vertalAppIsolationFor(OTHER, env)).toBe(true);
    expect(vertalAppIsolationFor(null, env)).toBe(true);
  });
  it(".env.production liga só para a conta dele (lista vazia)", () => {
    const env = read(".env.production");
    expect(env).toMatch(/^VITE_VERTAL_APP_ISOLATION=true$/m);
    expect(env).toMatch(/^VITE_VERTAL_APP_ISOLATION_USER_IDS=$/m);
  });
});

describe("isolamento do app publicado · iframe", () => {
  it("sandbox isolado NUNCA tem allow-same-origin nem allow-top-navigation", () => {
    expect(PUBLIC_APP_SANDBOX_ISOLATED).not.toMatch(/allow-same-origin/);
    expect(PUBLIC_APP_SANDBOX_ISOLATED).not.toMatch(/allow-top-navigation/);
    // Mantém o que o app já podia fazer: scripts, formulários, popups, alert/confirm.
    for (const f of ["allow-scripts", "allow-forms", "allow-popups", "allow-modals"]) expect(PUBLIC_APP_SANDBOX_ISOLATED).toContain(f);
  });
  it("microfone e localização seguem delegados (antes vinham da mesma origem); câmera continua fora", () => {
    expect(PUBLIC_APP_ALLOW_ISOLATED).toContain("microphone");
    expect(PUBLIC_APP_ALLOW_ISOLATED).toContain("geolocation");
    expect(PUBLIC_APP_ALLOW_ISOLATED).not.toContain("camera");
  });
  it("PublicAppPage: caminho antigo intacto + caminho isolado atrás da flag", () => {
    const src = read("src/pages/PublicAppPage.tsx");
    expect(src).toContain(`sandbox="${PUBLIC_APP_SANDBOX_LEGACY}"`); // flag desligada = igual a antes
    expect(src).toContain("sandbox={PUBLIC_APP_SANDBOX_ISOLATED}");
    expect(src).toContain("vertalAppIsolationFor(");
    expect(src).toContain("e.source !== frameRef.current.contentWindow"); // só aceita mensagens do próprio app
    expect(src).toMatch(/useMemo\(\s*\(\) => \(isolated/); // documento montado uma vez (salvar dados não recarrega o app)
  });
  it("as outras molduras de código do usuário já eram isoladas (/embed, Vertal Chat, Vibe Code preview, Vertal Apps)", () => {
    expect(read("src/embed/app/EmbedRoot.tsx")).toMatch(/<iframe srcDoc=\{srcDoc\} title="Preview" sandbox="allow-scripts allow-forms allow-popups allow-modals"/);
    expect(read("src/vertal-apps/AppShell.tsx")).toContain("sandbox={sandboxFor(perms)}");
  });
});

describe("isolamento do app publicado · documento do app", () => {
  it("põe CSP e ponte no começo do <head>, antes do código do app", () => {
    const out = isolatePublicAppHtml('<html><head><script>window.x=1</script></head><body>oi</body></html>', { appId: APP, storage: {} });
    const csp = out.indexOf(PUBLIC_APP_META_CSP);
    const bridge = out.indexOf("data-vertal-app-isolation");
    const app = out.indexOf("window.x=1");
    expect(csp).toBeGreaterThan(0);
    expect(bridge).toBeGreaterThan(csp);
    expect(app).toBeGreaterThan(bridge);
    expect(PUBLIC_APP_META_CSP).toContain("object-src 'none'");
  });
  it("HTML sem <head> ou só fragmento também recebe a ponte", () => {
    expect(isolatePublicAppHtml("<html><body>a</body></html>", { appId: APP, storage: {} })).toContain("<head><meta http-equiv");
    expect(isolatePublicAppHtml("<div>a</div>", { appId: APP, storage: {} })).toMatch(/^<!DOCTYPE html>/);
  });
  it("dados do app no script não quebram o <script> (</script> escapado)", () => {
    const s = isolationScript({ appId: APP, storage: { k: "</script><img src=x onerror=alert(1)>" } });
    expect(s.match(/<\/script>/g)?.length).toBe(1);
  });
  it("a ponte dá localStorage/sessionStorage/cookie ao app e só posta para o pai", () => {
    const posted: unknown[] = [];
    const win: Record<string, unknown> = {};
    const doc: Record<string, unknown> = {};
    const code = isolationScript({ appId: APP, storage: { a: "1" } }).replace(/^<script[^>]*>/, "").replace(/<\/script>$/, "");
    // Roda o script como se fosse o app: window/document próprios, parent.postMessage capturado.
    new Function("window", "document", "parent", code)(win, doc, { postMessage: (m: unknown) => posted.push(m) });
    const ls = win.localStorage as Storage;
    expect(ls.getItem("a")).toBe("1");
    ls.setItem("b", "2");
    ls.removeItem("a");
    expect(ls.length).toBe(1);
    expect(posted).toEqual([{ type: "vtl:storage", op: "set", key: "b", value: "2" }, { type: "vtl:storage", op: "remove", key: "a" }]);
    (win.sessionStorage as Storage).setItem("s", "x");
    expect(posted).toHaveLength(2); // sessionStorage não é guardado
    doc.cookie = "t=1; path=/";
    doc.cookie = "u=2";
    expect(doc.cookie).toBe("t=1; u=2");
    doc.cookie = "t=; max-age=0";
    expect(doc.cookie).toBe("u=2");
  });
});

describe("isolamento do app publicado · dados guardados pela página", () => {
  it("valida mensagens do app e ignora o resto", () => {
    expect(parseStorageMessage({ type: "vtl:storage", op: "set", key: "k", value: "v" })).toEqual({ op: "set", key: "k", value: "v" });
    expect(parseStorageMessage({ type: "vtl:storage", op: "clear" })).toEqual({ op: "clear" });
    expect(parseStorageMessage({ type: "vtl:storage", op: "set", key: "", value: "v" })).toBeNull();
    expect(parseStorageMessage({ type: "vtl:storage", op: "set", key: "k", value: 1 })).toBeNull();
    expect(parseStorageMessage({ type: "vtl:storage", op: "set", key: "k", value: "x".repeat(500_001) })).toBeNull();
    expect(parseStorageMessage({ type: "outra" })).toBeNull();
    expect(parseStorageMessage("x")).toBeNull();
  });
  it("aplica, apaga e respeita o limite total de 2 MB", () => {
    let d = applyStorage({}, { op: "set", key: "a", value: "1" });
    d = applyStorage(d, { op: "set", key: "b", value: "2" });
    d = applyStorage(d, { op: "remove", key: "a" });
    expect(d).toEqual({ b: "2" });
    const big = { k: "x".repeat(1_999_000) };
    expect(applyStorage(big, { op: "set", key: "k2", value: "y".repeat(10_000) })).toBe(big);
    expect(applyStorage(d, { op: "clear" })).toEqual({});
  });
  it("guarda por app, na mesma chave do Vertal Apps instalado (o mesmo app no aparelho vê os mesmos dados)", () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: vi.fn((k: string, v: string) => void mem.set(k, v)) };
    expect(writePublicAppData(storage, APP.toUpperCase(), { a: "1" })).toBe(true);
    expect(publicAppDataKey(APP)).toBe(`vertal:apps:data:${APP}`);
    expect(readPublicAppData(storage, APP)).toEqual({ a: "1" });
    mem.set(publicAppDataKey(APP), "lixo{");
    expect(readPublicAppData(storage, APP)).toEqual({});
  });
});
