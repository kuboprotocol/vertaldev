# Vertal Trade AI — Fase 1 (no ar, só a conta do Laércio) + Fase 2 (rascunho)

> Carteira + agentes + tudo isso em cima. Módulo dentro do Vertal Chat (`/trade`).
> **Fase 1** (PR #528, merge c2215125; front #530; correção do `report` #535): **ligada em 09/12/2026 só para a conta do
> Laércio**, SQL aplicado, testnet apenas, taxa calculada e não cobrada. **Fase 2** (Stellar, Boba, Nervos, Shibarium,
> analista com IA, sinais públicos): PR rascunho, cada rede atrás do seu próprio flag desligado — ver §14.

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

## 14. Fase 2 (PR rascunho — nada ligado)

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
  caracteres). Stellar usa a `trade_wallet_links` da Fase 1. **Não aplicado.**
- **Ainda não testado ao vivo:** Freighter real (assinatura pela extensão), JoyID real, MetaMask nas redes Boba/Puppynet.
  O encoder Stellar foi conferido ao vivo (tx real na testnet com hash idêntico); os RPCs/Horizon/indexer foram consultados ao vivo.
- **Para ligar uma rede (só a conta dele):** aplicar o SQL da Fase 2 (só para Nervos), mesclar, e pôr o flag da rede em `"true"`.
