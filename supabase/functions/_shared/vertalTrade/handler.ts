// Vertal Trade AI — ação "trade_ai" da edge function vertal-code-ai (sem função nova, sem segredo novo).
//
// Pipeline: Intenção → Cotação → Análise → Risco → Simulação → Aprovação → Assinatura do cliente → Transmissão
//           → Confirmação → Registro.
// O servidor NUNCA assina e NUNCA transmite: a carteira do usuário assina e envia; o servidor confere na rede
// que a transação enviada é exatamente a validada (anti-troca), uma única vez (anti-replay).
//
//   POST {action:"trade_ai", op:"status"}
//   POST {action:"trade_ai", op:"market", assets?}                 → cotações CoinGecko × CoinMarketCap + divergência
//   POST {action:"trade_ai", op:"chart", asset, interval?}          → velas + livro (Kraken) + estatísticas do livro
//   POST {action:"trade_ai", op:"agents", asset, interval?}         → orquestrador + 8 agentes (sinais só com backtest aprovado)
//   POST {action:"trade_ai", op:"solana_nonce", address, wallet}    → mensagem para a Phantom/Solflare assinar
//   POST {action:"trade_ai", op:"solana_verify", message, signature, address, wallet}
//   POST {action:"trade_ai", op:"solana_disconnect"}
//   POST {action:"trade_ai", op:"balances"}
//   POST {action:"trade_ai", op:"propose", chain, side, asset, amount, slippageBps?, idempotencyKey, source?, signalId?}
//   POST {action:"trade_ai", op:"approve", proposalId, confirm:true, ackTotalCostUsd, ackTradeValueUsd}
//   POST {action:"trade_ai", op:"report", proposalId, approvalNonce, txHashes[]}
//   POST {action:"trade_ai", op:"confirm", proposalId}
//   POST {action:"trade_ai", op:"cancel", proposalId}
//   POST {action:"trade_ai", op:"history"}                          → propostas, eventos, taxas
//   POST {action:"trade_ai", op:"wallet_link", family:"stellar"|"ckb", address, wallet}   (Fase 2, rede com flag ligado)
//   POST {action:"trade_ai", op:"wallet_unlink", family}
//   POST {action:"trade_ai", op:"analyst", asset, interval?, lang?}  → texto do analista (IA via Vertal AI Gateway, com
//                                                                     o texto determinístico como reserva; nunca promete retorno)
//   Fase 3 (cada recurso com o próprio flag; tudo simulado ou só leitura — ver phase3.ts):
//   paper_status · paper_order · paper_tick · paper_reset · backtest_lab · portfolio · tx_history ·
//   alerts_list · alerts_save · alerts_delete · alerts_check (só aviso) · security_overview · mainnet_readiness
//
// Quem não está liberado recebe 404 (igual a "desligado").

import { agentsFor } from "./orchestrate.ts";
import { buildRegistry, type FetchLike } from "./adapters/registry.ts";
import { type AdapterQuote, type ChainAdapter, type ChainKey, CHAINS, chainInfo, isChainUsable, PHASE1_CHAINS, PHASE2_CHAINS } from "./chains.ts";
import { coingeckoKey, coinmarketcapKey, DISCLAIMER, isAiAnalystEnabled, isKillSwitchOn, isMainnetFlagOn, isPolymarketDataEnabled, isPublicSignalsEnabled, isTradeEnabled, tradeLimits, type TradeEnv } from "./config.ts";
import { analystWithAi, type AnalystModel } from "./analyst.ts";
import { analystText } from "./agents.ts";
import { costBreakdown, feeBaseUnits, feeForSettlement } from "./fee.ts";
import { feePolicy, feeRecipientProblems, feeRecipientsSummary } from "./feeRecipients.ts";
import { assetDef, krakenBook, krakenCandles, LIQUIDATION_HEATMAP, marketSnapshot } from "./market.ts";
import { assessRisk, bookStats, simulateFill } from "./risk.ts";
import { securityEvent, tradeBodyHasSecret } from "./security.ts";
import type { ProposalRow, TradeStore } from "./store.ts";
import { b58decode, isSolanaAddress } from "./b58.ts";
import { isPolymarketVenueFlagOn } from "./polymarket.ts";
import { phase3Flags, phase4Flags, phase6Flags } from "./config.ts";
import { handlePhase3 } from "./phase3.ts";
import type { Phase3Store } from "./phase3Store.ts";
import { mainnetReadiness } from "./mainnetReadiness.ts";
import { handlePhase4 } from "./phase4.ts";
import { handlePhase6 } from "./phase6.ts";
import { probeSources } from "./dataSources.ts";
import type { Phase4Store } from "./trackRecord.ts";
import { phase5Flags } from "./config.ts";
import { checkRateLimit, dispatchAlertEmails, type EmailSender, handlePhase5, instrumentFetch, PHASE5_OPS, requestEnv, resolveAccess, summarizeMetrics } from "./phase5.ts";
import type { Phase5Store } from "./phase5Store.ts";
import type { AlertNotification } from "./alerts.ts";
import { adminFeesAllowed, phase7Flags } from "./config.ts";
import { handlePhase7, PHASE7_OPS } from "./phase7.ts";
import type { Phase7Store } from "./phase7Store.ts";
import { handlePhase8, PHASE8_OPS } from "./phase8.ts";
import { phase8Flags } from "./config.ts";

export interface EvmConnectionReader {
  get(userId: string): Promise<{ address: string; chain_id: number; connected_at: string } | null | "missing_table">;
}

