// @vitest-environment node
// NAV_LOGIN_CARD (09/12/2026): no Vertal Navigator, tela de login abre o cartão seguro (login/senha → código 2FA) e a tarefa
// continua, em vez de parar (caso X da Vertal Dev). + lembrete de "postar" diz que não publica + KYC: link re-arma e PDF→foto.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  NAV_LOGIN_CARD_CHAT_RULE, NAV_LOGIN_CARD_OWNER_IDS, NAV_LOGIN_CARD_TASK_RULE, SOCIAL_REMINDER_ONLY_NOTE, isSocialPostSchedule,
  loadNavLoginCardConfig, navLoginCardAccessResponse, navLoginCardClientAllowed, stripLoginStopClauses,
} from "../../supabase/functions/_shared/navLoginCard";
import { loginCardFramedTask, loginCardUserTask, navdLoginCard, shouldSaveCookiesNow } from "../../worker/navLoginCard";
import { authPendingView, parseAuthInput } from "../../supabase/functions/_shared/navigatorAuthForms";
import { sanitizePending } from "../../supabase/functions/_shared/navigatorCore";
import {
  acceptsMime, newHandoffRecord, phoneView, rearmHandoff, wantsPhotoOnly, type KycDetection,
} from "../../supabase/functions/_shared/kycHandoff";
import { NAV_LOGIN_CARD_FLAGGED, NAV_LOGIN_CARD_LINE, checkEngine } from "../../scripts/vertal-code-ai/engine-guard.mjs";
import { socialReminderNote } from "@/lib/chatScheduler/socialNote";

const OWNER = NAV_LOGIN_CARD_OWNER_IDS[0];
const OTHER = "11111111-2222-4333-8444-555555555555";
const CASES = JSON.parse(readFileSync("infra/vertal-browser/login_card_cases.json", "utf-8")) as {
  strip: Array<{ in: string; out: string; removed: boolean }>;
};

describe("NAV_LOGIN_CARD · flag", () => {
  it("unset = on for his account only; 'false' turns it off for everyone", () => {
    expect(navLoginCardAccessResponse(OWNER, {})).toEqual([200, { ok: true, enabled: true }]);
    expect(navLoginCardAccessResponse(OTHER, {})[0]).toBe(404);
    expect(navLoginCardAccessResponse(null, {})[0]).toBe(404);
    expect(navLoginCardAccessResponse(OWNER, { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_NAV_LOGIN_CARD_ENABLED: "false" }) })[0]).toBe(404);
    expect(navLoginCardAccessResponse(OWNER, { VERTAL_NAV_LOGIN_CARD_ENABLED: "off" })[0]).toBe(404);
    expect(loadNavLoginCardConfig({}).userIds).toEqual([OWNER]);
  });
  it("'*' opens to all only when he decides; an explicit list replaces his", () => {
    expect(navLoginCardAccessResponse(OTHER, { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_NAV_LOGIN_CARD_USER_IDS: "*" }) })[0]).toBe(200);
    const list = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_NAV_LOGIN_CARD_USER_IDS: [OTHER] }) };
    expect(navLoginCardAccessResponse(OTHER, list)[0]).toBe(200);
    expect(navLoginCardAccessResponse(OWNER, list)[0]).toBe(404);
  });
  it("client flag: build switch + list (empty = his account)", () => {
    expect(navLoginCardClientAllowed(OWNER, { VITE_VERTAL_NAV_LOGIN_CARD: "true" })).toBe(true);
    expect(navLoginCardClientAllowed(OTHER, { VITE_VERTAL_NAV_LOGIN_CARD: "true" })).toBe(false);
    expect(navLoginCardClientAllowed(OWNER, { VITE_VERTAL_NAV_LOGIN_CARD: "false" })).toBe(false);
    const env = readFileSync(".env.production", "utf-8");
    expect(env).toMatch(/^VITE_VERTAL_NAV_LOGIN_CARD=true$/m);
    expect(env).toMatch(/^VITE_VERTAL_NAV_LOGIN_CARD_USER_IDS=\*$/m); // aberto para todos (27/12/2026, posts pelo navegador)
  });
});

