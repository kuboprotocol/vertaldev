// Vertal Trade AI · Fase 4 · TRADE CHAT em linguagem natural (flag VERTAL_TRADE_CHAT, desligado por padrão).
//
// O usuário escreve a intenção em pt/en/es ("compra USDC com 0,1 SOL na devnet"). A IA (Vertal AI Gateway, mesma
// cadeia grátis-primeiro do vertal-code-ai) só TRADUZ o texto para um JSON estrito; o servidor valida tudo contra a
// lista fechada de redes de TESTE e ativos. O resultado é só um RASCUNHO de intenção: nada é proposto, aprovado,
// assinado ou enviado aqui. O usuário confirma → op "propose" (o mesmo pipeline: risco, simulação, aprovação explícita
// e assinatura na carteira dele). Mainnet, "dinheiro real", alavancagem e ordens automáticas são recusadas.
// Sem IA (ou resposta inválida) → regras determinísticas pt/en/es.

import type { AnalystModel } from "./analyst.ts";
import { type ChainKey, CHAINS, isChainUsable } from "./chains.ts";

export const CHAT_CHAINS: Record<ChainKey, { assets: string[]; payWith: string; sides: Array<"buy" | "sell">; words: RegExp }> = {
  "solana-devnet": { assets: ["USDC", "JUP", "BONK"], payWith: "SOL", sides: ["buy", "sell"], words: /\b(solana|sol|devnet|phantom|solflare)\b/i },
  "base-sepolia": { assets: ["USDC"], payWith: "ETH", sides: ["buy", "sell"], words: /\b(base|sepolia|metamask)\b/i },
  "stellar-testnet": { assets: ["USDC"], payWith: "XLM", sides: ["buy", "sell"], words: /\b(stellar|xlm|freighter|lumens?)\b/i },
  "boba-sepolia": { assets: ["BOBA"], payWith: "ETH", sides: ["buy", "sell"], words: /\bboba\b/i },
  "nervos-testnet": { assets: ["CKB"], payWith: "CKB", sides: ["buy"], words: /\b(nervos|ckb|joyid)\b/i },
  "shibarium-puppynet": { assets: ["SHIB"], payWith: "BONE", sides: ["buy", "sell"], words: /\b(shibarium|puppynet|shib|bone)\b/i },
  // Fase 7: só entram no chat quando a rede está ligada (ver chatChains); nome da rede é obrigatório
  "polygon-amoy": { assets: ["USDC"], payWith: "POL", sides: ["buy", "sell"], words: /\b(amoy|polygon amoy)\b/i },
  "linea-sepolia": { assets: ["USDC"], payWith: "ETH", sides: ["buy", "sell"], words: /\blinea\b/i },
  "celo-sepolia": { assets: ["USDC"], payWith: "CELO", sides: ["buy", "sell"], words: /\bcelo\b/i },
  "mantle-sepolia": { assets: ["WETH"], payWith: "MNT", sides: ["buy", "sell"], words: /\bmantle\b/i },
  "gnosis-chiado": { assets: ["USDC"], payWith: "XDAI", sides: ["buy", "sell"], words: /\b(chiado|gnosis)\b/i },
  "kaia-kairos": { assets: ["USDT"], payWith: "KAIA", sides: ["buy", "sell"], words: /\b(kaia|kairos|klaytn)\b/i },
};

/** Redes que o chat considera: Fases 1/2 sempre (a proposta confere o flag de cada uma); Fase 7 só com o flag ligado. */
export function chatChains(env: Record<string, string | undefined> = {}): ChainKey[] {
  return (Object.keys(CHAT_CHAINS) as ChainKey[]).filter((c) => CHAINS[c].phase !== 7 || isChainUsable(c, env));
}

export type ChatLang = "pt" | "en" | "es";
export interface TradeIntent { chain: ChainKey; side: "buy" | "sell"; asset: string; amount: string; slippageBps: number }
export type ChatResult =
  | { ok: true; intent: TradeIntent; source: "ai" | "rules"; model: string | null; summary: string }
  | { ok: false; error: "mainnet_blocked" | "not_a_trade" | "unsupported" | "forbidden_request" | "too_long" | "ambiguous_amount"; source: "ai" | "rules"; hint?: string };

/** Pedidos que NUNCA viram intenção: rede principal / dinheiro real, alavancagem, automático, chave/semente. */
export const MAINNET_WORDS = /\b(mainnet|main net|rede principal|dinheiro (de verdade|real)|real money|dinero real|red principal)\b/i;
export const FORBIDDEN_WORDS = /\b(alavanc\w*|leverage\w*|apalanc\w*|margin|margem|short|futuros?|futures?|perp\w*|autom[aá]tic\w*|automatic\w*|sem (me )?perguntar|without asking|sin preguntar|seed|semente|private key|chave privada|clave privada|mnemonic)\b/i;