export interface TradeDeps {
  env: TradeEnv;
  userId: string;
  store: TradeStore;
  evmWallet: EvmConnectionReader;
  fetch: FetchLike;
  hmac: (data: string) => Promise<string>;
  /** Confere assinatura ed25519 (Solana signMessage). Implementado com @noble/curves no Deno. */
  verifyEd25519: (message: Uint8Array, signature: Uint8Array, publicKey: Uint8Array) => Promise<boolean>;
  origin: string | null;
  now?: () => number;
  random?: () => string;
  /** Testes: adaptadores falsos. */
  adapters?: Partial<Record<ChainKey, ChainAdapter>>;
  /** Vertal AI Gateway (cadeia grátis-primeiro do vertal-code-ai) para o texto do analista. Ausente = texto determinístico. */
  callModel?: AnalystModel;
  /** Fase 3 (paper, alertas, laboratório, monitoramento). Ausente = "migration_pending" nos recursos que gravam. */
  phase3Store?: Phase3Store;
  /** Fase 4 (histórico verificável). Ausente = "migration_pending" só no histórico verificável. */
  phase4Store?: Phase4Store;
  /** Fase 5 (limites por op, métricas, console de beta, tutorial, avisos, agendamento). Cada recurso com o próprio flag. */
  phase5Store?: Phase5Store;
  /** Fase 5: is_admin do banco (console de beta). Ausente = ninguém é admin. */
  isAdmin?: () => Promise<boolean>;
  /** Fase 5: envio de e-mail pelo caminho que já existe (Resend). Ausente = e-mail indisponível. */
  sendEmail?: EmailSender;
  /** Fase 5: e-mail da conta (auth) para os avisos por e-mail. */
  userEmail?: () => Promise<string | null>;
  /** Fase 7 (recibos da taxa conferidos na rede; painel admin). Ausente = "migration_pending". */
  phase7Store?: Phase7Store;
}

export interface TradeResult { status: number; body: Record<string, unknown> }

const ok = (body: Record<string, unknown>): TradeResult => ({ status: 200, body: { ...body, disclaimer: DISCLAIMER } });
const err = (status: number, error: string, extra: Record<string, unknown> = {}): TradeResult => ({ status, body: { error, ...extra } });

export const PROPOSAL_TTL_MS = 2 * 60_000;
export const SOLANA_LINK_TTL_MS = 5 * 60_000;
const INTERVALS = new Set([15, 60, 240, 1440]);