describe("NAV_LOGIN_CARD · task text", () => {
  it("same cases as navd_login.py (removes 'pare na tela de login', keeps captcha rule)", () => {
    for (const c of CASES.strip) {
      expect(stripLoginStopClauses(c.in)).toEqual({ task: c.out, removed: c.removed });
    }
  });
  it("Worker: strips + appends the rule only when on", () => {
    const t = "Abra https://x.com/home e poste. Se aparecer tela de login ou captcha, parar e aguardar o usuário assumir o controle.";
    expect(loginCardUserTask(t, false)).toBe(t);
    expect(loginCardUserTask(t, true)).not.toMatch(/aguardar o usuário assumir/);
    expect(loginCardFramedTask("X", false)).toBe("X");
    expect(loginCardFramedTask("X", true)).toBe(`X\n${NAV_LOGIN_CARD_TASK_RULE}`);
    expect(NAV_LOGIN_CARD_TASK_RULE).toMatch(/request_login/);
    expect(NAV_LOGIN_CARD_TASK_RULE).toMatch(/request_user_code/);
    expect(NAV_LOGIN_CARD_TASK_RULE).toMatch(/Nunca clique sozinho/);
  });
  it("Worker sends loginCard only when on; lookup error = off", async () => {
    const env = {} as never;
    expect(await navdLoginCard(env, "Bearer x", "u", vi.fn(async () => true))).toBe(true);
    expect(await navdLoginCard(env, "Bearer x", "u", vi.fn(async () => false))).toBe(false);
    expect(await navdLoginCard(env, null, "u", async () => { throw new Error("x"); })).toBe(false);
    const src = readFileSync("worker/navigatorRoutes.ts", "utf-8");
    expect(src).toContain("...(loginCard ? { loginCard: true } : {}),");
  });
  it("chat rule: never write 'stop at login'; reminder is not posting", () => {
    expect(NAV_LOGIN_CARD_CHAT_RULE).toMatch(/NUNCA mande parar/);
    expect(NAV_LOGIN_CARD_CHAT_RULE).toMatch(/LEMBRETE/);
  });
});

describe("NAV_LOGIN_CARD · session kept for later runs", () => {
  it("saves cookies on done (everyone) and right after login/code (flag only)", () => {
    expect(shouldSaveCookiesNow([{ type: "done" }], false)).toBe(true);
    expect(shouldSaveCookiesNow([{ type: "login_filled" }], false)).toBe(false);
    expect(shouldSaveCookiesNow([{ type: "login_filled" }], true)).toBe(true);
    expect(shouldSaveCookiesNow([{ type: "input_received", kind: "code" }], true)).toBe(true);
    expect(shouldSaveCookiesNow([{ type: "step" }], true)).toBe(false);
  });
});

describe("NAV_LOGIN_CARD · card options (provider / live browser)", () => {
  it("parses provider and manual answers; rejects unknown provider", () => {
    expect(parseAuthInput({ kind: "login", provider: "google" })).toEqual({ ok: true, data: { kind: "provider", provider: "google" } });
    expect(parseAuthInput({ kind: "login", manual: true })).toEqual({ ok: true, data: { kind: "manual" } });
    expect(parseAuthInput({ kind: "login", provider: "evil" })).toEqual({ ok: false, detail: "provider" });
    // login normal continua igual
    expect(parseAuthInput({ kind: "login", username: "a", password: "b" }, ["username", "password"])).toEqual({ ok: true, data: { kind: "login", save: true, username: "a", password: "b" } });
  });
  it("view carries options only from a loginCard request", () => {
    const v = authPendingView("login", { host: "x.com", fields: ["username"], loginCard: true, providers: ["google", "apple", "nope"] });
    expect(v.loginCard).toBe(true);
    expect(v.providers).toEqual(["google", "apple"]);
    expect(authPendingView("login", { host: "x.com", fields: ["username"], providers: ["google"] }).providers).toBeUndefined();
    const [p] = sanitizePending([{ id: "abcdef1234567890", kind: "login", host: "x.com", loginFields: [], loginCard: true, providers: ["google", "x"], providersOnly: true }]);
    expect(p.loginCard).toBe(true);
    expect(p.providers).toEqual(["google", "x"]);
    expect(p.providersOnly).toBe(true);
  });
  it("Worker only forwards a provider the card offered", () => {
    const src = readFileSync("worker/navigatorRoutes.ts", "utf-8");
    expect(src).toContain("if (asked.kind !== 'login' || asked.loginCard !== true) return fail(request, 'bad_request', { detail: 'kind' }, 400);");
    expect(src).toContain("asked.providers.includes(a.provider)");
  });
});

describe("NAV_LOGIN_CARD · Agendador: 'postar' reminder is honest", () => {
  it("detects posting schedules", () => {
    expect(isSocialPostSchedule("Postar no X — Vertal.dev")).toBe(true);
    expect(isSocialPostSchedule("Publicar vídeo no Instagram a cada 4h")).toBe(true);
    expect(isSocialPostSchedule("Me lembre de beber água")).toBe(false);
  });
  it("note only for his account, in the card language", () => {
    const flags = { VITE_VERTAL_NAV_LOGIN_CARD: "true" };
    expect(socialReminderNote({ title: "Postar no X — Vertal.dev" }, OWNER, "pt-BR", flags)).toBe(SOCIAL_REMINDER_ONLY_NOTE.pt);
    expect(socialReminderNote({ title: "Post on X" }, OWNER, "en", flags)).toBe(SOCIAL_REMINDER_ONLY_NOTE.en);
    expect(socialReminderNote({ title: "Postar no X" }, OTHER, "pt-BR", flags)).toBeNull();
    expect(socialReminderNote({ title: "Beber água" }, OWNER, "pt-BR", flags)).toBeNull();
  });
});

