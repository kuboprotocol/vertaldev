// @vitest-environment node
// VIBE_HANDOFF_PROJECT (10/12/2026): toda conversa Vertal Chat → Vibe Code tem o próprio projeto.
// Regressão do caso "Vertal Smoke Dois/Tres" gravados dentro do projeto aberto "Vertal Smoke".
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  bindHandoffConversationProject,
  freshProjectForChatRequest,
  handoffProjectStep,
  handoffProjectTitle,
  isHandoffConversation,
} from "../../supabase/functions/_shared/vibeHandoffProject";
import { checkEngine, vibeHandoffProjectAllow } from "../../scripts/vertal-code-ai/engine-guard.mjs";

const ROOT = path.resolve(__dirname, "../..");
const OWNER = "5441b397-7be8-44fc-87e8-8057fdb79a0e";
const OPEN = "65302941-0000-4000-8000-000000000001"; // projeto aberto no navegador ("Vertal Smoke")
const CONV = "c0c0c0c0-1111-4222-8333-444444444444";
const NEWP = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff";
const RACE = "dddddddd-cccc-4ddd-8eee-ffffffffffff";

type Row = Record<string, unknown>;
/** Banco falso: vibe_conversations + projects, com update condicional (.is) e delete. */
function fakeDb(opts: { conv?: Row | null; ownProjects?: string[]; raceWinner?: string | null; failInsert?: boolean }) {
  const conv = opts.conv ? { ...opts.conv } : null;
  const log = { inserted: [] as Row[], updated: [] as Row[], deleted: [] as string[] };
  const chain = (table: string) => {
    let mode: "select" | "insert" | "update" | "delete" = "select";
    let payload: Row = {};
    const filters: Row = {};
    let isNull: string | null = null;
    const run = () => {
      if (mode === "update" && table === "vibe_conversations") {
        if (opts.raceWinner) { if (conv) conv.project_id = opts.raceWinner; return { data: [], error: null }; }
        if (!conv || (isNull && conv[isNull] != null)) return { data: [], error: null };
        Object.assign(conv, payload);
        log.updated.push({ table, ...payload });
        return { data: [{ id: conv.id }], error: null };
      }
      if (mode === "delete") { log.deleted.push(String(filters.id)); return { data: null, error: null }; }
      return { data: null, error: null };
    };
    const self: Record<string, unknown> = {
      select: () => self,
      eq: (k: string, v: unknown) => { filters[k] = v; return self; },
      is: (k: string) => { isNull = k; return self; },
      insert: (p: Row) => { mode = "insert"; payload = p; log.inserted.push({ table, ...p }); return self; },
      update: (p: Row) => { mode = "update"; payload = p; return self; },
      delete: () => { mode = "delete"; return self; },
      single: async () => (opts.failInsert ? { data: null, error: { message: "x" } } : { data: { id: NEWP }, error: null }),
      maybeSingle: async () => {
        if (table === "vibe_conversations") return { data: conv && conv.id === filters.id ? { ...conv } : null };
        if (table === "projects") return { data: (opts.ownProjects ?? []).includes(String(filters.id)) ? { id: filters.id } : null };
        return { data: null };
      },
      then: (res: (v: unknown) => void) => res(run()),
    };
    return self;
  };
  const db = { from: (t: string) => chain(t) };
  return { admin: db, userClient: db, log, conv: () => conv };
}

const deps = (db: ReturnType<typeof fakeDb>, events: Row[] = [], env: Record<string, string> = {}) =>
  ({ env, admin: db.admin, userClient: db.userClient, userId: OWNER, lang: "pt" as const, send: (e: Row) => events.push(e) });

const handoffConv = (extra: Row = {}) => ({ id: CONV, title: "crie uma L2", project_id: null, agent_state: { handoff: { origin: "vertal_chat", goal: "Crie a rede Vertal Smoke Dois com Vertal Chain Studio." } }, ...extra });

