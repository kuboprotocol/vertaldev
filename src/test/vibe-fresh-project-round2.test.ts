// Regressão dos bugs reproduzidos ao vivo em 07/12/2026 (rodada 1 do "Deixe tudo pronto para lançar"):
//  1. conversa nova no Vibe Code pedindo app novo abria o app velho do projeto ativo ("Lista de Compras");
//  2. Chat → Vibe Code em inglês respondia/rotulava em português; overlay do /builder em inglês numa tela pt;
//  4. "chatbot com IA para pizzaria" não ganhava o cartão "Ativar Vertal AI".
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  freshProjectTitle,
  isNewAppRequest,
  refersToProject,
  shouldAttachChatProject,
  shouldStartFreshProject,
  vibeFreshProjectEnabled,
} from "../../supabase/functions/_shared/vibeFreshProject";
import { vibeFreshProjectFor } from "../../supabase/functions/_shared/vibeFreshProjectStore";
import { attachChatProject, lastChatApp, lastChatAppProjectId, vertalAiChatDecision } from "../../supabase/functions/_shared/vertalAiChat";
import {
  normVibeLang,
  vibeUserLangAllowed,
  vibeUserLangFor,
  vibeUserLangMessages,
  vibeUserLangReply,
  vibeUserLangScrubStep,
} from "../../supabase/functions/_shared/vibeUserLang";
import { vibeFreshProjectClientOn, withOpenConversation } from "@/lib/vibeFreshProjectClient";
import { detectLanguage, loadingLang } from "@/components/builder/AILoadingAnimation";
import { vibeCodeRequestBody } from "@/lib/chatAgent/vibeBridge";
import { thinkingText } from "@/components/vertal-chat/ThinkingLabel";

const ROOT = path.resolve(__dirname, "../..");
const OWNER = "5441b397-7be8-44fc-87e8-8057fdb79a0e";
const OTHER = "11111111-2222-4333-8444-555555555555";
const OLD = "a9a60966-9287-4bd5-871c-4588fcca84bb";
const NEW = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff";

