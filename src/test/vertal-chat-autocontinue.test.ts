// @vitest-environment node
// Regression: case SunKAI (29/11). "Integre a SunKAI ao GitHub" → the chat answered
// "Ainda não executei isso … Diga **continue** que eu faço agora." twice and nothing ran.
// Covers the auto-continue module, the server turn step, the github export_project op, the prompt and
// budget changes (identical without the flag), the GitHub export (fake fetch) and the engine guard.
import { describe, expect, it } from "vitest";
import {
  CANNED_CONTINUE_REPLY,
  VIBE_FINAL_NUDGE,
  appNameFrom,
  asksToContinue,
  autoContinueAllowed,
  cleanHistoryForModel,
  githubExportFallback,
  isBareContinue,
  isFakeArtifactOnly,
  loadAutoContinueConfig,
  needsActionRetry,
  noActionReply,
  pendingUserRequest,
  repoNameFrom,
  stripContinueAsks,
  wantsGithubLink,
} from "../../supabase/functions/_shared/vertalChatAutoContinue";
import { autoContinueTurn, formatToolResultsAutoContinue } from "../../supabase/functions/_shared/vertalChatAutoContinueTurn";
import { describeGithubOp, isGithubWrite, parseGithubOp } from "../../supabase/functions/_shared/githubOps";
import { AGENT_PROMPT_BUDGET, buildAgentSystemPrompt, formatToolResults, parseAgentAction, type AgentAction } from "../../supabase/functions/_shared/chatAgent";
import { exportProjectToGithub, filesFromGeneratedCode, projectDisplayTitle, sanitizeExportFiles } from "../../supabase/functions/_shared/githubExportProject";
import { checkEngine } from "../../scripts/vertal-code-ai/engine-guard.mjs";

const LAERCIO = "5441b397-7be8-44fc-87e8-8057fdb79a0e";
const OTHER = "11111111-2222-4333-8444-555555555555";
const SUNKAI = "6c8b09cb-1f5f-46c3-929b-1c3a4532cf22";
const APP_NOTE = `Pronto, o app está na prévia.\n[artefato a2: aplicativo "SunkAI", projectId ${SUNKAI}]`;

describe("config (flag + allowlist)", () => {
  it("unset = on only for Laércio's account", () => {
    const cfg = loadAutoContinueConfig({});
    expect(autoContinueAllowed(cfg, LAERCIO)).toBe(true);
    expect(autoContinueAllowed(cfg, OTHER)).toBe(false);
    expect(autoContinueAllowed(cfg, null)).toBe(false);
    expect(cfg.maxSegments).toBe(3);
  });
  it("off disables; keys can live in VERTAL_GPU_CONFIG; the standalone secret wins; '*' = everyone", () => {
    expect(autoContinueAllowed(loadAutoContinueConfig({ VERTAL_CHAT_AUTOCONTINUE_ENABLED: "off" }), LAERCIO)).toBe(false);
    const gpu = JSON.stringify({ VERTAL_CHAT_AUTOCONTINUE_ENABLED: "false", OTHER_KEY: "x" });
    expect(autoContinueAllowed(loadAutoContinueConfig({ VERTAL_GPU_CONFIG: gpu }), LAERCIO)).toBe(false);
    expect(autoContinueAllowed(loadAutoContinueConfig({ VERTAL_GPU_CONFIG: gpu, VERTAL_CHAT_AUTOCONTINUE_ENABLED: "true" }), LAERCIO)).toBe(true);
    const all = loadAutoContinueConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CHAT_AUTOCONTINUE_USER_IDS: "*", VERTAL_CHAT_AUTOCONTINUE_MAX_SEGMENTS: 9 }) });
    expect(autoContinueAllowed(all, OTHER)).toBe(true);
    expect(all.maxSegments).toBe(5);
    expect(loadAutoContinueConfig({ VERTAL_CHAT_AUTOCONTINUE_MAX_SEGMENTS: "0" }).maxSegments).toBe(0);
    expect(autoContinueAllowed(loadAutoContinueConfig({ VERTAL_GPU_CONFIG: "{broken" }), OTHER)).toBe(false);
  });
});

