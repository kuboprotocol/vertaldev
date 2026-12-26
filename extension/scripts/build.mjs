// Build da extensão Vertal Chat (Chrome/Edge/Brave MV3 + Firefox experimental).
//   node extension/scripts/build.mjs            → extension/dist/{chrome,firefox} + extension/release/*.zip
//   VERTAL_EXT_TEST=1 VERTAL_EXT_SUPABASE_URL=http://127.0.0.1:PORT VERTAL_EXT_SITE=http://127.0.0.1:PORT \
//     node extension/scripts/build.mjs --out extension/dist-test --no-zip   → build de teste (Playwright, servidor falso)
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

// esbuild vem com o Vite (nem sempre fica na raiz do node_modules): tenta direto e, se não achar, pelo Vite.
async function loadEsbuild() {
  try {
    return await import("esbuild");
  } catch {
    const req = createRequire(import.meta.url);
    const viaVite = createRequire(req.resolve("vite/package.json")).resolve("esbuild");
    return await import(pathToFileURL(viaVite).href);
  }
}
const esbuild = await loadEsbuild();
const build = esbuild.build ?? esbuild.default.build;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const outArg = args.includes("--out") ? args[args.indexOf("--out") + 1] : null;
const OUT = outArg ? resolve(process.cwd(), outArg) : join(ROOT, "dist");
const ZIP = !args.includes("--no-zip");
const TEST = process.env.VERTAL_EXT_TEST === "1";
const pkg = JSON.parse(readFileSync(join(ROOT, "version.json"), "utf8"));
const VERSION = pkg.version;
const SUPABASE_URL = process.env.VERTAL_EXT_SUPABASE_URL || "https://sccizjlpwezsgaxkclot.supabase.co";
const SUPABASE_KEY = process.env.VERTAL_EXT_SUPABASE_KEY || "sb_publishable_8n6OQz5s_ht_yibdyVMPlg_lyHIWHc1";
const SITE = process.env.VERTAL_EXT_SITE || "https://vertal.dev";

const define = {
  __VERTAL_SUPABASE_URL__: JSON.stringify(SUPABASE_URL),
  __VERTAL_SUPABASE_KEY__: JSON.stringify(SUPABASE_KEY),
  __VERTAL_SITE__: JSON.stringify(SITE),
  __VERTAL_EXT_VERSION__: JSON.stringify(VERSION),
  __VERTAL_CONNECT_ORIGINS__: JSON.stringify(TEST ? ["https://vertal.dev", "https://www.vertal.dev", new URL(SITE).origin] : ["https://vertal.dev", "https://www.vertal.dev"]),
};

const ENTRIES = {
  background: "src/background.ts",
  "content/agent": "src/content/agent.ts",
  "content/connect": "src/content/connect.ts",
  "sidepanel/sidepanel": "src/sidepanel/sidepanel.ts",
};

function manifest(target) {
  const connect = ["https://vertal.dev/extension/connect*", "https://www.vertal.dev/extension/connect*"];
  const hosts = [`${new URL(SUPABASE_URL).origin}/*`];
  if (TEST) { hosts.push("http://127.0.0.1/*", "http://localhost/*"); connect.push("http://127.0.0.1/extension/connect*"); }
  const base = {
    manifest_version: 3,
    name: "__MSG_extName__",
    short_name: "Vertal Chat",
    description: "__MSG_extDescription__",
    default_locale: "en",
    version: VERSION,
    icons: { 16: "icons/icon-16.png", 32: "icons/icon-32.png", 48: "icons/icon-48.png", 128: "icons/icon-128.png" },
    action: { default_title: "Vertal Chat", default_icon: { 16: "icons/icon-16.png", 32: "icons/icon-32.png" } },
    host_permissions: hosts,
    optional_host_permissions: ["https://*/*", "http://*/*"],
    content_scripts: [{ matches: connect, js: ["content/connect.js"], run_at: "document_idle" }],
    content_security_policy: { extension_pages: "script-src 'self'; object-src 'self'" },
    homepage_url: "https://vertal.dev",
  };
  if (target === "chrome") {
    return {
      ...base,
      minimum_chrome_version: "116",
      permissions: ["sidePanel", "storage", "scripting", "tabs", "tabGroups"],
      side_panel: { default_path: "sidepanel/sidepanel.html" },
      background: { service_worker: "background.js" },
    };
  }
  return {
    ...base,
    permissions: ["storage", "scripting", "tabs"],
    sidebar_action: { default_title: "Vertal Chat", default_panel: "sidepanel/sidepanel.html", default_icon: { 16: "icons/icon-16.png", 32: "icons/icon-32.png" } },
    background: { scripts: ["background.js"] },
    browser_specific_settings: { gecko: { id: "vertal-chat@vertal.dev", strict_min_version: "128.0", data_collection_permissions: { required: ["websiteContent", "authenticationInfo"] } } },
  };
}

async function buildTarget(target) {
  const dir = join(OUT, target);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  await build({
    absWorkingDir: ROOT,
    entryPoints: Object.fromEntries(Object.entries(ENTRIES).map(([k, v]) => [k, join(ROOT, v)])),
    outdir: dir,
    bundle: true,
    format: "iife",
    target: target === "chrome" ? "chrome116" : "firefox128",
    minify: !TEST,
    sourcemap: false,
    legalComments: "none",
    define,
    logLevel: "warning",
  });
  cpSync(join(ROOT, "src/sidepanel/sidepanel.html"), join(dir, "sidepanel/sidepanel.html"));
  cpSync(join(ROOT, "src/sidepanel/sidepanel.css"), join(dir, "sidepanel/sidepanel.css"));
  cpSync(join(ROOT, "public/icons"), join(dir, "icons"), { recursive: true });
  cpSync(join(ROOT, "public/_locales"), join(dir, "_locales"), { recursive: true });
  // Página do painel: script clássico (iife), não módulo.
  const html = join(dir, "sidepanel/sidepanel.html");
  writeFileSync(html, readFileSync(html, "utf8").replace('<script src="sidepanel.js" type="module"></script>', '<script src="sidepanel.js" defer></script>'));
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest(target), null, 2));
  if (ZIP) {
    const rel = join(ROOT, "release");
    mkdirSync(rel, { recursive: true });
    const zip = join(rel, `vertal-chat-extension-${target}-${VERSION}.zip`);
    rmSync(zip, { force: true });
    execFileSync("zip", ["-qrX", zip, "."], { cwd: dir });
    console.log(`zip: ${zip}`);
  }
  console.log(`ok: ${dir}`);
}

if (!existsSync(join(ROOT, "public/_locales"))) throw new Error("faltam os _locales");
for (const t of ["chrome", "firefox"]) await buildTarget(t);
