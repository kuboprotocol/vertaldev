// @vitest-environment node
//
// Regressão do caso SunkAI (2026-12-05): conversa 85788c56 é do projeto 6c8b09cb, o navegador mandou o
// "projeto ativo" velho 36519244. Antes: arquivos no projeto errado (bug B) e "Projeto vazio" sem olhar o app
// salvo, porque o ponto de partida só valia para pedidos do Vertal Chat (bug A).

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  adoptConversationProject,
  bindConversationProject,
  shouldSeedFromProjectApp,
  VIBE_PROJECT_BIND_OWNER_IDS,
  vibeProjectBindFor,
} from "../../supabase/functions/_shared/vibeProjectBinding";
import {
  VIBE_PROJECT_BIND_FLAGGED,
  VIBE_PROJECT_BIND_REMOVED,
  vibeProjectBindAllow,
} from "../../scripts/vertal-code-ai/engine-guard.mjs";

const OWNER = VIBE_PROJECT_BIND_OWNER_IDS[0];
const OTHER = "11111111-2222-4333-8444-555555555555";
const REAL = "6c8b09cb-1f5f-46c3-929b-1c3a4532cf22"; // SunkAI de verdade (projeto da conversa)
const STRAY = "36519244-4541-4fe2-98a3-bdac1630d624"; // "projeto ativo" velho do navegador
const ROOT = path.resolve(__dirname, "../..");
const ON = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_PROJECT_BIND_ENABLED: true }) };

describe("flag VERTAL_VIBE_PROJECT_BIND_*", () => {
  it("desligada por padrão", () => {
    expect(vibeProjectBindFor({}, OWNER).enabled).toBe(false);
  });
  it("ligada dentro do VERTAL_GPU_CONFIG: sem lista = só a conta do Laércio", () => {
    expect(vibeProjectBindFor(ON, OWNER).enabled).toBe(true);
    expect(vibeProjectBindFor(ON, OTHER).enabled).toBe(false);
  });
  it('"*" = todos; secret avulso vence o VERTAL_GPU_CONFIG', () => {
    const all = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_PROJECT_BIND_ENABLED: "true", VERTAL_VIBE_PROJECT_BIND_USER_IDS: "*" }) };
    expect(vibeProjectBindFor(all, OTHER).enabled).toBe(true);
    expect(vibeProjectBindFor({ ...ON, VERTAL_VIBE_PROJECT_BIND_ENABLED: "false" }, OWNER).enabled).toBe(false);
  });
  it('ENABLED="all" liga para todos (limite de 100 secrets)', () => {
    expect(vibeProjectBindFor({ VERTAL_VIBE_PROJECT_BIND_ENABLED: "all" }, OTHER).enabled).toBe(true);
    expect(vibeProjectBindFor({ VERTAL_VIBE_PROJECT_BIND_ENABLED: "all" }, null).enabled).toBe(false);
  });
  it("config quebrada não derruba o motor", () => {
    expect(vibeProjectBindFor({ VERTAL_GPU_CONFIG: "{nope" }, OWNER).enabled).toBe(false);
  });
});