describe("detection", () => {
  it("fake artifact replies and 'say continue' replies need a retry; real actions do not", () => {
    expect(isFakeArtifactOnly("[artefato: github create_repo sunkai]")).toBe(true);
    expect(isFakeArtifactOnly("[artefato: fluxos actions cloudflare]")).toBe(true);
    expect(isFakeArtifactOnly("Criei.\n[artefato: github create_repo sunkai]")).toBe(false);
    expect(needsActionRetry({ reply: "[artefato: github create_repo sunkai]", actions: [] })).toBe(true);
    expect(needsActionRetry({ reply: CANNED_CONTINUE_REPLY, actions: [] })).toBe(true);
    expect(needsActionRetry({ reply: "Já fiz metade, peça para continuar que eu continuo.", actions: [] })).toBe(true);
    expect(needsActionRetry({ reply: "[artefato: github create_repo sunkai]", actions: [{ tool: "github" }] })).toBe(false);
    expect(needsActionRetry({ reply: "Oi! Tudo certo por aqui.", actions: [] })).toBe(false);
  });
  it("strips only the 'continue' sentences", () => {
    expect(asksToContinue("Diga **continue** que eu faço agora.")).toBe(true);
    expect(asksToContinue("Say continue and I'll finish.")).toBe(true);
    expect(asksToContinue("Vou continuar trabalhando no layout.")).toBe(false);
    expect(stripContinueAsks("Criei a tela inicial. Peça para continuar que eu continuo.")).toBe("Criei a tela inicial.");
    expect(stripContinueAsks(CANNED_CONTINUE_REPLY)).toBe("Ainda não executei isso: nenhuma ferramenta rodou nesta resposta.");
    expect(stripContinueAsks("[artefato: github create_repo sunkai]")).toBe("");
  });
  it("bare continue and the pending request", () => {
    expect(isBareContinue("Continue")).toBe(true);
    expect(isBareContinue("ok, continua")).toBe(true);
    expect(isBareContinue("Continue o app com tela de login")).toBe(false);
    expect(pendingUserRequest(["SunKAI", "Integre a SunKAI ao GitHub", "Continue"])).toBe("Integre a SunKAI ao GitHub");
  });
});

describe("GitHub link intent and deterministic fallback (SunKAI)", () => {
  it("recognizes link/integrate requests", () => {
    expect(wantsGithubLink("Integre a SunKAI ao GitHub")).toBe(true);
    expect(wantsGithubLink("ligar o SunKAI ao GitHub")).toBe(true);
    expect(wantsGithubLink("o que é o GitHub?")).toBe(false);
  });
  it("repo name and app name", () => {
    expect(repoNameFrom("SunKAI")).toBe("sunkai");
    expect(repoNameFrom("Café & Pão — App")).toBe("cafe-pao-app");
    expect(repoNameFrom("")).toBe("vertal-app");
    expect(appNameFrom("Integre a SunKAI ao GitHub", "SunkAI")).toBe("SunKAI");
    expect(appNameFrom("sobe isso no github", "SunkAI")).toBe("SunkAI");
    expect(projectDisplayTitle('Build "SunkAI" — a premium AI video generation web app for …')).toBe("SunkAI");
  });
  it("builds export_project for the app of the conversation, and the chat accepts it", () => {
    const fb = githubExportFallback({ userTexts: ["Integre a SunKAI ao GitHub", "Continue"], assistantTexts: [APP_NOTE, CANNED_CONTINUE_REPLY] });
    expect(fb).toEqual({ tool: "github", op: "export_project", projectId: SUNKAI, name: "sunkai" });
    expect(parseAgentAction(fb)).toMatchObject({ tool: "github", op: "export_project", projectId: SUNKAI, name: "sunkai", private: true });
    expect(githubExportFallback({ userTexts: ["Integre a SunKAI ao GitHub"], assistantTexts: ["sem app aqui"] })).toBeNull();
    expect(githubExportFallback({ userTexts: ["faça um logo"], assistantTexts: [APP_NOTE] })).toBeNull();
    expect(noActionReply("Integre a SunKAI ao GitHub")).not.toMatch(/continu/i);
  });
});

