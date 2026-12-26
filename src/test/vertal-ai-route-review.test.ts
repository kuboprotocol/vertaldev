// Caso SunkAI (07/12 23:06, "Está dando erro ao pedir para criar um desenho cantando"): com o conector Vertal AI
// ativo, o agente seguia chamando a rota própria `generate-video` (supabase.functions.invoke), que não roda no
// Preview. A auto-revisão agora pede a troca pelo helper src/lib/vertalAi.ts (só pede correção, não barra).
import { describe, expect, it } from "vitest";
import { vertalAiRouteProblems, type VertalAiState } from "../../supabase/functions/_shared/vertalAiConnector";

const active: VertalAiState = { mode: "active", needs: { any: true, text: false, image: false, video: true, voice: false }, connector: { keyId: "k", ref: "vapp_x", proxyUrl: "https://x/p/vapp_x", video: true } };
const files = (o: Record<string, string>) => new Map(Object.entries(o).map(([p, content]) => [p, { content }]));

const SUNKAI_API = "const { data } = await supabase.functions.invoke<JobResponse>('generate-video', { body: { prompt } });";
const SUNKAI_FN = "const apiKey = Deno.env.get('VERTAL_AI_API_KEY'); await fetch(`${base}/videos/generations`)";

describe("auto-revisão: IA por rota de servidor própria", () => {
  it("SunkAI: front chama generate-video (rota que lê VERTAL_AI_API_KEY) → pede o helper", () => {
    const out = vertalAiRouteProblems(active, files({ "src/lib/api.ts": SUNKAI_API, "supabase/functions/generate-video/index.ts": SUNKAI_FN }));
    expect(Object.keys(out)).toEqual(["src/lib/api.ts"]);
    expect(out["src/lib/api.ts"][0]).toContain("'generate-video'");
    expect(out["src/lib/api.ts"][0]).toContain("generateVideo");
    expect(out["src/lib/api.ts"][0]).toContain("src/lib/vertalAi.ts");
  });
  it("rota de IA pelo nome, mesmo sem o arquivo do servidor na entrega; fetch /functions/v1 também", () => {
    expect(Object.keys(vertalAiRouteProblems(active, files({ "src/App.tsx": "supabase.functions.invoke(\"video-generate\", {})" })))).toEqual(["src/App.tsx"]);
    expect(Object.keys(vertalAiRouteProblems(active, files({ "src/lib/x.ts": "await fetch(`${url}/functions/v1/avatar-sing`, {method:'POST'})" })))).toEqual(["src/lib/x.ts"]);
  });
  it("não mexe em rota que não é de IA, no helper, no servidor nem com o conector desligado/oferta", () => {
    expect(vertalAiRouteProblems(active, files({ "src/lib/orders.ts": "supabase.functions.invoke('create-order')" }))).toEqual({});
    expect(vertalAiRouteProblems(active, files({ "src/lib/mail.ts": "supabase.functions.invoke('send-email'); supabase.functions.invoke('generate-invoice')" }))).toEqual({});
    expect(vertalAiRouteProblems(active, files({ "src/lib/vertalAi.ts": "functions.invoke('generate-video')", "supabase/functions/generate-video/index.ts": SUNKAI_FN }))).toEqual({});
    expect(vertalAiRouteProblems({ mode: "off" }, files({ "src/lib/api.ts": SUNKAI_API }))).toEqual({});
    expect(vertalAiRouteProblems({ mode: "offer", needs: active.needs }, files({ "src/lib/api.ts": SUNKAI_API, "supabase/functions/generate-video/index.ts": SUNKAI_FN }))).toEqual({});
  });
  it("Fabi (10/12): rota de conversa inexistente ('fabi-chat') → pede o helper (ativo) ou para não chamar rota inexistente (oferta)", () => {
    const FABI = "const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/fabi-chat`, { method: 'POST' })";
    const a = vertalAiRouteProblems(active, files({ "src/lib/fabiApi.ts": FABI }));
    expect(Object.keys(a)).toEqual(["src/lib/fabiApi.ts"]);
    expect(a["src/lib/fabiApi.ts"][0]).toContain("'fabi-chat'");
    expect(a["src/lib/fabiApi.ts"][0]).toContain("src/lib/vertalAi.ts");
    const o = vertalAiRouteProblems({ mode: "offer", needs: active.needs }, files({ "src/lib/fabiApi.ts": FABI }));
    expect(o["src/lib/fabiApi.ts"][0]).toContain("não existe neste projeto");
    expect(o["src/lib/fabiApi.ts"][0]).toContain("Ativar Vertal AI");
    // rota de conversa que vem na entrega (o Dev pediu backend próprio) e rota que não é de IA continuam fora
    expect(vertalAiRouteProblems({ mode: "offer", needs: active.needs }, files({ "src/lib/fabiApi.ts": FABI, "supabase/functions/fabi-chat/index.ts": "Deno.serve(() => new Response('ok'))" }))).toEqual({});
    expect(vertalAiRouteProblems({ mode: "offer", needs: active.needs }, files({ "src/lib/orders.ts": "supabase.functions.invoke('create-order')" }))).toEqual({});
  });
  it("o motor só PEDE correção (designProblems), nunca barra o arquivo", async () => {
    const { readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const src = readFileSync(path.resolve(__dirname, "../../supabase/functions/vibe-code-agent/index.ts"), "utf8");
    expect(src).toContain("for (const [p, list] of Object.entries(vertalAiRouteProblems(vertalAi.state, proposed))) (designProblems[p] ??= []).push(...list);");
  });
});
