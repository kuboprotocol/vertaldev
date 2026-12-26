// @vitest-environment node
// Vertal Apps · "Instalar como app" (docs/VERTAL-APPS-INSTALAR.md): núcleo, ponte, flags, textos e engine guard.
import { describe, expect, it } from "vitest";
import {
  APP_PERMISSIONS,
  appBase,
  appColor,
  appInitials,
  cleanAppName,
  DEFAULT_PERMISSIONS,
  detectPlatform,
  getInstalled,
  iframeAllowFor,
  installMethodFor,
  parseAppsPath,
  permissionsFromCode,
  permissionsToCode,
  readAppData,
  readRegistry,
  removeInstalled,
  sandboxFor,
  shortcutFor,
  upsertInstalled,
  versionOf,
  writeAppData,
  VERTAL_APPS_DATA_MAX_CHARS,
  type InstalledApp,
} from "@/lib/vertalApps/core";
import { applyStorageMessage, BRIDGE_MARK, injectBridge, makeNotifyLimiter, parseBridgeMessage } from "@/lib/vertalApps/bridge";
import { vertalAppsAllowed, vertalAppsBuildEnabled, VERTAL_APPS_OWNER_IDS } from "@/lib/vertalApps/flags";
import { APPS_TEXTS, pickAppsLang } from "@/lib/vertalApps/i18n";
import { currentProjectId, launcherVisibleOn } from "@/lib/vertalApps/launcher";
import { injectRuntime } from "@/lib/vibePreview/buildPreview";
import * as workerApps from "../../worker/vertalAppsRoutes";
import { isProtected } from "../../scripts/vertal-code-ai/engine-guard.mjs";

const A = "11111111-2222-4333-8444-555555555555";
const B = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

function mem() {
  const d: Record<string, string> = {};
  return {
    getItem: (k: string) => (k in d ? d[k] : null),
    setItem: (k: string, v: string) => {
      d[k] = String(v);
    },
    removeItem: (k: string) => {
      delete d[k];
    },
  };
}

const app = (id: string, over: Partial<InstalledApp> = {}): InstalledApp => ({
  id,
  name: "Agenda",
  color: "#1F3A5F",
  version: "abc",
  permissions: DEFAULT_PERMISSIONS,
  installedAt: "2026-12-06T00:00:00Z",
  updatedAt: "2026-12-06T00:00:00Z",
  source: "owner",
  ...over,
});

describe("Vertal Apps · flags (só a conta do Laércio por padrão)", () => {
  it("desligado sem VITE_VERTAL_APPS_INSTALL", () => {
    expect(vertalAppsBuildEnabled({})).toBe(false);
    expect(vertalAppsAllowed(VERTAL_APPS_OWNER_IDS[0], {})).toBe(false);
  });
  it("ligado + lista vazia = só ele; '*' = todos", () => {
    const env = { VITE_VERTAL_APPS_INSTALL: "true" };
    expect(vertalAppsAllowed(VERTAL_APPS_OWNER_IDS[0], env)).toBe(true);
    expect(vertalAppsAllowed("outra-conta", env)).toBe(false);
    expect(vertalAppsAllowed("outra-conta", { ...env, VITE_VERTAL_APPS_INSTALL_USER_IDS: "*" })).toBe(true);
    expect(vertalAppsAllowed(null, env)).toBe(false);
  });
  it("site e Worker usam a mesma conta padrão", () => {
    expect(VERTAL_APPS_OWNER_IDS).toEqual(workerApps.VERTAL_APPS_OWNER_IDS);
  });
});