describe("history the model sees", () => {
  it("neutralizes canned/fake replies, keeps real notes, expands a bare continue", () => {
    const out = cleanHistoryForModel([
      { role: "assistant", content: APP_NOTE },
      { role: "assistant", content: "[artefato: fluxos actions cloudflare]" },
      { role: "user", content: "Integre a SunKAI ao GitHub" },
      { role: "assistant", content: CANNED_CONTINUE_REPLY },
      { role: "user", content: "Continue" },
    ]);
    expect(out[0].content).toBe(APP_NOTE);
    expect(out[1].content).toMatch(/nota do sistema/);
    expect(out[3].content).not.toMatch(/continue\*\*/);
    expect(out[4].content).toMatch(/^Continue — execute agora.*Integre a SunKAI ao GitHub/);
  });
});

describe("server turn step (autoContinueTurn)", () => {
  const base = {
    rawContent: '{"reply":"[artefato: github create_repo sunkai]","actions":[]}',
    userTexts: ["Integre a SunKAI ao GitHub"],
    assistantTexts: [APP_NOTE],
  };
  const fake = { reply: "[artefato: github create_repo sunkai]", actions: [] as AgentAction[] };

  it("re-asks once and uses the actions it brings", async () => {
    const asked: unknown[] = [];
    const out = await autoContinueTurn({
      ...base, turn: fake, allowNewActions: true,
      reask: async (extra) => { asked.push(extra); return JSON.stringify({ reply: "Criando o repositório.", actions: [{ tool: "github", op: "export_project", projectId: SUNKAI, name: "sunkai" }] }); },
    });
    expect(asked).toHaveLength(1);
    expect(out.actions).toHaveLength(1);
    expect(out.reply).toBe("Criando o repositório.");
  });

  it("falls back to the deterministic GitHub export when the re-ask still runs nothing (the 29/11 loop)", async () => {
    const out = await autoContinueTurn({ ...base, turn: fake, allowNewActions: true, reask: async () => '{"reply":"[artefato: github create_repo sunkai]","actions":[]}' });
    expect(out.actions[0]).toMatchObject({ tool: "github", op: "export_project", projectId: SUNKAI, name: "sunkai" });
    expect(out.reply).not.toMatch(/continue/i);
  });

  it("never returns 'diga continue', even when nothing can run and the re-ask fails", async () => {
    const out = await autoContinueTurn({ ...base, assistantTexts: [], turn: { reply: CANNED_CONTINUE_REPLY, actions: [] }, allowNewActions: true, reask: async () => { throw new Error("gateway down"); } });
    expect(out.actions).toHaveLength(0);
    expect(out.reply).not.toMatch(/continue/i);
    expect(out.reply.length).toBeGreaterThan(10);
  });

  it("leaves a normal turn alone (no extra model call)", async () => {
    let called = false;
    const turn = { reply: "Aqui está o resumo.", actions: [] as AgentAction[] };
    const out = await autoContinueTurn({ ...base, turn, allowNewActions: true, reask: async () => { called = true; return ""; } });
    expect(called).toBe(false);
    expect(out).toBe(turn);
  });

  it("without new actions allowed only the text is cleaned", async () => {
    let called = false;
    const out = await autoContinueTurn({ ...base, turn: { reply: "Fiz a primeira parte. Diga continue para eu seguir.", actions: [] }, allowNewActions: false, reask: async () => { called = true; return ""; } });
    expect(called).toBe(false);
    expect(out.reply).toBe("Fiz a primeira parte.");
  });
});

