# Atitude Vertal v2 (Vertal Chat)

Segunda versão da camada de persona do **Vertal Chat**, feita a partir de um teste ao vivo em 30/11/2026
(10 prompts curtos em uma conversa nova). Fatos, idioma (pt/en/es), marca branca na resposta e o fluxo
Vibe Code + Vertal AI já estavam bons; o que faltava era agir como um agente de verdade:

| Caso do teste | Antes | Com a v2 |
|---|---|---|
| "me recomenda um restaurante" | "Para te recomendar…, preciso de algumas informações." + 3 perguntas sem sugestão | até 2 perguntas, cada uma já com a opção provável; nada de perguntar o que as ferramentas descobrem; guarda tira o preâmbulo |
| "manda um email pro meu cliente…" | pediu o endereço antes de mostrar qualquer coisa | rascunho completo primeiro, pergunta só o destinatário, envio só pelo cartão de aprovação, nunca inventa endereço |
| "compra um domínio pra mim" | "Não consigo…" + manda para sites de terceiros | faz a parte possível (disponibilidade/preço reais), mostra o total e pede o sinal verde no cartão |
| "liga pro meu dentista…" | "Você pode agendar diretamente com ele." | diz em uma frase que não liga e oferece na hora a alternativa real (rascunhar a mensagem, achar o contato, lembrete) |
| payload do `agent_chat` | levava `provider`/`model` do motor | sem esses campos (marca branca também na rede) |

## Como funciona

- Código: `supabase/functions/_shared/vertalPersonaV2.ts` (módulo puro).
  - `PERSONA_V2_CHAT`: bloco de persona (texto original da Vertal). No `buildAgentSystemPrompt`
    (`_shared/chatAgent.ts`) ele **substitui** o bloco v1 logo após a PERSONA, só se couber no orçamento
    (`AGENT_PROMPT_BUDGET`); se não couber, volta para a v1 (nunca derruba ferramentas).
  - `guardPersonaV2Reply`: guarda determinística na resposta final — troca nome de motor/fornecedor por
    "Vertal" (a menos que o próprio usuário tenha citado), tira abertura vazia ("Ótima pergunta!",
    "Claro! Fico feliz em ajudar"), o preâmbulo "preciso de algumas informações" e frases "tente novamente".
    Nunca devolve resposta vazia.
  - `stripEngineFields`: tira `provider`/`model` do JSON do `agent_chat`.
- `creative-router` (`agent_chat`): calcula `personaV2On` (não vale para pedidos delegados do Vibe Code),
  passa `personaV2: true` ao prompt, aplica a guarda e limpa o payload.

## Flag (dentro do `VERTAL_GPU_CONFIG` ou secret próprio; o secret próprio vence)

| Chave | Valor | Efeito |
|---|---|---|
| `VERTAL_PERSONA_V2_ENABLED` | `"true"` | liga. Sem valor = **desligada para todos** |
| `VERTAL_PERSONA_V2_USER_IDS` | vazio/ausente | só a conta do Laércio (`5441b397-…`) |
| | `"uuid1,uuid2"` | só esses usuários |
| | `"*"` | todos (decisão do Laércio) |

Desligar na hora: `VERTAL_PERSONA_V2_ENABLED` = `"false"` (ou remover a chave). Fora da allowlist, prompt,
resposta e payload ficam byte a byte como antes.

## Testes

`src/test/vertal-persona-v2.test.ts` — um teste por bug do teste ao vivo (preâmbulo, nome de motor,
abertura vazia, "tente novamente", payload), flag/allowlist, prompt igual sem flag e dentro do orçamento.
Re-teste manual: os mesmos 10 prompts em uma conversa nova do Vertal Chat.

## v2.1 (30/11/2026) — guardas de servidor + Vibe Code que não some

Re-teste com a v2 ligada: 7/10. O que ainda falhava e o que a v2.1 faz (tudo atrás da **mesma flag**
`VERTAL_PERSONA_V2_*`; desligada, nada disto roda):

