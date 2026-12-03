// Ajustes de compatibilidade da API oficial da DeepSeek (puro: sem Deno/npm, testável no vitest).

/**
 * DeepSeek oficial: a API passou a ligar o modo "thinking" por padrão e os nomes antigos
 * (deepseek-chat / deepseek-reasoner) caem no mesmo modelo. Sem isto:
 * - deepseek-chat (que era sem raciocínio) gasta o max_tokens pensando e devolve content vazio
 *   (chat sempre "empty" → resgate);
 * - deepseek-reasoner conta o raciocínio no max_tokens: 6000 acabam no raciocínio e o JSON do
 *   Vibe Code sai cortado (plan_parse_failed).
 * Correção: deepseek-chat volta a ser sem raciocínio (contrato antigo); deepseek-reasoner ganha
 * folga para o raciocínio (esforço "low") sem encolher a resposta pedida.
 * DEEPSEEK_COMPAT=off desliga (rollback sem deploy).
 */
export const DEEPSEEK_REASONING_HEADROOM = 12_000;
export function deepseekCompat(
  url: string,
  model: string,
  maxTokens: number | undefined,
  env: (k: string) => string | undefined = (k) => ((globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k)),
): Record<string, unknown> {
  if (!/^https:\/\/api\.deepseek\.com\//.test(url) || env("DEEPSEEK_COMPAT") === "off") return {};
  const m = (model ?? "").toLowerCase();
  if (m === "deepseek-chat") return { thinking: { type: "disabled" } };
  if (m === "deepseek-reasoner") {
    const base = typeof maxTokens === "number" && maxTokens > 0 ? maxTokens : 6000;
    return { reasoning_effort: "low", max_tokens: Math.min(65_536, base + DEEPSEEK_REASONING_HEADROOM) };
  }
  return {};
}