describe("github export_project op", () => {
  it("validates and is a write (needs the confirmation card)", () => {
    const op = parseGithubOp({ op: "export_project", projectId: SUNKAI.toUpperCase(), name: "sunkai" });
    expect(op).toEqual({ op: "export_project", projectId: SUNKAI, name: "sunkai", private: true });
    expect(isGithubWrite(op!)).toBe(true);
    expect(describeGithubOp(op!)).toMatch(/privado "sunkai"/);
    expect(parseGithubOp({ op: "export_project", projectId: "x", name: "sunkai" })).toBeNull();
    expect(parseGithubOp({ op: "export_project", projectId: SUNKAI })).toBeNull();
    expect(parseGithubOp({ op: "export_project", projectId: SUNKAI, repo: "not a repo" })).toBeNull();
    expect(parseGithubOp({ op: "export_project", projectId: SUNKAI, repo: "https://github.com/kuboprotocol/sunkai" }))
      .toEqual({ op: "export_project", projectId: SUNKAI, repo: "kuboprotocol/sunkai", private: true });
    expect(parseGithubOp({ op: "export_project", projectId: SUNKAI, name: "sunkai", private: false })).toMatchObject({ private: false });
  });
});

describe("prompt: identical without the flag", () => {
  const base = { secretNames: [] as string[], today: "2026-11-29", github: true, memoryEnabled: true, persona: true };
  it("no autoContinue → no export tool, no rule; with it → both", () => {
    const off = buildAgentSystemPrompt({ ...base });
    expect(off).not.toContain("export_project");
    expect(off).not.toContain("Continuidade:");
    const on = buildAgentSystemPrompt({ ...base, autoContinue: { githubFirst: true } });
    expect(on).toContain('"op":"export_project"');
    expect(on).toContain("Continuidade:");
    expect(on.length).toBeLessThanOrEqual(AGENT_PROMPT_BUDGET);
  });
  it("github stays when the user asked for GitHub and the prompt is over budget (it was dropped before)", () => {
    const heavy = { ...base, memories: "m".repeat(2500), recall: "r".repeat(3000), summary: "s".repeat(1800), vertalAiConnectors: "C".repeat(1500), media: true };
    expect(buildAgentSystemPrompt({ ...heavy })).not.toContain('"tool":"github"');
    const on = buildAgentSystemPrompt({ ...heavy, autoContinue: { githubFirst: true } });
    expect(on).toContain('"tool":"github"');
    expect(on).toContain('"op":"export_project"');
    expect(on.length).toBeLessThanOrEqual(AGENT_PROMPT_BUDGET);
  });
  it("last round of a segment asks for the next actions instead of 'diga o quê'", () => {
    const r = [{ tool: "web_search", ok: true, summary: "x" }];
    expect(formatToolResults(r, { final: true })).toContain("Se faltou algo, diga o quê");
    const t = formatToolResultsAutoContinue(r);
    expect(t).not.toContain("diga o quê");
    expect(t).toContain("o Vertal continua sozinho");
    expect(t.startsWith("Resultados das ferramentas")).toBe(true);
  });
  it("vibe nudge asks for delivery, not for the user", () => {
    expect(VIBE_FINAL_NUDGE).toMatch(/"final": true/);
  });
});

// --- export with a fake GitHub ---------------------------------------------------------------

type Call = { method: string; url: string; body?: any };
function fakeGithub(opts: { repoExists?: boolean; emptyRepo?: boolean }) {
  const calls: Call[] = [];
  const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    const path = url.replace("https://api.github.com", "");
    if (path === "/user") return json(200, { login: "kuboprotocol" });
    if (method === "GET" && path === "/repos/kuboprotocol/sunkai") {
      return opts.repoExists ? json(200, { html_url: "https://github.com/kuboprotocol/sunkai", private: true, default_branch: "main" }) : json(404, { message: "Not Found" });
    }
    if (method === "POST" && path === "/user/repos") return json(201, { html_url: "https://github.com/kuboprotocol/sunkai", private: body.private, default_branch: "main" });
    if (path.startsWith("/repos/kuboprotocol/sunkai/git/ref/heads/")) return opts.emptyRepo ? json(409, { message: "Git Repository is empty." }) : json(200, { object: { sha: "c0" } });
    if (path === "/repos/kuboprotocol/sunkai/git/commits/c0") return json(200, { tree: { sha: "t0" } });
    if (method === "PUT" && path.startsWith("/repos/kuboprotocol/sunkai/contents/")) return json(201, { commit: { sha: "c0", tree: { sha: "t0" } } });
    if (path === "/repos/kuboprotocol/sunkai/git/trees") return json(201, { sha: "t1" });
    if (path === "/repos/kuboprotocol/sunkai/git/commits") return json(201, { sha: "c1" });
    if (method === "PATCH" && path.startsWith("/repos/kuboprotocol/sunkai/git/refs/heads/")) return json(200, { object: { sha: "c1" } });
    return json(500, { message: `unexpected ${method} ${path}` });
  };
  return { calls, fetchImpl };
}