async function handleTradeAiCore(body: Record<string, unknown>, deps: TradeDeps): Promise<TradeResult> {
  const { env, userId, store } = deps;
  if (!isTradeEnabled(env, userId)) return err(404, "vertal_trade_disabled");
  const now = deps.now ?? Date.now;
  const random = deps.random ?? (() => crypto.randomUUID().replace(/-/g, ""));
  // Hash de transação (EVM 0x+64 hex) e assinatura Solana (64 bytes em base58) têm o MESMO formato de uma chave privada,
  // então o campo txHashes do op "report" fica fora da varredura de segredo (senão nenhuma operação confirma). Cada hash é
  // validado pelo adaptador e conferido NA REDE; nada é guardado se não bater com a transação aprovada.
  if (tradeBodyHasSecret(scanBodyForSecrets(body))) {
    await store.addSecurityEvent(userId, securityEvent("secret_material_refused", { op: String(body.op ?? "") }));
    return err(400, "secret_material_refused");
  }
  const op = String(body.op ?? "status");
  const lim = tradeLimits(env);
  const kill = isKillSwitchOn(env);
  const keys = { coingecko: coingeckoKey(env), cmc: coinmarketcapKey(env) };
  const registry = { ...buildRegistry(env, deps.fetch, now, keys.coingecko), ...(deps.adapters ?? {}) } as Record<ChainKey, ChainAdapter>;

  if (op === "status") {
    const [evm, sol, xlm, ckb] = await Promise.all([deps.evmWallet.get(userId), store.getSolanaWallet(userId), store.getWalletLink(userId, "stellar"), store.getWalletLink(userId, "ckb")]);
    return ok({
      enabled: true,
      killSwitch: kill,
      mainnet: false,
      mainnetFlag: isMainnetFlagOn(env),
      feeBps: lim.feeBps,
      // cobrada (perna na transação do usuário) em alguma testnet para esta conta? Mainnet nunca.
      feeCollected: feeRecipientsSummary(env, userId).some((r) => r.collect),
      feeRecipients: feeRecipientsSummary(env, userId),
      feeConfigProblems: feeRecipientProblems(env),
      limits: lim,
      chains: Object.values(CHAINS).map((c) => ({
        key: c.key, name: c.name, family: c.family, enabled: isChainUsable(c.key, env), phase: c.phase, explorer: c.explorer, wallets: c.wallets,
        nativeSymbol: c.nativeSymbol, execution: c.execution, evmChainId: c.evmChainId ?? null, note: c.note ?? null,
      })),
      wallets: {
        evm: evm && evm !== "missing_table" ? evm : null,
        solana: sol && sol !== "missing_table" ? sol : null,
        stellar: xlm && xlm !== "missing_table" ? xlm : null,
        ckb: ckb && ckb !== "missing_table" ? ckb : null,
      },
      dataSources: {
        coingecko: !!keys.coingecko, coinmarketcap: !!keys.cmc, kraken: true, polymarketData: isPolymarketDataEnabled(env), liquidationHeatmap: LIQUIDATION_HEATMAP.available,
        publicSignals: isPublicSignalsEnabled(env), aiAnalyst: isAiAnalystEnabled(env) && !!deps.callModel,
      },
      polymarketVenue: isPolymarketVenueFlagOn(env.VERTAL_TRADE_POLYMARKET),
      migrationPending: sol === "missing_table",
      phase3: phase3Flags(env),
      phase4: phase4Flags(env),
      phase6: phase6Flags(env),
      phase7: phase7Flags(env),
      mainnetReadiness: (() => { const r = mainnetReadiness(env); return { approved: r.approvedCount, total: r.total, executionAllowed: r.executionAllowed }; })(),
    });
  }

  if (op === "market") {
    const assets = Array.isArray(body.assets) ? body.assets.map(String).filter((a) => assetDef(a)).slice(0, 12) : ["BTC", "ETH", "SOL", "USDC", "JUP", "BONK", "LINK", "DOGE"];
    const quotes = await marketSnapshot(assets, keys, deps.fetch, lim.maxSourceDivergenceBps, { fallback: phase4Flags(env).priceFallback });
    return ok({ quotes, sources: { coingecko: !!keys.coingecko, coinmarketcap: !!keys.cmc } });
  }

  if (op === "chart") {
    const asset = String(body.asset ?? "SOL").toUpperCase();
    if (!assetDef(asset)) return err(400, "unknown_asset");
    const interval = INTERVALS.has(Number(body.interval)) ? Number(body.interval) : 60;
    const [candles, book] = await Promise.all([krakenCandles(asset, interval, deps.fetch).catch(() => []), krakenBook(asset, deps.fetch).catch(() => null)]);
    return ok({ asset, interval, candles: candles.slice(-300), book: book ? { bids: book.bids.slice(0, 25), asks: book.asks.slice(0, 25), source: book.source } : null, bookStats: book ? bookStats(book) : null, liquidationHeatmap: LIQUIDATION_HEATMAP });
  }

  if (op === "agents") {
    const asset = String(body.asset ?? "SOL").toUpperCase();
    if (!assetDef(asset)) return err(400, "unknown_asset");
    const interval = INTERVALS.has(Number(body.interval)) ? Number(body.interval) : 1440;
    const r = await agentsFor(asset, interval, { env, fetch: deps.fetch, keys, maxDivBps: lim.maxSourceDivergenceBps, now: now(), publicSignals: isPublicSignalsEnabled(env) });
    // registro de auditoria (log dos agentes) — falha de gravação não derruba a resposta
    await store.addEvent({ proposal_id: null, user_id: userId, step: "agents_run", data: { asset, interval, signals: r.signals.length, ladder: r.ladder.slice(0, 4), regime: r.regime.regime }, created_at: new Date(now()).toISOString() }).catch(() => {});
    return ok({ result: r });
  }

  if (op === "analyst") {
    const asset = String(body.asset ?? "SOL").toUpperCase();
    if (!assetDef(asset)) return err(400, "unknown_asset");
    const interval = INTERVALS.has(Number(body.interval)) ? Number(body.interval) : 1440;
    const lang = body.lang === "en" || body.lang === "es" ? body.lang : "pt";
    const r = await agentsFor(asset, interval, { env, fetch: deps.fetch, keys, maxDivBps: lim.maxSourceDivergenceBps, now: now(), publicSignals: isPublicSignalsEnabled(env) });
    const fallback = analystText(r, lang);
    const ai = isAiAnalystEnabled(env) && deps.callModel ? await analystWithAi(r, lang, deps.callModel) : null;
    await store.addEvent({ proposal_id: null, user_id: userId, step: "analyst_run", data: { asset, interval, source: ai ? "ai" : "deterministic", model: ai?.model ?? null }, created_at: new Date(now()).toISOString() }).catch(() => {});
    return ok({ asset, text: ai?.text ?? fallback, source: ai ? "ai" : "deterministic", model: ai?.model ?? null, fallbackText: fallback, result: r });
  }

  if (op === "wallet_link") {
    const family = body.family === "stellar" || body.family === "ckb" ? body.family : null;
    if (!family) return err(400, "wallet_family_not_supported");
    const chain: ChainKey = family === "stellar" ? "stellar-testnet" : "nervos-testnet";
    if (!isChainUsable(chain, env)) return err(400, "chain_not_enabled", { chain });
    const wallet = family === "stellar" ? (body.wallet === "freighter" ? "freighter" : null) : (body.wallet === "joyid" ? "joyid" : null);
    if (!wallet) return err(400, "wallet_not_supported");
    const address = String(body.address ?? "").trim();
    if (!registry[chain].validateAddress(address)) return err(400, "invalid_address");
    // Sem prova de posse aqui de propósito: a posse é provada NA REDE em cada operação (Stellar: a conta de origem tem de
    // ser esta e o hash é o aprovado; CKB: todas as entradas têm de ser deste endereço). Vincular outra conta não dá
    // acesso a nada além de saldos que já são públicos.
    const conn = { address, wallet, connected_at: new Date(now()).toISOString() };
    const saved = await store.upsertWalletLink(userId, family, conn);
    if (saved === "missing_table") return err(503, "migration_pending");
    if (saved !== true) return err(500, "save_failed");
    return ok({ connection: { ...conn, family } });
  }

  if (op === "wallet_unlink") {
    const family = body.family === "stellar" || body.family === "ckb" ? body.family : null;
    if (!family) return err(400, "wallet_family_not_supported");
    const r = await store.removeWalletLink(userId, family);
    return r === true ? ok({ ok: true }) : err(r === "missing_table" ? 503 : 500, r === "missing_table" ? "migration_pending" : "disconnect_failed");
  }

  if (op === "solana_nonce") {
    const address = String(body.address ?? "").trim();
    const wallet = body.wallet === "solflare" ? "solflare" : body.wallet === "phantom" ? "phantom" : null;
    if (!isSolanaAddress(address)) return err(400, "invalid_address");
    if (!wallet) return err(400, "wallet_not_supported");
    const host = originHost(deps.origin);
    if (!host) return err(400, "invalid_origin");
    const exp = new Date(now() + SOLANA_LINK_TTL_MS).toISOString();
    const rand = random();
    const mac = await deps.hmac(`sol|${userId}|${address}|${exp}|${rand}`);
    const message = solanaLinkMessage({ host, address, exp, nonce: `${rand}.${mac.slice(0, 32)}` });
    return ok({ message });
  }

  if (op === "solana_verify") {
    const message = String(body.message ?? "");
    const address = String(body.address ?? "").trim();
    const wallet = body.wallet === "solflare" ? "solflare" : "phantom";
    const sigB = typeof body.signature === "string" ? b64(body.signature) : null;
    const parsed = parseSolanaLinkMessage(message);
    if (!parsed || parsed.address !== address || !isSolanaAddress(address)) return err(400, "invalid_message");
    if (Date.parse(parsed.exp) < now()) return err(400, "expired");
    const host = originHost(deps.origin);
    if (host && host !== parsed.host) return err(400, "domain_not_allowed");
    const [rand, macPart] = parsed.nonce.split(".");
    const mac = await deps.hmac(`sol|${userId}|${address}|${parsed.exp}|${rand}`);
    if (!macPart || mac.slice(0, 32) !== macPart) return err(400, "invalid_nonce");
    const pk = b58decode(address);
    if (!sigB || sigB.length !== 64 || !pk) return err(400, "bad_signature");
    const valid = await deps.verifyEd25519(new TextEncoder().encode(message), sigB, pk).catch(() => false);
    if (!valid) {
      await store.addSecurityEvent(userId, securityEvent("signature_invalid", { op }));
      return err(400, "bad_signature");
    }
    const conn = { address, wallet, connected_at: new Date(now()).toISOString() };
    const saved = await store.upsertSolanaWallet(userId, conn);
    if (saved === "missing_table") return err(503, "migration_pending", { verified: true });
    if (saved !== true) return err(500, "save_failed");
    return ok({ connection: conn });
  }

  if (op === "solana_disconnect") {
    const r = await store.removeSolanaWallet(userId);
    return r === true ? ok({ ok: true }) : err(r === "missing_table" ? 503 : 500, r === "missing_table" ? "migration_pending" : "disconnect_failed");
  }

  // Saldos das testnets vinculadas (usado pelo op "balances" e pelo portfólio da Fase 3).
  const collectBalances = async () => {
    const [evm, sol, xlm, ckb] = await Promise.all([deps.evmWallet.get(userId), store.getSolanaWallet(userId), store.getWalletLink(userId, "stellar"), store.getWalletLink(userId, "ckb")]);
    const out: Record<string, Array<{ symbol: string; baseUnits: string; decimals: number }> | null> = {};
    if (sol && sol !== "missing_table") out["solana-devnet"] = await registry["solana-devnet"].balances(sol.address).catch(() => null);
    if (evm && evm !== "missing_table") {
      out["base-sepolia"] = await registry["base-sepolia"].balances(evm.address).catch(() => null);
      for (const k of ["boba-sepolia", "shibarium-puppynet"] as ChainKey[]) if (isChainUsable(k, env)) out[k] = await registry[k].balances(evm.address).catch(() => null);
    }
    if (xlm && xlm !== "missing_table" && isChainUsable("stellar-testnet", env)) out["stellar-testnet"] = await registry["stellar-testnet"].balances(xlm.address).catch(() => null);
    if (ckb && ckb !== "missing_table" && isChainUsable("nervos-testnet", env)) out["nervos-testnet"] = await registry["nervos-testnet"].balances(ckb.address).catch(() => null);
    return out;
  };

  if (op === "balances") {
    return ok({ balances: await collectBalances() });
  }

  if (op === "propose") {
    if (kill) {
      await store.addSecurityEvent(userId, securityEvent("kill_switch_block", { op }));
      return err(423, "kill_switch_on");
    }
    const chain = String(body.chain ?? "");
    const info = chainInfo(chain);
    if (isMainnetLike(chain) || (info && !info.testnet)) {
      await store.addSecurityEvent(userId, securityEvent("mainnet_block", { chain }));
      return err(403, "mainnet_blocked");
    }
    if (!info) return err(400, "unknown_chain");
    if (!isChainUsable(chain, env)) return err(400, "chain_not_enabled", { chain });
    const side = body.side === "buy" || body.side === "sell" ? body.side : null;
    const asset = String(body.asset ?? "").toUpperCase();
    const amount = String(body.amount ?? "").trim();
    const key = String(body.idempotencyKey ?? "").trim();
    if (!side) return err(400, "invalid_side");
    if (!/^\d+(\.\d+)?$/.test(amount)) return err(400, "invalid_amount");
    if (!/^[A-Za-z0-9_-]{16,80}$/.test(key)) return err(400, "idempotency_key_required");
    const prior = await store.getProposalByKey(userId, key);
    if (prior === "missing_table") return err(503, "migration_pending");
    if (prior) return ok({ proposal: publicProposal(prior), idempotent: true });
    const slippageBps = Math.floor(Number(body.slippageBps ?? 50)) || 50;
    const adapter = registry[chain as ChainKey];
    const owner = await ownerFor(chain as ChainKey, deps);
    if (!owner) return err(409, "wallet_not_connected", { chain });

    // 1. Cotação
    let quote: AdapterQuote;
    try {
      quote = await adapter.quote({ side, asset, amount, slippageBps, owner });
    } catch (e) {
      return err(422, e instanceof Error ? e.message : "quote_failed");
    }
    // 2. Análise (preço de mercado + livro de referência)
    const inputSym = quote.inputSymbol === "WETH" ? "ETH" : quote.inputSymbol;
    const outputSym = quote.outputSymbol === "WETH" ? "ETH" : quote.outputSymbol;
    const nativeSym = info.nativeSymbol;
    const [snap, book] = await Promise.all([
      marketSnapshot([...new Set([inputSym, outputSym, nativeSym])], keys, deps.fetch, lim.maxSourceDivergenceBps, { fallback: phase4Flags(env).priceFallback }).catch(() => []),
      krakenBook(side === "buy" ? outputSym : inputSym, deps.fetch).catch(() => null),
    ]);
    const px = (s: string) => snap.find((q) => q.symbol === s)?.priceUsd ?? null;
    const inPx = px(inputSym);
    const tradeValueUsd = inPx ? (Number(quote.inputBaseUnits) / 10 ** quote.inputDecimals) * inPx : null;
    if (tradeValueUsd === null) return err(422, "price_unavailable");
    const nativePx = px(nativeSym) ?? 0;
    const gasUsd = (Number(quote.gasNative) / 10 ** info.nativeDecimals) * nativePx;
    const divergences = snap.map((q) => q.divergenceBps).filter((d): d is number => d !== null);
    const divergence = divergences.length ? Math.max(...divergences) : null;
    const bs = book ? bookStats(book) : null;
    const qtyBase = bs ? tradeValueUsd / bs.mid : 0;
    const exitSim = book && bs ? simulateFill(book, side === "buy" ? "sell" : "buy", qtyBase) : null;
    // 3. Risco (veto)
    const day = new Date(now()).toISOString().slice(0, 10);
    const used = await store.usageToday(userId, day);
    if (used === "missing_table") return err(503, "migration_pending");
    const risk = assessRisk({
      tradeUsd: tradeValueUsd, slippageBps, usedTodayUsd: used.usd, usedTodayCount: used.count, bankrollUsd: null,
      sourceDivergenceBps: divergence, book: bs, exitSlippageBps: exitSim && Number.isFinite(exitSim.slippageBps) ? exitSim.slippageBps : null,
      backtestPassed: body.source === "agent" ? body.backtestPassed === true : null, regime: null, kellyFraction: null, testnet: info.testnet,
    }, lim);
    const id = `tp_${random().slice(0, 24)}`;
    const nowIso = new Date(now()).toISOString();
    const outHuman = `${trimNum(Number(quote.outputBaseUnits) / 10 ** quote.outputDecimals)} ${quote.outputSymbol}`;
    const outPx = px(outputSym);
    const costs = costBreakdown({
      tradeValueUsd, gasUsd, slippageBps, externalFeeBps: quote.venueFeeBps, estimatedReceived: outHuman, feeBps: lim.feeBps, collect: false,
    });
    if (outPx) costs.estimatedReceivedUsd = Math.round((Number(quote.outputBaseUnits) / 10 ** quote.outputDecimals) * outPx * 100) / 100;
    const base: ProposalRow = {
      id, user_id: userId, idempotency_key: key, chain: chain as ChainKey, venue: quote.venue, side, asset, amount_in: amount,
      amount_in_base: quote.inputBaseUnits, expected_out_base: quote.outputBaseUnits, min_out_base: quote.minOutputBaseUnits,
      slippage_bps: slippageBps, trade_value_usd: Math.round(tradeValueUsd * 100) / 100, costs,
      risk: { ...risk, divergenceBps: divergence, exitSlippageBps: exitSim?.slippageBps ?? null, referenceOnly: quote.referenceOnly, routes: quote.routes },
      simulation: {}, unsigned_txs: [], fingerprint: "", source: body.source === "agent" ? "agent" : "manual",
      signal_id: typeof body.signalId === "string" ? body.signalId.slice(0, 120) : null, state: "rejected", approval_nonce: null, tx_hash: null,
      owner, expires_at: new Date(now() + PROPOSAL_TTL_MS).toISOString(), created_at: nowIso, updated_at: nowIso,
    };
    if (!risk.allowed) {
      const ins = await store.insertProposal(base);
      if (ins === "missing_table") return err(503, "migration_pending");
      await store.addSecurityEvent(userId, securityEvent("risk_veto", { id, vetoes: risk.vetoes }));
      await logStep(store, base, "risk_veto", { vetoes: risk.vetoes }, now);
      return ok({ proposal: publicProposal(base) });
    }
    // 4. Simulação (antes de qualquer assinatura)
    // Taxa Vertal: 0,10% do valor de ENTRADA exato (troca de entrada exata), como perna na MESMA transação que o
    // usuário assina — só testnet, só com a cobrança ligada para esta conta e carteira válida da rede. Senão: só mostrada.
    const pol = feePolicy(env, userId, chain as ChainKey, info.testnet);
    const zeroValue = info.execution === "test_tx" || info.execution === "manual_test_tx" || info.execution === "reference_memo";
    const feeReq = pol.collect && pol.recipient && !zeroValue
      ? { recipient: pol.recipient, amountBase: feeBaseUnits(BigInt(quote.inputBaseUnits), lim.feeBps), bps: lim.feeBps }
      : null;
    let txs;
    try {
      txs = await adapter.buildUnsignedTxs(quote, owner, id, feeReq);
    } catch (e) {
      return err(422, e instanceof Error ? e.message : "build_failed");
    }
    const legTx = txs.find((t) => t.feeLeg);
    base.costs.vertalFeeCollected = !!legTx;
    base.costs.feeLeg = legTx?.feeLeg ?? null;
    base.costs.feeOffReason = legTx ? null
      : !pol.collect ? pol.reason
      : zeroValue ? "zero_value_test_tx"
      : (txs.find((t) => t.feeLegSkipped)?.feeLegSkipped ?? "fee_leg_not_supported");
    const sim = await adapter.simulate(txs[0], owner);
    if (!sim.ok) {
      base.simulation = { ok: false, error: sim.error, step: txs[0].description, vertalFee: txs[0].feeLeg ?? null };
      const ins = await store.insertProposal(base);
      if (ins === "missing_table") return err(503, "migration_pending");
      await logStep(store, base, "simulation_failed", base.simulation, now);
      return ok({ proposal: publicProposal(base) });
    }
    base.simulation = {
      ok: true, gasNative: sim.gasNative ?? null, steps: txs.map((t, i) => ({ description: t.description, simulated: i === 0, vertalFee: t.feeLeg ?? null })),
      note: txs.length > 1 ? "swap_simulated_after_approve" : null,
      // a simulação acima já roda COM a perna da taxa quando ela está na primeira transação
      vertalFeeInSimulation: !!txs[0]?.feeLeg,
    };
    base.unsigned_txs = txs.map((t) => ({ ...t.payload, description: t.description, fingerprint: t.fingerprint }));
    base.fingerprint = txs.map((t) => t.fingerprint).join("||");
    base.state = "awaiting_approval";
    const ins = await store.insertProposal(base);
    if (ins === "missing_table") return err(503, "migration_pending");
    if (ins === "duplicate") {
      const p = await store.getProposalByKey(userId, key);
      return p && p !== "missing_table" ? ok({ proposal: publicProposal(p), idempotent: true }) : err(409, "duplicate");
    }
    if (ins !== true) return err(500, "save_failed");
    await logStep(store, base, "awaiting_approval", { tradeValueUsd: base.trade_value_usd }, now);
    return ok({ proposal: publicProposal(base) });
  }

  if (op === "approve") {
    if (kill) return err(423, "kill_switch_on");
    const p = await loadProposal(store, userId, body.proposalId);
    if (typeof p === "string") return err(p === "missing_table" ? 503 : 404, p);
    if (body.confirm !== true) return err(400, "explicit_approval_required");
    if (Number(body.ackTotalCostUsd) !== p.costs.totalCostUsd || Number(body.ackTradeValueUsd) !== p.costs.tradeValueUsd) return err(409, "costs_changed_requote");
    if (p.state !== "awaiting_approval") return err(409, "invalid_state", { state: p.state });
    if (Date.parse(p.expires_at) < now()) {
      await store.transition(userId, p.id, "awaiting_approval", { state: "expired" });
      return err(410, "quote_expired_requote");
    }
    // limite diário conferido de novo no momento da aprovação (corrida entre duas abas)
    const used = await store.usageToday(userId, new Date(now()).toISOString().slice(0, 10));
    if (used !== "missing_table" && (used.usd + p.trade_value_usd > lim.dailyUsd || used.count + 1 > lim.dailyCount)) {
      await store.addSecurityEvent(userId, securityEvent("limit_block", { id: p.id }));
      return err(429, "daily_limit_reached");
    }
    const nonce = random().slice(0, 32);
    const moved = await store.transition(userId, p.id, "awaiting_approval", { state: "approved", approval_nonce: await deps.hmac(`appr|${p.id}|${nonce}`) });
    if (moved === "missing_table") return err(503, "migration_pending");
    if (!moved) return err(409, "invalid_state");
    await logStep(store, p, "approved", { by: "user", ackTradeValueUsd: p.costs.tradeValueUsd, ackTotalCostUsd: p.costs.totalCostUsd }, now);
    return ok({ proposalId: p.id, approvalNonce: nonce, unsignedTxs: p.unsigned_txs, chain: p.chain, signer: "user_wallet", custody: "none" });
  }

  if (op === "report") {
    const p = await loadProposal(store, userId, body.proposalId);
    if (typeof p === "string") return err(p === "missing_table" ? 503 : 404, p);
    if (p.state !== "approved") return err(409, "invalid_state", { state: p.state });
    const nonce = String(body.approvalNonce ?? "");
    if (!nonce || (await deps.hmac(`appr|${p.id}|${nonce}`)) !== p.approval_nonce) {
      await store.addSecurityEvent(userId, securityEvent("replay_block", { id: p.id, reason: "bad_nonce" }));
      return err(403, "approval_required");
    }
    const hashes = Array.isArray(body.txHashes) ? body.txHashes.map(String) : [];
    if (hashes.length !== p.unsigned_txs.length) return err(400, "tx_count_mismatch");
    for (const h of hashes) {
      const used = await store.txHashUsed(h);
      if (used === true) {
        await store.addSecurityEvent(userId, securityEvent("replay_block", { id: p.id, txHash: h }));
        return err(409, "tx_already_recorded");
      }
    }
    const adapter = registry[p.chain];
    for (let i = 0; i < hashes.length; i++) {
      const t = p.unsigned_txs[i] as Record<string, unknown>;
      const okMatch = await adapter.verifySignedMatches({ chain: p.chain, payload: t, description: String(t.description), fingerprint: String(t.fingerprint) }, hashes[i]);
      if (okMatch === "pending") return { status: 202, body: { proposalId: p.id, state: "approved", retry: true, index: i } };
      if (!okMatch) {
        await store.addSecurityEvent(userId, securityEvent("tx_mismatch", { id: p.id, index: i }));
        await store.transition(userId, p.id, "approved", { state: "failed", tx_hash: hashes[hashes.length - 1] });
        await logStep(store, p, "tx_mismatch", { index: i }, now);
        return err(422, "tx_does_not_match_approved");
      }
    }
    const moved = await store.transition(userId, p.id, "approved", { state: "submitted", tx_hash: hashes[hashes.length - 1], approval_nonce: null });
    if (!moved) return err(409, "invalid_state");
    await logStep(store, p, "submitted", { txHashes: hashes }, now);
    return ok({ proposalId: p.id, state: "submitted", txHash: hashes[hashes.length - 1] });
  }

  if (op === "confirm") {
    const p = await loadProposal(store, userId, body.proposalId);
    if (typeof p === "string") return err(p === "missing_table" ? 503 : 404, p);
    if (p.state !== "submitted" || !p.tx_hash) return ok({ proposal: publicProposal(p) });
    const c = await registry[p.chain].confirm(p.tx_hash).catch(() => ({ status: "pending" as const }));
    if (c.status === "pending") return ok({ proposal: publicProposal(p), pending: true });
    const final = c.status === "confirmed" ? "confirmed" : "failed";
    const moved = await store.transition(userId, p.id, "submitted", { state: final });
    if (moved === true) {
      // Taxa: só operação confirmada. Com a perna na transação (testnet, cobrança ligada) = "collected" (o valor da perna,
      // que já foi conferido na rede como parte da transação aprovada). Sem perna = registrada e NÃO cobrada.
      // Falha = taxa zero (a perna está na mesma transação: se a troca falha, a taxa também não sai).
      const traded = BigInt(p.amount_in_base);
      const leg = p.costs?.vertalFeeCollected && p.costs.feeLeg ? p.costs.feeLeg : null;
      const feeBase = final === "confirmed" && leg ? BigInt(leg.amountBase) : feeForSettlement(final, traded, leg?.bps ?? lim.feeBps);
      await store.addFee({
        proposal_id: p.id, user_id: userId, chain: p.chain, asset: leg ? leg.asset : p.side === "buy" ? CHAINS[p.chain].nativeSymbol : p.asset,
        traded_base: traded.toString(), fee_base: feeBase.toString(), fee_bps: leg?.bps ?? lim.feeBps, fee_usd: final === "confirmed" ? p.costs.vertalFeeUsd : 0,
        status: final === "confirmed" ? (leg ? "collected" : "recorded_not_collected") : "waived_failed",
      });
      await logStep(store, p, final === "confirmed" ? "confirmed" : "failed", { txHash: p.tx_hash }, now);
      await logStep(store, p, "recorded", { fee_base: feeBase.toString(), fee_collected: final === "confirmed" && !!leg, fee_recipient: final === "confirmed" && leg ? leg.recipient : null }, now);
    }
    return ok({ proposal: publicProposal({ ...p, state: final }) });
  }

  if (op === "cancel") {
    const p = await loadProposal(store, userId, body.proposalId);
    if (typeof p === "string") return err(p === "missing_table" ? 503 : 404, p);
    for (const from of ["awaiting_approval", "approved"] as const) {
      if (p.state === from && (await store.transition(userId, p.id, from, { state: "cancelled", approval_nonce: null })) === true) {
        await logStep(store, p, "cancelled", {}, now);
        return ok({ proposalId: p.id, state: "cancelled", fee: "0" });
      }
    }
    return err(409, "invalid_state", { state: p.state });
  }

  if (op === "history") {
    const [proposals, events, fees] = await Promise.all([store.listProposals(userId, 50), store.listEvents(userId, 100), store.listFees(userId, 50)]);
    if (proposals === "missing_table") return err(503, "migration_pending");
    return ok({ proposals: proposals.map(publicProposal), events: events === "missing_table" ? [] : events, fees: fees === "missing_table" ? [] : fees });
  }

  const p3 = await handlePhase3(op, body, {
    env, userId, store, p3: deps.phase3Store, fetch: deps.fetch, now, random, keys, lim, kill,
    publicSignals: isPublicSignalsEnabled(env), testnetBalances: collectBalances,
  });
  if (p3) return p3;

  const p4 = await handlePhase4(op, body, {
    env, userId, store, p3: deps.phase3Store, p4: deps.phase4Store, fetch: deps.fetch, now, random, keys, lim, kill, callModel: deps.callModel,
  });
  if (p4) return p4;

  const p6 = await handlePhase6(op, body, {
    env, userId, store, p3: deps.phase3Store, p4: deps.phase4Store, fetch: deps.fetch, now, keys, lim, kill, callModel: deps.callModel,
    testnetBalances: collectBalances,
  });
  if (p6) return p6;

  return err(400, "unknown_op");
}

