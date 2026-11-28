// @vitest-environment node
//
// Comandos "/" + agente guia + proteção de chaves (VERTAL_COMMANDS_ENABLED, desligado por padrão).
// Chaves de teste são montadas em tempo de execução (nada que pareça segredo fica no código).

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  commandLang,
  detectSecrets,
  extractSecrets,
  hasSecret,
  loadVertalCommandsConfig,
  maskValue,
  redactChatMessages,
  redactChatMessagesInPlace,
  redactSecrets,
  REDACTED_MARK,
  suggestGuide,
  vertalCommandsAllowed,
  vertalCommandsEnvFrom,
  vertalCommandsStatus,
} from "../../supabase/functions/_shared/vertalCommands";
import {
  commandsFor,
  connectTargets,
  envKeyFor,
  findCommand,
  isForgetAll,
  normalizeEnvKey,
  paletteItems,
  parseVertalCommand,
  resolveConnectTarget,
  VERTAL_COMMANDS,
} from "@/lib/vertalCommands/registry";
import { checkEngine, VERTAL_COMMANDS_FLAGGED, VERTAL_COMMANDS_LINE } from "../../scripts/vertal-code-ai/engine-guard.mjs";

const LAERCIO = "5441b397-7be8-44fc-87e8-8057fdb79a0e";
const OTHER = "11111111-2222-4333-8444-555555555555";

// Valores "aleatórios" de teste (determinísticos), montados aqui para não acionar scanners.
const RAND = "Q7vX2mLp9KzR4tW8nB3cY6hJ1dF5gS0a";
const stripeKey = ["sk", "live", RAND].join("_");
const openaiKey = "sk-" + "proj-" + RAND + "Zz";
const ghToken = "gh" + "p_" + RAND + "Ab12";
const vertalKey = "vtl_" + "ai_" + RAND + "Mn34Op56Qr78St90Uv12W";

describe("configuração (flag + allowlist)", () => {
  it("desligada por padrão", () => {
    const cfg = loadVertalCommandsConfig({});
    expect(cfg.enabled).toBe(false);
    expect(vertalCommandsAllowed(cfg, LAERCIO)).toBe(false);
    expect(vertalCommandsStatus(cfg, LAERCIO)).toEqual({ allowed: false, guide: false, lessons: false, redact: false });
  });

  it("ligada: sem lista vale só a conta de teste (Laércio)", () => {
    const cfg = loadVertalCommandsConfig({ VERTAL_COMMANDS_ENABLED: "true" });
    expect(vertalCommandsAllowed(cfg, LAERCIO)).toBe(true);
    expect(vertalCommandsAllowed(cfg, OTHER)).toBe(false);
    expect(vertalCommandsAllowed(cfg, null)).toBe(false);
  });

  it("lê de dentro do VERTAL_GPU_CONFIG; segredo avulso vence", () => {
    const gpu = JSON.stringify({ VERTAL_COMMANDS_ENABLED: true, VERTAL_COMMANDS_USER_IDS: [OTHER], VERTAL_COMMANDS_LESSONS_ENABLED: "true", OUTRA: "x" });
    const cfg = loadVertalCommandsConfig({ VERTAL_GPU_CONFIG: gpu });
    expect(cfg.enabled).toBe(true);
    expect(cfg.lessons).toBe(true);
    expect(vertalCommandsAllowed(cfg, OTHER)).toBe(true);
    expect(vertalCommandsAllowed(cfg, LAERCIO)).toBe(false);
    expect(vertalCommandsEnvFrom({ VERTAL_GPU_CONFIG: gpu }).OUTRA).toBeUndefined();
    expect(loadVertalCommandsConfig({ VERTAL_GPU_CONFIG: gpu, VERTAL_COMMANDS_ENABLED: "false" }).enabled).toBe(false);
    expect(loadVertalCommandsConfig({ VERTAL_GPU_CONFIG: "{quebrado" }).enabled).toBe(false);
  });

  it("guia e redação ligados por padrão; lições só com a própria flag; teto de tokens", () => {
    const on = loadVertalCommandsConfig({ VERTAL_COMMANDS_ENABLED: "on" });
    expect(on.guide && on.redact).toBe(true);
    expect(on.lessons).toBe(false);
    expect(on.lessonsMaxTokens).toBe(400);
    expect(loadVertalCommandsConfig({ VERTAL_COMMANDS_LESSONS_MAX_TOKENS: "900" }).lessonsMaxTokens).toBe(900);
    expect(loadVertalCommandsConfig({ VERTAL_COMMANDS_LESSONS_MAX_TOKENS: "99999" }).lessonsMaxTokens).toBe(400);
    expect(loadVertalCommandsConfig({ VERTAL_COMMANDS_ENABLED: "1", VERTAL_COMMANDS_GUIDE_ENABLED: "off" }).guide).toBe(false);
  });

  it("'*' libera todos (decisão do Laércio, não é padrão)", () => {
    const cfg = loadVertalCommandsConfig({ VERTAL_COMMANDS_ENABLED: "true", VERTAL_COMMANDS_USER_IDS: "*" });
    expect(vertalCommandsAllowed(cfg, OTHER)).toBe(true);
  });
});