describe("Vertal Apps · caminhos e identidade do app", () => {
  it("/apps → lista; /apps/<uuid>/… → app; resto → null", () => {
    expect(parseAppsPath("/apps")).toEqual({ kind: "list" });
    expect(parseAppsPath("/apps/")).toEqual({ kind: "list" });
    expect(parseAppsPath(`/apps/${A.toUpperCase()}/`)).toEqual({ kind: "app", id: A });
    expect(parseAppsPath(`/apps/${A}/x/y`)).toEqual({ kind: "app", id: A });
    expect(parseAppsPath("/apps/nao-uuid/")).toBeNull();
    expect(parseAppsPath("/app/" + A)).toBeNull();
    expect(appBase(A)).toBe(`/apps/${A}/`);
    expect(appBase(A)).not.toBe(appBase(B));
  });
  it("nome, cor e iniciais iguais no site e no Worker", () => {
    for (const n of ["Controle de Gastos", "ação rápida", "<b>x</b>", "", "Z"]) {
      expect(cleanAppName(n)).toBe(workerApps.cleanAppName(n));
      expect(appColor(null, cleanAppName(n))).toBe(workerApps.appColor(null, cleanAppName(n)));
      expect(appInitials(cleanAppName(n))).toBe(workerApps.appInitials(cleanAppName(n)));
    }
  });
  it("versão muda quando o projeto muda", () => {
    expect(versionOf("a|1")).toMatch(/^[0-9a-f]{8}$/);
    expect(versionOf("a|1")).toBe(versionOf("a|1"));
    expect(versionOf("a|1")).not.toBe(versionOf("a|2"));
  });
});

describe("Vertal Apps · permissões e isolamento", () => {
  it("tudo desligado por padrão", () => {
    for (const k of APP_PERMISSIONS) expect(DEFAULT_PERMISSIONS[k]).toBe(false);
  });
  it("o app NUNCA ganha allow-same-origin nem top-navigation (não vê a sessão do Vertal)", () => {
    const all = { notifications: true, files: true, camera: true, microphone: true, location: true };
    for (const p of [DEFAULT_PERMISSIONS, all]) {
      expect(sandboxFor(p)).not.toContain("allow-same-origin");
      expect(sandboxFor(p)).not.toContain("allow-top-navigation");
      expect(sandboxFor(p)).toContain("allow-scripts");
    }
    expect(sandboxFor(DEFAULT_PERMISSIONS)).not.toContain("allow-downloads");
    expect(sandboxFor({ ...DEFAULT_PERMISSIONS, files: true })).toContain("allow-downloads");
  });
  it("câmera, microfone e localização só entram no allow do iframe quando liberados", () => {
    expect(iframeAllowFor(DEFAULT_PERMISSIONS)).not.toMatch(/camera|microphone|geolocation/);
    const on = iframeAllowFor({ ...DEFAULT_PERMISSIONS, camera: true, location: true });
    expect(on).toContain("camera *");
    expect(on).toContain("geolocation *");
    expect(on).not.toContain("microphone");
  });
  it("código de permissões do QR vai e volta", () => {
    const p = { notifications: true, files: false, camera: true, microphone: true, location: false };
    expect(permissionsFromCode(permissionsToCode(p))).toEqual(p);
    expect(permissionsFromCode(null)).toEqual(DEFAULT_PERMISSIONS);
  });
});

describe("Vertal Apps · Meus apps instalados (localStorage)", () => {
  it("adiciona, atualiza, lista e remove (com os dados do app)", () => {
    const s = mem();
    upsertInstalled(s, app(A));
    upsertInstalled(s, app(B, { name: "Gastos" }));
    upsertInstalled(s, app(A, { version: "def" }));
    expect(readRegistry(s).map((a) => a.id)).toEqual([A, B]);
    expect(getInstalled(s, A)?.version).toBe("def");
    writeAppData(s, A, { tema: "escuro" });
    expect(readAppData(s, A)).toEqual({ tema: "escuro" });
    expect(removeInstalled(s, A).map((a) => a.id)).toEqual([B]);
    expect(readAppData(s, A)).toEqual({});
  });
  it("lixo no armazenamento não quebra e permissões estranhas viram false", () => {
    const s = mem();
    s.setItem("vertal:apps:installed:v1", "{oops");
    expect(readRegistry(s)).toEqual([]);
    s.setItem("vertal:apps:installed:v1", JSON.stringify([{ id: A, name: "X", permissions: { camera: "yes" } }, { id: "bad" }]));
    const list = readRegistry(s);
    expect(list).toHaveLength(1);
    expect(list[0].permissions.camera).toBe(false);
  });
  it("dados acima do limite não são gravados", () => {
    const s = mem();
    expect(writeAppData(s, A, { big: "x".repeat(VERTAL_APPS_DATA_MAX_CHARS) })).toBe(false);
    expect(readAppData(s, A)).toEqual({});
  });
});