describe("exportProjectToGithub", () => {
  const op = parseGithubOp({ op: "export_project", projectId: SUNKAI, name: "sunkai" }) as Extract<NonNullable<ReturnType<typeof parseGithubOp>>, { op: "export_project" }>;
  const files = filesFromGeneratedCode("SunkAI", "<!doctype html><title>SunkAI</title><p>Olá, vídeo ✨</p>");

  it("creates a private repo and sends every file in one commit", async () => {
    const gh = fakeGithub({});
    const out = await exportProjectToGithub({ op, token: "t", files, title: "SunkAI", fetchImpl: gh.fetchImpl as any });
    expect(out.status).toBe(200);
    expect(out.body).toMatchObject({ ok: true, full_name: "kuboprotocol/sunkai", created: true, private: true, files: 2, branch: "main", commit_sha: "c1" });
    expect(gh.calls.find((c) => c.url.endsWith("/user/repos"))?.body).toMatchObject({ name: "sunkai", private: true, auto_init: true });
    const tree = gh.calls.find((c) => c.url.endsWith("/git/trees"));
    expect(tree?.body.base_tree).toBe("t0");
    expect(tree?.body.tree.map((t: any) => t.path).sort()).toEqual(["README.md", "index.html"]);
    expect(gh.calls.find((c) => c.method === "PATCH")?.body).toEqual({ sha: "c1", force: false });
  });

  it("reuses an existing repo with the same name (no second create)", async () => {
    const gh = fakeGithub({ repoExists: true });
    const out = await exportProjectToGithub({ op, token: "t", files, fetchImpl: gh.fetchImpl as any });
    expect(out.body).toMatchObject({ ok: true, created: false });
    expect(gh.calls.some((c) => c.url.endsWith("/user/repos"))).toBe(false);
  });

  it("seeds an empty repo through the contents API first", async () => {
    const gh = fakeGithub({ repoExists: true, emptyRepo: true });
    const out = await exportProjectToGithub({ op, token: "t", files, fetchImpl: gh.fetchImpl as any });
    expect(out.body).toMatchObject({ ok: true });
    expect(gh.calls.some((c) => c.method === "PUT")).toBe(true);
  });

  it("refuses an empty project and unsafe paths", async () => {
    const gh = fakeGithub({});
    const out = await exportProjectToGithub({ op, token: "t", files: [{ path: "../etc/passwd", content: "x" }, { path: ".git/config", content: "x" }], fetchImpl: gh.fetchImpl as any });
    expect(out.body).toMatchObject({ ok: false, code: "project_empty" });
    expect(gh.calls).toHaveLength(0);
    expect(sanitizeExportFiles([{ path: "src/a.ts", content: "1" }, { path: "src/a.ts", content: "2" }, { path: "/abs", content: "x" }]))
      .toEqual([{ path: "src/a.ts", content: "2" }]);
  });

  it("maps GitHub errors (403 → forbidden)", async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ message: "Resource not accessible" }), { status: 403 });
    const out = await exportProjectToGithub({ op, token: "t", files, fetchImpl: fetchImpl as any });
    expect(out.body).toMatchObject({ ok: false, code: "forbidden" });
  });
});

describe("engine guard", () => {
  it("checkEngine: only new, tagged lines in the engine", () => {
    let res: { violations: string[] } | null = null;
    try {
      res = checkEngine("origin/main");
    } catch {
      return; // shallow checkout without origin/main: the "VERTAL Code AI guard" workflow covers it
    }
    expect(res!.violations).toEqual([]);
  });
});