describe("VIBE_FRESH_PROJECT · detecção", () => {
  it("app novo (pt/en/es) vs edição do app existente", () => {
    for (const p of [
      "Crie um app de lista de tarefas",
      "crie um app de tarefas",
      "Make a todo app with dark mode",
      "Build a new landing page for my bakery",
      "App web de lista de tarefas em português do Brasil, responsivo",
      "quero um chatbot com IA para pizzaria",
      "Haz una app de recetas",
      "crie um jogo da cobrinha",
    ]) expect(isNewAppRequest(p), p).toBe(true);
    for (const p of [
      "Adicione um botão de limpar tarefas concluídas",
      "adiciona um botão de limpar",
      "Continue o app SunkAI e adicione login",
      "Crie uma tela de login no app",
      "Add a login page to this app",
      "Mude a cor do botão para azul",
      "Fix the header",
      "Melhore o design do meu app",
      "oi",
      "",
    ]) expect(isNewAppRequest(p), p).toBe(false);
  });

  it("cita o app do projeto (nome próprio ou quase todo o título cortado)", () => {
    expect(refersToProject("Continue o SunkAI com login", 'Build "SunkAI" — a premium AI video')).toBe(true);
    expect(refersToProject("crie um app de lista de tarefas", "App web de lista de compras (português do Brasil), responsi…")).toBe(false);
    expect(refersToProject("App web de lista de compras em português do Brasil", "App web de lista de compras (português do Brasil), responsi…")).toBe(true);
    expect(refersToProject("x", "")).toBe(false);
  });

  it("caso real: conversa nova + app novo + projeto ativo com o app 'Lista de Compras' → projeto novo", () => {
    const base = { enabled: true, isNewConversation: true, prompt: "crie um app de tarefas", projectId: OLD, projectTitle: "App web de lista de compras (português do Brasil), responsi…", projectHasApp: true };
    expect(shouldStartFreshProject(base)).toBe(true);
    expect(shouldStartFreshProject({ ...base, enabled: false })).toBe(false);
    expect(shouldStartFreshProject({ ...base, isNewConversation: false })).toBe(false);
    expect(shouldStartFreshProject({ ...base, projectHasApp: false })).toBe(false); // projeto vazio e livre: usa ele mesmo
    expect(shouldStartFreshProject({ ...base, projectHasApp: false, projectHasOtherConversation: false })).toBe(false);
    expect(shouldStartFreshProject({ ...base, prompt: "adicione um botão de limpar comprados" })).toBe(false);
    expect(shouldStartFreshProject({ ...base, prompt: "App web de lista de compras em português do Brasil" })).toBe(false);
  });

  it("caso real 11/12 (MABUX): conversa nova + app novo + projeto ativo VAZIO de outra conversa ('Fabi Diário') → projeto novo", () => {
    const base = {
      enabled: true,
      isNewConversation: true,
      prompt: "Crie a landing page oficial do MABUX AI (Vertal Company), em português do Brasil. MABU é um cachorrinho robô…",
      projectId: OLD,
      projectTitle: "Fabi Diário",
      projectHasApp: false,
      projectHasOtherConversation: true,
    };
    expect(shouldStartFreshProject(base)).toBe(true);
    expect(shouldStartFreshProject({ ...base, projectHasOtherConversation: false })).toBe(false); // recém-criado e livre
    expect(shouldStartFreshProject({ ...base, prompt: "Continue o Fabi Diário com a lista de anotações" })).toBe(false); // cita o app
    expect(shouldStartFreshProject({ ...base, isNewConversation: false })).toBe(false);
    expect(shouldStartFreshProject({ ...base, enabled: false })).toBe(false);
  });

  it("kill switch ligado por padrão; 'false'/'off' (secret ou VERTAL_GPU_CONFIG) desliga", () => {
    expect(vibeFreshProjectEnabled({})).toBe(true);
    expect(vibeFreshProjectEnabled(undefined)).toBe(true);
    expect(vibeFreshProjectEnabled({ VERTAL_VIBE_FRESH_PROJECT: "false" })).toBe(false);
    expect(vibeFreshProjectEnabled({ VERTAL_VIBE_FRESH_PROJECT: "off" })).toBe(false);
    expect(vibeFreshProjectEnabled({ VERTAL_GPU_CONFIG: '{"VERTAL_VIBE_FRESH_PROJECT":"off"}' })).toBe(false);
    expect(vibeFreshProjectEnabled({ VERTAL_GPU_CONFIG: '{"VERTAL_VIBE_FRESH_PROJECT":false}' })).toBe(false);
    expect(vibeFreshProjectEnabled({ VERTAL_GPU_CONFIG: "não é json" })).toBe(true);
    expect(vibeFreshProjectEnabled({ VERTAL_VIBE_FRESH_PROJECT: "true", VERTAL_GPU_CONFIG: '{"VERTAL_VIBE_FRESH_PROJECT":"off"}' })).toBe(true);
    expect(vibeFreshProjectClientOn({})).toBe(true);
    expect(vibeFreshProjectClientOn({ VITE_VIBE_FRESH_PROJECT: "false" })).toBe(false);
  });

  it("título curto do projeto novo", () => {
    expect(freshProjectTitle("crie um app de tarefas")).toBe("App de tarefas");
    expect(freshProjectTitle('Crie o app "Fabi – Psic Chat IA" (português do Brasil), slogan "Fabi, ela te entende."\n\nTelas: 1. Chat')).toBe("Fabi – Psic Chat IA");
    expect(freshProjectTitle("Build a website called 'Sunny Bakery' with a menu")).toBe("Sunny Bakery");
    expect(freshProjectTitle("Faça uma loja de roupas. Com carrinho e Pix")).toBe("Loja de roupas");
    expect(freshProjectTitle("Telas do app\nNome: Vertal Notas\n- lista")).toBe("Vertal Notas");
    expect(freshProjectTitle("x".repeat(100)).length).toBe(60);
    expect(freshProjectTitle("")).toBe("Novo app");
    // VIBE_TITLE_CALLED: caso real 11/12 (teste do MABUX)
    expect(freshProjectTitle('Crie um app de contador simples chamado "Teste Projeto Novo MABUX" com um botão +1.')).toBe("Teste Projeto Novo MABUX");
    expect(freshProjectTitle("Make a small game called 'Rocket Pup' with levels")).toBe("Rocket Pup");
  });
});