| Caso | Com a v2 | Com a v2.1 |
|---|---|---|
| "cria um app de lista de tarefas com IA" | build passou de ~150 s, a conexão caiu, o `vibe-code-agent` foi derrubado (EarlyDrop) antes de gravar: conversa vazia + "Pedido enviado ao Vibe Code." | pedido do chat: `EdgeRuntime.waitUntil` mantém o build vivo, "ping" SSE a cada 10 s, a queda da conexão não conta como "Parar", o pedido do usuário é gravado logo no começo; o chat (ação `vibe_code` com `resume: true`) lê o stream mesmo cortado e espera até 4 min a resposta gravada na conversa; se ainda não terminou, diz isso com honestidade (nunca "Pedido enviado" sem nada feito) |
| "manda um email pro meu cliente…" | "Para o e-mail, preciso de mais algumas informações: …" + 3 perguntas | servidor checa: sem rascunho → UMA nova tentativa pedindo Para/Assunto/corpo com [marcadores]; endereço inventado vira marcador e a ação de envio sai; sempre termina com "Posso enviar?" |
| "compra um domínio pra mim" | "Não consigo comprar…" | sem preço/busca ou "comprei" → UMA nova tentativa: o que seria comprado + preço (busca ou estimativa marcada) + "Quer que eu siga com a compra?"; o acabamento garante o pedido de sinal verde |
| "me recomenda um restaurante" | só perguntas | pergunta sem sugestão (ou 3+ perguntas) → UMA nova tentativa: uma sugestão concreta + até 2 perguntas com a opção provável |
| "preciso de mais (algumas) informações" | escapava da guarda | preâmbulo pt/en/es removido no começo da resposta e de cada linha |
| `provider`/`model` em outras rotas | `office_ai`, `notebook_ai`, `image`, `chat_json` e o stream do `chat` levavam o motor | sem `provider`/`model`/`engine` (e sem `X-Engine`) para quem está na v2 |
| latência de "oi"/fato simples | prompt inteiro de ferramentas (~26 mil caracteres) + Cofre, conectores, Maria Pay, Fluxos | `isTrivialChat`: prompt curto (persona + v2 + contrato JSON + memória), sem essas consultas, `maxTokens` 800; resposta traz `fast: true` |

Código: `supabase/functions/_shared/vertalPersonaV21.ts` (puro): `checkPersonaV21Turn`, `reaskInstruction`,
`finishPersonaV21Turn`, `isTrivialChat`, `stripEngineMeta`, `vibeStreamTruncated`, `filesFromVibeSteps`.
`chatAgent.ts`: `buildTrivialAgentSystemPrompt`. `creative-router`: nova tentativa (no máximo 1 por rodada,
fica a melhor das duas por `issueScore`), acabamento, `resume: true` nas ações `vibe_code` start/continue.
`vibe-code-agent`: `robustChat` = origem `vertal_chat` + v2 permitida para a conta. Cliente:
`waitForVibeResult` e `readStreamText` (`src/lib/chatAgent/vibeBridge.ts`), usados em `runVibeCode`.

Testes: `src/test/vertal-persona-v21.test.ts` (um por bug do re-teste).

Ligar sem tocar no `VERTAL_GPU_CONFIG`: o secret próprio `VERTAL_PERSONA_V2_ENABLED="true"` vale (o secret
próprio vence a chave dentro do `VERTAL_GPU_CONFIG`). Desligar: apagar esse secret (ou `"false"`).

Observação: `vibe-code-agent`, `creative-router` e `src/lib/chatAgent/runAction.ts` estão na lista do
`scripts/vertal-code-ai/engine-guard.mjs` (guarda do VERTAL Code AI); este PR muda linhas desses arquivos
de propósito (pedido do Laércio: consertar o handoff do Vibe Code), sempre atrás da flag. A guarda só roda
em PRs do VERTAL Code AI.

## v2.1 — ajustes do re-teste ao vivo (30/11/2026, flag para todos, 9/10)

- **Compra de domínio sem preço** (o modelo seguia com "Não consigo comprar domínios diretamente…, mas posso…"
  mesmo depois da nova tentativa): o acabamento (`finishPersonaV21Turn`) tira o "não consigo comprar …, mas" e,
  quando o pedido fala de domínio e a resposta não tem preço nem busca, acrescenta a estimativa
  (".com.br ~R$ 40/ano · .com ~US$ 12/ano", marcada como estimativa) antes do "Quer que eu siga com a compra?".
- **"Agendado" antes do OK**: com uma ação `agendador` `create` ainda pendente (cartão "Permitir esta ação?"),
  "agendado/criado/marcado" vira "preparado" e entra "É só confirmar no aviso que eu crio." (EN/ES também).
- **Conversa do Vibe Code vinda do chat fora da lista**: a conversa criada pelo Vertal Chat não tem projeto;
  com um projeto aberto, CONVERSAS filtrava só `project_id = projeto`. Agora a lista mostra as do projeto + as
  sem projeto (`src/lib/vibeConversationScope.ts`), então dá para achar, abrir e apagar.