// ───────────────────────────── auxiliares ─────────────────────────────

/** Corpo varrido em busca de segredo: igual ao recebido, menos os hashes públicos do op "report". */
export function scanBodyForSecrets(body: Record<string, unknown>): Record<string, unknown> {
  if (String(body.op ?? "") !== "report" || !Array.isArray(body.txHashes)) return body;
  const { txHashes: _h, ...rest } = body;
  return rest;
}

function isMainnetLike(chain: string): boolean {
  return /mainnet|pubnet|public/i.test(chain) || ["solana", "base", "stellar", "boba", "nervos", "ckb", "shibarium", "boba-mainnet", "shibarium-mainnet"].includes(chain.toLowerCase());
}

async function ownerFor(chain: ChainKey, deps: TradeDeps): Promise<string | null> {
  if (CHAINS[chain].family === "solana") {
    const s = await deps.store.getSolanaWallet(deps.userId);
    return s && s !== "missing_table" ? s.address : null;
  }
  if (CHAINS[chain].family === "evm") {
    const e = await deps.evmWallet.get(deps.userId);
    return e && e !== "missing_table" ? e.address : null;
  }
  if (CHAINS[chain].family === "stellar" || CHAINS[chain].family === "ckb") {
    const w = await deps.store.getWalletLink(deps.userId, CHAINS[chain].family as "stellar" | "ckb");
    return w && w !== "missing_table" ? w.address : null;
  }
  return null;
}

