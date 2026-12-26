// Regressão rodada 3 (07/12/2026, sobras do #480/#484):
//  1. handoff Chat (inglês) → Vibe Code: cartão e rótulos em pt ("Abrir no Vibe Code", "Ver o que o agente fez (60 passos)", "e mais 9");
//  2. ferramenta app (Dev Code) em pt numa conversa em inglês;
//  3. "Read https://example.com": 1ª frase "não consigo ler", depois corrigia;
//  4. /builder respondia pergunta de GitMoon (pt) em inglês com tela de mentira;
//  5. "chatbot com IA para pizzaria" no Vertal Chat ia pelo prompt curto, sem o cartão Ativar Vertal AI.
// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { appPromptWithLang, cardText, filesInPreview, kindLabel } from "@/lib/chatAgent/chatCardLang";
import { vibeActivityToggleLabel, vibeLangSourceMessages } from "@/lib/vibeConversationLang";
import { kycLangFromUserTexts } from "@/lib/kyc/chatLangDetect";
import {
  BUILDER_ASK_CHAT_HREF,
  BUILDER_ASK_STORAGE_KEY,
  builderAskAllowed,
  builderLangMessages,
  isBuilderAccountQuestion,
  stashBuilderAsk,
  takeBuilderAsk,
} from "@/lib/builderAsk";
import { vibeUserLangReply } from "../../supabase/functions/_shared/vibeUserLang";
import { ensureReadUrlAction } from "../../supabase/functions/_shared/chatReadUrl";
import { wantsVertalAiApp } from "../../supabase/functions/_shared/vertalAiChat";
import { isTrivialChat } from "../../supabase/functions/_shared/vertalPersonaV21";

const ROOT = path.resolve(__dirname, "../..");
const OWNER = "5441b397-7be8-44fc-87e8-8057fdb79a0e";

describe("1/2 · cartões do chat no idioma da conversa", () => {
  it("en/es traduzem; pt e null ficam como sempre", () => {
    expect(cardText("openInVibe", "en")).toBe("Open in Vibe Code");
    expect(cardText("openInVibe", "es")).toBe("Abrir en Vibe Code");
    expect(cardText("openInVibe", null)).toBe("Abrir no Vibe Code");
    expect(cardText("openInDevCode", "pt")).toBe("Abrir no Dev Code");
    expect(filesInPreview(3, "en")).toBe("3 files in the preview");
    expect(filesInPreview(1, null)).toBe("1 arquivo na prévia");
    expect(kindLabel("app", "Aplicativo", "en")).toBe("App");
    expect(kindLabel("vibe", "Vibe Code", "en")).toBe("Vibe Code");
  });
  it("app (Dev Code): só o pedido ao gerador ganha a linha de idioma; pt/null igual", () => {
    expect(appPromptWithLang("Crie um app de tarefas", "en")).toMatch(/Interface language: English[\s\S]*<html lang="en">/);
    expect(appPromptWithLang("Crie um app de tarefas", "es")).toMatch(/español/);
    expect(appPromptWithLang("Crie um app de tarefas", "pt")).toBe("Crie um app de tarefas");
    expect(appPromptWithLang("Crie um app de tarefas", null)).toBe("Crie um app de tarefas");
  });
  it("runAction usa a linha só no que vai ao gerador e o rótulo da ação segue o idioma", () => {
    const src = readFileSync(path.join(ROOT, "src/lib/chatAgent/runAction.ts"), "utf8");
    expect(src).toMatch(/messages: genMessages, \/\/ CHAT_CARD_LANG/);
    expect(src).toMatch(/case 'app': return cardText\('buildingApp', navUiLang\(\)\)/);
    // o projeto salvo guarda o pedido original (sem a linha de idioma)
    expect(src).toMatch(/const history = \[\.\.\.messages, \{ role: 'assistant' as const, content: html \}\]/);
  });
});