describe("VIBE_FRESH_PROJECT · Chat → Vibe Code (attachChatProject)", () => {
  const note = `[artefato a1: aplicativo "App web de lista de compras (português do Brasil), responsi…", projectId ${OLD}]`;
  it("lê id e título do último app do chat", () => {
    expect(lastChatApp(["oi", note])).toEqual({ projectId: OLD, title: "App web de lista de compras (português do Brasil), responsi…" });
    expect(lastChatAppProjectId(["oi", note])).toBe(OLD);
  });
  it("start de OUTRO app novo não herda o projeto; continuação herda; kill switch off = como antes", () => {
    const start = [{ tool: "vibe_code", op: "start", prompt: "Crie um app de lista de tarefas" }];
    expect(attachChatProject(start, OLD, { chatAppTitle: lastChatApp([note])?.title }).attached).toBe(0);
    expect(attachChatProject(start, OLD, { chatAppTitle: "x", freshProject: false }).attached).toBe(1);
    expect(attachChatProject([{ tool: "vibe_code", op: "start", prompt: "Adicione login ao app de lista de compras" }], OLD, { chatAppTitle: "App de lista de compras" }).attached).toBe(1);
    expect(attachChatProject([{ tool: "vibe_code", op: "continue", prompt: "deploy", conversationId: NEW }], OLD).attached).toBe(1);
    expect(shouldAttachChatProject({ enabled: true, op: "start", prompt: "Build the SunkAI app in Vibe Code", chatAppTitle: 'Build "SunkAI" — app' })).toBe(true);
  });
  it("creative-router usa lastChatApp + kill switch na linha marcada", () => {
    const src = readFileSync(path.join(ROOT, "supabase/functions/creative-router/index.ts"), "utf8");
    expect(src).toContain("lastChatApp(all.filter");
    expect(src).toContain("freshProject: vibeFreshProjectEnabled(Deno.env.toObject())");
  });
});

/** Banco falso mínimo para o vibeFreshProjectFor (sem rede). */
function fakeDb(opts: { conv?: Record<string, unknown> | null; project?: { title: string; generated_code: string | null } | null; vaultRows?: number }) {
  const inserted: Array<Record<string, unknown>> = [];
  const updated: Array<Record<string, unknown>> = [];
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    let mode: "select" | "insert" | "update" = "select";
    let payload: Record<string, unknown> = {};
    const self = new Proxy(q, {
      get(_t, prop: string) {
        if (prop === "then") return mode === "update" ? (res: (v: unknown) => void) => res({ error: null }) : undefined;
        if (prop === "select") return () => self;
        if (prop === "eq" || prop === "limit" || prop === "is" || prop === "order") return () => self;
        if (prop === "insert") return (p: Record<string, unknown>) => { mode = "insert"; payload = p; inserted.push({ table, ...p }); return self; };
        if (prop === "update") return (p: Record<string, unknown>) => { mode = "update"; updated.push({ table, ...p }); return self; };
        if (prop === "single") return async () => (mode === "insert" ? { data: { id: NEW }, error: null } : { data: null, error: null });
        if (prop === "maybeSingle") {
          return async () => {
            if (table === "vibe_conversations") return { data: opts.conv ?? null };
            if (table === "projects") return { data: opts.project ?? null };
            return { data: null };
          };
        }
        return () => self;
      },
    });
    void payload;
    return self;
  };
  const vaultChain = () => {
    const self: Record<string, unknown> = {};
    self.select = () => self; self.eq = () => self;
    self.limit = async () => ({ data: Array.from({ length: opts.vaultRows ?? 0 }, (_, i) => ({ id: String(i) })) });
    return self;
  };
  const admin = { from: (t: string) => (t === "vibe_project_files" ? vaultChain() : chain(t)) };
  const userClient = { from: (t: string) => chain(t) };
  return { admin, userClient, inserted, updated };
}

