# "Compro o domínio pra você" — Vertal Chat, Vibe Code e /builder

Pedido do Laércio (05/12/2026 13:59 e 14:02): no Vibe Code ele pediu "compra o domínio da SunKAI" e recebeu só o passo a
passo. Agora o agente age como o Hark: confere o nome e o preço de verdade, sugere **uma** opção ("eu compro pra você") e
mantém o guia ("Comprar domínio →", PR #379) como alternativa. Se o cliente quiser, mostra o cartão do pedido e só cobra
quando ele toca em **Aprovar**.

**Desligado por padrão.** Com a flag ligada e `USER_IDS` vazio, só a conta do Laércio. Cobrança e registro **reais** têm uma
flag separada (`VERTAL_DOMAIN_BUY_LIVE`), também desligada: até lá tudo roda em **modo teste** (nada é cobrado nem registrado,
e o cartão do pedido diz isso).

## Como fica para o cliente

1. **Pedido** ("compra o domínio da SunKAI", "quero comprar sunkai.com"): resposta curta, sem chamar modelo nem gastar crédito
   extra. Primeiro a resposta (livre? preço do 1º ano e da renovação; se ocupado, até 3 variações livres), depois **uma**
   sugestão e, no fim, o guia:

   > **sunkai.com.br** já tem dono.
   >
   > Livres agora: **sunkai.com** (R$ 82,00), **sunkai.app** (R$ 109,00), **sunkai.dev** (R$ 94,00).
   >
   > Sugiro **sunkai.com**: eu compro pra você agora. Toque em **Comprar pra mim** e aprove no cartão do pedido; nada é
   > cobrado antes disso.
   >
   > Se preferir comprar você mesmo: [Comprar domínio →](https://vertal.dev/domains?tab=buy&domain=sunkai.com)

   Logo abaixo aparece o cartão com as opções (a sugerida marcada), o botão **Comprar pra mim** e o link do guia.
2. **Sem cartão salvo**: o cartão vira o **formulário seguro do cartão** (Stripe Payment Element, o mesmo do Vertal Vibe Pay).
   O número vai direto para o Stripe e fica salvo no cofre de cartões do Vertal Dev para a próxima vez
   (`wallet` → `card-setup` / `card-attach`, tabela `wallet_payment_methods`). Ao salvar, o fluxo **segue sozinho** para o
   cartão do pedido (não recomeça). O número nunca passa pelo chat, pelo modelo nem pelo nosso servidor.
3. **Dados do titular** (só quando o registrador exige — .br pede CPF/CNPJ e endereço): um formulário curto com os campos que
   faltam; grava no Customer do Stripe do cliente (nome, telefone, endereço, CPF/CNPJ como tax id). O titular é sempre o cliente.
4. **Cartão do pedido**: domínio · 1 ano · **Total** na moeda do **país** do cliente (R$, €, ¥, MX$…; ver "Moeda do cliente") · Renovação (valor/ano,
   renovação automática desligada) · Titular (nome · e-mail confirmado) · Cartão (bandeira •••• final) · **Aprovar** / Cancelar.
5. **Aprovar** → cobra o cartão salvo (off_session) → **depois** registra no parceiro → uma linha:
   "Pronto: **sunkai.com** é seu. Cobrei R$ 82,00 no Visa •••• 4242." + o próximo passo natural:
   **Apontar para o projeto** (manda "Aponta meu domínio sunkai.com para o meu projeto SunKAI", que cai nas ferramentas de
   DNS dos ns1/ns2.vertal.app quando elas estão ligadas — PR #417/#419).
6. Banco pediu autenticação (3DS): o cartão abre a confirmação do banco e continua sozinho depois.
7. "compre" / "pode comprar" digitado depois da oferta abre direto o cartão do pedido. No Vibe Code, um "sim" digitado **não
   cobra**: reabre o cartão e pede o toque em Aprovar (regra do Laércio às 14:02: só cobra no toque).

| Superfície | Onde | O que aparece |
| --- | --- | --- |
| Vertal Chat | creative-router, 1ª rodada (antes do modelo) | resposta + ação `domain_buy` → cartão abaixo da conversa |
| Vibe Code | vibe-code-agent, antes do loop do agente | resposta + passo `kind:"domain_buy"` gravado na mensagem → cartão na mensagem |
| /builder | generate-code (antes do atalho do PR #380) | resposta em texto com **Comprar pra mim →** (abre o cartão no Vertal Chat via `/creative/chat?buy_domain=`) e o guia |
| VERTAL Code AI (API) | `vertal-code-ai` `{action:"domain_buy", op}` | mesmas operações; cobra só com `approved:true` (ou "sim" digitado com `VERTAL_DOMAIN_BUY_CODE_TYPED_YES`) |

Pedido delegado do Vertal Chat ao Vibe Code não entra (o chat cuida do domínio). "Cria um app de busca de domínios" continua
construindo o app. Com a flag desligada, chat, Vibe Code e builder ficam **exatamente** como antes (testes de regressão).

## Moeda do cliente (regra do Laércio, 05/12/2026 14:36)

Preço no cartão do pedido e cobrança no Stripe saem na moeda do **país** do cliente — R$ no Brasil, € em Portugal, ¥ no
Japão, MX$ no México, AR$ na Argentina, £ no Reino Unido, ₹ na Índia… O **idioma não decide a moeda** (pt + Portugal = €;
en + cartão brasileiro = R$). Código: `supabase/functions/_shared/vertalDomainBuy/currency.ts` e `fx.ts`.

1. **País**, nesta ordem: país do cartão salvo (`wallet_payment_methods.card_country`; sem ela, Stripe PaymentMethod
   `card.country`) → país do cliente (Stripe Customer `address`/`shipping`, depois o país de cobrança do cartão) → país do
   pedido (cabeçalho `cf-ipcountry`; `XX`/`T1` ignorados) → sem país = **US$**.
2. **Moeda do país** (tabela ISO 3166 → ISO 4217). Cartão emitido no Brasil é sempre cobrado em BRL (regra do Stripe).
3. **A conta Stripe da Vertal Company (BR) aceita a moeda?** Lista "supported presentment currencies" do Stripe para o
   Brasil (docs.stripe.com/currencies, lida em 05/12/2026). Não aceita → US$ e o cartão do pedido avisa
   ("Cobrança em dólar (US$): o pagamento da Vertal ainda não aceita KWD."). Caem em US$ hoje: **BHD, JOD, KWD, OMR, TND**
   (as de 3 casas), **VES, CUP, IRR, KPW, SYP, SDG, SSP, LYD, IQD, GHS, ERN, MRU, STN, TMT, BTN** e qualquer país fora da tabela.
4. **Câmbio real no servidor**: open.er-api.com (≈160 moedas) → reserva api.frankfurter.dev (BCE) → reserva
   `VERTAL_DOMAIN_BUY_USD_<MOEDA>`. Cache de 1 h por instância. Sem cotação nenhuma → US$ com aviso.
5. **Conversão**: preço em US$ × câmbio × (1 + 3% de folga), arredondado para cima à unidade inteira (R$ 81,00; ¥ 2.163;
   14,00 €). Casas do Stripe respeitadas: JPY/KRW/CLP/VND… sem casas; ISK/UGX com 2 casas só em inteiros; 3 casas (KWD…) com
   final 0. Mínimo do Stripe por moeda (e nunca abaixo de US$ 0,50) → se não atingir, US$ com aviso.
6. **Travado no selo**: moeda, valor, câmbio efetivo, fonte e país vão no selo do pedido (AES-GCM, 10 min). O que o cliente
   vê é o que é cobrado, mesmo se o câmbio mudar entre o cartão e o "Aprovar". A conferência de preço e os **tetos continuam
   em US$** (`amount_usd_cents`).
7. **Formato**: `Intl.NumberFormat` no locale do cliente (o do navegador quando bate com o idioma da conversa; senão
   idioma + país, ex.: pt-PT, es-MX).
8. **Estorno**: devolve o PaymentIntent inteiro → sai na mesma moeda da cobrança. A metadata do PaymentIntent guarda
   `usd_cents`, `fx_rate`, `fx_source` e `country`.

Com a flag desligada nada muda (as funções nem leem o país).

## Segurança

- Nada é cobrado sem `approved: true` (o toque em Aprovar). O servidor confere de novo, na hora de cobrar: o selo, o cartão
  (o mesmo do pedido), o preço (subiu mais que US$ 0,50 → prepara de novo, nada cobrado), os tetos e o titular.
- **Selo** do pedido (AES-GCM, 10 min): prende usuário + superfície + domínio + anos + preço + moeda + cartão. Outra conta, outra
  superfície, adulterado ou vencido → recusado. O modelo nunca vê o selo.
- **Idempotência**: o nonce do selo é a chave da cobrança (`vdb_<nonce>_charge`, também no Stripe), do registro
  (`vdb_<nonce>`) e do estorno (`vdb_<nonce>_refund`). Clique duplo/reenvio devolve o estado, nunca cobra de novo; outro pedido
  do mesmo domínio em 24 h também não.
- **Estorno automático** quando o parceiro recusa o registro. Se o parceiro não responde (rede), tenta 1x com a mesma chave e
  deixa o pedido "registrando" (não estorna às cegas: pode ter registrado); o cartão tem "Tentar de novo" (op `status`).
- **Tetos**: por pedido `VERTAL_DOMAIN_BUY_MAX_ORDER_USD` (60), por cliente em 30 dias `VERTAL_DOMAIN_BUY_USER_CAP_USD` (100),
  geral em 30 dias `VERTAL_DOMAIN_BUY_SPEND_CAP_USD` (150, igual ao balcão). Domínio premium nunca é comprado sozinho.
- Modo real exige o livro de pedidos no banco (tabela abaixo); sem ele, recusa antes de cobrar.
- Marca branca: respostas e cartões nunca citam registrador, motor ou Stripe; idioma do cliente (pt/en/es).

## Parceiro (registrador)

- `VERTAL_DOMAIN_BUY_REGISTRAR=sandbox` (padrão): disponibilidade **real** pelo RDAP público (rdap.org; .br pelo Registro.br),
  preço de tabela com a mesma conta do balcão, registro simulado.
- `VERTAL_DOMAIN_BUY_REGISTRAR=vertal_app`: balcão de domínios do vertal.app (kuboprotocol/vertal PR #43 — Porkbun para o
  resto, ResellerClub para .br, saldo pré-pago, teto `DOMAINS_DESK_SPEND_CAP_USD`). Chamadas servidor-a-servidor assinadas com
  o mesmo segredo da ligação do DNS (`VERTAL_APP_SERVICE_SECRET`, HMAC + e-mail confirmado). Rotas no PR companheiro do vertal:
  `POST /api/public/v1/domains/vertal-dev/{search,register,order}`. Fora do modo real o balcão só **cota**; o registro continua
  simulado (nunca manda pedido "pago" sem cobrança de verdade).
- Entri/GoDaddy (aba Comprar de vertal.dev/domains) continua só como **guia**: não dá para um agente dirigir (popup + conta
  GoDaddy do cliente).

## Flags (secret próprio ou chave dentro de `VERTAL_GPU_CONFIG`; o secret próprio vence)

| Variável | Padrão | Para quê |
| --- | --- | --- |
| `VERTAL_DOMAIN_BUY_ENABLED` | desligado | liga o fluxo |
| `VERTAL_DOMAIN_BUY_USER_IDS` | vazio = só o Laércio | lista de ids ou `*` = todos |
| `VERTAL_DOMAIN_BUY_SURFACES` | `chat,code,builder` | onde aparece |
| `VERTAL_DOMAIN_BUY_LIVE` | desligado | cobrança e registro reais (precisa também de `REGISTRAR=vertal_app`, `STRIPE_SECRET_KEY`, `VERTAL_APP_SERVICE_SECRET` e a tabela) |
| `VERTAL_DOMAIN_BUY_REGISTRAR` | `sandbox` | `sandbox` ou `vertal_app` |
| `VERTAL_DOMAIN_BUY_PARTNER_URL` | `https://vertal.app` | só https |
| `VERTAL_DOMAIN_BUY_MAX_ORDER_USD` / `_USER_CAP_USD` / `_SPEND_CAP_USD` | 60 / 100 / 150 | tetos |
| `VERTAL_DOMAIN_BUY_CODE_TYPED_YES` | desligado | só a API do VERTAL Code AI: "sim" digitado aprova. O Vibe Code sempre pede o toque |
| `VERTAL_DOMAIN_BUY_SEAL_SECRET` | derivado da service role | chave do selo (32+) |
| `VERTAL_DOMAIN_BUY_MARGIN_PERCENT` / `_MARGIN_MIN_USD` | 25 / 3 | margem no modo sandbox (no parceiro o preço vem do balcão) |
| `VERTAL_DOMAIN_BUY_FX_BUFFER_PERCENT` | 3 | folga sobre o câmbio em toda moeda fora do dólar |
| `VERTAL_DOMAIN_BUY_USD_<MOEDA>` | BRL = 5.60; outras sem padrão | câmbio de reserva (unidades por US$ 1) quando a cotação ao vivo falha, ex.: `VERTAL_DOMAIN_BUY_USD_EUR=0.93`, `_USD_JPY=150` |
| `VERTAL_DOMAIN_BUY_CURRENCIES` | lista do Stripe para conta BR | moedas que a Vertal aceita cobrar (ex.: `brl,usd,eur`); fora dela → US$ |

**Ligar em modo teste só para o Laércio**: acrescentar `"VERTAL_DOMAIN_BUY_ENABLED": "true"` ao `VERTAL_GPU_CONFIG` (comparar o
digest ao vivo antes, guardar backup — o Supabase está no limite de 100 secrets, então nada de secret novo). Desligar:
`"false"` (sem deploy).

## Banco

Tabela proposta **não aplicada**: `supabase/manual/20261205_vertal_domain_buy_orders.sql` (`vertal_domain_buy_orders`, RLS: o
cliente só lê os próprios pedidos; só o servidor escreve). Fica fora de `supabase/migrations/` porque o main aplica migrations
sozinho em produção.

## Onde está o código

O motor recebe só **uma linha por ponto de ligação**, todas marcadas `DOMAIN_BUY`; a guarda do motor
(`scripts/vertal-code-ai/engine-guard.mjs`, `domainBuyAllow`) aceita só essas linhas.

- `supabase/functions/_shared/vertalDomainBuy/core.ts` — flags, pedido, oferta, textos (pt/en/es), preço, selo, tetos.
- `.../server.ts` — `runDomainBuyRequest` (quote / prepare / save_registrant / confirm / resume / status).
- `.../registrar.ts` — sandbox (RDAP) e balcão do vertal.app (assinado). `.../payments.ts` — Stripe off_session e modo teste.
- `.../ledger.ts` — livro de pedidos (memória); a versão Supabase está em `.../edge.ts`, junto com as ligações Deno.
- Navegador: `src/lib/domainBuy/*`, `src/components/domain-buy/DomainBuyCard.tsx` (cartão) e `DomainBuySlots.tsx` (onde aparece).
- Testes: `src/test/vertal-domain-buy.test.ts`.

## Para ir ao ar (o que só o Laércio faz)

1. Testar em modo teste: ligar `VERTAL_DOMAIN_BUY_ENABLED` (só a conta dele), pedir no Vibe Code "compra o domínio da SunKAI".
2. Balcão (kuboprotocol/vertal): mergear #43 (com #55/#57 já dentro) e o PR companheiro das rotas `vertal-dev/*`; aplicar as
   migrations propostas de lá; contas **Porkbun** (chave com permissão de compra, limite mensal da API, crédito) e
   **ResellerClub** (revenda em USD, depósito, IPs de saída liberados, `RESELLERCLUB_DEFAULT_NS`); ligar `DOMAINS_DESK_*` e
   `DOMAINS_DESK_VERTAL_DEV_ORDERS_ENABLED`; o mesmo `VERTAL_DEV_SERVICE_SECRET` = `VERTAL_APP_SERVICE_SECRET` daqui.
3. Stripe (Vertal Company): conferir que `STRIPE_SECRET_KEY` das edge functions é live e tem escrita em PaymentIntents e Refunds
   e em Customers/tax IDs; `STRIPE_PUBLISHABLE_KEY` (para o formulário embutido); descrição na fatura do cliente.
4. Aplicar `supabase/manual/20261205_vertal_domain_buy_orders.sql`.
5. Mergear este PR e publicar `creative-router`, `vibe-code-agent`, `generate-code`, `vertal-code-ai` e o front.
6. `VERTAL_DOMAIN_BUY_REGISTRAR=vertal_app`, depois `VERTAL_DOMAIN_BUY_LIVE=true`; primeira compra real dele; depois decidir
   preço/margem, tetos e abrir para mais gente (`USER_IDS`).