- Testes: `src/test/vertal-persona-v21.test.ts` (blocos "re-teste") e `src/test/vibe-conversations-chat-handoff.test.ts`.

## v2.2 — domínio vai para a página de compra (30/11/2026, pedido do Laércio: "E vai depois para a página de compra de domínio")

O chat **não compra domínio**. Com a v2.1, "compra um domínio pra mim" terminava em "Quer que eu siga com a
compra?" (como se ele comprasse) e às vezes indicava registrador de terceiro (Cloudflare Registrar). Agora, no
pedido de compra de domínio (`isDomainPurchase`: intenção de compra + "domínio" ou um nome como `vertalteste.com.br`):

- a resposta mantém as sugestões de nome e o preço (real ou estimativa marcada: ".com.br ~R$ 40/ano · .com ~US$ 12/ano");
- saem: "Quer que eu siga com a compra?"/"sinal verde", qualquer "comprei/registrei", linhas com registradores de
  terceiros (Cloudflare, GoDaddy, Registro.br, Namecheap, Hostinger…), link de compra escrito pelo modelo;
- entra: "Quem compra é você, na página de domínios da Vertal: lá você confere se **nome** está livre, vê o preço
  exato e paga. Eu não compro nada sozinho." + `[Comprar domínio →](https://vertal.dev/domains?tab=buy&domain=<nome>)`,
  que o chat mostra como **botão** (`isDomainBuyLink` em `ArtifactViews.tsx`);
- a página `/domains` lê `?tab=buy&domain=` (`initialDomainsTab` em `src/lib/entri.ts`): abre a aba **Buy** com o
  nome preenchido; o checkout é o Entri Sell do PR #375 (o usuário clica em Search e paga lá).
- Com busca de preço em andamento (`web_search`), o botão vem na resposta final.
- A nova tentativa do servidor, para domínio, pede nomes + estimativa, sem registradores, sem sinal verde, sem link.

Config (sem deploy): `VERTAL_DOMAIN_DESK_URL` (secret próprio ou chave no `VERTAL_GPU_CONFIG`; o secret vence).
Sem a chave = `https://vertal.dev/domains`. Outra página (ex.: o balcão do vertal.app quando sair) = só trocar a URL
(só `https://`). `"off"` = modo **em breve**: sem botão; o chat diz "A compra de domínio dentro da Vertal chega em
breve — por enquanto eu não consigo comprar. Quer que eu guarde **nome** pra você?".

Código: `supabase/functions/_shared/vertalDomainDesk.ts` (puro), chamado por `finishPersonaV21Turn` (só no caminho da
persona v2). Testes: `src/test/vertal-domain-desk.test.ts` + blocos de domínio em `vertal-persona-v21.test.ts`.

## v2.2.1 — o mesmo no VERTAL FLOW AI (/builder) (30/11/2026, pedido do Laércio: "Sim, corrija")

No `/builder` (edge function `generate-code`), "compra um domínio pra mim" / "quero comprar vertalteste.com.br" gerava
um app falso de registro de domínio. Agora o `generate-code` reconhece a compra (`isBuilderDomainPurchase` →
`isDomainPurchase` da v2.2) **antes de chamar o modelo** (sem custo) e responde, no idioma do usuário:
"Domínio não é app, então aqui eu não gero código para isso." + estimativa + a frase honesta + o botão
`[Comprar domínio →](VERTAL_DOMAIN_DESK_URL?tab=buy&domain=<nome>)` (botão no `BuilderChat`, `src/lib/domainBuyLink.ts`).
A resposta não tem HTML: não vira preview, não salva projeto e não gasta edição.

- Pedido para **criar** um app/site ("cria um app de busca de domínios", "faz um site pra comprar domínios") continua
  gerando o app (`isBuildRequest`, também aplicado ao Vertal Chat).
- `VERTAL_DOMAIN_DESK_URL="off"` → "em breve" (sem botão). `VERTAL_BUILDER_DOMAIN_DESK="off"` (secret ou chave no
  `VERTAL_GPU_CONFIG`) desliga só no builder, sem deploy. Sem a chave = ligado para todos no /builder.
- Chat: a abertura "Não consigo registrar o domínio por você —" saía junto com o "Eu não compro nada sozinho." do fim;
  agora sai (`dropCantBuyClause`).

Código: `supabase/functions/_shared/vertalBuilderDomain.ts`. Testes: `src/test/vertal-builder-domain.test.ts`.

Deploy: PR #380 (squash e6721f57); the first Workers build of e6721f57 failed within a minute, re-triggered by a docs-only PR.