describe("detecção de chave colada", () => {
  it("acha chaves conhecidas e nunca devolve o valor", () => {
    for (const [key, env] of [[stripeKey, "STRIPE_SECRET_KEY"], [openaiKey, "OPENAI_API_KEY"], [ghToken, "GITHUB_TOKEN"], [vertalKey, "VERTAL_AI_API_KEY"]] as const) {
      const f = detectSecrets(`minha chave: ${key} obrigado`);
      expect(f).toHaveLength(1);
      expect(f[0].envKey).toBe(env);
      expect(f[0].masked).not.toContain(key.slice(5, -5));
      expect(JSON.stringify(f)).not.toContain(key);
    }
  });

  it("acha chave genérica (NOME_KEY=valor aleatório) e token solto aleatório", () => {
    expect(hasSecret(`SPOTIFY_CLIENT_SECRET=${RAND}`)).toBe(true);
    expect(hasSecret(`a chave da api é ${RAND}`)).toBe(true);
    expect(hasSecret(`${RAND}Xy9`)).toBe(true);
  });

  it("não confunde texto normal, URL, hash de commit nem placeholder", () => {
    expect(hasSecret("Crie um app de tarefas com login e ranking semanal")).toBe(false);
    expect(hasSecret("veja https://example.com/assets/Q7vX2mLp9KzR4tW8nB3cY6hJ1dF5gS0a.png")).toBe(false);
    expect(hasSecret("commit e15116f6a1b2c3d4e5f60718293a4b5c6d7e8f90 quebrou o build")).toBe(false);
    expect(hasSecret("use sk-xxxxxxxxxxxxxxxxxxxxxxxx como exemplo")).toBe(false);
    expect(hasSecret("API_KEY=sua_chave_aqui_sua_chave_aqui")).toBe(false);
    expect(hasSecret("componente_de_navegacao_principal_do_aplicativo")).toBe(false);
  });

  it("redige para o modelo e separa a chave para o cofre", () => {
    const text = `conecte o stripe com ${stripeKey} por favor`;
    expect(redactSecrets(text)).toBe(`conecte o stripe com ${REDACTED_MARK} por favor`);
    const ex = extractSecrets(text);
    expect(ex.values[0].value).toBe(stripeKey);
    expect(ex.rest).toBe("conecte o stripe com por favor");
    const msgs = [{ role: "system", content: `x ${stripeKey}` }, { role: "user", content: `oi ${ghToken}` }];
    const r = redactChatMessages(msgs);
    expect(r.redacted).toBe(1);
    expect(r.messages[0].content).toContain(stripeKey); // só mensagens do usuário
    expect(String(r.messages[1].content)).not.toContain(ghToken);
    expect(msgs[1].content).toContain(ghToken); // cópia
    expect(redactChatMessagesInPlace(msgs)).toBe(1);
    expect(msgs[1].content).not.toContain(ghToken);
  });

  it("máscara curta", () => {
    expect(maskValue("abc")).toBe("••••");
    expect(maskValue(stripeKey)).toBe(`${stripeKey.slice(0, 4)}••••${stripeKey.slice(-4)}`);
  });
});

describe("agente guia", () => {
  it("sugere o comando certo, 1–2 frases, com passos", () => {
    const g = suggestGuide("crie um app que toca minhas playlists do Spotify");
    expect(g?.command).toBe("/conectar spotify");
    expect(g?.steps.length).toBeGreaterThanOrEqual(2);
    expect(g!.text.split(/[.!?](\s|$)/).filter((s) => s && s.trim()).length).toBeLessThanOrEqual(3);
    expect(suggestGuide("build a chatbot with AI for my store", { lang: "en" })?.command).toBe("/connect vertal-ai");
    expect(suggestGuide("cobrar com stripe no checkout")?.envKey).toBe("STRIPE_SECRET_KEY");
  });

  it("não sugere quando já está conectado, foi dispensado, é comando ou não precisa", () => {
    expect(suggestGuide("tocar spotify", { connected: ["spotify"] })).toBeNull();
    expect(suggestGuide("tocar música do spotify", { dismissed: ["spotify"] })).toBeNull();
    expect(suggestGuide("/conectar spotify")).toBeNull();
    expect(suggestGuide("crie uma landing page bonita")).toBeNull();
  });

  it("idioma", () => {
    expect(commandLang("pt-BR")).toBe("pt");
    expect(commandLang("es-MX")).toBe("es");
    expect(commandLang("fr")).toBe("en");
    expect(commandLang("")).toBe("pt");
  });
});