describe("VIBE_FRESH_PROJECT · motor (vibeFreshProjectFor)", () => {
  const listaCompras = { title: "App web de lista de compras (português do Brasil), responsi…", generated_code: "<html>lista</html>" };
  it("conversa nova + app novo + projeto ativo com outro app → cria projeto e avisa com projectId", async () => {
    const db = fakeDb({ project: listaCompras });
    const events: Array<Record<string, unknown>> = [];
    const id = await vibeFreshProjectFor({ enabled: true, admin: db.admin, userClient: db.userClient, userId: OWNER, prompt: "crie um app de tarefas", projectId: OLD, conversationId: undefined, send: (e) => events.push(e) });
    expect(id).toBe(NEW);
    expect(db.inserted[0]).toMatchObject({ table: "projects", user_id: OWNER, title: "App de tarefas" });
    expect(events[0]).toMatchObject({ kind: "message", projectId: NEW, freshProject: true });
  });
  it("edição, projeto vazio, kill switch off ou conversa já com projeto → nada muda", async () => {
    const run = (o: Partial<Parameters<typeof vibeFreshProjectFor>[0]>, db = fakeDb({ project: listaCompras })) =>
      vibeFreshProjectFor({ enabled: true, admin: db.admin, userClient: db.userClient, userId: OWNER, prompt: "crie um app de tarefas", projectId: OLD, conversationId: undefined, ...o });
    expect(await run({ prompt: "adicione um botão de limpar comprados" })).toBeNull();
    expect(await run({ enabled: false })).toBeNull();
    expect(await run({}, fakeDb({ project: { title: "Novo", generated_code: null }, vaultRows: 0 }))).toBeNull();
    expect(await run({ conversationId: NEW }, fakeDb({ conv: { id: NEW, project_id: OLD, agent_state: {} }, project: listaCompras }))).toBeNull();
  });
  it("conversa existente → null aqui (a conversa do Vertal Chat sem projeto ganha projeto em vibeHandoffProject.ts)", async () => {
    const db = fakeDb({ conv: { id: NEW, project_id: null, agent_state: { handoff: { origin: "vertal_chat", goal: "Crie um app de tarefas" } } }, project: listaCompras });
    const id = await vibeFreshProjectFor({ enabled: true, admin: db.admin, userClient: db.userClient, userId: OWNER, prompt: "adiciona um botão de limpar tarefas concluídas", projectId: OLD, conversationId: NEW });
    expect(id).toBeNull();
    expect(db.updated).toHaveLength(0);
  });
  it("erro no banco → null (comportamento anterior)", async () => {
    const boom = { from: () => { throw new Error("x"); } };
    expect(await vibeFreshProjectFor({ enabled: true, admin: boom, userClient: boom, userId: OWNER, prompt: "crie um app", projectId: OLD, conversationId: undefined })).toBeNull();
  });
});

describe("motor: só linhas marcadas (engine guard)", () => {
  const src = readFileSync(path.join(ROOT, "supabase/functions/vibe-code-agent/index.ts"), "utf8");
  it("VIBE_FRESH_PROJECT e VIBE_USER_LANG só em linhas marcadas", () => {
    expect(src).toContain("vibeFreshProjectFor({ enabled: vibeFreshProjectEnabled(Deno.env.toObject())");
    for (const line of src.split("\n").filter((l) => /vibeFreshProject/.test(l))) expect(line).toMatch(/VIBE_FRESH_PROJECT/);
    for (const line of src.split("\n").filter((l) => /vibeUserLang/.test(l))) expect(line).toMatch(/VIBE_USER_LANG/);
    // A semente continua a mesma linha de antes (o projeto novo chega vazio, então não semeia).
    expect(src).toContain("shouldSeedFromProjectApp(projectBind, { origin, projectId, treeLength: tree.length })");
  });
});

