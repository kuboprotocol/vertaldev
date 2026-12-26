// Vertal Chain Studio · rota do creative-router (body.tool === "chain_studio"). Fora da flag/allowlist → 404.
// Só leitura e validação: não cria nada no banco, não cobra crédito, não guarda chave. Quem gera o projeto é o Vibe Code.
import { addNetworkParams, buildChainProject, contractMeta } from "./blueprints.ts";
import { chainStudioAllowed, chainStudioConfig } from "./kit.ts";
import { CHAIN_STACKS, type ChainSpec, type ChainSpecInput, normalizeSpec, RESERVED_CHAIN_IDS, SETTLEMENTS, specToText, STACK_INFO, suggestChainId, validateSpec } from "./spec.ts";
import { VERSIONS } from "./versions.ts";

type Env = Record<string, string | undefined>;
type Json = (status: number, body: unknown) => Response;
type RateLimit = (userId: string, key: string, opts: { max: number; windowSeconds: number; userEmail?: string | null }) => Promise<{ ok: boolean }>;

export interface ChainStudioEdgeCtx {
  env: Env;
  json: Json;
  rateLimit: RateLimit;
  fetch?: typeof fetch;
}

/** chainid.network (lista pública do ethereum-lists/chains): chain IDs já usados. null = não deu para conferir. */
export async function knownChainIds(f: typeof fetch = fetch): Promise<Map<number, string> | null> {
  try {
    const timeout = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(8000) : undefined;
    const r = await f("https://chainid.network/chains_mini.json", timeout ? { signal: timeout } : undefined);
    if (!r.ok) return null;
    const list = (await r.json()) as Array<{ chainId: number; name: string }>;
    return new Map(list.map((c) => [Number(c.chainId), String(c.name ?? "")]));
  } catch {
    return null;
  }
}

/** O chain ID já existe? null = não deu para conferir. */
export async function chainIdTaken(id: number, f: typeof fetch = fetch, known?: Map<number, string> | null): Promise<{ taken: boolean; name?: string } | null> {
  if (RESERVED_CHAIN_IDS.has(id)) return { taken: true };
  const list = known === undefined ? await knownChainIds(f) : known;
  if (!list) return null;
  return list.has(id) ? { taken: true, name: list.get(id) } : { taken: false };
}

/** Ficha sem chain ID (o Vertal escolhe): sorteia a partir do nome e pula os já usados na lista ao vivo. */
export function pickFreeChainId(slug: string, known: Map<number, string> | null): number {
  for (let i = 0; i < 50; i++) {
    const id = suggestChainId(i ? `${slug}#${i}` : slug);
    if (!RESERVED_CHAIN_IDS.has(id) && !known?.has(id)) return id;
  }
  return suggestChainId(`${slug}#${Date.now()}`);
}

export async function chainStudioEdge(user: { id: string; email?: string | null }, raw: unknown, ctx: ChainStudioEdgeCtx): Promise<Response> {
  const { json } = ctx;
  if (!chainStudioAllowed(chainStudioConfig(ctx.env), user.id)) return json(404, { error: "not_found" });
  const b = (raw ?? {}) as Record<string, unknown>;
  const op = String(b.op ?? "status");
  const rl = await ctx.rateLimit(user.id, "chain_studio", { max: 120, windowSeconds: 600, userEmail: user.email ?? null });
  if (!rl.ok) return json(429, { error: "rate_limited" });

  if (op === "status") {
    return json(200, {
      ok: true,
      enabled: true,
      stacks: CHAIN_STACKS.map((s) => ({ id: s, ...STACK_INFO[s] })),
      settlements: SETTLEMENTS,
      contracts: Object.entries(contractMeta()).map(([id, m]) => ({ id, label: m.label })),
      versions: VERSIONS,
      mainnet: false,
    });
  }

  if (op === "plan" || op === "check_chain_id") {
    const input = (b.spec ?? {}) as ChainSpecInput;
    const spec: ChainSpec = normalizeSpec(input);
    // Ficha sem chain ID (ex.: o Chat deixou "Chain ID:" vazio) → o Vertal escolhe um LIVRE na lista ao vivo e devolve.
    const auto = STACK_INFO[spec.stack].evm && String(input.chainId ?? "").trim() === "";
    let known: Map<number, string> | null | undefined;
    if (auto) { known = await knownChainIds(ctx.fetch ?? fetch); spec.chainId = pickFreeChainId(spec.slug, known); }
    const problems = validateSpec(spec);
    let live: { taken: boolean; name?: string } | null = null;
    if (STACK_INFO[spec.stack].evm && !problems.some((p) => p.field === "chainId")) {
      live = await chainIdTaken(Number(spec.chainId), ctx.fetch ?? fetch, known);
      if (live?.taken) problems.push({ field: "chainId", message: `O chain ID ${spec.chainId} já é usado${live.name ? ` por ${live.name}` : ""}. Escolha outro.` });
    }
    if (op === "check_chain_id") return json(200, { ok: true, spec, problems, chainIdAuto: auto, chainIdCheck: live === null ? "unverified" : live.taken ? "taken" : "free" });
    const files = problems.length ? [] : Object.keys(buildChainProject(spec).files).sort();
    return json(200, {
      ok: problems.length === 0,
      spec,
      problems,
      chainIdAuto: auto,
      chainIdCheck: live === null ? "unverified" : live.taken ? "taken" : "free",
      specText: specToText(spec),
      files,
      addNetwork: addNetworkParams(spec),
    });
  }

  return json(400, { error: "unknown_op" });
}
