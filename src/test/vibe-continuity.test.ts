// @vitest-environment node
//
// VIBE_CONTINUITY (2026-12-07) — "o chat que está implantando mais demora e perde o que está implementando".
// Reproduz a sequência real (chat b6221e12 → Vibe Code 77d3cc70 e ee4e41c9, 07/12 21:39–21:44 BRT) com dados no formato
// guardado em vibe_messages.steps, e as regras de variáveis públicas do app (.env.example) e do Preview (Cofre).

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  declaredEnvNames,
  envExampleFor,
  isServerFile,
  pickHandoffConversation,
  PUBLIC_ENV_RE,
  STEP_CONTENT_CAP,
  stagedCarryFromTurns,
  stagedCarryPromptBlock,
  vibeContinuityEnabled,
  wantsDiscardStaged,
} from "../../supabase/functions/_shared/vibeContinuity";
import { applyEnvWiring, applyStagedCarry, handoffReuseFor } from "../../supabase/functions/_shared/vibeContinuityStore";
import { isNewAppRequest, refersToProject } from "../../supabase/functions/_shared/vibeFreshProject";
import { PUBLIC_ENV_RE as CLIENT_PUBLIC_ENV_RE } from "@/lib/vibePreview/env";
import { checkEngine, VIBE_CONTINUITY_FLAGGED, VIBE_CONTINUITY_LINE } from "../../scripts/vertal-code-ai/engine-guard.mjs";

const ROOT = path.resolve(__dirname, "../..");
const diff = (p: string, content: string) => ({ kind: "diff", status: "success", path: p, proposedContent: content, detail: `prepara ${p}` });
const commit = (p: string) => ({ kind: "commit", status: "success", path: p, proposedContent: "x" });

describe("arquivos preparados (PARA REVISAR) não somem entre pedidos", () => {
  // Volta 1 e 2 da conversa 77d3cc70: os mesmos 3 arquivos foram preparados duas vezes, nunca aplicados.
  const turns = [
    { role: "user", content: "O vídeo não está sendo gerado de verdade no SunkAI." },
    { role: "assistant", content: "Preparei 3 arquivo(s)", steps: [diff("index.html", "v1"), diff("src/lib/vertalAi.ts", "ai v1"), diff("supabase/functions/vertal-ai/index.ts", "fn v1")] },
    { role: "user", content: "Implemente ou corrija a rota do servidor" },
    { role: "assistant", content: "Preparei 3 arquivo(s)", steps: [diff("index.html", "v2"), diff("supabase/functions/vertal-ai/index.ts", "fn v2")] },
  ];
  it("o pedido seguinte recebe a versão MAIS NOVA de cada arquivo preparado", () => {
    const c = stagedCarryFromTurns(turns);
    expect([...c.keys()]).toEqual(["src/lib/vertalAi.ts", "index.html", "supabase/functions/vertal-ai/index.ts"]);
    expect(c.get("index.html")?.content).toBe("v2");
    expect(c.get("src/lib/vertalAi.ts")?.content).toBe("ai v1");
  });
  it("Aplicar (commit) tira o arquivo da lista; pedido de descartar zera", () => {
    expect([...stagedCarryFromTurns([...turns, { role: "assistant", steps: [commit("index.html")] }]).keys()]).not.toContain("index.html");
    expect(stagedCarryFromTurns([...turns, { role: "user", content: "descarta isso e recomeça do zero" }]).size).toBe(0);
    expect(wantsDiscardStaged("pode descartar as mudanças")).toBe(true);
    expect(wantsDiscardStaged("start over please")).toBe(true);
    expect(wantsDiscardStaged("Já terminou?")).toBe(false);
    expect(wantsDiscardStaged("Implemente a rota do servidor")).toBe(false);
  });
  it("conteúdo possivelmente cortado no histórico nunca é reaproveitado; limites de arquivos/bytes", () => {
    const big = "x".repeat(STEP_CONTENT_CAP);
    expect(stagedCarryFromTurns([{ role: "assistant", steps: [diff("a.ts", "ok"), diff("a.ts", big)] }]).size).toBe(0);
    const many = Array.from({ length: 50 }, (_, i) => diff(`f${i}.ts`, "y"));
    const c = stagedCarryFromTurns([{ role: "assistant", steps: many }]);
    expect(c.size).toBe(40);
    expect(c.has("f49.ts")).toBe(true);
    expect(stagedCarryFromTurns([{ role: "assistant", steps: [diff("a", "1234"), diff("b", "1234")] }], { maxBytes: 5 }).has("b")).toBe(true);
  });
  it("os preparados entram como ponto de partida: proposed + árvore (sem recriar do zero) + aviso no pedido", () => {
    const proposed = new Map<string, { content: string; reason?: string }>();
    const tree: string[] = [];
    const messages = [{ role: "system", content: "s" }, { role: "user", content: "Já terminou?" }];
    const send = vi.fn();
    const n = applyStagedCarry(stagedCarryFromTurns(turns), { proposed, tree, messages, send });
    expect(n).toBe(3);
    expect(proposed.get("index.html")?.content).toBe("v2");
    expect(tree.length).toBe(3); // o caminho rápido "app novo" só roda com árvore vazia
    expect(messages[1].content).toContain(stagedCarryPromptBlock(["src/lib/vertalAi.ts"]).split("\n")[2]);
    expect(messages[1].content).toContain("não recrie do zero");
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ title: "Continuando de 3 arquivo(s) preparado(s) nesta conversa" }));
  });
});