describe("VIBE_USER_LANG", () => {
  it("sem valor = só a conta do Laércio; false = ninguém; true + lista", () => {
    expect(vibeUserLangAllowed({}, OWNER)).toBe(true);
    expect(vibeUserLangAllowed({}, OTHER)).toBe(false);
    expect(vibeUserLangAllowed({ VERTAL_VIBE_USER_LANG_ENABLED: "false" }, OWNER)).toBe(false);
    expect(vibeUserLangAllowed({ VERTAL_VIBE_USER_LANG_ENABLED: "true", VERTAL_VIBE_USER_LANG_USER_IDS: OTHER }, OTHER)).toBe(true);
    expect(vibeUserLangAllowed({ VERTAL_GPU_CONFIG: '{"VERTAL_VIBE_USER_LANG_ENABLED":"false"}' }, OWNER)).toBe(false);
    expect(vibeUserLangAllowed({}, null)).toBe(false);
  });
  it("idioma: o mandado pelo chat → o do texto → pt", () => {
    expect(vibeUserLangFor({}, OWNER, { lang: "en", prompt: "crie um app" }).lang).toBe("en");
    expect(vibeUserLangFor({}, OWNER, { prompt: "Make a todo app with a dark theme for my team" }).lang).toBe("en");
    expect(vibeUserLangFor({}, OWNER, { prompt: "crie um app de tarefas" }).lang).toBe("pt");
    expect(vibeUserLangFor({}, OTHER, { lang: "en" })).toEqual({ enabled: false, lang: "pt" });
    expect(normVibeLang("en-US")).toBe("en");
    expect(normVibeLang("fr")).toBeNull();
  });
  it("mensagem separada só fora do pt; rótulos e frases fixas traduzidos; pt/off intactos", () => {
    const en = { enabled: true, lang: "en" as const };
    expect(vibeUserLangMessages({ enabled: true, lang: "pt" })).toEqual([]);
    expect(vibeUserLangMessages({ enabled: false, lang: "en" })).toEqual([]);
    expect(vibeUserLangMessages(en)[0].content).toMatch(/USER LANGUAGE: ENGLISH/);
    const step: Record<string, unknown> = { kind: "estimate", title: "Estimativa: 1 crédito(s) (modelo flash)" };
    vibeUserLangScrubStep(step, en);
    expect(step.title).toBe("Estimate: 1 credit(s) (modelo flash)");
    const s2: Record<string, unknown> = { title: "Pedido vindo do Vertal Chat" };
    vibeUserLangScrubStep(s2, { enabled: true, lang: "pt" });
    expect(s2.title).toBe("Pedido vindo do Vertal Chat");
    expect(vibeUserLangReply("Preparei 2 arquivo(s) para você revisar: `a`, `b`. Toque numa caixinha de código para abrir o arquivo; quando estiver bom, aplique as alterações.", en))
      .toBe("I prepared 2 file(s) for you to review: `a`, `b`. Tap a code box to open the file; when it looks good, apply the changes.");
    expect(vibeUserLangReply("Pronto. Me diga o próximo passo.", en)).toBe("Done. Tell me the next step.");
    expect(vibeUserLangReply("Pronto. Me diga o próximo passo.", { enabled: false, lang: "en" })).toBe("Pronto. Me diga o próximo passo.");
  });
  it("Chat → Vibe Code leva o idioma da conversa (null = corpo de antes)", () => {
    const a = { tool: "vibe_code", op: "start", prompt: "Make a todo app" } as never;
    expect(vibeCodeRequestBody(a, null, "en")).toMatchObject({ lang: "en", prompt: "Make a todo app" });
    expect(vibeCodeRequestBody(a, null, null)).not.toHaveProperty("lang");
    expect(vibeCodeRequestBody(a)).not.toHaveProperty("lang");
  });
  it("Pensando… no idioma da conversa", () => {
    expect(thinkingText(null)).toBe("Pensando…");
    expect(thinkingText("en")).toBe("Thinking…");
  });
});

describe("/builder: overlay no idioma do pedido", () => {
  it("'chatbot com IA para pizzaria' é pt; sem idioma do chat cai no da página/navegador → pt", () => {
    expect(detectLanguage("chatbot com IA para pizzaria")).toBe("pt");
    expect(detectLanguage("Make a todo app with dark mode")).toBe("en");
    expect(loadingLang(undefined, { lang: "" }, { language: "" })).toBe("pt");
    expect(loadingLang(undefined, { lang: "pt-BR" }, { language: "en-US" })).toBe("pt");
    expect(loadingLang("en", { lang: "pt-BR" }, null)).toBe("en");
  });
});

describe("Vertal AI: chatbot com IA ganha o cartão", () => {
  it("'chatbot com IA para pizzaria' → offer (antes: off por não ter 'app' no texto)", () => {
    expect(vertalAiChatDecision({ userTexts: ["crie um chatbot de atendimento com IA para uma pizzaria"], active: false }).mode).toBe("offer");
    expect(vertalAiChatDecision({ userTexts: ["qual a capital da Austrália?"], active: false }).mode).toBe("off");
  });
});

