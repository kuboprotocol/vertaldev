# Vertal Trade AI — Fases 1 a 4 (no ar, só a conta do Laércio) + Fase 5 (rascunho)

> Carteira + agentes + tudo isso em cima. Módulo dentro do Vertal Chat (`/trade`).
> **Fase 1** (PR #528, merge c2215125; front #530; correção do `report` #535): **ligada em 09/12/2026 só para a conta do
> Laércio**, SQL aplicado, testnet apenas, taxa calculada e não cobrada. **Fase 2** (Stellar, Boba, Nervos, Shibarium,
> analista com IA, sinais públicos): PR #537 (squash 2b4208fe), **ligada em 09/12/2026 só para a conta dele** — ver §14.
> **Fase 3** (paper trading, Backtest Lab, portfólio/CSV, alertas só-aviso, monitoramento, prontidão de mainnet):
> PR rascunho, tudo desligado, nada de dinheiro real — ver §15 e §16.

## 1. Princípios (especificação do Laércio)

- **Não custodial.** A Vertal nunca vê, pede ou guarda chave privada ou frase-semente. O servidor **recusa**
  qualquer corpo que pareça semente BIP-39, chave hex, chave Solana (base58 de 64 bytes / array de 64 números) ou seed Stellar.
- **Semiautomático, aprovação explícita em TODA operação.** A IA monta; o usuário revisa os custos, marca a
  confirmação e assina na própria carteira. **A IA nunca assina e o servidor nunca transmite.**
- **Taxa da plataforma: 0,10%** do valor efetivamente negociado; nunca em operação cancelada, recusada, expirada ou que
  falhou. Na Fase 1 é **calculada, mostrada e registrada, mas não cobrada** (testnet).
- **Mainnet bloqueada.** `VERTAL_TRADE_MAINNET` fica desligado e, mesmo ligado, a Fase 1 recusa mainnet. Dinheiro real
  exige validação jurídica (Lei 14.478/2022; Resoluções BCB 519, 520 e 521).
- **Sem promessa de retorno.** O analista mostra só métricas verificáveis; o texto passa por um filtro de palavras de garantia.
- Infra: Supabase (ação `trade_ai` da edge function existente `vertal-code-ai` — **sem função nova, sem segredo novo**),
  Cloudflare (front), Railway (sem uso nesta fase). Integração com o Vertal AI Gateway: planejada para o texto do analista (ver §12).

## 2. Como ligar (só a conta do Laércio) — FEITO em 09/12/2026 (Fase 1)

| Onde | Chave | Valor |
|---|---|---|
| VERTAL_GPU_CONFIG | `VERTAL_TRADE_ENABLED` | `"true"` |
| VERTAL_GPU_CONFIG | `VERTAL_TRADE_USER_IDS` | `"5441b397-7be8-44fc-87e8-8057fdb79a0e"` (texto simples; `"*"` é ignorado de propósito) |
| Front (`.env.production`) | `VITE_VERTAL_TRADE` | `true` |
| SQL | `supabase/manual/20261209_vertal_trade_ai.sql` | aplicar à mão (ver §9) |

Fase 2 (VERTAL_GPU_CONFIG, todos desligados por padrão): `VERTAL_TRADE_CHAIN_STELLAR`, `VERTAL_TRADE_CHAIN_BOBA`,
`VERTAL_TRADE_CHAIN_NERVOS`, `VERTAL_TRADE_CHAIN_SHIBARIUM`, `VERTAL_TRADE_AI_ANALYST`, `VERTAL_TRADE_PUBLIC_SIGNALS`
(+ `VERTAL_TRADE_RPC_STELLAR_TESTNET` / `_BOBA_SEPOLIA` / `_NERVOS_TESTNET` / `_SHIBARIUM_PUPPYNET` para RPC próprio).

Opcionais (VERTAL_GPU_CONFIG): `VERTAL_TRADE_MAX_TRADE_USD` (100), `VERTAL_TRADE_DAILY_USD` (300), `VERTAL_TRADE_DAILY_COUNT` (20),
`VERTAL_TRADE_MAX_SLIPPAGE_BPS` (100), `VERTAL_TRADE_FEE_BPS` (10), `VERTAL_TRADE_MAX_DIVERGENCE_BPS` (150),
`VERTAL_TRADE_MAX_SPREAD_BPS` (50), `VERTAL_TRADE_MIN_DEPTH_USD` (50 000), `VERTAL_TRADE_MAX_BANKROLL_FRACTION` (0,02, teto rígido),
`VERTAL_TRADE_KILL_SWITCH` (botão de emergência), `VERTAL_TRADE_RPC_SOLANA_DEVNET`, `VERTAL_TRADE_RPC_BASE_SEPOLIA`,
`VERTAL_TRADE_COINGECKO_KEY`, `VERTAL_TRADE_CMC_KEY`, `VERTAL_TRADE_POLYMARKET_DATA`, `VERTAL_TRADE_POLYMARKET`.

Para a carteira Base (MetaMask) o módulo **reaproveita o conector MetaMask existente** (SIWE, `vertal_wallet_connections`),
que já está liberado para a conta dele.

**Rollback:** `VERTAL_TRADE_ENABLED` → `"false"` (sem deploy) ou `VERTAL_TRADE_KILL_SWITCH` → `"true"`.

## 3. Pipeline

`Intenção → Cotação → Análise → Risco → Simulação → Aprovação → Assinatura do cliente → Transmissão → Confirmação → Registro`

| Etapa | Onde | O que garante |
|---|---|---|
| Intenção | `op:"propose"` (form, Chat Trader ou sinal de agente) | chave de idempotência obrigatória; mesma chave = mesma proposta |
| Cotação | adaptador da rede | Solana: Jupiter (referência); Base: QuoterV2 oficial nas faixas 0,05/0,3/1% |
| Análise | Market Data Engine | CoinGecko × CoinMarketCap (divergência em bps) + livro Kraken |
| Risco | `risk.ts` (agente Risco, **veto**) | limites por operação/dia/contagem, deslizamento, spread, profundidade ±1%, divergência de fontes, saída simulada, Kelly ¼ com teto de 2% |
| Simulação | `eth_call`+`eth_estimateGas` / `simulateTransaction` | nada é assinável sem simular |
| Aprovação | `op:"approve"` | `confirm:true` + o usuário reenvia valor e custo total que viu (mudou = recotar); cotação vale 2 min; nonce de uso único (só o HMAC fica no banco) |
| Assinatura + transmissão | **navegador/carteira do usuário** | MetaMask `eth_sendTransaction`; Phantom/Solflare `solana:signAndSendTransaction` (Wallet Standard) |
| Confirmação | `op:"report"` + `op:"confirm"` | o servidor busca a transação **na rede** e confere from/to/data/value (EVM) ou assinante+memo (Solana); diferente = falha + evento crítico; hash só vale uma vez (anti-replay) |
| Registro | `trade_events`, `trade_fees` | taxa só se confirmada; falha = linha com taxa 0 |

Antes da aprovação a tela mostra: **valor da operação, taxa Vertal, gás, deslizamento, custos externos (DEX) e estimativa a receber**.

## 4. Redes (adaptadores independentes)

Cada rede implementa `ChainAdapter` (`chains.ts`) sem supor nada das outras (endereço, decimais, assinatura, taxa, confirmação).

| Rede | Estado | Notas |
|---|---|---|
| Solana Devnet | Fase 1 | Phantom/Solflare. **A devnet não tem liquidez e a Jupiter só roteia na mainnet:** a cotação é da Jupiter (mainnet) como *preço de referência* e a transação assinada na devnet é um **memo de teste sem valor** com o id da proposta — prova o pipeline ponta a ponta sem fingir uma troca. Troca real via Jupiter = mainnet (fora da Fase 1). |
| Base Sepolia | Fase 1 | MetaMask. Uniswap v3 oficial: QuoterV2 `0xC5290058841028F1614F3A6F0F5816cAd0df5E27`, SwapRouter02 `0x94cC0AaC535CCDB3C01d6787D6413C739ae12bc4`, WETH `0x4200…0006`; USDC de teste (Circle) `0x036CbD53842c5426634e7929541eC2318f3dCF7e`. Reaproveita os codificadores do Trader por prompt (`vertalWallet/trade.ts`, que ganhou um parâmetro opcional `dex`, sem mudar o comportamento na Sepolia). Venda que precisa de `approve`: simula o approve; a troca é simulada pela própria carteira depois. |
| Stellar Testnet | Fase 2 (`VERTAL_TRADE_CHAIN_STELLAR`) | Freighter. **Troca REAL na SDEX da testnet** (path payment strict send; rota de `/paths/strict-send` do Horizon). USDC de teste da Circle `USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`. Sem SDK: o servidor monta o envelope XDR não assinado e **já calcula o hash**; a Freighter assina (protocolo de mensagens oficial da extensão), o navegador envia ao Horizon, e o servidor só aceita se o hash na rede for idêntico. Trustline USDC entra na mesma transação quando falta. Encoder conferido em testnet real: tx `745ad049f06ea4323525037bb379152561aecc306eed9e85b40cbfb7d47ee74d` (09/12/2026). Simulação = pré-checagens reais (conta, reserva mínima, saldo, rota ≥ mínimo), porque transação clássica não tem simulate. |
| Boba Sepolia | Fase 2 (`VERTAL_TRADE_CHAIN_BOBA`) | MetaMask, chainId **28882**, RPC `https://sepolia.boba.network` (docs.boba.network). A OolongSwap só tem implantação documentada na **mainnet**; não achamos DEX oficial na Boba Sepolia → **cotação de referência (CoinGecko) + transação de teste de valor zero** para a própria carteira com o id da proposta. Token BOBA L2 `0x4200…0023` (conferido on-chain: 18 decimais, símbolo BOBA) só para saldo. RPC que responder outro chainId é recusado; mainnet 288 recusada. |
| Nervos CKB Testnet (Pudge) | Fase 2 (`VERTAL_TRADE_CHAIN_NERVOS`) | JoyID testnet. RPC `https://testnet.ckb.dev` (nó tem de responder `ckb_testnet`). **Godwoken encerrado** (RPCs v0/v1 desligados; Nervos Talk jan/2026) → nada de MetaMask/EVM aqui. Sem DEX na testnet → **referência + transferência de teste para si mesmo** (≥ 61 CKB, capacidade mínima de célula). O SDK `@joyid/ckb` não entrou no build (registro npm inacessível ao preparar a fase): o usuário envia **na própria JoyID** o valor exato e cola o hash; o servidor confere na rede que **todas as entradas são dele**, a saída para ele tem o valor aprovado e o bloco é posterior à aprovação. Endereço `ckt1…` formato full (RFC 0021, bech32m) decodificado sem SDK; `ckb1…` (mainnet) recusado. |
| Shibarium Puppynet | Fase 2 (`VERTAL_TRADE_CHAIN_SHIBARIUM`) | MetaMask, chainId **157**, RPC oficial `https://rpc.puppynet.shib.io` (o `puppynet.shibrpc.com` do registro antigo não responde mais). A doc lista a ShibaSwap só em Ethereum e Shibarium **mainnet** → **referência (BONE↔SHIB) + transação de teste de valor zero**. Nenhum endereço de SHIB na Puppynet é usado (não achamos oficial; não inventamos). Mainnet 109 recusada. |

Cada adaptador da Fase 2 é um arquivo próprio (`adapters/stellar.ts`, `boba.ts`, `nervos.ts`, `shibarium.ts`) com constantes,
RPC, checagem de rede e conferência próprias; o único código comum é o preço de referência (`adapters/refPrice.ts`, só leitura).

## 5. Camada multiagente

Orquestrador (`agents.ts` / `orchestrate.ts`) + 8 agentes. Agente nunca assina, nunca envia, nunca promete retorno.
Fonte ausente = **"indisponível"** (nunca inventamos dado).

| Agente | Fase 1 |
|---|---|
| Mercado | CoinGecko × CoinMarketCap, livro e liquidez (Kraken) |
| Sentimento | X/Reddit/Telegram: **indisponível** (sem integração real). Polymarket: só leitura, flag próprio desligado. Fase 2 (`VERTAL_TRADE_PUBLIC_SIGNALS`): **Fear & Greed** (alternative.me, grátis) |
| On-chain | baleias: **indisponível**. Fase 2 (`VERTAL_TRADE_PUBLIC_SIGNALS`): **volume de DEX 24 h** por rede (DefiLlama, grátis) e métricas por **RPC público** (Solana TPS via `getRecentPerformanceSamples`, gás da Base via `eth_gasPrice`) — só leitura |
| Estratégia | escolhe a família pelo **regime** e escreve a tese de cada sinal |
| Backtest | porta de entrada: nenhum sinal chega ao usuário sem passar (§6) |
| Risco | tamanho (¼ Kelly, teto 2% da banca), stop, limite diário, **veto** (spread, profundidade, divergência, regime indefinido) |
| Execução | monta a transação e a melhor rota; simulador de saída antes da entrada; só envia após assinatura |
| Auditoria | registro (agent log/trade tape) e placar de acertos/erros com custos (`auditScore`) |

### Caixa de ferramentas (referência: vídeo "Regime Hunter / 8 bots / arb 15m")
1. **Regime:** HMM gaussiano de 2 estados (Baum-Welch + Viterbi, determinístico) + **expoente de Hurst** (R/S). Os dois precisam concordar (H>0,55 & HMM tendência → seguir tendência; H<0,45 & HMM lateral → reversão); senão, ficar de fora.
2. **Tamanho:** Kelly fracionado (¼) com teto rígido de **2%** da banca por operação.
3. **Guarda/veto:** spread, profundidade ±1%, tamanho vs. profundidade, divergência entre fontes.
4. **Simulador de saída:** caminha pelo livro para estimar preço/deslizamento de saída antes de deixar entrar.
5. **Escada de pontuação:** ordena candidatos pela vantagem fora da amostra depois dos custos.
6. **Arbitragem de par complementar** (`complementaryPairCheck`) e generalização para diferença entre DEXs na mesma rede (`arbitrageCheck`): só existe se o ganho superar taxas das duas pernas + Vertal + deslizamento + gás.
7. **Agent log / trade tape** alimentando a Auditoria (`trade_events`).

## 6. Backtest honesto (prioridade pedida)

- Custos **sempre**: Vertal 10 bps + DEX 30 bps + deslizamento 20 bps **por lado** (configurável).
- Sem olhar o futuro: decisão no fechamento *t* vale para o retorno *t → t+1*.
- Walk-forward: parâmetros escolhidos **só** no in-sample (70%); o que conta é o **out-of-sample** (30%).
- Relatório por estratégia: retorno, drawdown máximo, taxa de acerto, Sharpe, nº de operações, custos pagos, exposição.
- **Só passa** se, fora da amostra e depois dos custos: bater o buy-and-hold (que também paga custos), retorno > 0,
  ≥ 3 operações, drawdown ≤ 35%, histórico ≥ 120 barras. Reprovado = sem sinal (e a tela diz isso).
- "Previsão" de preço só como **estimativa**, rotulada, com a taxa de acerto medida fora da amostra (`directionalEstimate`).
- Estratégias: cruzamento de médias, rompimento (tendência); RSI e z-score (reversão).

## 7. Dados de mercado e chaves

- **CoinGecko**: o código lê `COINGECKO_API_KEY` (segredo avulso, se existir) ou `VERTAL_TRADE_COINGECKO_KEY` no VERTAL_GPU_CONFIG. Demo/pro detectado sozinho (mesma lógica do `market_quote`).
- **CoinMarketCap**: `COINMARKETCAP_API_KEY` / `CMC_API_KEY` (segredo avulso) ou `VERTAL_TRADE_CMC_KEY` no VERTAL_GPU_CONFIG.
- Conferido em 08/12/2026 (lista de nomes do Supabase kubovibe, via Management API, só leitura): **não existe `COINGECKO_API_KEY` nem chave da CoinMarketCap** entre os segredos das edge functions (o projeto está no teto). O `market_quote`/`marketData.ts` e o passo de sincronização no `deploy.yml` estão só no PR aberto **#160** (`feat/market-data`), não no main. Os nomes dos segredos do GitHub Actions não puderam ser listados (o app do GitHub não tem permissão para isso).
  → **Decisão do Laércio:** colocar as duas chaves no VERTAL_GPU_CONFIG como `VERTAL_TRADE_COINGECKO_KEY` e `VERTAL_TRADE_CMC_KEY` (recomendado; não ocupa segredo) — sem chave a CoinGecko pública ainda funciona com limite baixo e a CMC fica fora (o Risco avisa "fonte única").
- **Kraken** (pública, sem chave): velas e livro para gráfico, profundidade, spread e backtest.
- **Mapa de liquidações:** sem fonte grátis real → continua "indisponível" (a Fase 2 não inventa).
- **Chaves que faltam (para tirar o aviso "fonte única"):** no VERTAL_GPU_CONFIG, `VERTAL_TRADE_COINGECKO_KEY` (CoinGecko demo/pro)
  e `VERTAL_TRADE_CMC_KEY` (CoinMarketCap). Até lá: CoinGecko pública + aviso `single_price_source` do Risco.

## 8. Telas (pt-BR / en / es)

Casa do módulo = **Carteira** (Saldos e Ativos por rede, Conectar wallet Phantom/Solflare/MetaMask, Comprar/Vender).
Abas: Painel (gráfico, mercado agora, screener, livro/profundidade, sentimento, mapa de liquidações, regime, estimativa,
escada, registro dos agentes), Chat Trader, Agentes (Análise da IA), Aprovações pendentes, Histórico, Taxas, Redes,
Configurações de segurança. Visual contido (sem gradiente, números tabulares, uma cor de destaque) — regra "não parecer feito por IA".
Botão "Trade AI" no cabeçalho do Vertal Chat: não renderiza nada com `VITE_VERTAL_TRADE` desligado; a rota `/trade`
só existe com o flag e a tela ainda pede a liberação do servidor.

## 9. Banco (proposto, não aplicado)

`supabase/manual/20261209_vertal_trade_ai.sql` — **fora de `supabase/migrations/` de propósito**: a integração GitHub do
Supabase aplica em produção qualquer migração nova assim que entra no main. Tabelas: `trade_users`, `trade_wallet_links`
(carteiras não-EVM; a EVM continua em `vertal_wallet_connections`), `supported_chains`, `supported_assets`, `market_quotes`,
`trade_proposals`, `trade_approvals`, `trade_transactions` (hash único = anti-replay), `trade_events`, `trade_fees`
(checagem: taxa 0 quando falhou), `portfolio_snapshots`, `risk_assessments`, `security_events`, `provider_registry`.
Dinheiro em unidades-base `numeric(78,0)` e USD `numeric(20,8)`. RLS em tudo: cliente só lê as próprias linhas; escrita só service role.
Nenhum nome colide com tabela existente (conferido em produção, só leitura). Sem as tabelas, a API responde `migration_pending`.

## 10. Segurança

Sem chave/semente no backend (recusa automática + `security_events`); validação completa da transação na rede antes de registrar;
simulação antes de assinar; idempotência (chave por pedido) e anti-replay (nonce de aprovação de uso único + hash único);
limites por usuário (rechecados na aprovação); RLS; trilha de auditoria (`trade_events`); **kill switch** (`VERTAL_TRADE_KILL_SWITCH`).
Allowlist só com a conta dele; `"*"` ignorado. Mainnet bloqueada em dois níveis.

## 11. Polymarket

- **Dados (só leitura):** `VERTAL_TRADE_POLYMARKET_DATA` (desligado) — odds públicas BTC/ETH/SOL "up or down" (Gamma API) como sinal do Sentimento/Estratégia. Nunca ordem.
- **Venue (desligada, nunca ligada neste PR):** `VERTAL_TRADE_POLYMARKET` (servidor) + `VITE_VERTAL_TRADE_POLYMARKET` (front), código em `src/lib/vertalTrade/polymarketVenue.ts` e `supabase/functions/_shared/vertalTrade/polymarket.ts`.
  - Para usuários em países **onde o Polymarket é permitido**. Ordem montada pelos agentes, **assinada na carteira do usuário (EIP-712) e enviada do navegador do usuário** direto ao CLOB — nunca pelos servidores da Vertal (que ficam em regiões bloqueadas).
  - **Verificação geográfica obrigatória** no endpoint oficial `https://polymarket.com/api/geoblock` antes de mostrar ou permitir qualquer ordem; falha/timeout = bloqueado. Além do `blocked`, a Vertal bloqueia **toda** jurisdição da lista oficial (sancionadas, close-only no front e na API, close-only só no front) — inclui **BR e US**. Fonte: docs.polymarket.com/developers/CLOB/geoblock (lida em 08/12/2026).
  - **Nenhuma dica de VPN ou contorno**, em lugar nenhum. Mesmo pipeline de aprovação e mesma regra de taxa.
  - **Ligar exige parecer jurídico**: a Vertal é empresa brasileira e a Res. CMN 5.298/2026 proíbe o Polymarket no Brasil. Sem teste ao vivo a partir do Brasil; os formatos do CLOB (ClobAuth L1, cabeçalhos L2, corpo da ordem) precisam ser validados por um testador em país permitido.

## 12. Opções de design (não implementadas)

- **Carteira embutida com autocustódia:** chaves geradas no navegador (WebCrypto + BIP-39), cifradas com senha/passkey do
  usuário e guardadas só no aparelho (IndexedDB); backup da frase só mostrado ao usuário; a Vertal nunca recebe a chave.
  Riscos: perda do aparelho, phishing de backup, regulação de custódia se houver qualquer recuperação pelo servidor. Fica para depois.
- **Permissões delegadas** (MetaMask Delegation / ERC-7715, sessões limitadas) — mesma nota do conector MetaMask.
- **Vertal AI Gateway** no texto do Analista: **feito na Fase 2** (`analyst.ts`, op `analyst`, flag `VERTAL_TRADE_AI_ANALYST`) — ver §14.

## 13. Jurídico

Testnet apenas. Mainnet, cobrança da taxa e qualquer abertura a outros usuários exigem parecer (Lei 14.478/2022 — prestadores de
serviços de ativos virtuais; BCB Res. 519/520/521 — autorização, governança e câmbio de VASPs; CMN Res. 5.298/2026 para Polymarket).

## 14. Fase 2 (no ar desde 09/12/2026, só a conta do Laércio)

- **Mesmo pipeline** em todas as redes: cotação → risco (veto) → simulação/pré-checagem → aprovação explícita
  (`confirm:true` + valores reconhecidos) → **a carteira do usuário assina e envia** → o servidor confere NA REDE →
  confirmação → registro. Servidor nunca assina, nunca transmite, nunca vê chave. Mainnet bloqueada em dois níveis
  (nomes `*-mainnet`/`pubnet`/nome puro da rede = 403; chainIds 1/8453/288/109 recusados no front e o RPC precisa responder
  o chainId da testnet). Taxa 0,10% calculada nos decimais de cada rede (XLM 7, CKB 8, ETH/BONE 18), registrada, **não cobrada**.
- **Ops novas:** `wallet_link` / `wallet_unlink` (`family: "stellar" | "ckb"`) — a posse é provada na rede em cada operação
  (Stellar: conta de origem + hash aprovado; CKB: todas as entradas do endereço); `analyst`.
- **Analista com IA** (`VERTAL_TRADE_AI_ANALYST`): a IA só redige os números já medidos (regime, backtest fora da amostra vs.
  buy-and-hold, estimativa com acerto medido, Fear & Greed, on-chain). Cadeia grátis-primeiro da Vertal AI Gateway (a mesma do
  `vertal-code-ai`). Texto com palavra de garantia ou ordem direta ("compre agora") é descartado; sem IA/erro = texto
  determinístico. Sempre termina com "Não é recomendação de investimento.". Sem cobrança de créditos nesta fase.
- **Banco:** `supabase/manual/20261210_vertal_trade_ai_phase2.sql` (só `trade_wallet_addresses` para `ckt1…`, que passa de 64
  caracteres). Stellar usa a `trade_wallet_links` da Fase 1. **Aplicado em produção em 09/12/2026.**
- **Ligado em 09/12/2026 (VERTAL_GPU_CONFIG, só a conta dele):** `VERTAL_TRADE_CHAIN_STELLAR/_BOBA/_SHIBARIUM/_NERVOS`,
  `VERTAL_TRADE_AI_ANALYST`, `VERTAL_TRADE_PUBLIC_SIGNALS`. Mainnet, Polymarket e dados do Polymarket continuam desligados.
  Teste ao vivo: troca REAL na SDEX da testnet Stellar ponta a ponta (propose → approve → assinatura → Horizon → report →
  confirm; tx `f600bccfec47920ec33d097c1d1a6893a34dcad0136953e5cc5245ac4fdff0a6`), Boba/Shibarium (referência + simulação ok),
  Nervos (vínculo `ckt1` + pré-checagem recusando sem saldo). JoyID segue no fluxo manual (registro npm indisponível).
- **Ainda não testado ao vivo:** Freighter real (assinatura pela extensão), JoyID real, MetaMask nas redes Boba/Puppynet.
  O encoder Stellar foi conferido ao vivo (tx real na testnet com hash idêntico); os RPCs/Horizon/indexer foram consultados ao vivo.
- **Para ligar uma rede (só a conta dele):** aplicar o SQL da Fase 2 (só para Nervos), mesclar, e pôr o flag da rede em `"true"`.

## 15. Fase 3 (no ar desde 09/12/2026, só a conta do Laércio — tudo simulado ou só leitura)

Cada recurso tem o próprio interruptor no VERTAL_GPU_CONFIG (desligado = 404 `feature_disabled`; a aba nem aparece):

| Flag | Recurso | Ops |
|---|---|---|
| `VERTAL_TRADE_PAPER` | **Paper trading** (aba *Simulado*) | `paper_status`, `paper_order`, `paper_tick`, `paper_reset` |
| `VERTAL_TRADE_BACKTEST_LAB` | **Backtest Lab** | `backtest_lab` |
| `VERTAL_TRADE_PORTFOLIO` | **Portfólio + PnL** e **histórico unificado** (CSV) | `portfolio`, `tx_history` |
| `VERTAL_TRADE_ALERTS` | **Alertas** (aba + ponto no botão "Trade AI" do Vertal Chat) | `alerts_list`, `alerts_save`, `alerts_delete`, `alerts_check` |
| `VERTAL_TRADE_SECURITY_MONITOR` | **Monitoramento de segurança** | `security_overview` |
| — | Prontidão de mainnet (só leitura) | `mainnet_readiness` |

### 15.1 Paper trading (`paper.ts`, `livePrices.ts`)
- Carteira **virtual** por usuário: US$ 10.000 fictícios (`trade_paper_accounts`), execuções em `trade_paper_fills`, sempre com
  `label = 'simulado'` (checagem no banco e rótulo na tela). "Recomeçar" abre uma conta nova (`epoch`+1) e guarda o histórico.
- **Preço justo real** = média CoinGecko × DefiLlama (`coins.llama.fi`, grátis). Fontes discordando acima de
  `VERTAL_TRADE_MAX_DIVERGENCE_BPS` = **sem execução**; sem fonte = sem execução.
- **Preço executável real**: SOL/JUP/BONK pela cotação da **Jupiter** (lite-api, mainnet, só leitura — inclui taxa do pool e impacto);
  ETH/BTC/LINK caminhando no **livro real da Kraken**; sem rota nem livro, piso conservador de 30 bps. Nunca melhor que o justo
  (mínimo 2 bps de latência).
- **Toda execução simulada paga:** taxa Vertal **0,10%** do valor negociado (fixa, `PAPER_FEE_BPS = 10`), **gás estimado**
  (Solana ≈ 0,000025 SOL; Base ≈ 0,000005 ETH — estimativas documentadas, convertidas a USD pelo preço real) e o deslizamento acima.
- **Agentes ao vivo** (`paper_tick`, no máximo 1×/min por usuário, até 3 ativos): rodam o orquestrador com dados reais; só operam
  quando há sinal que **passou na porta do backtest**; compram ¼ Kelly com **teto de 2%** do patrimônio; saem com sinal "fora" ou
  stop. Só "comprado" ou "fora" (nunca vendido a descoberto). **Nunca mexem em posição aberta pelo usuário.** Cada decisão vai
  para `trade_events` (auditoria). Teto por ordem manual = `VERTAL_TRADE_MAX_TRADE_USD`. Kill switch bloqueia ordens e rodadas.
- Rodada automática sem a tela aberta (cron) **não** foi criada: os agentes rodam quando o usuário pede ("Rodar agentes agora").

### 15.2 Backtest Lab (`backtestLab.ts`)
- OHLCV **real** de fonte pública grátis: Kraken OHLC (até 720 velas: 1 h, 4 h, 1 dia); no diário com pouco histórico, CoinGecko
  `market_chart` (365 fechamentos diários).
- Mesmo motor honesto da §6: parâmetros só no treino (50–80%, padrão 70%), resultado **fora da amostra**, custos nos dois lados
  (Vertal 10 bps fixo + pool 0–100 bps + deslizamento ≥ 20 bps), comparação com o buy-and-hold que também paga custos.
  Mostra retorno, drawdown máximo, taxa de acerto, Sharpe, nº de operações, vantagem e a curva de capital fora da amostra.
- **A porta continua:** o laboratório só deixa custos e porta **mais rígidos** (não dá para baratear deslizamento abaixo de 20 bps
  nem afrouxar operações mínimas/drawdown). Cada rodada é registrada (`trade_backtest_runs` + `trade_events`).

### 15.3 Portfólio, PnL e histórico (`portfolio.ts`, `src/lib/vertalTrade/csv.ts`)
- **Testnets (6 redes)**: saldos reais das carteiras vinculadas; o valor ao lado é só a referência da mainnet, rotulado
  "testnet — sem valor real"; estatísticas de operações (confirmadas/falhas/canceladas, volume, taxas registradas e não cobradas).
- **Conta simulada**: patrimônio marcado a mercado, PnL realizado/não realizado, taxas e gás pagos.
- As duas contas **nunca são somadas**. Histórico unificado (testnet `tp_…` + simulado `pf_…`, ids únicos, mais recente primeiro)
  com **exportação CSV** no navegador (RFC 4180, UTF-8 com BOM, proteção contra injeção de fórmula).

### 15.4 Alertas no Vertal Chat (`alerts.ts`, `src/lib/vertalTrade/alertsClient.ts`)
- Tipos: **preço** (acima/abaixo), **regime** (avisa na mudança para tendência/reversão/aleatório), **risco** (divergência entre
  fontes, spread do livro, Medo & Ganância). Até 20 por usuário; o mesmo alerta avisa no máximo 1×/hora.
- **Só aviso** (`action = 'notify_only'`, checagem no banco): nenhum alerta cria proposta, aprova, assina ou envia. O cliente do
  chat só chama `status` e `alerts_check` (teste confere). No Vertal Chat aparece um número no botão "Trade AI" com os avisos novos
  (checagem a cada 10 min com a aba visível); a mensagem termina com "Só um aviso — nada foi executado."

### 15.5 Monitoramento de segurança
`security_events` do usuário (24 h / 7 dias / críticos), limites e uso do dia, estado do kill switch, **auditoria dos agentes**
(`agents_run`, `analyst_run`, `risk_veto`, `paper_*`, `backtest_lab_run`, `tx_mismatch`…) e o checklist da §16.

### 15.6 Banco (proposto, NÃO aplicado)
`supabase/manual/20261211_vertal_trade_ai_phase3.sql`: `trade_paper_accounts`, `trade_paper_fills`, `trade_alerts`,
`trade_alert_notifications`, `trade_backtest_runs`. Só `create … if not exists`, RLS (cliente só lê as próprias linhas; escrita só
service role), `anon` sem acesso. Nomes conferidos em produção em 09/12/2026 (nenhuma colisão). Sem as tabelas, a API responde
`migration_pending` e nada quebra.

### 15.7 Para ligar (só a conta dele)
1. Mesclar o PR. 2. Aplicar o SQL acima. 3. No VERTAL_GPU_CONFIG, pôr em `"true"` os flags desejados da tabela acima.
Não há segredo novo, função nova nem cobrança.

## 16. Mainnet — checklist do que o jurídico precisa aprovar (código de prontidão, mainnet continua BLOQUEADA)

`mainnetReadiness.ts` (atrás de `VERTAL_TRADE_MAINNET`, que continua **desligado**). Mesmo com o flag ligado e todos os itens
marcados (`VERTAL_TRADE_LEGAL_OK_<ID>="true"`), **a execução em mainnet não existe nesta fase** (`executionAllowed: false`,
`MAINNET_EXECUTION_IMPLEMENTED = false`) e o `propose` continua respondendo 403. Liberar exige outra fase de código e revisão.

| ID | Área | Base | O que precisa ser aprovado/feito |
|---|---|---|---|
| `VASP_CLASSIFICATION` | Jurídico | Lei 14.478/2022 (marco legal dos ativos virtuais) | Parecer: carteira não custodial + agentes + taxa de 0,10% é ou não "prestadora de serviços de ativos virtuais" |
| `BCB_AUTHORIZATION` | Regulatório | Resoluções BCB 519, 520 e 521 (autorização, funcionamento e câmbio das prestadoras) | Autorização do Banco Central ou enquadramento fora do regime; capital, governança, prazos |
| `CVM_SIGNALS` | Regulatório | Lei 6.385/1976; Res. CVM 19/2021 e 20/2021; Parecer de Orientação CVM 40/2022 | Sinais dos agentes não podem ser recomendação individualizada/análise sem registro; textos e avisos aprovados |
| `AML_KYC` | Regulatório | Lei 9.613/1998; Res. BCB 520; Lei 14.478/2022 | Política de PLD/FT, KYC proporcional, monitoramento e comunicação ao COAF |
| `CONSUMER_TERMS` | Jurídico | CDC (Lei 8.078/1990); Marco Civil (Lei 12.965/2014) | Termos e aviso de risco (perda total possível, sem promessa de retorno); taxa clara antes de cada operação |
| `LGPD` | Jurídico | Lei 13.709/2018 | Base legal e RIPD para endereços, histórico e logs; retenção |
| `TAX` | Tributário | IN RFB 1.888/2019; enquadramento da empresa | Obrigações acessórias; regime compatível com a receita da taxa (o MEI pode não comportar) |
| `SECURITY_AUDIT` | Segurança | OWASP ASVS; auditoria externa | Auditoria do pipeline de aprovação/assinatura, pentest, adaptadores mainnet, resposta a incidentes |
| `OPS_LIMITS` | Operação | Política interna | Limites de mainnet por usuário, kill switch testado, monitoramento 24×7, procedimento de suspensão |

Polymarket continua fora (Res. CMN 5.298/2026; §11). Cobrança da taxa e abertura a outros usuários também dependem deste checklist.


## 17. Fase 4 (no ar desde 09/12/2026, só a conta do Laércio — nada de dinheiro real)

**Ligada em 09/12/2026 (OK do Laércio 10:52):** SQL `20261212_vertal_trade_ai_phase4.sql` aplicado (só `trade_track_record`,
RLS, sem colisão); os 7 flags abaixo em `"true"` no `VERTAL_GPU_CONFIG` (allowlist inalterada, só a conta dele; mainnet e
Polymarket desligados; segredos continuam 107). Smoke em produção: ver o log do dia.

Cada recurso tem o próprio interruptor em `VERTAL_GPU_CONFIG` (padrão: desligado). Nenhum cria proposta sozinho, aprova,
assina ou transmite. Mainnet continua 403; Polymarket continua desligado; nenhuma taxa é cobrada.

| Flag | O que liga | Fontes (públicas, grátis, sem chave) |
|---|---|---|
| `VERTAL_TRADE_ROBUSTNESS_LAB` | aba **Robustez**: walk-forward ancorado (3–8 janelas), vários ativos × períodos (até 6 séries), sensibilidade de parâmetros, Monte Carlo das operações (semente fixa), Sharpe deflacionado | Kraken OHLC (CoinGecko no diário curto) |
| `VERTAL_TRADE_LIQUIDATIONS` | aba **Mercado ao vivo** → liquidações EXECUTADAS por faixa de preço (longs × shorts) + OI/funding | OKX `public/liquidation-orders` + `public/instruments`; Hyperliquid `metaAndAssetCtxs` |
| `VERTAL_TRADE_SENTIMENT` | sentimento por léxico pt/en/es, com fontes, horários e links | Reddit JSON público; prévias públicas `t.me/s/<canal>` (cointelegraph, WatcherGuru, CoinDeskGlobal, the_block_crypto) |
| `VERTAL_TRADE_ONCHAIN_FLOWS` | grandes transferências USDC/WETH na Base; carteiras quentes de corretoras na Solana (entrada/saída); profundidade real | RPC público Base (publicnode → mainnet.base.org) e Solana; cotação Jupiter; DexScreener |
| `VERTAL_TRADE_CHAT` | **Trade Chat** na aba Chat: texto pt/en/es → rascunho → (clique) op `propose` | Vertal AI Gateway (mesma cadeia grátis-primeiro); reserva: regras |
| `VERTAL_TRADE_TRACK_RECORD` | aba **Histórico verificável**: cadeia de hashes do paper + testnet, exportável (JSON/CSV) | banco (`trade_track_record`) |
| `VERTAL_TRADE_PRICE_FALLBACK` | preço de reserva quando CoinGecko/CMC não respondem (ex.: Base sem chave) | DefiLlama `coins.llama.fi` + Kraken `Ticker` |

**Porta robusta (mais rígida que a da Fase 1/3; só pode endurecer):** a estratégia passa só se, nas janelas walk-forward,
(1) bater o buy-and-hold depois dos custos em ≥ 60% das janelas, (2) o retorno composto das janelas for maior que o do
buy-and-hold composto e maior que zero, (3) a probabilidade do Sharpe deflacionado (Bailey & López de Prado 2014, com N =
estratégias × parâmetros testados) for ≥ 90%, (4) a queda máxima no p95 do Monte Carlo for ≤ 45%, (5) houver ≥ 6 operações
e (6) ≥ 50% dos parâmetros da grade também baterem o buy-and-hold. Entre séries, "robusta" = passou em ≥ 2/3 das séries.
O retorno por operação do Monte Carlo paga entrada **e** saída. Medido ao vivo (09/12/2026, velas Kraken): nenhuma das 4
estratégias passou em SOL/ETH 1d nem BTC 4h — a resposta honesta é "sem sinal".

**Liquidações:** é o que JÁ aconteceu (preço de falência, lado, tamanho em USD = contratos × ctVal × preço), não previsão.
Binance (451) e Bybit (403) não respondem da nossa infraestrutura. Sem OKX → "indisponível".

**Sentimento:** medida grosseira, rotulada. Reddit costuma recusar IP de datacenter (403) → "indisponível". X exige API
paga, CryptoPanic exige chave → sempre "indisponível".

**Fluxos on-chain:** rótulos de corretora vêm de Arkham/Solscan/Codex e podem estar errados (a tela diz isso).

**Trade Chat:** o servidor recusa antes da IA: mainnet/dinheiro real (403), alavancagem/short/futuros/automático/chave
(422). A IA só devolve JSON; o servidor valida rede, lado, ativo, quantidade e deslizamento (10–100 bps) contra a lista
fechada das 6 testnets. A resposta é `proposalCreated:false`; só o clique "Criar proposta" chama o op `propose`
(risco, simulação, aprovação explícita e assinatura na carteira do usuário). A IA nunca assina.

**Histórico verificável:** `hash = SHA-256(prev_hash | seq | kind | ref_id | at | JSON canônico do payload)`, gênese
`0×64`. Entram execuções simuladas e operações de testnet **confirmadas ou que falharam**. Cada anexo grava a ponta no
log de auditoria (`trade_events`, passo `track_record_append`). Qualquer pessoa confere o arquivo exportado. Os números
são registro do passado (`past_records_not_a_promise`), nunca promessa.

**SQL (não aplicado):** `supabase/manual/20261212_vertal_trade_ai_phase4.sql` — só `trade_track_record` (RLS: o dono só
lê; escrita só service role; `at`/hashes como texto para o hash não mudar). O laboratório reaproveita
`trade_backtest_runs` com `settings.kind = "robustness"`.

**Ligar (só a conta do Laércio, depois do OK):** aplicar o SQL; no `VERTAL_GPU_CONFIG` pôr `"true"` nos flags desejados
(backup antes). Desligar: `"false"` ou apagar a chave.

## 18. Documentação pública (SEO)

Páginas estáticas `/docs/trade-ai` (en, x-default), `/docs/trade-ai-cripto` (pt-BR) e `/es/docs/trade-ai-cripto` (es),
com TechArticle + FAQPage + BreadcrumbList, hreflang e sitemap; seção "Vertal Trade AI" em `/docs`. Textos em
`src/config/tradeAiDocs.ts` (sem nomes de flags, chaves ou ids), páginas geradas por `vite-plugins/tradeAiDocs.ts`.
Selo fixo "Beta privado / em testes" até o módulo abrir para todas as contas. Desde 09/12/2026 os recursos da Fase 4
aparecem como disponíveis no beta privado (seção "Novo no beta privado"); "Em breve" lista só o que está em construção. Interruptor das páginas: `VERTAL_TRADE_AI_SEO=false`.

## 19. Fase 5 (no ar desde 09/12/2026, só a conta do Laércio: limites, métricas, console de beta, tutorial, mobile; avisos por e-mail e agentes agendados seguem DESLIGADOS)

Endurecimento + preparação do beta. Cada recurso tem o **próprio** interruptor no `VERTAL_GPU_CONFIG` (padrão: desligado).
Com todos desligados o comportamento é exatamente o de antes (o núcleo `handleTradeAiCore` é o mesmo; a entrada
`handleTradeAi` só acrescenta o que os flags ligam). Nenhum recurso cria proposta sozinho, aprova, assina ou transmite.
Mainnet continua 403, Polymarket desligado, nenhuma taxa cobrada, ninguém novo liberado.

| Flag | O que liga | Onde |
|---|---|---|
| `VERTAL_TRADE_RATE_LIMITS` | limite por usuário **e por op** (janela de 60 s; ex.: propose/approve 6, robustness_lab 2, padrão 60) → `429 rate_limited` com `retryAfterMs` | `phase5.ts` (`RATE_LIMITS`), tabela `trade_rate_limits` + função `trade_rate_hit` (upsert atômico, só service role). Sem tabela = segue (os tetos de valor/dia/contagem continuam) |
| `VERTAL_TRADE_METRICS` | latência, status, erro (`exception:<Tipo>` nas exceções) e **fontes externas que falharam** (host:status) por chamada; resumo p50/p95, taxa de erro, fontes e aprovações 24 h/7 d | `trade_metrics`; op `metrics_overview`; `security_overview` ganha `metrics`; painel na aba Monitoramento |
| `VERTAL_TRADE_ADMIN_CONSOLE` | aba **Beta** só para `is_admin`: acrescentar/bloquear contas, limites por usuário (**só apertam** os globais), observação; **toda mudança auditada** (antes/depois, quem, quando) | ops `admin_beta_list/_save`, `admin_audit_list`; tabelas `trade_beta_access` e `trade_admin_audit` (cliente não lê nada). A lista `VERTAL_TRADE_USER_IDS` continua sendo a raiz (409 para mexer nela pelo console). Criar registro sem status = **bloqueado**. Ninguém foi adicionado |
| `VERTAL_TRADE_ONBOARDING` | tutorial em 5 passos (pt/en/es): não custódia, aprovação, testnet/paper, risco, faucets **oficiais** | ops `onboarding_status/_complete`; `trade_onboarding` |
| `VERTAL_TRADE_ALERT_NOTIFY` (+ sub-flag `VERTAL_TRADE_ALERT_EMAIL`) | preferências de aviso (no app, notificação do navegador com o /trade aberto, e-mail opcional). E-mail pelo Resend que já existe (`RESEND_API_KEY`, remetente vertalrun.com), **só aviso**, opt-in, máx. 1–5/dia (padrão 3), 1 h por alerta, 3 por rodada, idempotência por aviso | ops `notify_prefs_get/_save`; `trade_notify_prefs`, `trade_notify_log`; envio depois do `alerts_check` |
| `VERTAL_TRADE_SCHEDULED_PAPER` | agentes do paper em horário agendado (1 h / 4 h / 12 h / 1 dia; até 3 ativos), **opt-in por usuário, só a conta simulada** (op `paper_tick` de sempre; nunca mexe em posição aberta pelo usuário) | ops `paper_schedule_get/_save`; `trade_paper_schedules` (compare-and-set em `next_run_at`); disparo `POST vertal-code-ai?app=trade_cron` com `x-vertal-trade-cron` = `VERTAL_TRADE_CRON_KEY` (≥ 32 caracteres, dentro do `VERTAL_GPU_CONFIG`, **nenhum segredo novo**). Kill switch para tudo. O job do pg_cron está **comentado** no SQL (passo opcional) |
| `VERTAL_TRADE_MOBILE_UI` | acabamento mobile (Android/PWA) do /trade e da Carteira: barra de abas fixa e translúcida com encaixe, aba ativa centralizada, alvos de 44 px, campos de 16 px (sem zoom), área segura da barra de gestos | `src/lib/vertalTrade/mobile.ts` (CSS escopado em `[data-vt-mobile]`) |

**Correção do Trade Chat (achado no smoke da Fase 4):** "compra 5 USDC de ETH" virava "comprar USDC pagando 5 ETH". Agora,
se o número vier colado a outro símbolo (na compra a quantidade é do que se paga; na venda, do ativo vendido), o servidor
responde `422 ambiguous_amount` e pede para reescrever — vale para a IA e para as regras (`amountUnitMismatch`).

**Testes:** `vertal-trade-phase5.test.ts` (flags, limites, métricas, console, tutorial, avisos, agendamento, cron, Trade
Chat), `vertal-trade-fuzz.test.ts` (600 corpos hostis com semente fixa contra todas as ops; nunca lança, só status
conhecidos, nada fora de testnet, sem eco de chave; outra conta sempre 404), `vertal-trade-rls.test.ts` (RLS de todas as
tabelas trade_* das 5 fases no SQL), `vertal-trade-phase5-front.test.tsx`. Workflow `.github/workflows/trade-ai-security.yml`
(testes do Trade AI + procura de semente/chave nos arquivos do módulo + `npm audit` de produção, só relata).

**RLS ao vivo (09/12/2026):** `scripts/trade-rls-live-check.mjs` (anon e outra conta pela API) e
`scripts/trade-rls-live-check.sql` (catálogo). As 14 tabelas em produção: RLS ligado, anon 401, outra conta 0 linhas,
nenhuma política de escrita. Defesa em profundidade opcional: `supabase/manual/20261213b_vertal_trade_ai_harden_grants.sql`
tira o privilégio de escrita do `authenticated` nas 13 tabelas antigas (o RLS já barra; o front não grava nelas).

**SQL (não aplicado):** `supabase/manual/20261213_vertal_trade_ai_phase5.sql` — 8 tabelas novas + 2 funções (só service
role), tudo aditivo; conferido pelo Postgres de produção numa transação desfeita (`rollback`).

**Conformidade (só documentos, RASCUNHO PARA ADVOGADO):** `docs/trade-ai/compliance/` — fluxo KYC/AML, termos de uso e
divulgação de riscos. Nada disso está publicado nem implementado.

**Ligar (depois do OK, só a conta do Laércio):** aplicar o SQL; `"true"` nos flags desejados (backup antes). Para os
agentes agendados: também `VERTAL_TRADE_CRON_KEY` + mesma chave no Vault (`vertal_trade_cron_key`) + o job do pg_cron do
passo opcional. Desligar: `"false"` ou apagar a chave. Observação: quem o console liberar também precisa passar pelo
portão do VERTAL Code AI (`isVcaUserAllowed`) para chegar à ação `trade_ai`.


## 20. Fase 6 (PR rascunho — tudo desligado por padrão, só testnet/paper, nada de dinheiro real)

Cada recurso tem o PRÓPRIO flag dentro do `VERTAL_GPU_CONFIG` (nenhum segredo novo no Supabase). Com tudo desligado, nada muda.
Nenhuma op nova aprova, assina ou envia sozinha; a troca na devnet é assinada pela carteira do usuário.

| Flag | Op(s) | O que faz |
|---|---|---|
| `VERTAL_TRADE_AI_ANALYST_V2` | `analyst_v2` | Analista pela Vertal AI Gateway com fontes numeradas `[n]` (nome + endereço público). A IA tem de citar ao menos uma fonte válida; duas tentativas; se falhar, volta o texto automático com rótulo visível ("Texto automático: a IA não respondeu agora") — nunca disfarçado de IA. Sem promessa, sem "compre/venda". |
| `VERTAL_TRADE_LAB_V2` | `lab_v2` | Laboratório v2: `bollinger_revert` (reversão à média), `trend_vol` (tendência + filtro de volatilidade), `mtf_trend` (multi-período, só velas maiores já fechadas), `dca`. BTC/ETH/SOL/XLM/CKB em 1 h/4 h/1 d (até 4 séries). Walk-forward em 4 janelas (parâmetro só no treino) + trecho final (20%) que nenhuma escolha viu. Porta: ganhar do buy-and-hold depois de taxas + deslizamento no walk-forward (≥ 3 de 4 janelas e no composto) E no trecho final, retorno final > 0, ≥ 6 operações, drawdown ≤ 40%, e estatística t do retorno excedente por vela ≥ 2,0. DCA aparece só como comparação (nunca vira sinal: ganhar do aporte único numa queda não é vantagem). Senão: "sem sinal". Em 80 passeios aleatórios sintéticos a porta final deixou passar 0 (sem a exigência de t e com DCA contando, passavam 10 de 60); uma série com padrão real (senoide + ruído, 2.000 velas) passa. Teste ao vivo em 09/12/2026 (Binance, 999 velas): BTC 1d, ETH 4h, SOL 1d, XLM 1d, CKB 1d → todos "sem sinal". |
| `VERTAL_TRADE_RISK_ANALYTICS` | `risk_analytics` | Risco da carteira simulada + saldos de testnet (só leitura): volatilidade anual, VaR/CVaR históricos de 1 dia (95/99%), drawdown com os pesos de hoje, correlação, avisos (um ativo > 50%, HHI > 0,4, par com correlação ≥ 0,8 e ambos ≥ 20%). Rótulo: medidas do passado, não previsão. Token de teste sem preço de referência fica fora e é listado. |
| `VERTAL_TRADE_LEADERBOARD` | `agent_leaderboard` | Ranking dos agentes no paper a partir da cadeia de hashes da Fase 4. Só ranqueia se a cadeia confere e com ≥ 10 operações fechadas; manuais ficam numa linha separada; mostra a ponta da cadeia e os `seq` de cada agente. |
| `VERTAL_TRADE_SOLANA_DEVNET_SWAP` | `devnet_swap_quote`, `devnet_swap_build`, `devnet_swap_report` | Troca REAL na devnet no pool Orca Whirlpool SOL/devUSDC (`3KBZiL2g8C7tiJ32hTv5v3KM7aK9htpqTw4cTXz1HvPt`, programa `whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc`). O servidor lê o pool, cota dentro do tick atual (recusa se sair do tick), monta a transação SEM assinatura (wSOL temporário → swap com piso mínimo → fecha a conta), simula na devnet e devolve para a carteira vinculada assinar e enviar. `devnet_swap_report` confere na devnet (assinada pelo dono, pool certo, sem erro) e registra na auditoria. Teto 0,5 SOL de devnet; respeita o kill switch. |
| `VERTAL_TRADE_DATA_SOURCES_V2` | `data_sources_health` (+ `security_overview.sourceHealth`) | Velas de Binance (espelho público `data-api.binance.vision`), Kraken e Coinbase, nessa ordem de reserva (só as que listam o ativo/intervalo; CKB só na Binance; Coinbase sem 4 h). Vela ainda aberta sempre fora. Saúde de cada tentativa (ok, ms, velas, erro) e conferência entre fontes na MESMA vela. |

Limites por minuto (Fase 5) já cobrem as ops novas: `lab_v2` 2, `analyst_v2` 6, `risk_analytics` 6, `agent_leaderboard` 10, `devnet_swap_quote` 20, `devnet_swap_build` 6, `devnet_swap_report` 10, `data_sources_health` 6.

**Banco:** a Fase 6 não precisa de tabela nova (usa os eventos de auditoria e o histórico verificável que já existem). Nenhum SQL para aplicar.

**Troca na devnet — o que foi provado e o que falta.** Em 09/12/2026 a transação montada por `buildSwapTx` foi SIMULADA na devnet contra o programa real da Orca, com uma conta da devnet que tem SOL como dona (sem assinatura, `sigVerify:false`): sucesso, 47.547 unidades de computação, saída de 223.039 devUSDC-base para 0,01 SOL (nossa estimativa 224.063, piso 221.822 com 1%). O ENVIO de verdade depende de uma carteira com SOL de devnet: o faucet por RPC da devnet está fechado (erro 410, "use faucet.solana.com") e o faucet web pede login no GitHub. Como a Vertal nunca guarda chave, o envio real fica para o Laércio fazer com a Phantom/Solflare dele em devnet, com o flag ligado só na conta dele.

**Para ligar (só a conta dele, depois do OK):** pôr `"true"` no(s) flag(s) acima dentro do `VERTAL_GPU_CONFIG` (backup antes). Mainnet, Polymarket e cobrança de taxa continuam desligados.

## Fase 8 (rascunho; tudo desligado; só testnet)

Cada recurso com o PRÓPRIO flag no `VERTAL_GPU_CONFIG` (todos desligados por padrão). Nenhuma tabela nova (usa as da Fase 1 e a
`trade_fee_receipts` da Fase 7). Nunca chave privada nem semente; mainnet continua impossível.

| Flag | O que liga |
|---|---|
| `VERTAL_TRADE_HUMAN_REASONS` | proposta recusada na página /trade mostra o motivo em palavras simples (pt/en/es), mesma lógica da extensão (`src/lib/vertalTrade/humanReasons.ts`); o código cru fica só em `data-code` |
| `VERTAL_TRADE_WALLET_GUIDE` | guia de vínculo (Phantom/Solflare devnet, MetaMask Base Sepolia, Freighter) com checklist e "falta SOL/ETH de teste para a taxa" + links de faucet oficiais |
| `VERTAL_TRADE_MANTLE_FEE_LEG` | taxa 0,10% na MESMA transação na Mantle Sepolia (FusionX, SwapRouter v1): multicall troca→roteador + `sweepTokenWithFee` (compra) / `unwrapWETH9WithFee` (venda). A taxa sai da SAÍDA (`basis: "output_bips"`); funções conferidas por `eth_call` no roteador 0x9425…6307 em 09/12/2026 |
| `VERTAL_TRADE_UNIFIED_HISTORY` | ops `history_unified`, `history_unified_csv`, `history_integrity` (até 10 tx por vez: registro × rede = ok/mismatch/behind/pending/not_found/unverifiable) |
| `VERTAL_TRADE_APPROVALS_V2` | ops `allowances` (allowance da carteira EVM ligada para roteadores conhecidos + Permit2 + até 5 contratos informados) e `revoke_propose` (approve(spender, 0) SEM assinatura; a MetaMask assina) |
| `VERTAL_TRADE_SUSPICIOUS_CONTRACTS` | aviso de contrato em lista pública (ScamSniffer `scam-database`, cache 6 h); lista fora do ar = "indisponível", nunca "seguro" |

Limites honestos: Polygon Amoy e Linea Sepolia continuam com preço de REFERÊNCIA + transação de teste (nenhuma DEX de teste
com liquidez documentada nessas redes em 09/12/2026). A lista ScamSniffer é quase toda de endereços de mainnet: na testnet um
acerto é raro. A conciliação da taxa da Mantle (Fase 7) ainda não lê a perna v1 (recibo fica "não dá para provar").
A revogação não é bloqueada pelo botão de emergência (é uma ação de segurança do próprio usuário).