describe("VIBE_HANDOFF_PROJECT · conversa do chat sem projeto (aplicar/plano/novo pedido)", () => {
  it("caso real: aplicar com o projeto aberto 'Vertal Smoke' → projeto NOVO amarrado à conversa, nunca o aberto", async () => {
    const db = fakeDb({ conv: handoffConv(), ownProjects: [OPEN] });
    const events: Row[] = [];
    const id = await bindHandoffConversationProject(deps(db, events), { conversationId: CONV, requestProjectId: OPEN, prompt: "Vertal Smoke Dois" });
    expect(id).toBe(NEWP);
    expect(id).not.toBe(OPEN);
    expect(db.log.inserted[0]).toMatchObject({ table: "projects", user_id: OWNER });
    expect(db.conv()?.project_id).toBe(NEWP);
    expect(events[0]).toMatchObject({ kind: "message", projectId: NEWP, freshProject: true, title: "Projeto novo" });
  });
  it("pedido que cita o nome do projeto aberto também não cai nele (a regra antiga desistia)", async () => {
    const db = fakeDb({ conv: handoffConv({ agent_state: { handoff: { origin: "vertal_chat", goal: "edite o Vertal Smoke" } } }), ownProjects: [OPEN] });
    expect(await bindHandoffConversationProject(deps(db), { conversationId: CONV, requestProjectId: OPEN, prompt: "edite o Vertal Smoke" })).toBe(NEWP);
  });
  it("sem projeto aberto no navegador também ganha projeto próprio", async () => {
    const db = fakeDb({ conv: handoffConv() });
    expect(await bindHandoffConversationProject(deps(db), { conversationId: CONV, requestProjectId: null })).toBe(NEWP);
  });
  it("continueProject:true (escolha explícita) + projeto do usuário → a conversa passa a ser do projeto aberto, sem criar outro", async () => {
    const db = fakeDb({ conv: handoffConv(), ownProjects: [OPEN] });
    expect(await bindHandoffConversationProject(deps(db), { conversationId: CONV, requestProjectId: OPEN, continueProject: true })).toBe(OPEN);
    expect(db.log.inserted).toHaveLength(0);
    expect(db.conv()?.project_id).toBe(OPEN);
  });
  it("continueProject:true com projeto que não é dele → projeto novo", async () => {
    const db = fakeDb({ conv: handoffConv(), ownProjects: [] });
    expect(await bindHandoffConversationProject(deps(db), { conversationId: CONV, requestProjectId: OPEN, continueProject: true })).toBe(NEWP);
  });
  it("nada muda: conversa já com projeto, conversa que não veio do chat, kill switch off, conversa inexistente", async () => {
    expect(await bindHandoffConversationProject(deps(fakeDb({ conv: handoffConv({ project_id: OPEN }) })), { conversationId: CONV, requestProjectId: OPEN })).toBeNull();
    expect(await bindHandoffConversationProject(deps(fakeDb({ conv: handoffConv({ agent_state: {} }) })), { conversationId: CONV, requestProjectId: OPEN })).toBeNull();
    expect(await bindHandoffConversationProject(deps(fakeDb({ conv: handoffConv() }), [], { VERTAL_VIBE_FRESH_PROJECT: "false" }), { conversationId: CONV, requestProjectId: OPEN })).toBeNull();
    expect(await bindHandoffConversationProject(deps(fakeDb({ conv: null })), { conversationId: CONV, requestProjectId: OPEN })).toBeNull();
  });
  it("corrida: outro pedido amarrou primeiro → apaga o projeto vazio criado e usa o vencedor", async () => {
    const db = fakeDb({ conv: handoffConv(), raceWinner: RACE });
    expect(await bindHandoffConversationProject(deps(db), { conversationId: CONV, requestProjectId: OPEN })).toBe(RACE);
    expect(db.log.deleted).toEqual([NEWP]);
  });
  it("erro no banco → null (motor segue como antes)", async () => {
    const boom = { from: () => { throw new Error("x"); } };
    expect(await bindHandoffConversationProject({ env: {}, admin: boom, userClient: boom, userId: OWNER }, { conversationId: CONV, requestProjectId: OPEN })).toBeNull();
  });
});