async function loadProposal(store: TradeStore, userId: string, id: unknown): Promise<ProposalRow | "missing_table" | "not_found"> {
  if (typeof id !== "string" || !/^tp_[A-Za-z0-9]{8,40}$/.test(id)) return "not_found";
  const p = await store.getProposal(userId, id);
  if (p === "missing_table") return p;
  return p ?? "not_found";
}

async function logStep(store: TradeStore, p: ProposalRow, step: string, data: Record<string, unknown>, now: () => number) {
  await store.addEvent({ proposal_id: p.id, user_id: p.user_id, step, data, created_at: new Date(now()).toISOString() }).catch(() => {});
}

export function publicProposal(p: ProposalRow) {
  const { approval_nonce: _n, user_id: _u, ...rest } = p;
  return { ...rest, feePreviewBase: feeBaseUnits(BigInt(p.amount_in_base || "0"), p.costs?.vertalFeeBps ?? 10).toString() };
}

function trimNum(n: number): string {
  return n >= 1 ? n.toFixed(4).replace(/\.?0+$/, "") : n.toPrecision(4);
}

function originHost(origin: string | null): string | null {
  if (!origin) return null;
  try {
    const u = new URL(origin);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && u.hostname === "localhost")) return null;
    const allowed = ["vertal.dev", "www.vertal.dev", "kubovibe.dev", "www.kubovibe.dev", "localhost:8080", "localhost:5173"];
    return allowed.includes(u.host.toLowerCase()) ? u.host.toLowerCase() : null;
  } catch {
    return null;
  }
}

