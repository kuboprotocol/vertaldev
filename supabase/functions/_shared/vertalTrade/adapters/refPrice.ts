// Vertal Trade AI · preço de REFERÊNCIA (CoinGecko, API pública; chave opcional) para redes de teste sem DEX oficial.
// Só infraestrutura de leitura: não supõe nada sobre nenhuma rede. O número é rotulado "referência" na tela e nunca
// vira execução — nessas redes a transação é um TESTE sem valor (ver cada adaptador).

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const timeout = (ms: number): AbortSignal | undefined =>
  typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined;

/** Preço em USD por id da CoinGecko. Falha = null (nunca inventamos preço). */
export async function coingeckoUsd(ids: string[], f: FetchLike, key?: string | null): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = Object.fromEntries(ids.map((i) => [i, null]));
  try {
    const url = `https://api.coingecko.com/api/v3/simple/price?ids=${ids.map(encodeURIComponent).join(",")}&vs_currencies=usd`;
    const r = await f(url, { headers: key ? { "x-cg-demo-api-key": key } : {}, signal: timeout(8000) });
    if (!r.ok) return out;
    const d = (await r.json().catch(() => ({}))) as Record<string, { usd?: number }>;
    for (const i of ids) {
      const v = Number(d[i]?.usd);
      out[i] = Number.isFinite(v) && v > 0 ? v : null;
    }
  } catch { /* fonte fora do ar = null */ }
  return out;
}

/** Converte `amountIn` (unidades-base, decimais `inDec`) para a saída de referência (unidades-base, `outDec`). */
export function referenceOut(amountIn: bigint, inDec: number, outDec: number, inUsd: number, outUsd: number): bigint {
  if (!(inUsd > 0) || !(outUsd > 0)) throw new Error("price_unavailable");
  const human = (Number(amountIn) / 10 ** inDec) * (inUsd / outUsd);
  if (!Number.isFinite(human) || human <= 0) throw new Error("price_unavailable");
  // 1e6 de precisão relativa é suficiente para um número de REFERÊNCIA
  const scaled = BigInt(Math.floor(human * 1e6));
  return outDec >= 6 ? scaled * 10n ** BigInt(outDec - 6) : scaled / 10n ** BigInt(6 - outDec);
}