describe("1 · Vibe Code: idioma da conversa vinda do chat", () => {
  const handoff = [
    { role: "user", content: "Crie um app de tarefas com prioridades e filtros, interface moderna", steps: [] },
    { role: "assistant", content: "I prepared 15 file(s) for you to review: `index.html` and 9 more.", steps: [{ origin: "vertal_chat", title: "Request from Vertal Chat" }] },
  ];
  it("a especificação em pt escrita pelo chat não decide o idioma; vale a resposta do agente", () => {
    const src = vibeLangSourceMessages(handoff);
    expect(src).toHaveLength(1);
    expect(kycLangFromUserTexts(src.map((m) => m.text))).toBe("en");
  });
  it("mensagem digitada no Vibe Code depois conta normalmente", () => {
    const src = vibeLangSourceMessages([...handoff, { role: "user", content: "adiciona um botão de limpar tarefas concluídas", steps: [] }]);
    expect(src.map((m) => m.text)).toEqual(["adiciona um botão de limpar tarefas concluídas"]);
  });
  it("conversa normal do Vibe Code: igual a antes (todas as mensagens do usuário)", () => {
    const src = vibeLangSourceMessages([{ role: "user", content: "make a todo app" }, { role: "assistant", content: "ok", steps: [{ title: "Planejando o app" }] }]);
    expect(src.map((m) => m.text)).toEqual(["make a todo app"]);
  });
  it("rótulo 'Ver o que o agente fez'", () => {
    expect(vibeActivityToggleLabel(false, 60, "en")).toBe("Show what the agent did (60 steps)");
    expect(vibeActivityToggleLabel(true, 1, "es")).toBe("Ocultar lo que hizo el agente (1 paso)");
    expect(vibeActivityToggleLabel(false, 60, null)).toBe("Ver o que o agente fez (60 passos)");
  });
  it("'e mais 9' da lista de arquivos traduz junto com a frase", () => {
    const pt = "Preparei 15 arquivo(s) para você revisar: `a.ts`, `b.ts` e mais 9. Toque numa caixinha de código para abrir o arquivo; quando estiver bom, aplique as alterações.";
    expect(vibeUserLangReply(pt, { enabled: true, lang: "en" })).toBe("I prepared 15 file(s) for you to review: `a.ts`, `b.ts` and 9 more. Tap a code box to open the file; when it looks good, apply the changes.");
    expect(vibeUserLangReply(pt, { enabled: true, lang: "es" })).toMatch(/`b\.ts` y 9 más/);
    expect(vibeUserLangReply(pt, { enabled: true, lang: "pt" })).toBe(pt);
    expect(vibeUserLangReply(pt, { enabled: false, lang: "pt" })).toBe(pt);
  });
});

describe("3 · Read <url>: primeira resposta já lê", () => {
  const base = { enabled: true, firstRound: true, final: false, lastUserText: "Read https://example.com", lang: "en" as const };
  it("modelo escolheu web_read mas recusou no texto → linha neutra", () => {
    const out = ensureReadUrlAction({ ...base, actions: [{ tool: "web_read", url: "https://example.com" }], reply: "I can't read pages in this conversation." });
    expect(out.reply).toBe("Reading example.com…");
    expect(out.replyFixed).toBe(true);
    expect(out.actions).toHaveLength(1);
  });
  it("sem ferramenta → força web_read (como antes)", () => {
    const out = ensureReadUrlAction({ ...base, actions: [], reply: "Não consigo ler links." });
    expect(out.forced).toBe(true);
    expect(out.actions[0]).toMatchObject({ tool: "web_read" });
  });
  it("rodada seguinte, desligado ou pedido sem link → nada muda", () => {
    const a = [{ tool: "web_read", url: "https://example.com" }];
    expect(ensureReadUrlAction({ ...base, firstRound: false, actions: a, reply: "x" }).reply).toBe("x");
    expect(ensureReadUrlAction({ ...base, enabled: false, actions: a, reply: "x" }).reply).toBe("x");
    expect(ensureReadUrlAction({ ...base, lastUserText: "qual a capital da França?", actions: [], reply: "Paris" }).reply).toBe("Paris");
  });
  it("creative-router aplica a linha neutra", () => {
    const src = readFileSync(path.join(ROOT, "supabase/functions/creative-router/index.ts"), "utf8");
    expect(src).toMatch(/if \(readFix\.replyFixed\) turn = \{ \.\.\.turn, reply: readFix\.reply \}/);
  });
});