describe("VIBE_HANDOFF_PROJECT · pedido do chat em conversa nova", () => {
  it("chat sem projeto escolhido (ex.: 'crie uma L2 OP Stack', que não 'parece app') → projeto novo antes dos arquivos", async () => {
    const db = fakeDb({});
    const events: Row[] = [];
    const id = await freshProjectForChatRequest(deps(db, events), { origin: "vertal_chat", projectId: null, conversationId: undefined, prompt: "crie uma L2 OP Stack chamada Vertal Smoke com token VSMK" });
    expect(id).toBe(NEWP);
    expect(events[0]).toMatchObject({ freshProject: true, projectId: NEWP });
  });
  it("nada muda: pedido do próprio Vibe Code, chat que escolheu projeto (continuar o app), conversa existente, kill switch off", async () => {
    const run = (o: Partial<Parameters<typeof freshProjectForChatRequest>[1]>, db = fakeDb({ conv: handoffConv() }), env: Record<string, string> = {}) =>
      freshProjectForChatRequest(deps(db, [], env), { origin: "vertal_chat", projectId: null, conversationId: undefined, prompt: "crie um app", ...o });
    expect(await run({ origin: null })).toBeNull();
    expect(await run({ origin: "vibe_code" })).toBeNull();
    expect(await run({ projectId: OPEN })).toBeNull();
    expect(await run({ conversationId: CONV })).toBeNull();
    expect(await run({}, fakeDb({}), { VERTAL_VIBE_FRESH_PROJECT: "off" })).toBeNull();
  });
  it("título: nome da ficha do Chain Studio; senão o começo do pedido; passo nos 3 idiomas", () => {
    expect(handoffProjectTitle("Crie a rede.\n\nCHAIN SPEC\nName: Vertal Smoke Dois\nStack: op-stack")).toBe("Vertal Smoke Dois");
    expect(handoffProjectTitle("crie uma landing page")).toBe("crie uma landing page");
    expect(handoffProjectStep("en").title).toBe("New project");
    expect(handoffProjectStep("es").title).toBe("Proyecto nuevo");
    expect(isHandoffConversation({ agent_state: { handoff: { origin: "vertal_chat" } } })).toBe(true);
    expect(isHandoffConversation({ agent_state: {} })).toBe(false);
  });
});

describe("motor: só linhas marcadas (engine guard)", () => {
  const src = readFileSync(path.join(ROOT, "supabase/functions/vibe-code-agent/index.ts"), "utf8");
  it("ganchos no resolveConversation (vale para aplicar/plano/reverter) e no pedido novo, todos marcados", () => {
    const lines = src.split("\n").filter((l) => /vibeHandoffProject|bindHandoffConversationProject|freshProjectForChatRequest|continueProject/.test(l));
    expect(lines.length).toBe(4);
    for (const l of lines) expect(l).toMatch(/VIBE_HANDOFF_PROJECT/);
    const resolve = src.indexOf("const resolveConversation = async");
    const hook = src.indexOf("bindHandoffConversationProject({");
    const applyPath = src.indexOf("if (body.apply?.length)");
    expect(resolve).toBeGreaterThan(0);
    expect(hook).toBeGreaterThan(resolve);
    expect(hook).toBeLessThan(applyPath);
  });
  it("allow só tira linhas novas do motor com o marcador", () => {
    const v = [
      "supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector: import { bindHandoffConversationProject } // VIBE_HANDOFF_PROJECT",
      "supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector: const x = 1;",
      "supabase/functions/vibe-code-agent/index.ts: linha existente removida/alterada: VIBE_HANDOFF_PROJECT",
    ];
    expect(vibeHandoffProjectAllow([...v])).toEqual(v.slice(1));
  });
  it("engine guard passa neste branch", () => {
    let res: { violations: string[] } | null = null;
    try {
      res = checkEngine("origin/main");
    } catch {
      return; // checkout raso sem origin/main
    }
    expect(res!.violations).toEqual([]);
  });
});