describe("bug B: a conversa decide o projeto", () => {
  const on = { enabled: true };
  it("caso SunkAI: pedido com o projeto velho → projeto da conversa", () => {
    expect(bindConversationProject(on, { requestProjectId: STRAY, conversationProjectId: REAL })).toEqual({ projectId: REAL, corrected: true });
  });
  it("pedido sem projeto → projeto da conversa", () => {
    expect(bindConversationProject(on, { requestProjectId: null, conversationProjectId: REAL }).projectId).toBe(REAL);
  });
  it("conversa sem projeto (criada pelo Chat) → mantém o do pedido", () => {
    expect(bindConversationProject(on, { requestProjectId: STRAY, conversationProjectId: null })).toEqual({ projectId: STRAY, corrected: false });
  });
  it("flag desligada → comportamento antigo (o do pedido)", () => {
    expect(bindConversationProject({ enabled: false }, { requestProjectId: STRAY, conversationProjectId: REAL }).projectId).toBe(STRAY);
  });
  it("adoptConversationProject só troca se o usuário for dono do projeto, e avisa no chat", async () => {
    const send = vi.fn();
    expect(await adoptConversationProject(on, { requestProjectId: STRAY, conversationProjectId: REAL, ownsProject: async () => true, send })).toBe(REAL);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ kind: "message", title: "Projeto desta conversa" }));
    expect(await adoptConversationProject(on, { requestProjectId: STRAY, conversationProjectId: REAL, ownsProject: async () => false })).toBe(STRAY);
    expect(await adoptConversationProject(on, { requestProjectId: STRAY, conversationProjectId: REAL, ownsProject: async () => { throw new Error("rls"); } })).toBe(STRAY);
  });
});

describe("bug A: cofre vazio usa o app salvo como ponto de partida", () => {
  it("pedido feito no próprio Vibe Code (antes: 'Projeto vazio')", () => {
    expect(shouldSeedFromProjectApp({ enabled: true }, { origin: "vibe_code", projectId: REAL, treeLength: 0 })).toBe(true);
    expect(shouldSeedFromProjectApp({ enabled: true }, { origin: undefined, projectId: REAL, treeLength: 0 })).toBe(true);
  });
  it("flag desligada: só Vertal Chat, como antes", () => {
    expect(shouldSeedFromProjectApp({ enabled: false }, { origin: "vibe_code", projectId: REAL, treeLength: 0 })).toBe(false);
    expect(shouldSeedFromProjectApp({ enabled: false }, { origin: "vertal_chat", projectId: REAL, treeLength: 0 })).toBe(true);
  });
  it("cofre com arquivos ou sem projeto → nada de semente", () => {
    expect(shouldSeedFromProjectApp({ enabled: true }, { origin: "vibe_code", projectId: REAL, treeLength: 3 })).toBe(false);
    expect(shouldSeedFromProjectApp({ enabled: true }, { origin: "vibe_code", projectId: null, treeLength: 0 })).toBe(false);
  });
});

describe("motor: só as linhas marcadas VIBE_PROJECT_BIND (engine guard)", () => {
  const src = readFileSync(path.join(ROOT, "supabase/functions/vibe-code-agent/index.ts"), "utf8");
  it("o motor usa o módulo e a semente não depende mais só do origin", () => {
    expect(src).toContain('from "../_shared/vibeProjectBinding.ts"');
    expect(src).toContain("shouldSeedFromProjectApp(projectBind");
    expect(src).toContain("adoptConversationProject(projectBind");
    expect(src).not.toContain('const chatAppSeed = origin === "vertal_chat" && projectId && !tree.length');
    for (const line of src.split("\n").filter((l) => /projectBind|ProjectBind|shouldSeedFromProjectApp|adoptConversationProject/.test(l))) {
      expect(line).toMatch(/VIBE_PROJECT_BIND/);
    }
  });
  it("a guarda libera só as linhas do recurso e a única linha trocada", () => {
    const f = VIBE_PROJECT_BIND_FLAGGED[0];
    const v = [
      `${f}: linha nova fora do VERTAL Code AI: const x = 1; // VIBE_PROJECT_BIND: ok`,
      `${f}: linha nova fora do VERTAL Code AI: const y = 2;`,
      `${f}: linha existente removida/alterada: ${VIBE_PROJECT_BIND_REMOVED[f as keyof typeof VIBE_PROJECT_BIND_REMOVED].slice(0, 120)}`,
      `${f}: linha existente removida/alterada: const outra = 3;`,
    ];
    vibeProjectBindAllow(v);
    expect(v).toEqual([`${f}: linha nova fora do VERTAL Code AI: const y = 2;`, `${f}: linha existente removida/alterada: const outra = 3;`]);
  });
});