export function detectLang(text: string): ChatLang {
  const s = ` ${text.toLowerCase()} `;
  const pt = /\b(com|na|no|quero|pra|pagando|vende|vender|comprar)\b/.test(s);
  const es = /\b(con|en|quiero|véndeme|cómprame|dólares)\b/.test(s);
  if (es && !/\b(com|na|no|quero|pra)\b/.test(s)) return "es";
  if (pt) return "pt";
  if (/\b(buy|sell|with|on|for|using)\b/.test(s)) return "en";
  return "pt";
}

const num = (s: string) => s.replace(",", ".");
const AMOUNT = /^\d{1,12}(\.\d{1,18})?$/;

export function validateIntent(raw: unknown, env: Record<string, string | undefined> = {}): TradeIntent | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const chain = String(r.chain ?? "") as ChainKey;
  const def = Object.prototype.hasOwnProperty.call(CHAT_CHAINS, chain) ? CHAT_CHAINS[chain] : undefined;
  if (!def || !chatChains(env).includes(chain)) return null;
  const side = r.side === "buy" || r.side === "sell" ? r.side : null;
  if (!side || !def.sides.includes(side)) return null;
  const asset = String(r.asset ?? "").toUpperCase();
  if (!def.assets.includes(asset)) return null;
  const amount = num(String(r.amount ?? "").trim());
  if (!AMOUNT.test(amount) || !(Number(amount) > 0)) return null;
  const sl = Math.round(Number(r.slippageBps ?? 50));
  const slippageBps = Number.isFinite(sl) ? Math.min(Math.max(sl, 10), 100) : 50;
  return { chain, side, asset, amount, slippageBps };
}

/** Regras determinísticas pt/en/es (reserva quando a IA não responde ou responde fora do formato). */
export function parseIntentRules(text: string, env: Record<string, string | undefined> = {}): TradeIntent | null {
  const s = String(text ?? "").trim();
  if (!s || s.length > 400) return null;
  const low = s.toLowerCase();
  const side = /\b(compr\w*|buy|purchase|adquir\w*)\b/.test(low) ? "buy" : /\b(vend\w*|sell)\b/.test(low) ? "sell" : null;
  if (!side) return null;
  const amount = /(\d+(?:[.,]\d+)?)/.exec(low)?.[1];
  if (!amount) return null;
  const enabled = chatChains(env);
  const tokens = (s.toUpperCase().match(enabled.some((c) => CHAINS[c].phase === 7) ? /\b(USDC|JUP|BONK|BOBA|CKB|SHIB|USDT|WETH)\b/g : /\b(USDC|JUP|BONK|BOBA|CKB|SHIB)\b/g) ?? []);
  // rede da Fase 7 citada pelo nome ganha da Base (o "sepolia" de "linea sepolia" não pode virar Base)
  const named7 = enabled.filter((c) => CHAINS[c].phase === 7 && CHAT_CHAINS[c].words.test(low));
  const named = named7.length ? named7 : enabled.filter((c) => CHAT_CHAINS[c].words.test(low));
  const pick = (c: ChainKey) => tokens.find((t) => CHAT_CHAINS[c].assets.includes(t));
  // rede escolhida: a citada que aceita o ativo; senão a única rede que tem o ativo; senão Solana Devnet para USDC/JUP/BONK
  let chain: ChainKey | null = named.find((c) => pick(c)) ?? null;
  if (!chain && tokens.length) {
    const has = enabled.filter((c) => CHAINS[c].phase !== 7 && CHAT_CHAINS[c].assets.includes(tokens[0] ?? ""));
    chain = has.length === 1 ? has[0] : has.includes("solana-devnet") ? "solana-devnet" : null;
  }
  if (!chain) return null;
  const asset = pick(chain);
  if (!asset) return null;
  const slip = /(\d+(?:[.,]\d+)?)\s*%\s*(de\s+)?(slip|desliz)/i.exec(low);
  return validateIntent({ chain, side, asset, amount: num(amount), slippageBps: slip ? Number(num(slip[1])) * 100 : 50 }, env);
}

export function intentMessages(text: string, env: Record<string, string | undefined> = {}): Array<{ role: "system" | "user"; content: string }> {
  const chains = chatChains(env).map((k) => [k, CHAT_CHAINS[k]] as const).map(([k, v]) => `${k}: assets=${v.assets.join("/")}, pay_with=${v.payWith}, sides=${v.sides.join("/")}`).join("; ");
  return [
    {
      role: "system",
      content: [
        "You convert a user's crypto TESTNET trade request (Portuguese, English or Spanish) into STRICT JSON. You never give advice.",
        `Allowed chains and assets: ${chains}.`,
        "For side=buy, amount is how much of pay_with the user spends. For side=sell, amount is how much of the asset the user sells.",
        'Reply ONLY with JSON: {"intent":"trade","chain":"<chain>","side":"buy|sell","asset":"<ASSET>","amount":"<decimal string>","slippageBps":<10-100>}',
        'If the request is not a single testnet trade, mentions mainnet/real money, leverage, automation, or keys, reply {"intent":"none","reason":"<short>"}.',
      ].join(" "),
    },
    { role: "user", content: text.slice(0, 400) },
  ];
}

