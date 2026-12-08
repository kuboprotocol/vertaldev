// @vitest-environment node
// NAV_HUMAN_CHECK (08/12/2026): caixinha "Não sou um robô" / "Verify you are human" no Vertal Navigator.
// Caso real: login do Substack parou em "Please complete the captcha to continue" (reCAPTCHA v2) e o agente desistiu.
// A detecção/clique está em infra/vertal-browser/navd_humancheck.py (unittest test_navd_humancheck.py); aqui: flag, Worker, guarda.
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  NAV_HUMAN_CHECK_OWNER_IDS, loadNavHumanCheckConfig, navHumanCheckAccessResponse, navHumanCheckAllowed,
} from "../../supabase/functions/_shared/navHumanCheck";
import { navdHumanCheck } from "../../worker/navHumanCheck";
import { NAV_HUMAN_CHECK_FLAGGED, NAV_HUMAN_CHECK_LINE, checkEngine } from "../../scripts/vertal-code-ai/engine-guard.mjs";

const OWNER = NAV_HUMAN_CHECK_OWNER_IDS[0];
const OTHER = "11111111-2222-3333-4444-555555555555";

describe("NAV_HUMAN_CHECK · flag", () => {
  it("off by default (nothing set)", () => {
    const cfg = loadNavHumanCheckConfig({});
    expect(cfg.enabled).toBe(false);
    expect(navHumanCheckAllowed(cfg, OWNER)).toBe(false);
    expect(navHumanCheckAccessResponse(OWNER, {})[0]).toBe(404);
  });
  it("enabled + empty allowlist = only Laércio", () => {
    const env = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_NAV_HUMAN_CHECK_ENABLED: "true" }) };
    expect(navHumanCheckAccessResponse(OWNER, env)).toEqual([200, { ok: true, enabled: true }]);
    expect(navHumanCheckAccessResponse(OTHER, env)[0]).toBe(404);
    expect(navHumanCheckAccessResponse(null, env)[0]).toBe(404);
  });
  it("explicit allowlist and '*'", () => {
    const list = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_NAV_HUMAN_CHECK_ENABLED: true, VERTAL_NAV_HUMAN_CHECK_USER_IDS: [OTHER] }) };
    expect(navHumanCheckAccessResponse(OTHER, list)[0]).toBe(200);
    expect(navHumanCheckAccessResponse(OWNER, list)[0]).toBe(404);
    const all = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_NAV_HUMAN_CHECK_ENABLED: "true", VERTAL_NAV_HUMAN_CHECK_USER_IDS: "*" }) };
    expect(navHumanCheckAccessResponse(OTHER, all)[0]).toBe(200);
  });
  it("standalone secret wins over VERTAL_GPU_CONFIG; bad JSON = off", () => {
    const env = { VERTAL_NAV_HUMAN_CHECK_ENABLED: "false", VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_NAV_HUMAN_CHECK_ENABLED: "true" }) };
    expect(navHumanCheckAccessResponse(OWNER, env)[0]).toBe(404);
    expect(navHumanCheckAccessResponse(OWNER, { VERTAL_GPU_CONFIG: "{nope" })[0]).toBe(404);
  });
  it("ignores unrelated keys in VERTAL_GPU_CONFIG", () => {
    const env = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_KYC_HANDOFF_ENABLED: "true" }) };
    expect(navHumanCheckAccessResponse(OWNER, env)[0]).toBe(404);
  });
});

describe("NAV_HUMAN_CHECK · Worker", () => {
  const env = {} as never;
  it("humanCheck only when the flag answers true; lookup error = off", async () => {
    expect(await navdHumanCheck(env, "Bearer x", "u", vi.fn(async () => true))).toBe(true);
    expect(await navdHumanCheck(env, "Bearer x", "u", vi.fn(async () => false))).toBe(false);
    expect(await navdHumanCheck(env, null, "u", async () => { throw new Error("x"); })).toBe(false);
  });
  it("the /task body carries humanCheck only when on (default body unchanged)", () => {
    const src = readFileSync("worker/navigatorRoutes.ts", "utf-8");
    expect(src).toContain("...(humanCheck ? { humanCheck: true } : {}),");
    expect(src).toContain("const humanCheck = await navdHumanCheck(env, request.headers.get('Authorization'), userId);");
  });
  it("navd reads it strictly and keeps the old captcha rule when off", () => {
    const src = readFileSync("infra/vertal-browser/navd.py", "utf-8");
    expect(src).toContain('S.human_check = body.get("humanCheck") is True');
    expect(src).toContain("self.human_check = False");
    expect(src).toContain('("" if human_check_on() else "Não resolva captcha: peça ao usuário para assumir o controle com ask_user. ")');
  });
  it("template ships the module", () => {
    expect(readFileSync("infra/vertal-browser/build-template.mjs", "utf-8")).toContain("navd_hc: 'navd_humancheck.py'");
    expect(readFileSync("infra/vertal-browser/e2b.Dockerfile", "utf-8")).toContain("/opt/navigator/navd_humancheck.py");
  });
  it("no paid solver, no puzzle solving, no fingerprint spoofing", () => {
    const py = readFileSync("infra/vertal-browser/navd_humancheck.py", "utf-8").toLowerCase();
    for (const bad of ["2captcha", "anti-captcha", "anticaptcha", "capsolver", "capmonster", "setuseragentoverride", "navigator.webdriver"]) {
      expect(py).not.toContain(bad);
    }
    expect(py).toContain("max_clicks_per_page = 3");
  });
});

describe("NAV_HUMAN_CHECK · engine guard", () => {
  it("only the 2 tagged lines in creative-router", () => {
    expect(NAV_HUMAN_CHECK_FLAGGED).toEqual(["supabase/functions/creative-router/index.ts"]);
    const src = readFileSync("supabase/functions/creative-router/index.ts", "utf-8");
    const lines = src.split("\n").filter((l) => NAV_HUMAN_CHECK_LINE.test(l));
    expect(lines).toHaveLength(2);
    let res: { violations: string[] } | null = null;
    try {
      res = checkEngine("origin/main");
    } catch {
      return; // checkout raso sem origin/main
    }
    expect(res!.violations).toEqual([]);
  });
});
