// @vitest-environment node
// VERTAL_SING (08/12/2026, Laércio "Sim" 00:25): cantar de verdade (voz cantada + boca sincronizada) na API do app
// (/v1/sing, helper sing() do src/lib/vertalAi.ts) e no Vertal Chat ("crie um desenho cantando" → vídeo, não imagem).
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  VERTAL_SING_LIMITS, decodeSingImageDataUrl, gpuUsdPerHour, loadVertalSingCost, matchSingRoute, parseSingSeconds, signSingJob, verifySingJob,
  vertalSingApiEnabledFor, vertalSingCartoonPrompt, vertalSingNonHuman, vertalSingChatAllowed, vertalSingCostUsd, vertalSingDefaultLyrics, vertalSingEnvFrom,
  vertalSingLanguage, vertalSingMaxPerHour, vertalSingStageMessage, vertalSingWorstCostUsd, wantsVertalSing,
} from "../../supabase/functions/_shared/singing/singCore";
import { ensureVertalSingAction, parseVertalSingAction, vertalSingToolPrompt } from "../../supabase/functions/_shared/singing/singChat";
import { submitVertalSing, vertalSingStatus } from "../../supabase/functions/_shared/singing/singEngine";
import { DEFAULT_BILLING, priceRequest } from "../../supabase/functions/_shared/vertalCodeAi/billing";
import {
  buildVertalAiFiles, formatVertalAiForPrompt, proxyRouteAllowed, singsWithMuteVideo, vertalAiRouteProblems,
} from "../../supabase/functions/_shared/vertalAiConnector";
import { TOOL_COSTS, parseAgentAction } from "../../supabase/functions/_shared/chatAgent";
import { VERTAL_SING_FLAGGED, VERTAL_SING_LINE, checkEngine } from "../../scripts/vertal-code-ai/engine-guard.mjs";

const ROOT = path.resolve(__dirname, "../..");
const LAERCIO = "5441b397-7be8-44fc-87e8-8057fdb79a0e";

describe("VERTAL_SING · flags", () => {
  it("API: liga para chave com vídeo (como a do conector), interruptor geral desliga", () => {
    expect(vertalSingApiEnabledFor({}, { features: { video: true } })).toBe(true);
    expect(vertalSingApiEnabledFor({}, { features: {} })).toBe(false);
    expect(vertalSingApiEnabledFor({}, { features: { video: true, sing: false } })).toBe(false);
    expect(vertalSingApiEnabledFor({ VERTAL_SING_API_ENABLED: "false" }, { features: { video: true } })).toBe(false);
  });
  it("Chat: vazio = só a conta do Laércio; '*' = todos; kill switch", () => {
    expect(vertalSingChatAllowed({}, LAERCIO)).toBe(true);
    expect(vertalSingChatAllowed({}, "00000000-0000-0000-0000-000000000000")).toBe(false);
    expect(vertalSingChatAllowed({ VERTAL_SING_CHAT_USER_IDS: "*" }, "00000000-0000-0000-0000-000000000000")).toBe(true);
    expect(vertalSingChatAllowed({ VERTAL_SING_CHAT_ENABLED: "false" }, LAERCIO)).toBe(false);
  });
  it("lê do VERTAL_GPU_CONFIG (o avulso vence)", () => {
    const env = vertalSingEnvFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_SING_MAX_PER_HOUR: 3, OTHER: "x" }) });
    expect(vertalSingMaxPerHour(env)).toBe(3);
    expect(env.OTHER).toBeUndefined();
    expect(vertalSingMaxPerHour({})).toBe(VERTAL_SING_LIMITS.defaultMaxPerHour);
  });
});

describe("VERTAL_SING · preço (regras de sempre: custo real com piso de vídeo × 1,20 atacado / × 1,69 varejo)", () => {
  const cost = loadVertalSingCost({});
  // Medido ao vivo em 08/12 (motor frio, 15 s): música 29,5 s L4, rosto 97,3 s L4, total 144,1 s.
  const real = vertalSingCostUsd(cost, { musicGpuS: 29.5, musicGpu: "NVIDIA L4", faceGpuS: 97.3, faceGpu: "NVIDIA L4", totalS: 144.1 });
  it("custo real medido", () => {
    expect(real).toBeCloseTo(29.5 * 0.8 / 3600 + 97.3 * 0.8 / 3600 + 144.1 * 0.000016, 5);
  });
  it("abaixo do piso → piso do vídeo (US$ 0,05): atacado 2 créditos, varejo 2,82 créditos", () => {
    const w = priceRequest(DEFAULT_BILLING, { channel: "wholesale", kind: "video", costUsd: real });
    const r = priceRequest(DEFAULT_BILLING, { channel: "retail", kind: "video", costUsd: real });
    expect(w.ok && w.floorApplied && w.priceUsd).toBeCloseTo(0.06, 6);
    expect(w.ok && w.credits).toBeCloseTo(2, 6);
    expect(r.ok && r.credits).toBeCloseTo(2.816667, 5);
  });
  it("GPU desconhecida = a mais cara da lista (nunca cobra menos); teto = pior caso", () => {
    expect(gpuUsdPerHour("NVIDIA L40S", 1)).toBe(1.95);
    expect(gpuUsdPerHour("NVIDIA A10G", 1)).toBe(1.1);
    expect(gpuUsdPerHour("", 1.95)).toBe(1.95);
    const worst = vertalSingWorstCostUsd(cost, 30, true);
    expect(worst).toBeGreaterThan(real);
    const cap = priceRequest(DEFAULT_BILLING, { channel: "retail", kind: "video", costUsd: worst });
    expect(cap.ok && Math.ceil(cap.credits)).toBeLessThanOrEqual(10);
  });
});