describe("4 · /builder: pergunta de conta vai ao Vertal Chat; idioma do usuário", () => {
  beforeEach(() => sessionStorage.clear());
  it("perguntas de conta/ferramenta", () => {
    for (const t of [
      "a importação do splittpecas no GitMoon terminou?",
      "o espelho do GitHub no GitMoon deu erro",
      "did the GitMoon import finish?",
      "qual o status do meu domínio vertal.dev?",
      "já terminou de importar o repositório?",
    ]) expect(isBuilderAccountQuestion(t), t).toBe(true);
  });
  it("pedidos de construir (mesmo citando GitHub/domínio) seguem para o gerador", () => {
    for (const t of [
      "crie um site para meu domínio vertal.dev",
      "build a landing page for my GitHub project",
      "faça um app de tarefas",
      "make a todo app",
      "",
    ]) expect(isBuilderAccountQuestion(t), t).toBe(false);
  });
  it("flag: vazio = só a conta dele; desligada = ninguém; '*' = todos", () => {
    expect(builderAskAllowed(OWNER, { VITE_VERTAL_BUILDER_ASK: "true", VITE_VERTAL_BUILDER_ASK_USER_IDS: "" })).toBe(true);
    expect(builderAskAllowed("00000000-0000-0000-0000-000000000001", { VITE_VERTAL_BUILDER_ASK: "true", VITE_VERTAL_BUILDER_ASK_USER_IDS: "" })).toBe(false);
    expect(builderAskAllowed(OWNER, { VITE_VERTAL_BUILDER_ASK: "false" })).toBe(false);
    expect(builderAskAllowed(OWNER, {})).toBe(false);
    expect(builderAskAllowed("x", { VITE_VERTAL_BUILDER_ASK: "true", VITE_VERTAL_BUILDER_ASK_USER_IDS: "*" })).toBe(true);
  });
  it("a pergunta passa pela aba (nunca pela URL) e vale uma vez", () => {
    expect(BUILDER_ASK_CHAT_HREF).toBe("/creative/chat?from=builder");
    stashBuilderAsk("a importação no GitMoon terminou?");
    expect(sessionStorage.getItem(BUILDER_ASK_STORAGE_KEY)).toBeTruthy();
    expect(takeBuilderAsk()).toBe("a importação no GitMoon terminou?");
    expect(takeBuilderAsk()).toBeNull();
    stashBuilderAsk("velha?");
    expect(takeBuilderAsk(Date.now() + 5 * 60_000)).toBeNull();
  });
  it("linha de idioma só no que vai ao gerador, só com a flag", () => {
    const msgs = [{ role: "user", content: "faça uma calculadora bonita" }];
    expect(builderLangMessages(msgs, false)).toBe(msgs);
    const out = builderLangMessages(msgs, true);
    expect(out[0].content).toMatch(/português do Brasil/);
    expect(msgs[0].content).toBe("faça uma calculadora bonita");
    expect(builderLangMessages([{ role: "user", content: "make a beautiful calculator" }], true)[0].content).toMatch(/in English/);
  });
  it("BuilderPage: só o argumento do gerador muda (engine-guard: atrás da flag)", () => {
    const src = readFileSync(path.join(ROOT, "src/pages/BuilderPage.tsx"), "utf8");
    expect((src.match(/builderLangMessages\(/g) ?? []).length).toBe(2);
    expect(src).toMatch(/builderAskAllowed\(user\?\.id\)/);
  });
  it(".env.production: aberto para todos (aprovado 07/12 19:58)", () => {
    const env = readFileSync(path.join(ROOT, ".env.production"), "utf8");
    expect(env).toMatch(/^VITE_VERTAL_BUILDER_ASK=true$/m);
    expect(env).toMatch(/^VITE_VERTAL_BUILDER_ASK_USER_IDS=\*$/m);
    expect(env).toMatch(/^VITE_VERTAL_CHAT_UI_LANG=true$/m);
    expect(env).toMatch(/^VITE_VERTAL_CHAT_UI_LANG_USER_IDS=\*$/m);
  });
});

describe("5 · chatbot com IA no Vertal Chat ganha o cartão Ativar Vertal AI", () => {
  it("é app com IA e o creative-router não o manda pelo prompt curto", () => {
    expect(wantsVertalAiApp(["chatbot com IA para pizzaria"]).on).toBe(true);
    // o atalho curto sozinho achava que era conversa trivial (por isso só vinham perguntas, sem cartão)
    expect(isTrivialChat({ lastUserText: "chatbot com IA para pizzaria", firstRound: true })).toBe(true);
    const src = readFileSync(path.join(ROOT, "supabase/functions/creative-router/index.ts"), "utf8");
    expect(src).toMatch(/\}\) && !wantsVertalAiApp\(\[\[\.\.\.all\]\.reverse\(\)\.find\(\(m\) => m\.role === "user"\)\?\.content \?\? ""\]\)\.on;/);
    expect(wantsVertalAiApp(["oi, tudo bem?"]).on).toBe(false);
  });
});