describe("Vertal Apps · plataformas", () => {
  const UA = {
    androidChrome: "Mozilla/5.0 (Linux; Android 14; RMX3933) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    macLike: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    winChrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    winEdge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
    linuxFirefox: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
    chromeOS: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  };
  it("cada aparelho recebe o jeito certo de instalar", () => {
    expect(installMethodFor(detectPlatform(UA.androidChrome))).toBe("prompt");
    expect(installMethodFor(detectPlatform(UA.iphone))).toBe("ios-share");
    expect(installMethodFor(detectPlatform(UA.macLike, 5))).toBe("ios-share"); // iPad em modo computador
    expect(installMethodFor(detectPlatform(UA.macLike, 0))).toBe("mac-dock");
    expect(installMethodFor(detectPlatform(UA.winChrome))).toBe("prompt");
    expect(installMethodFor(detectPlatform(UA.winEdge))).toBe("prompt");
    expect(installMethodFor(detectPlatform(UA.chromeOS))).toBe("prompt");
    expect(installMethodFor(detectPlatform(UA.linuxFirefox))).toBe("browser-menu");
  });
  it("atalhos de teclado", () => {
    expect(shortcutFor({ key: "k", ctrlKey: true })).toBe("menu");
    expect(shortcutFor({ key: "K", metaKey: true })).toBe("menu");
    expect(shortcutFor({ key: "U", ctrlKey: true, shiftKey: true })).toBe("update");
    expect(shortcutFor({ key: "Escape" })).toBe("close-menu");
    expect(shortcutFor({ key: "k" })).toBeNull();
  });
});

describe("Vertal Apps · ponte com o app", () => {
  it("só aceita mensagens conhecidas e corta tamanhos", () => {
    expect(parseBridgeMessage(null)).toBeNull();
    expect(parseBridgeMessage({ type: "qualquer" })).toBeNull();
    expect(parseBridgeMessage({ type: "vtl:storage", op: "set", key: "a", value: "b" })).toEqual({ type: "vtl:storage", op: "set", key: "a", value: "b" });
    expect(parseBridgeMessage({ type: "vtl:storage", op: "set", key: "a", value: 1 })).toBeNull();
    expect(parseBridgeMessage({ type: "vtl:storage", op: "set", key: "a", value: "x".repeat(600_000) })).toBeNull();
    const n = parseBridgeMessage({ type: "vtl:notify", title: "x".repeat(500), body: "y" });
    expect(n?.type === "vtl:notify" ? n.title.length : 0).toBe(120);
    expect(parseBridgeMessage({ type: "vtl:notify", title: "  " })).toBeNull();
    expect(parseBridgeMessage({ type: "vtl:ask", what: "camera" })).toBeNull();
    expect(parseBridgeMessage({ type: "vtl:key", action: "menu" })).toEqual({ type: "vtl:key", action: "menu" });
  });
  it("armazenamento do app: set, remove, clear", () => {
    let d = applyStorageMessage({}, { type: "vtl:storage", op: "set", key: "a", value: "1" });
    d = applyStorageMessage(d, { type: "vtl:storage", op: "set", key: "b", value: "2" });
    d = applyStorageMessage(d, { type: "vtl:storage", op: "remove", key: "a" });
    expect(d).toEqual({ b: "2" });
    expect(applyStorageMessage(d, { type: "vtl:storage", op: "clear" })).toEqual({});
  });
  it("limite de notificações", () => {
    let t = 0;
    const ok = makeNotifyLimiter(3000, () => t);
    expect(ok()).toBe(true);
    t = 1000;
    expect(ok()).toBe(false);
    t = 4000;
    expect(ok()).toBe(true);
  });
  it("ponte entra antes do runtime do preview e de qualquer script do app; '</script>' nos dados não quebra", () => {
    const html = injectRuntime("<!doctype html><html><head><script>app()</script></head><body></body></html>");
    const seed = { appId: A, storage: { x: "</script><script>alert(1)</script>" }, permissions: DEFAULT_PERMISSIONS, notificationPermission: "default" as const, lang: "pt" };
    const out = injectBridge(html, seed);
    const iBridge = out.indexOf(BRIDGE_MARK);
    expect(iBridge).toBeGreaterThan(0);
    expect(iBridge).toBeLessThan(out.indexOf("data-vibe-runtime"));
    expect(iBridge).toBeLessThan(out.indexOf("app()"));
    expect(out).not.toContain("</script><script>alert(1)");
    expect(injectBridge("<p>oi</p>", seed)).toContain("<body><p>oi</p></body>");
  });
});