describe("VERTAL_SING · pedido", () => {
  it("rotas", () => {
    expect(matchSingRoute("POST", "/functions/v1/vertal-ai-api/v1/sing")).toEqual({ r: "create" });
    expect(matchSingRoute("GET", "/v1/sing/sng_abcdefghijk.xyz")).toEqual({ r: "job", id: "sng_abcdefghijk.xyz" });
    expect(matchSingRoute("GET", "/v1/sing")).toBeNull();
    expect(matchSingRoute("POST", "/v1/videos/generations")).toBe("not_sing");
  });
  it("segundos 10–30 (padrão 15); idioma ACE-Step ou unknown", () => {
    expect(parseSingSeconds(undefined)).toBe(15);
    expect(parseSingSeconds(99)).toBe(30);
    expect(parseSingSeconds(2)).toBe(10);
    expect(vertalSingLanguage("pt-BR", null)).toBe("pt");
    expect(vertalSingLanguage("", "es")).toBe("es");
    expect(vertalSingLanguage("xx", null)).toBe("unknown");
  });
  it("id assinado e amarrado à chave", async () => {
    const id = await signSingJob("s", { p: "fc-ABC123", k: "key1", s: 15, c: 0.2, g: 1, t: 1 });
    expect(id.startsWith("sng_")).toBe(true);
    expect((await verifySingJob("s", id, "key1"))?.p).toBe("fc-ABC123");
    expect(await verifySingJob("s", id, "key2")).toBeNull();
    expect(await verifySingJob("outro", id, "key1")).toBeNull();
  });
  it("foto em data URL (≤ 8 MB, png/jpeg/webp)", () => {
    const png = `data:image/png;base64,${Buffer.alloc(200, 1).toString("base64")}`;
    expect(decodeSingImageDataUrl(png)?.ext).toBe("png");
    expect(decodeSingImageDataUrl("data:text/html;base64,AAAA")).toBeNull();
    expect(decodeSingImageDataUrl("https://x")).toBeNull();
  });
  it("personagem com rosto frontal (o lip-sync precisa achar a boca); letra de reserva por idioma", () => {
    expect(vertalSingCartoonPrompt("menina de cabelo cacheado")).toContain("Cartoon character: menina de cabelo cacheado, with a human face.");
    // Ao vivo 08/12: gatinho com focinho → no_face. Bicho vira criança fantasiada (rosto humano).
    expect(vertalSingCartoonPrompt("um gatinho laranja de óculos")).toContain("human child wearing a cosy costume");
    expect(vertalSingCartoonPrompt("a cute puppy")).toContain("no animal snout");
    expect(vertalSingCartoonPrompt("")).toContain("clearly visible mouth");
    expect(vertalSingNonHuman("ursinho de pelúcia")).toBe(true);
    expect(vertalSingNonHuman("um homem de chapéu")).toBe(false);
    expect(vertalSingDefaultLyrics("en", "")).toContain("[chorus]");
    expect(vertalSingDefaultLyrics("pt", "Gabi")).toContain("Canta comigo, Gabi");
    expect(vertalSingStageMessage("song", 1000, "en")).toBe("Composing and singing the song…");
  });
});

describe("VERTAL_SING · Vertal Chat", () => {
  it("intenção de cantar (pt/en/es) e o que não é", () => {
    for (const t of ["crie um desenho cantando", "faz um personagem cantando parabéns", "make a singing cartoon", "a cartoon that sings", "haz un dibujo cantando", "quero esta foto cantando", "avatar cantando com esta foto"]) expect(wantsVertalSing(t), t).toBe(true);
    for (const t of ["crie um desenho de um gato", "faça uma música para eu cantar", "quem canta essa música?", "me recomenda uma cantora"]) expect(wantsVertalSing(t), t).toBe(false);
  });
  it("image virou sing (caso de 07/12); app que canta fica com o Vibe Code; sing do modelo fica", () => {
    const a = ensureVertalSingAction({ enabled: true, firstRound: true, lastUserText: "crie um desenho cantando", actions: [{ tool: "image", prompt: "desenho de uma menina cantando" }] });
    expect(a.forced).toBe(true);
    expect(a.actions[0]).toMatchObject({ tool: "sing", character: "desenho de uma menina cantando", seconds: 15 });
    const app = ensureVertalSingAction({ enabled: true, firstRound: true, lastUserText: "crie um app de desenho cantando", actions: [{ tool: "vibe_code", op: "start" }] });
    expect(app.forced).toBe(false);
    const own = ensureVertalSingAction({ enabled: true, firstRound: true, lastUserText: "crie um desenho cantando", actions: [{ tool: "sing", character: "x", lyrics: "la la la la", seconds: 20 }] });
    expect(own.forced).toBe(false);
    expect(ensureVertalSingAction({ enabled: false, firstRound: true, lastUserText: "crie um desenho cantando", actions: [] }).forced).toBe(false);
    expect(ensureVertalSingAction({ enabled: true, firstRound: true, lastUserText: "esta foto cantando", actions: [] }).actions[0]).toMatchObject({ tool: "sing", use_photo: true });
  });
  it("contrato: parse + custo + prompt", () => {
    expect(parseAgentAction({ tool: "sing", character: "gatinho", lyrics: "[verse]\nmiau miau", seconds: 99 })).toMatchObject({ tool: "sing", character: "gatinho", seconds: 30 });
    expect(parseAgentAction({ tool: "sing" })).toBeNull();
    expect(TOOL_COSTS.sing).toContain("créditos");
    expect(vertalSingToolPrompt()).toContain("é SEMPRE sing");
  });
});