describe("registro de comandos", () => {
  it("todos os comandos novos têm nome e descrição em pt/en/es", () => {
    for (const c of VERTAL_COMMANDS) {
      for (const l of ["pt", "en", "es"] as const) {
        expect(c.names[l]).toMatch(/^\/[a-z-]+$/);
        expect(c.description[l].length).toBeGreaterThan(5);
      }
    }
  });

  it("'/' abre a lista; filtra por prefixo em qualquer idioma; Vibe Code inclui os antigos", () => {
    const chat = paletteItems("/", "chat", "pt");
    expect(chat.map((i) => i.name)).toEqual(expect.arrayContaining(["/ajuda", "/conectar", "/chaves", "/memoria", "/esquecer", "/creditos", "/busca-web"]));
    expect(chat.map((i) => i.name)).not.toContain("/crm");
    expect(paletteItems("/", "chat", "pt", { crm: true }).map((i) => i.name)).toContain("/crm");
    expect(paletteItems("/mem", "chat", "en").map((i) => i.name)).toEqual(["/memory"]);
    expect(paletteItems("/forget", "chat", "pt").map((i) => i.name)).toEqual(["/esquecer"]);
    const vibe = paletteItems("/", "vibe", "pt").map((i) => i.name);
    expect(vibe).toEqual(expect.arrayContaining(["/review", "/plano", "/navegar", "/github", "/conectar"]));
    expect(vibe).not.toContain("/busca-web"); // sem backend no Vibe Code (busca lá é automática, por flag)
    expect(paletteItems("oi", "chat", "pt")).toEqual([]);
  });

  it("/conectar <alvo> completa com conectores reais", () => {
    const items = paletteItems("/conectar spo", "chat", "pt");
    expect(items[0].insert).toBe("/conectar spotify");
    expect(paletteItems("/connect ver", "vibe", "en")[0].insert).toBe("/connect vertal-ai");
    expect(paletteItems("/memoria x", "chat", "pt")).toEqual([]);
  });

  it("parse só de comandos novos (os antigos seguem o caminho de sempre)", () => {
    expect(parseVertalCommand("/conectar Spotify", "chat")).toMatchObject({ id: "conectar", arg: "Spotify" });
    expect(parseVertalCommand("/connect vertal-ai", "vibe")).toMatchObject({ id: "conectar", arg: "vertal-ai" });
    expect(parseVertalCommand("/olvidar mi dirección", "chat")).toMatchObject({ id: "esquecer" });
    expect(parseVertalCommand("/review segurança", "vibe")).toBeNull();
    expect(parseVertalCommand("/crm", "chat", { crm: true })).toBeNull();
    expect(parseVertalCommand("/busca-web clima", "vibe")).toBeNull();
    expect(parseVertalCommand("crie um app", "chat")).toBeNull();
    expect(findCommand("/Memória", "vibe")?.id).toBe("memoria");
  });

  it("alvos de conexão: Vertal AI um clique, Spotify página OAuth, Stripe cartão de chave", () => {
    expect(resolveConnectTarget("vertal")?.how).toBe("one_click");
    expect(resolveConnectTarget("IA")?.slug).toBe("vertal-ai");
    expect(resolveConnectTarget("Spotify")).toMatchObject({ how: "page", route: "/connectors/spotify" });
    expect(resolveConnectTarget("stripe")).toMatchObject({ how: "api_key", envKey: "STRIPE_SECRET_KEY" });
    expect(resolveConnectTarget("nao-existe")).toBeNull();
    expect(new Set(connectTargets().map((t) => t.slug)).size).toBe(connectTargets().length);
    expect(envKeyFor("mais-retorno")).toBe("MAIS_RETORNO_API_KEY");
  });

  it("nomes de variável e 'tudo'", () => {
    expect(normalizeEnvKey("stripe_secret_key")).toBe("STRIPE_SECRET_KEY");
    expect(normalizeEnvKey("1abc")).toBeNull();
    expect(isForgetAll("tudo")).toBe(true);
    expect(isForgetAll("All")).toBe(true);
    expect(isForgetAll("meu endereço")).toBe(false);
    expect(commandsFor("chat").every((c) => c.surfaces.includes("chat"))).toBe(true);
  });
});

describe("engine guard", () => {
  it("lista fechada e regra das linhas", () => {
    expect(VERTAL_COMMANDS_FLAGGED).toEqual([
      "supabase/functions/vibe-code-agent/index.ts",
      "src/components/vibe-code/VibeCodeAgentChat.tsx",
      "src/components/vertal-chat/VertalChat.tsx",
    ]);
    expect(VERTAL_COMMANDS_LINE.test("const x = 1; // vertalLessons")).toBe(true);
    expect(VERTAL_COMMANDS_LINE.test("const x = 1;")).toBe(false);
  });

  it("todas as linhas novas no motor são dos comandos/lições", () => {
    const root = path.resolve(__dirname, "../..");
    const engine = readFileSync(path.join(root, "supabase/functions/vibe-code-agent/index.ts"), "utf8");
    const mine = engine.split("\n").filter((l) => /vertalLessons|vertalCommandsRedactForModel/.test(l));
    expect(mine.length).toBeGreaterThanOrEqual(5);
    for (const l of mine) expect(VERTAL_COMMANDS_LINE.test(l)).toBe(true);
    let res: ReturnType<typeof checkEngine> | null = null;
    try {
      res = checkEngine("origin/main");
    } catch {
      res = null; // sem origin/main (checkout raso): o job "engine-unchanged" do CI cobre
    }
    if (res) expect(res.violations).toEqual([]);
  });
});
