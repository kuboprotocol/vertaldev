// Vertal Game Kit 3D · VIBE_GAME_ASSETS step run by vibe-code-agent after the kit is applied (one call, flag-gated).
// Generates the missing portraits/cover with the Vertal image generator (creative-image, as the user → normal credits)
// and writes src/game/assets.ts into the proposal. Never throws: a failure is reported as an event and the game keeps
// the 3D portrait fallback.
import { gameAssetsConfig, gameKitAllowed } from "./core.ts";
import { GAME_ASSETS_PATH, generateGameAssets, planGameAssets, readAssetsFile, renderAssetsFile } from "./assets.ts";

type Send = (e: Record<string, unknown>) => void;
export interface AssetsStepCtx {
  userId: string;
  token: string;
  proposed: Map<string, { content: string; reason?: string }>;
  tree: string[];
  read: (path: string) => Promise<string>;
  send: Send;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  max?: number;
}

export async function gameAssetsStep(ctx: AssetsStepCtx): Promise<{ made: string[]; failed: string[] } | null> {
  const env = ctx.env ?? Deno.env.toObject();
  if (!gameKitAllowed(gameAssetsConfig(env), ctx.userId)) return null;
  try {
    const inTree = (p: string) => ctx.tree.some((t) => t.replace(/^\.?\//, "") === p);
    const readF = async (p: string) => ctx.proposed.get(p)?.content ?? (inTree(p) ? await ctx.read(p).catch(() => null) : null);
    const src = { world: (await readF("src/game/world.ts")) ?? "", config: (await readF("src/game/config.ts")) ?? "", assets: inTree(GAME_ASSETS_PATH) ? await ctx.read(GAME_ASSETS_PATH).catch(() => null) : null };
    const jobs = planGameAssets(src, ctx.max ?? 8);
    if (!jobs.length) return { made: [], failed: [] };
    ctx.send({ kind: "game_assets", status: "running", title: `Vertal gerando ${jobs.length} imagem(ns) do jogo`, detail: jobs.map((j) => (j.kind === "cover" ? "capa" : `retrato ${j.id}`)).join(", ") });
    const f = ctx.fetchImpl ?? fetch;
    const image = async (prompt: string, size: string) => {
      const r = await f(`${env.SUPABASE_URL}/functions/v1/creative-image`, {
        method: "POST",
        headers: { Authorization: `Bearer ${ctx.token}`, apikey: env.SUPABASE_ANON_KEY ?? "", "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, size }),
        signal: AbortSignal.timeout(120_000),
      });
      if (!r.ok) return null;
      const j = await r.json().catch(() => ({})) as { image_url?: unknown };
      return typeof j.image_url === "string" ? j.image_url : null;
    };
    const res = await generateGameAssets(jobs, readAssetsFile(src.assets), image);
    if (res.made.length) ctx.proposed.set(GAME_ASSETS_PATH, { content: renderAssetsFile(res.data), reason: "Vertal: imagens geradas para o jogo" });
    ctx.send({
      kind: "game_assets",
      status: res.made.length ? "success" : "error",
      title: res.made.length ? `Imagens do jogo prontas: ${res.made.length}` : "Não consegui gerar as imagens do jogo agora",
      detail: res.failed.length ? `Sem imagem: ${res.failed.join(", ")} (o jogo usa o retrato 3D do personagem)` : undefined,
    });
    return { made: res.made, failed: res.failed };
  } catch (e) {
    ctx.send({ kind: "game_assets", status: "error", title: "Imagens do jogo: falhou", detail: String((e as Error)?.message ?? e).slice(0, 200) });
    return null;
  }
}