describe("4b · pergunta de GitMoon/GitHub/domínio no Vertal Chat usa as ferramentas (não o prompt curto)", () => {
  it("não é conversa trivial", () => {
    for (const t of ["a importação do splittpecas no GitMoon terminou?", "did the GitMoon import finish?", "qual o status do meu domínio?", "meu repositório já foi espelhado?"]) {
      expect(isTrivialChat({ lastUserText: t, firstRound: true }), t).toBe(false);
    }
    expect(isTrivialChat({ lastUserText: "qual a capital da Austrália?", firstRound: true })).toBe(true);
  });
});

describe("abrir para todos ('*') — 07/12 19:58", () => {
  it("idioma do chat: '*' = qualquer conta; vazio = só a dele; desligado = ninguém", async () => {
    const { chatUiLangAllowed } = await import("@/lib/chatUiLangFlag");
    expect(chatUiLangAllowed("00000000-0000-0000-0000-000000000009", { VITE_VERTAL_CHAT_UI_LANG: "true", VITE_VERTAL_CHAT_UI_LANG_USER_IDS: "*" })).toBe(true);
    expect(chatUiLangAllowed("00000000-0000-0000-0000-000000000009", { VITE_VERTAL_CHAT_UI_LANG: "true", VITE_VERTAL_CHAT_UI_LANG_USER_IDS: "" })).toBe(false);
    expect(chatUiLangAllowed(OWNER, { VITE_VERTAL_CHAT_UI_LANG: "true" })).toBe(true);
    expect(chatUiLangAllowed(OWNER, { VITE_VERTAL_CHAT_UI_LANG: "false", VITE_VERTAL_CHAT_UI_LANG_USER_IDS: "*" })).toBe(false);
  });
  it("só o idioma liga: navUiLang segue a conversa, mas a flag do KYC continua desligada", async () => {
    const nav = await import("@/lib/navigator/navLang");
    nav.__resetNavigatorI18n();
    expect(nav.navUiLang()).toBeNull();
    nav.setChatUiLangEnabled(true);
    expect(nav.navUiLang()).not.toBeNull();
    expect(nav.navigatorKycFlagOn()).toBe(false);
    nav.__resetNavigatorI18n();
  });
  it("VERTAL_VIBE_USER_LANG aceita '*' (todos)", async () => {
    const { vibeUserLangAllowed } = await import("../../supabase/functions/_shared/vibeUserLang");
    const other = "00000000-0000-0000-0000-000000000009";
    expect(vibeUserLangAllowed({ VERTAL_VIBE_USER_LANG_ENABLED: "true", VERTAL_VIBE_USER_LANG_USER_IDS: "*" }, other)).toBe(true);
    expect(vibeUserLangAllowed({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_USER_LANG_ENABLED: "true", VERTAL_VIBE_USER_LANG_USER_IDS: "*" }) }, other)).toBe(true);
    expect(vibeUserLangAllowed({}, other)).toBe(false);
    expect(vibeUserLangAllowed({}, OWNER)).toBe(true);
  });
  it("espelho GitMoon no chat: o gate (vertal_config_allows) aceita '*' na lista 'gitmoon_connector'", () => {
    const src = readFileSync(path.join(ROOT, "supabase/functions/github-repos/index.ts"), "utf8");
    expect(src).toMatch(/vertal_config_allows', \{ p_key: 'gitmoon_connector'/);
  });
});