export function solanaLinkMessage(p: { host: string; address: string; exp: string; nonce: string }): string {
  return `${p.host} quer que você entre com a sua conta Solana:\n${p.address}\n\nVertal Trade AI: vincular carteira (só prova que ela é sua; não autoriza transações nem gasta nada).\n\nNonce: ${p.nonce}\nExpira em: ${p.exp}`;
}

export function parseSolanaLinkMessage(m: string): { host: string; address: string; exp: string; nonce: string } | null {
  const r = /^(\S+) quer que você entre com a sua conta Solana:\n([1-9A-HJ-NP-Za-km-z]{32,44})\n\nVertal Trade AI: vincular carteira \(só prova que ela é sua; não autoriza transações nem gasta nada\)\.\n\nNonce: (\S+)\nExpira em: (\S+)$/.exec(m);
  return r ? { host: r[1], address: r[2], nonce: r[3], exp: r[4] } : null;
}

function b64(s: string): Uint8Array | null {
  try {
    const bin = atob(s);
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export { PHASE1_CHAINS, PHASE2_CHAINS };

/**
 * Entrada da ação "trade_ai". Fase 5 (cada parte com o próprio flag, todas desligadas por padrão): portão de acesso com o
 * console de beta (só ACRESCENTA quem o admin liberou; a lista do config continua sendo a raiz), limites por usuário que só
 * apertam, limite por op (429), métricas/erros, ops da Fase 5 e avisos por e-mail depois do alerts_check. Com tudo
 * desligado, o comportamento é exatamente o de antes (o núcleo é o mesmo).
 */
export async function handleTradeAi(body: Record<string, unknown>, deps: TradeDeps): Promise<TradeResult> {
  const flags = phase5Flags(deps.env);
  const now = deps.now ?? Date.now;
  const p5 = deps.phase5Store;
  const access = await resolveAccess(deps.env, deps.userId, p5, flags);
  if (!access.allowed) return err(404, "vertal_trade_disabled");
  const env = requestEnv(deps.env, deps.userId, access);
  const op = String(body.op ?? "status");
  const t0 = now();
  const inst = flags.metrics && p5 ? instrumentFetch(deps.fetch) : null;
  const record = async (status: number, error: string | null) => {
    if (!inst || !p5) return;
    await p5.addMetric({ user_id: deps.userId, op: op.slice(0, 40), status, ms: Math.max(0, now() - t0), error: error ? error.slice(0, 80) : null, sources_failed: inst.failures.list, scheduled: body.scheduled === true, created_at: new Date(now()).toISOString() }).catch(() => {});
  };
  if (flags.rateLimits && p5) {
    const rl = await checkRateLimit(p5, deps.userId, op, now());
    if ("limit" in rl) {
      await record(429, "rate_limited");
      return { status: 429, body: { error: "rate_limited", limit: rl.limit, retryAfterMs: rl.retryAfterMs } };
    }
  }
  const d: TradeDeps = { ...deps, env, fetch: inst ? (inst.fetch as FetchLike) : deps.fetch };
  let res: TradeResult;
  try {
    if (PHASE8_OPS.includes(op)) {
      // Fase 8: leitura na rede + transação de revogar SEM assinatura; mesma varredura de segredo do núcleo
      if (tradeBodyHasSecret(scanBodyForSecrets(body))) {
        await deps.store.addSecurityEvent(deps.userId, securityEvent("secret_material_refused", { op }));
        res = err(400, "secret_material_refused");
      } else {
        res = (await handlePhase8(op, body, { env, userId: deps.userId, store: deps.store, p7: deps.phase7Store, fetch: d.fetch, now, evmWallet: deps.evmWallet })) ?? err(400, "unknown_op");
      }
    } else if (PHASE7_OPS.includes(op)) {
      // Fase 7: só leitura na rede + recibos; mesma varredura de segredo do núcleo
      if (tradeBodyHasSecret(scanBodyForSecrets(body))) {
        await deps.store.addSecurityEvent(deps.userId, securityEvent("secret_material_refused", { op }));
        res = err(400, "secret_material_refused");
      } else {
        res = (await handlePhase7(op, body, { env, userId: deps.userId, p7: deps.phase7Store, fetch: d.fetch, now, isAdmin: deps.isAdmin })) ?? err(400, "unknown_op");
      }
    } else if (PHASE5_OPS.includes(op)) {
      // mesma varredura de segredo do núcleo (nenhuma op aceita chave/semente)
      if (tradeBodyHasSecret(scanBodyForSecrets(body))) {
        await deps.store.addSecurityEvent(deps.userId, securityEvent("secret_material_refused", { op }));
        res = err(400, "secret_material_refused");
      } else {
        res = (await handlePhase5(op, body, {
          env, userId: deps.userId, p5, now, random: deps.random ?? (() => crypto.randomUUID().replace(/-/g, "")),
          isAdmin: deps.isAdmin, listEvents: (n) => deps.store.listEvents(deps.userId, n),
        })) ?? err(400, "unknown_op");
      }
    } else {
      res = await handleTradeAiCore(body, d);
    }
  } catch (e) {
    await record(500, `exception:${e instanceof Error ? e.name : "unknown"}`);
    throw e;
  }
  // pós-processamento (só com os flags da Fase 5)
  if (op === "status" && res.status === 200) {
    res = { ...res, body: { ...res.body, phase5: flags, isAdmin: flags.adminConsole && deps.isAdmin ? await deps.isAdmin().catch(() => false) : false } };
  }
  // Fase 8: os flags vão no status (cada recurso com o próprio interruptor)
  if (op === "status" && res.status === 200) {
    res = { ...res, body: { ...res.body, phase8: phase8Flags(env) } };
  }
  // Fase 7: o painel de taxas só aparece para quem passa nos três portões (flag + is_admin + lista própria)
  if (op === "status" && res.status === 200 && phase7Flags(env).adminFees) {
    const adm = deps.isAdmin ? await deps.isAdmin().catch(() => false) : false;
    res = { ...res, body: { ...res.body, phase7Admin: adminFeesAllowed(env, deps.userId, adm) } };
  }
  if (op === "security_overview" && res.status === 200 && flags.metrics && p5) {
    const rows = await p5.listMetrics(new Date(now() - 86_400_000).toISOString(), 5000, deps.userId);
    const ev = await deps.store.listEvents(deps.userId, 500);
    res = { ...res, body: { ...res.body, metrics: rows === "missing_table" ? null : summarizeMetrics(rows, ev === "missing_table" ? [] : ev, now()) } };
  }
  // Fase 6: saúde das fontes públicas de velas (Coinbase/Binance/Kraken) no Monitoramento
  if (op === "security_overview" && res.status === 200 && phase6Flags(env).dataSourcesV2) {
    const health = await probeSources(deps.fetch, now).catch(() => []);
    res = { ...res, body: { ...res.body, sourceHealth: { order: ["binance", "kraken", "coinbase"], health } } };
  }
  // Fase 7: recibos da taxa (conferidos na rede) junto do histórico
  if (op === "history" && res.status === 200 && phase7Flags(env).feeReconcile && deps.phase7Store) {
    const r = await deps.phase7Store.listReceipts(deps.userId, 100).catch(() => "missing_table" as const);
    res = { ...res, body: { ...res.body, feeReceipts: r === "missing_table" ? [] : r } };
  }
  if (op === "alerts_check" && res.status === 200 && flags.alertEmail && p5) {
    const notes = (res.body.notifications ?? []) as AlertNotification[];
    const lang = body.lang === "en" || body.lang === "es" ? body.lang : "pt";
    const em = await dispatchAlertEmails({ p5, userId: deps.userId, now: now(), random: deps.random ?? (() => crypto.randomUUID().replace(/-/g, "")), lang, sendEmail: deps.sendEmail, userEmail: deps.userEmail }, notes).catch(() => ({ sent: 0, skipped: notes.length, reason: "dispatch_failed" }));
    res = { ...res, body: { ...res.body, email: em } };
  }
  await record(res.status, typeof res.body?.error === "string" ? (res.body.error as string) : null);
  return res;
}
