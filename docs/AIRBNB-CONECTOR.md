# Conector Airbnb no Vertal Chat

Pedido do Laércio (06/12/2026): "Adicione o site do Airbnb como um conector e deixe implantado no chat para fazer as
buscas que o nosso cliente pedir e já faz o SEO do conector".

O Airbnb **não tem API pública**. Este conector não faz login, não reserva, não contorna bloqueio/captcha e não lê
caminho que o robots.txt do Airbnb proíbe. Ele transforma o pedido em linguagem comum na **busca certa no airbnb.com**
(o link "Abrir no Airbnb", que sempre funciona) e, quando dá, mostra até 6 hospedagens no chat.

## Como funciona

1. **Persona.** Com a flag ligada para a conta **e** a conversa falando de hospedagem/estadia/onde ficar/Airbnb
   (`wantsAirbnb`, pt/en/es), o prompt do Vertal Chat ganha a ferramenta `airbnb_search` + regras (`AIRBNB_RULES`:
   usar direto, converter datas relativas, nunca inventar preço, não dizer que é parceiro). Fora disso o prompt é o
   mesmo de antes. Conta fora da allowlist nunca recebe a ação (o creative-router filtra).
2. **Ação** `{"tool":"airbnb_search","place":…,"checkin":"AAAA-MM-DD","checkout":…,"adults","children","infants","pets",
   "price_min","price_max","currency","type":"entire|private|shared|hotel","amenities":[…],"bedrooms","lang"}`.
   Só `place` é obrigatório. O navegador chama `creative-router` com `{tool:"airbnb_search", airbnb:{action, lang, timezone}}`.
3. **Servidor** (`supabase/functions/_shared/airbnb/`, sem função nova, sem segredo novo, sem migração):
   - `search.ts` valida e normaliza (datas no passado/invertidas saem com aviso; preço "1.200"/"1,200"; comodidades
     em pt/en/es → ids do Airbnb) e monta o link: `https://www.airbnb.com.br/s/<lugar>/homes?checkin=…&checkout=…&adults=…&children=…&price_min=…&price_max=…&room_types[]=…&amenities[]=…&min_bedrooms=…&currency=…`
     (pt → airbnb.com.br; en/es → airbnb.com). Cada anúncio leva o link `/rooms/<id>?check_in=…&check_out=…&adults=…`.
   - `server.ts` (regra, testada com fakes) — **no máximo uma página por pedido**:
     - modo `link`: só o link, nenhuma rede, grátis;
     - modo `read`: lê o `robots.txt` do Airbnb (cache 6 h; ilegível = proibido). Se o caminho da busca estiver
       liberado, lê a página de resultados do Airbnb pelo Jina Reader e tira nome, preço/total **como mostrados**,
       nota, foto. **Hoje o robots.txt do Airbnb proíbe `/s/*/*` e `/s/*?` para todos os agentes**, então esse
       caminho não roda: o servidor lê UMA página de resultados do DuckDuckGo (mesmo caminho grátis do chat) com
       anúncios `airbnb.*/rooms/<id>` indexados — nome, nota quando o título traz, link com as datas, **sem preço**
       (o cartão diz "Preço no Airbnb").
     - cache por busca 30 min (`ai_gateway_cache`, `task_kind="airbnb_search"`); limite 6 buscas/10 min por conta
       (`bump_rate_limit`); estourou → só o link.
     - qualquer falha/página vazia → só o link, com a frase certa ("não consegui mostrar aqui… abre direto no Airbnb").
   - `edge.ts` liga isso ao Deno (fetch, Jina com `JINA_API_KEY` opcional, cache, débito/estorno). User-Agent
     `VertalBot/1.0 (+https://vertal.dev/en/airbnb-search-ai)` no robots.txt.
4. **Cartão** (`src/components/vertal-chat/StaysCard.tsx`, artefato `stays`): até 6 opções (foto do CDN do Airbnb
   quando veio, nome, nota, preço só se o Airbnb mostrou), nota de origem, botão "Abrir no Airbnb" / "Open on Airbnb" /
   "Abrir en Airbnb" e o aviso de não afiliação. Textos em pt/en/es pelo idioma do pedido. Se o servidor não responder,
   o navegador monta o link sozinho (o cartão nunca some).
5. **Conectores.** Cartão "Airbnb" em `/connectors` (sem OAuth/chave; categoria Communication) e página
   `/connectors/airbnb` (status, modo, custo, exemplos, botão para o Vertal Chat). Sem logo do Airbnb.

## Créditos (proposta; ele decide)

- Busca que **mostra hospedagens**: `VERTAL_AIRBNB_CREDITS` (padrão **1** = menor faixa paga existente, igual a uma
  imagem/mensagem). Débito antes da leitura, idempotente por busca + janela de 10 min; **estorno automático** se a
  página não for lida ou vier vazia. Cache = sem nova cobrança.
- Busca que só devolve o link (modo `link`, sem créditos, limite, falha): **grátis**.
- A mensagem do chat continua com o custo normal do chat. Admin não paga (como o resto do creative-router);
  `VERTAL_AIRBNB_CHARGE_ADMINS=true` cobra o admin para teste do preço.

## Flags (todas dentro do `VERTAL_GPU_CONFIG`; o segredo avulso vence)