describe("Vertal Apps · botão no Vertal Dev", () => {
  it("aparece no Chat, Vibe Code, Builder e Dashboard; não no resto", () => {
    for (const p of ["/builder", `/builder/${A}`, "/vibe-code", "/creative/chat", "/dashboard", "/m"]) expect(launcherVisibleOn(p)).toBe(true);
    for (const p of ["/", "/pricing", "/apps/", "/creative/studio", "/builderx"]) expect(launcherVisibleOn(p)).toBe(false);
  });
  it("descobre o projeto aberto pela URL ou pelo projeto ativo do Vibe Code", () => {
    const s = mem();
    expect(currentProjectId({ pathname: `/builder/${A}`, search: "" }, s)).toBe(A);
    expect(currentProjectId({ pathname: "/vibe-code", search: `?project=${B}` }, s)).toBe(B);
    s.setItem("kubo:workspace:v1", JSON.stringify({ projectId: B }));
    expect(currentProjectId({ pathname: "/vibe-code", search: "" }, s)).toBe(B);
    expect(currentProjectId({ pathname: "/creative/chat", search: "" }, s)).toBeNull();
  });
});

describe("Vertal Apps · textos pt-BR / en / es", () => {
  it("as três línguas têm as mesmas chaves, sem texto vazio nem emoji", () => {
    const keys = Object.keys(APPS_TEXTS.pt).sort();
    for (const l of ["en", "es"] as const) expect(Object.keys(APPS_TEXTS[l]).sort()).toEqual(keys);
    for (const l of ["pt", "en", "es"] as const) {
      for (const v of Object.values(APPS_TEXTS[l])) {
        expect(v.trim()).not.toBe("");
        expect(v).not.toMatch(/\p{Extended_Pictographic}/u);
      }
    }
  });
  it("língua: salva → navegador → pt-BR", () => {
    expect(pickAppsLang("es-MX", "en")).toBe("es");
    expect(pickAppsLang(null, "en-US")).toBe("en");
    expect(pickAppsLang(null, "fr-FR")).toBe("pt");
  });
});

describe("Vertal Apps · engine guard (puramente aditivo)", () => {
  it("nenhum arquivo do recurso é do motor protegido", () => {
    const files = [
      "src/lib/vertalApps/core.ts",
      "src/lib/vertalApps/bridge.ts",
      "src/lib/vertalApps/flags.ts",
      "src/lib/vertalApps/i18n.ts",
      "src/lib/vertalApps/snapshot.ts",
      "src/lib/vertalApps/launcher.ts",
      "src/lib/vertalApps/head.ts",
      "src/lib/vertalApps/codeStore.ts",
      "src/vertal-apps/CodeStorage.tsx",
      "src/vertal-apps/AppShell.tsx",
      "src/vertal-apps/InstallLauncher.tsx",
      "src/vertal-apps/MyApps.tsx",
      "src/vertal-apps/PermissionsList.tsx",
      "src/vertal-apps/VertalAppsRoot.tsx",
      "src/vertal-apps/installPrompt.ts",
      "src/main.tsx",
      "worker/vertalAppsRoutes.ts",
      "worker/index.ts",
    ];
    for (const f of files) expect(isProtected(f)).toBe(false);
  });
});