describe("chat → Vibe Code: continua na conversa que o mesmo chat já abriu", () => {
  const CHAT = "b6221e12-8edc-4497-9d41-5bb1fbab47a0";
  const now = Date.parse("2026-12-08T00:43:00Z");
  const rows = [
    { id: "77d3cc70-59ef-4279-984a-a4a06f9ab0ee", project_id: "6c8b09cb-1f5f-46c3-929b-1c3a4532cf22", updated_at: "2026-12-08T00:41:16Z", agent_state: { handoff: { chatConversationId: CHAT, origin: "vertal_chat" } } },
  ];
  const base = { chatConversationId: CHAT, now, isNewApp: isNewAppRequest, refersTo: refersToProject, projectTitle: () => 'Build "SunkAI" — a premium AI video generation web app for …' };
  it("o 3º pedido real ('No projeto SunkAI, implementar…') volta para 77d3cc70 / 6c8b09cb", () => {
    expect(pickHandoffConversation(rows, { ...base, prompt: "No projeto SunkAI, implementar a geração real de vídeo no backend." })?.id).toBe(rows[0].id);
  });
  it("pedido de app novo que não cita o projeto abre conversa nova; outro chat ou muito antigo → nada", () => {
    expect(pickHandoffConversation(rows, { ...base, prompt: "Crie um app de receitas" })).toBeNull();
    expect(pickHandoffConversation(rows, { ...base, chatConversationId: "11111111-2222-4333-8444-555555555555", prompt: "continue" })).toBeNull();
    expect(pickHandoffConversation(rows, { ...base, now: now + 13 * 3600_000, prompt: "continue" })).toBeNull();
  });
  it("handoffReuseFor: manda o evento 'conversation' (o chat lê o id dali) e respeita conversa/projeto explícitos", async () => {
    // Relógio fixo: as conversas de exemplo são de 07/12 21:43; com o relógio real o teste quebrava 12 h depois.
    vi.setSystemTime(now + 60_000);
    try {
      const q: Record<string, unknown> = {};
      const chain = (data: unknown) => {
        const c: Record<string, unknown> = {};
        for (const m of ["select", "eq", "order", "in"]) c[m] = (...a: unknown[]) => ((q[m] = a), c);
        c.limit = async () => ({ data });
        c.then = (r: (v: unknown) => unknown) => r({ data });
        return c;
      };
      const admin = { from: (t: string) => (t === "vibe_conversations" ? chain(rows) : chain([{ id: rows[0].project_id, title: "SunkAI" }])) };
      const send = vi.fn();
      const ctx = { env: {}, admin, userId: "u", origin: "vertal_chat", prompt: "Você já concluiu a tarefa? Se não implante", chatConversationId: CHAT, projectId: null, send };
      const r = await handoffReuseFor(ctx);
      expect(r).toEqual({ conversationId: rows[0].id, projectId: rows[0].project_id });
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ kind: "conversation", conversationId: rows[0].id, isNew: false }));
      expect(await handoffReuseFor({ ...ctx, conversationId: rows[0].id })).toBeNull();
      expect(await handoffReuseFor({ ...ctx, projectId: "99999999-2222-4333-8444-555555555555" })).toBeNull();
      expect(await handoffReuseFor({ ...ctx, origin: "vibe_code" })).toBeNull();
      expect(await handoffReuseFor({ ...ctx, env: { VERTAL_CHAT_HANDOFF_REUSE: "false" } })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("variáveis do app: o agente declara o que o código lê", () => {
  const app = [
    { path: "src/lib/supabase.ts", content: "createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY)" },
    { path: "supabase/functions/generate-video/index.ts", content: `Deno.env.get("VERTAL_AI_API_KEY"); process.env.VITE_NOT_BROWSER` },
  ];
  it(".env.example com as públicas que faltam (servidor e secretas ficam de fora)", () => {
    const r = envExampleFor(app, null);
    expect(r?.added).toEqual(["VITE_SUPABASE_ANON_KEY", "VITE_SUPABASE_URL"]);
    expect(r?.content).toContain("VITE_SUPABASE_URL=\n");
    expect(r?.content).not.toContain("VERTAL_AI_API_KEY");
    expect(envExampleFor([...app, { path: ".env", content: "VITE_SUPABASE_URL=x\nVITE_SUPABASE_ANON_KEY=y" }], null)).toBeNull();
    expect(envExampleFor(app, "# meu\nVITE_SUPABASE_URL=")?.added).toEqual(["VITE_SUPABASE_ANON_KEY"]);
    expect([...declaredEnvNames([{ path: ".env.example", content: "export VITE_A=1\n# VITE_B=2" }])]).toEqual(["VITE_A"]);
    expect(isServerFile("app/api/contato/route.ts")).toBe(true);
    expect(isServerFile("src/App.tsx")).toBe(false);
  });
  it("applyEnvWiring põe .env.example na entrega e avisa da rota de servidor", async () => {
    const proposed = new Map(app.map((f) => [f.path, { content: f.content }]));
    const send = vi.fn();
    const added = await applyEnvWiring({ env: {}, proposed, read: async () => ({ content: "" }), send });
    expect(added).toEqual(["VITE_SUPABASE_ANON_KEY", "VITE_SUPABASE_URL"]);
    expect(proposed.has(".env.example")).toBe(true);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ title: "Rota de servidor no projeto" }));
    const off = new Map(app.map((f) => [f.path, { content: f.content }]));
    await applyEnvWiring({ env: { VERTAL_VIBE_ENV_WIRING: "off" }, proposed: off, read: async () => ({ content: "" }) });
    expect(off.has(".env.example")).toBe(false);
  });
  it("servidor e cliente usam a mesma lista de prefixos públicos (o Cofre só entrega essas)", () => {
    expect(PUBLIC_ENV_RE.source).toBe(CLIENT_PUBLIC_ENV_RE.source);
    for (const k of ["VITE_X", "NEXT_PUBLIC_X", "REACT_APP_X", "EXPO_PUBLIC_X"]) expect(PUBLIC_ENV_RE.test(k)).toBe(true);
    for (const k of ["PRIVATE_ADMIN_KEY", "VERTAL_AI_API_KEY", "STRIPE_SECRET_KEY"]) expect(PUBLIC_ENV_RE.test(k)).toBe(false);
    const fn = readFileSync(path.join(ROOT, "supabase/functions/kubo-secrets/index.ts"), "utf8");
    expect(fn).toContain('case "public_env"');
    expect(fn).toMatch(/filter\(\(k\) => PUBLIC_ENV_RE\.test\(k\)\)/);
  });
});