export function intentSummary(i: TradeIntent, lang: ChatLang): string {
  const def = CHAT_CHAINS[i.chain];
  const pct = (i.slippageBps / 100).toLocaleString(lang === "en" ? "en-US" : lang === "es" ? "es" : "pt-BR");
  if (lang === "en") return i.side === "buy" ? `Buy ${i.asset} paying ${i.amount} ${def.payWith} on ${i.chain} (max slippage ${pct}%). Nothing was sent — review, approve and sign in your wallet.` : `Sell ${i.amount} ${i.asset} for ${def.payWith} on ${i.chain} (max slippage ${pct}%). Nothing was sent — review, approve and sign in your wallet.`;
  if (lang === "es") return i.side === "buy" ? `Comprar ${i.asset} pagando ${i.amount} ${def.payWith} en ${i.chain} (deslizamiento máx. ${pct}%). No se envió nada — revisa, aprueba y firma en tu billetera.` : `Vender ${i.amount} ${i.asset} por ${def.payWith} en ${i.chain} (deslizamiento máx. ${pct}%). No se envió nada — revisa, aprueba y firma en tu billetera.`;
  return i.side === "buy" ? `Comprar ${i.asset} pagando ${i.amount} ${def.payWith} na ${i.chain} (deslizamento máx. ${pct}%). Nada foi enviado — revise, aprove e assine na sua carteira.` : `Vender ${i.amount} ${i.asset} por ${def.payWith} na ${i.chain} (deslizamento máx. ${pct}%). Nada foi enviado — revise, aprove e assine na sua carteira.`;
}

export function parseModelJson(content: string): Record<string, unknown> | null {
  const t = String(content ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "");
  const m = /\{[\s\S]*\}/.exec(t);
  if (!m) return null;
  try { return JSON.parse(m[0]) as Record<string, unknown>; } catch { return null; }
}

export async function chatToIntent(text: string, callModel: AnalystModel | undefined, langIn?: ChatLang, env: Record<string, string | undefined> = {}): Promise<ChatResult> {
  const s = String(text ?? "").trim();
  if (s.length > 400) return { ok: false, error: "too_long", source: "rules" };
  const lang = langIn ?? detectLang(s);
  if (MAINNET_WORDS.test(s)) return { ok: false, error: "mainnet_blocked", source: "rules" };
  if (FORBIDDEN_WORDS.test(s)) return { ok: false, error: "forbidden_request", source: "rules" };
  if (callModel) {
    try {
      const reply = await callModel(intentMessages(s, env), { json: true, maxTokens: 200 });
      const j = parseModelJson(reply.content);
      if (j?.intent === "trade") {
        const intent = validateIntent(j, env);
        if (intent && amountUnitMismatch(s, intent)) return { ok: false, error: "ambiguous_amount", source: "ai" };
        if (intent) return { ok: true, intent, source: "ai", model: reply.label ?? null, summary: intentSummary(intent, lang) };
      }
      // "none" ou fora do formato: as regras ainda podem entender; se não, "não é um pedido de trade"
    } catch { /* cai nas regras */ }
  }
  const intent = parseIntentRules(s, env);
  if (intent && amountUnitMismatch(s, intent)) return { ok: false, error: "ambiguous_amount", source: "rules" };
  if (intent) return { ok: true, intent, source: "rules", model: null, summary: intentSummary(intent, lang) };
  return { ok: false, error: "not_a_trade", source: callModel ? "ai" : "rules" };
}

/**
 * Fase 5 (achado no smoke da Fase 4): "compra 5 USDC de ETH" virava "comprar USDC pagando 5 ETH". Na compra, a quantidade é
 * do que se PAGA; na venda, do ativo vendido. Se o número do texto vier colado a OUTRO símbolo conhecido, a intenção é
 * ambígua: o servidor recusa (ambiguous_amount) e pede para reescrever, em vez de adivinhar. Vale para a IA e para as regras.
 */
const KNOWN_UNITS = /^(USDC|JUP|BONK|BOBA|CKB|SHIB|SOL|ETH|XLM|BONE|WETH)$/;
export function amountUnitMismatch(text: string, intent: TradeIntent): boolean {
  const m = /(\d+(?:[.,]\d+)?)\s*([A-Za-z]{2,5})\b/.exec(String(text ?? ""));
  if (!m) return false;
  const unit = m[2].toUpperCase();
  if (!KNOWN_UNITS.test(unit)) return false;
  const expected = intent.side === "buy" ? CHAT_CHAINS[intent.chain].payWith : intent.asset;
  return unit !== String(expected).toUpperCase();
}