describe("lista de conversas mantém a conversa aberta", () => {
  it("adiciona id.eq.<aberta> ao filtro", () => {
    expect(withOpenConversation("project_id.eq.x", NEW)).toBe(`project_id.eq.x,id.eq.${NEW}`);
    expect(withOpenConversation("project_id.eq.x", "bad,id.neq.0")).toBe("project_id.eq.x");
    expect(withOpenConversation("project_id.eq.x", null)).toBe("project_id.eq.x");
  });
});

describe("CHAT_READ_URL: 'Read <url>' sempre lê a página", () => {
  it("detecta pedido de leitura de UM link público", async () => {
    const { readUrlRequest, ensureReadUrlAction, readUrlLang, chatReadUrlFixEnabled } = await import("../../supabase/functions/_shared/chatReadUrl");
    expect(readUrlRequest("Read https://example.com")).toBe("https://example.com/");
    expect(readUrlRequest("leia https://vertal.dev/docs.")).toBe("https://vertal.dev/docs");
    expect(readUrlRequest("Read http://localhost:3000")).toBeNull();
    expect(readUrlRequest("compare https://a.com e https://b.com")).toBeNull();
    expect(readUrlRequest("crie um app como https://a.com")).toBeNull();
    const refusal = "Não consigo abrir esse link: example.com é só uma página de exemplo";
    const out = ensureReadUrlAction({ enabled: true, firstRound: true, final: false, lastUserText: "Read https://example.com", actions: [] as Array<{ tool: string }>, reply: refusal, lang: readUrlLang("Read https://example.com", "pt") });
    expect(out.forced).toBe(true);
    expect(out.actions).toEqual([{ tool: "web_read", url: "https://example.com/" }]);
    expect(out.reply).toBe("Reading example.com…");
    // Já tem leitura, 2ª rodada, final ou desligado → igual.
    expect(ensureReadUrlAction({ enabled: true, firstRound: true, final: false, lastUserText: "Read https://example.com", actions: [{ tool: "navigator" }], reply: "x", lang: "en" }).forced).toBe(false);
    expect(ensureReadUrlAction({ enabled: true, firstRound: false, final: false, lastUserText: "Read https://example.com", actions: [], reply: "x", lang: "en" }).forced).toBe(false);
    expect(ensureReadUrlAction({ enabled: false, firstRound: true, final: false, lastUserText: "Read https://example.com", actions: [], reply: "x", lang: "en" }).forced).toBe(false);
    expect(chatReadUrlFixEnabled({})).toBe(true);
    expect(chatReadUrlFixEnabled({ VERTAL_CHAT_READ_URL_FIX: "false" })).toBe(false);
    const src = readFileSync(path.join(ROOT, "supabase/functions/creative-router/index.ts"), "utf8");
    expect(src).toContain("ensureReadUrlAction({ enabled: !delegated && chatReadUrlFixEnabled(");
  });
  it("detectLang: pedidos curtos em inglês não caem mais em pt", async () => {
    const { detectLang } = await import("../../supabase/functions/_shared/vertalPersonaV21");
    expect(detectLang("Read https://example.com")).toBe("en");
    expect(detectLang("Make a todo app with dark mode")).toBe("en");
    expect(detectLang("crie um app de tarefas")).toBe("pt");
    expect(detectLang("qual a capital da Austrália?")).toBe("pt");
  });
});

describe("Meus arquivos / RECENTES atualizam na hora", () => {
  it("arquivo apagado avisa a biblioteca", async () => {
    const { chatFileDeleted, onChatFileDeleted } = await import("@/components/vertal-chat/files/events");
    const seen: string[] = [];
    const off = onChatFileDeleted((id) => seen.push(id));
    chatFileDeleted("f1");
    off();
    chatFileDeleted("f2");
    expect(seen).toEqual(["f1"]);
  });
  it("removeConversation tira a linha antes de esperar o banco", () => {
    const src = readFileSync(path.join(ROOT, "src/hooks/useVertalChat.ts"), "utf8");
    expect(src).toContain("setConversations((prev) => prev.filter((c) => c.id !== id));");
  });
});