describe("kill switches e engine guard", () => {
  it("ligados por padrão; 'false' no secret ou no VERTAL_GPU_CONFIG desliga", () => {
    expect(vibeContinuityEnabled({}, "VERTAL_VIBE_STAGED_CARRY")).toBe(true);
    expect(vibeContinuityEnabled({ VERTAL_VIBE_STAGED_CARRY: "false" }, "VERTAL_VIBE_STAGED_CARRY")).toBe(false);
    expect(vibeContinuityEnabled({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CHAT_HANDOFF_REUSE: "off" }) }, "VERTAL_CHAT_HANDOFF_REUSE")).toBe(false);
    expect(vibeContinuityEnabled({ VERTAL_GPU_CONFIG: "{quebrado" }, "VERTAL_VIBE_ENV_WIRING")).toBe(true);
  });
  it("vibe-code-agent: só linhas novas com o marcador VIBE_CONTINUITY", () => {
    expect(VIBE_CONTINUITY_FLAGGED).toEqual(["supabase/functions/vibe-code-agent/index.ts"]);
    const src = readFileSync(path.join(ROOT, VIBE_CONTINUITY_FLAGGED[0]), "utf8");
    const mine = src.split("\n").filter((l) => /vibeContinuity|handoffReuseFor|applyStagedCarry|applyEnvWiring|envWiringMessage/.test(l));
    expect(mine.length).toBe(4);
    for (const l of mine) expect(l).toMatch(VIBE_CONTINUITY_LINE);
    let res: { violations: string[] } | null = null;
    try {
      res = checkEngine("origin/main");
    } catch {
      return; // checkout raso sem origin/main: o workflow "VERTAL Code AI guard" cobre
    }
    expect(res!.violations).toEqual([]);
  }, 60_000);
});