describe("VERTAL_SING · conector Vertal AI (apps do Vibe Code / Vertal Chat)", () => {
  const active = { mode: "active" as const, needs: { any: true, text: false, image: false, video: true, voice: false }, connector: { keyId: "k", ref: "vapp_x", proxyUrl: "https://x/p/vapp_x", video: true } };
  it("proxy libera POST /v1/sing e GET /v1/sing/{id}; nada mais novo", () => {
    expect(proxyRouteAllowed("POST", "/v1/sing")).toBe(true);
    expect(proxyRouteAllowed("GET", "/v1/sing/sng_abcdefghijk")).toBe(true);
    expect(proxyRouteAllowed("DELETE", "/v1/sing/sng_abcdefghijk")).toBe(false);
    expect(proxyRouteAllowed("POST", "/v1/sing/x")).toBe(false);
  });
  it("helper do app exporta sing/startSing/getSing e o proxy de servidor deixa passar /v1/sing", () => {
    const [client, server] = buildVertalAiFiles({ proxyUrl: "https://x/p/vapp_x" });
    expect(client.content).toContain("export async function sing(");
    expect(client.content).toContain("export async function startSing(");
    expect(client.content).toContain("`/v1/sing/${encodeURIComponent(id)}`");
    expect(server.content).toContain('"/v1/sing"');
  });
  it("agente do Vibe Code conhece o helper; auto-revisão troca generateVideo mudo por sing", () => {
    const p = formatVertalAiForPrompt(active);
    expect(p).toContain("`sing({ lyrics, image?, character?");
    const mute = new Map([["src/pages/Sing.tsx", { content: "const r = await generateVideo({ prompt: 'desenho cantando parabéns' })" }]]);
    expect(singsWithMuteVideo(mute.get("src/pages/Sing.tsx")!.content)).toBe(true);
    expect(vertalAiRouteProblems(active, mute)["src/pages/Sing.tsx"][0]).toContain("sing({ lyrics");
    expect(singsWithMuteVideo("await sing({ lyrics }); generateVideo({prompt:'cantando'})")).toBe(false);
    expect(singsWithMuteVideo("generateVideo({ prompt: 'carro correndo' })")).toBe(false);
  });
});

describe("VERTAL_SING · motor", () => {
  it("submit manda o song e devolve o id fc-", async () => {
    const f = vi.fn(async (_u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.song).toEqual({ lyrics: "la la", style: "pop", language: "pt", seconds: 15 });
      return new Response(JSON.stringify({ id: "fc-XYZ", status: "pending" }), { status: 200 });
    });
    const r = await submitVertalSing({ url: "https://e", token: "t" }, { imageUrl: "https://i", lyrics: "la la", style: "pop", language: "pt", seconds: 15 }, f as unknown as typeof fetch);
    expect(r).toEqual({ id: "fc-XYZ" });
  });
  it("404 do motor = falhou (nada cobrado)", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 404 }));
    expect(await vertalSingStatus({ url: "https://e", token: "t" }, "fc-1", f as unknown as typeof fetch)).toEqual({ status: "failed", error: "job_not_found" });
  });
  it("Modal: vertal_avatar aceita song e chama o vertal-music (sem token entre apps)", () => {
    const src = readFileSync(path.join(ROOT, "infra/vertal-gpu-modal/vertal_avatar.py"), "utf8");
    expect(src).toContain('modal.Cls.from_name("vertal-music", "AceStep")');
    expect(src).toContain('"motion", "song")');
  });
});

describe("VERTAL_SING · engine guard", () => {
  it("lista fechada e marcador", () => {
    expect(VERTAL_SING_FLAGGED).toContain("supabase/functions/_shared/chatAgent.ts");
    expect(VERTAL_SING_LINE.test("case 'sing': return x; // VERTAL_SING")).toBe(true);
  });
  it("motor intacto neste branch", () => {
    let res: { violations: string[] } | null = null;
    try { res = checkEngine("origin/main"); } catch { res = null; } // sem origin/main (clone raso) o CI do guard cobre
    if (res) expect(res.violations).toEqual([]);
  });
});