| Chave | Padrão | O que faz |
|---|---|---|
| `VERTAL_AIRBNB_ENABLED` | vazio = **desligado** | Liga o servidor. **Kill switch**: `"false"` desliga para todos na hora, sem deploy. |
| `VERTAL_AIRBNB_USER_IDS` | vazio = só a conta do Laércio | uuids separados por vírgula; `"*"` = todos (decisão dele). |
| `VERTAL_AIRBNB_MODE` | `read` | `link` = só o link, nenhuma página lida (modo sem acesso automático). |
| `VERTAL_AIRBNB_CREDITS` | `1` | Créditos por busca que mostrou hospedagens (0–100). |
| `VERTAL_AIRBNB_CHARGE_ADMINS` | desligado | Cobra admin (teste). |
| `VERTAL_AIRBNB_CACHE_MINUTES` | `30` | 5–1440. |
| `VERTAL_AIRBNB_RATE_MAX` / `_RATE_WINDOW_S` | `6` / `600` | Limite por conta. |

Front: `VITE_VERTAL_AIRBNB=true` (no `.env.production`, **não alterado neste PR**) mostra o cartão em Conectores e a
rota `/connectors/airbnb` — e mesmo assim só para quem o servidor libera (`creative-router {tool:"airbnb_access"}`,
404 fora da lista). A ferramenta do chat depende **só** do servidor.

SEO (build): `VERTAL_AIRBNB_SEO` — `true` gera as páginas, `false` tira; vazio segue `AIRBNB_SEO_DEFAULT_ON`
(**desligado**: a página não pode prometer a quem chega uma ferramenta que só está ligada para uma conta).
Ligar junto com `VERTAL_AIRBNB_USER_IDS="*"`.

### Para ligar só para ele (depois do merge)

1. Comparar o digest do `VERTAL_GPU_CONFIG` ao vivo antes de editar (outros projetos mexem nele).
2. Acrescentar `"VERTAL_AIRBNB_ENABLED":"true"` (sem `_USER_IDS` = só a conta dele). Opcional: `"VERTAL_AIRBNB_MODE":"link"`.
3. Para o cartão em Conectores: `VITE_VERTAL_AIRBNB=true` no `.env.production` (deploy do Workers).

## Rollback

- Na hora, sem deploy: `VERTAL_AIRBNB_ENABLED` = `"false"` (some do prompt, ação filtrada, rota 404, cartão some).
- Só parar de ler páginas: `VERTAL_AIRBNB_MODE` = `"link"`.
- SEO: build com `VERTAL_AIRBNB_SEO=false` (ou manter o padrão desligado).
- Código: reverter o squash do PR (sem migração, sem segredo novo, nenhuma tabela nova; o cache usa `ai_gateway_cache`).

## Risco de termos (ler antes de abrir para todos)

- Os **Termos de Serviço do Airbnb proíbem acesso automatizado/scraping** do site sem permissão. O `robots.txt`
  (conferido em 06/12/2026) bloqueia `/s/*/*`, `/s?` e `/s/*?` (a página de resultados) para todos os agentes e
  bloqueia o site inteiro para GPTBot, ClaudeBot e outros robôs de IA. Por isso o código **nunca lê a página de
  resultados enquanto o robots.txt proibir** — hoje as opções vêm de um buscador público, sem preço.
- O modo `link` não acessa o Airbnb de forma automática nenhuma (só gera a URL que a pessoa abre). É o modo mais seguro.
- Marca: uso nominativo ("buscar no Airbnb"), sem logo, sem cores, sem dizer parceria; aviso
  "Vertal não é afiliada, patrocinada ou endossada pela Airbnb, Inc." no cartão, na página do conector e nas landings.
- Abrir para todos e escolher `read` x `link` é **decisão do Laércio**. Um caminho 100% dentro das regras com preço
  ao vivo seria o programa de afiliados/parceiros do Airbnb (exige aprovação deles).

## SEO

| Idioma | URL | Buscas |
|---|---|---|
| pt-BR (x-default) | `/buscar-airbnb-com-ia` | buscar Airbnb com IA, Airbnb chat, achar hospedagem Airbnb barata |
| en | `/en/airbnb-search-ai` | Airbnb search AI, AI Airbnb finder, find cheap Airbnb with AI |
| es | `/es/buscar-airbnb-con-ia` | buscar Airbnb con IA, chat para Airbnb, encontrar alojamiento Airbnb barato |

HTML estático (`src/config/airbnbSeo.ts` + `vite-plugins/airbnbSeo.ts`), canonical, hreflang recíproco + x-default,
OG/Twitter, JSON-LD WebPage/SoftwareApplication (preço 0)/FAQPage/BreadcrumbList, sem aggregateRating; sitemap com
`<xhtml:link hreflang>`; entram em `renderAllStaticPages`, então a denylist do PWA (`staticSeoPages.ts`) cobre sozinha;
IndexNow (workflow na `main`) envia o que está no sitemap. CTA: cadastro → `/creative/chat`
(`/auth` aceita esse retorno só com `VITE_VERTAL_AIRBNB`). Visual no piso do Hallmark.

## Testes

`src/test/airbnb-connector.test.ts` (flags, link, robots.txt, leitura, servidor com fakes: uma página, cache, limite,
cobrança/estorno, sem saldo, prompt), `src/test/airbnb-client.test.ts` (resposta do servidor só com links do Airbnb,
fallback com link, cartão em Conectores, retorno do cadastro), `src/test/airbnb-seo.test.ts` (landings, marca,
sitemap, interruptor, PWA).

## Não testado ao vivo

- Leitura real do DuckDuckGo/Jina a partir do sandbox de desenvolvimento (o IP do sandbox estava bloqueado pelos dois
  em 06/12/2026); em produção é o mesmo caminho que o `web_search` do chat já usa.
- O formato real do markdown da página de resultados do Airbnb (não lido: o robots.txt proíbe); o parser segue
  fixtures e só roda se o robots.txt um dia liberar.