describe("KYC no celular · page changed / photo only", () => {
  const det: KycDetection = {
    detected: true, kind: "document", vendor: null, vendorPhoneUrl: null, liveCameraOnly: false, reasons: [],
    uploadSlots: [{ slot: 0, label: "Documento", accept: "application/pdf,image/*", side: "any" }],
  };
  const rec = newHandoffRecord({ id: "a".repeat(32), userId: OWNER, sessionId: "22222222-2222-4222-8222-222222222222", requestId: "abcdef1234567890", detection: det, pageUrl: "https://x.com/verify/1", lang: "pt", now: 1_000 });
  it("accept rules", () => {
    expect(acceptsMime("", "application/pdf")).toBe(true);
    expect(acceptsMime("image/*", "application/pdf")).toBe(false);
    expect(acceptsMime(".jpg,.png", "image/jpeg")).toBe(true);
    expect(wantsPhotoOnly("image/jpeg,image/png")).toBe(true);
    expect(wantsPhotoOnly("image/*,application/pdf")).toBe(false);
    expect(wantsPhotoOnly("")).toBe(false);
  });
  it("same link re-arms to the new page's file field (no dead link)", () => {
    const next = rearmHandoff({ ...rec, status: "opened" }, { url: "https://x.com/verify/2?t=secret", fileInputs: [{ slot: 4, accept: "image/jpeg,image/png", label: "Foto do documento" }] }, 2_000);
    expect(next).not.toBeNull();
    expect(next!.id).toBe(rec.id);
    expect(next!.pageUrl).toBe("https://x.com/verify/2");
    expect(next!.uploadSlots.map((s) => s.slot)).toEqual([4]);
    expect(next!.status).toBe("opened");
    expect(next!.linkExpiresAt).toBeGreaterThanOrEqual(2_000 + 5 * 60_000);
    expect(phoneView(next!, 2_000).uploadSlots[0]).toMatchObject({ slot: 4, photoOnly: true });
    // nada mudou / sem campo / passagem encerrada → não re-arma
    expect(rearmHandoff(rec, { url: "https://x.com/verify/1", fileInputs: [{ slot: 0, accept: "application/pdf,image/*", label: "Documento" }] }, 2_000)).toBeNull();
    expect(rearmHandoff(rec, { url: "https://x.com/home", fileInputs: [] }, 2_000)).toBeNull();
    expect(rearmHandoff({ ...rec, status: "cancelled" }, { url: "https://x.com/verify/2", fileInputs: [{ slot: 4, accept: "", label: "" }] }, 2_000)).toBeNull();
  });
  it("Worker refuses PDF for photo-only fields and re-arms on no_file_input", () => {
    const src = readFileSync("worker/kycRoutes.ts", "utf-8");
    expect(src).toContain("return fail(request, 'needs_photo', 415);");
    expect(src).toContain("const re = await rearmFromPage(env, target, rec);");
    expect(src).toContain("if (p) rec = await maybeRearm(env, target, rec, now);");
  });
  it("phone page converts PDF page 1 to JPEG when the field wants a photo", () => {
    const src = readFileSync("src/pages/KycPhonePage.tsx", "utf-8");
    expect(src).toContain("if (isPdfBlob(blob) && slot.photoOnly)");
    expect(src).toContain("pdfFirstPageToJpeg(blob)");
  });
});

describe("NAV_LOGIN_CARD · engine guard", () => {
  it("only tagged new lines in creative-router", () => {
    expect(NAV_LOGIN_CARD_FLAGGED).toEqual(["supabase/functions/creative-router/index.ts"]);
    const src = readFileSync("supabase/functions/creative-router/index.ts", "utf-8");
    const mine = src.split("\n").filter((l) => /nav_login_card|navLoginCard|navLoginOn|NAV_LOGIN_CARD/.test(l));
    expect(mine.length).toBe(4);
    for (const l of mine) expect(NAV_LOGIN_CARD_LINE.test(l)).toBe(true);
  });
  it("engine guard passes on this branch", () => {
    let out: { violations: string[] } | null = null;
    try {
      out = checkEngine("origin/main");
    } catch {
      out = null; // sem origin/main (clone raso): o CI roda o guard próprio
    }
    if (out) expect(out.violations).toEqual([]);
  });
});
