# DNS do cliente pelo Vertal Chat e pelo Vertal Code

O cliente pede em linguagem simples — "aponta meu domínio para meu site", "adiciona o MX do Google",
"lista meu DNS", "conecta meu domínio a este app" — e a IA da Vertal mexe no DNS do domínio dele nos
servidores da Vertal (`ns1.vertal.app` / `ns2.vertal.app`).

As ferramentas são as do balcão de domínios do Vertal.app (repositório `kuboprotocol/vertal`, PR #55,
`docs/DNS.md`): `POST https://vertal.app/api/public/v1/domains/dns/tools/<nome>`, chamadas **servidor-a-servidor**
assinadas pela vertal.dev. **O cliente não cria, não vê e não cola chave nenhuma** — nem no Cofre.

**Desligado por padrão.** Depende de vertal#43, vertal#55 e da ligação vertal.dev ↔ vertal.app
(PR `feat/dns-vertal-dev-link` no `kuboprotocol/vertal`) estarem mergeados e publicados.

## O que dá para pedir

| Pedido típico | Ferramenta | Confirmação do cliente |
| --- | --- | --- |
| "lista meu DNS" | `dns_list_records` | não |
| "meu domínio já aponta para a Vertal?" | `dns_check_delegation` | não |
| "ativa o DNS do meu domínio" | `dns_create_zone` | não |
| "cria um CNAME www…", "adiciona um TXT…" | `dns_upsert_record` | **sim** se for MX, NS, A/AAAA da raiz ou se trocar um registro que já existe |
| "apaga o registro…" | `dns_delete_record` | **sempre** |
| "desativa o DNS do domínio" | `dns_delete_zone` | **sempre** |
| "adiciona o MX do Google" / Microsoft 365 / Zoho / loja Dona Maria / site Vertal | `dns_apply_preset` | **sempre** |

"Aponta meu domínio para meu site" / "conecta meu domínio a este app": a IA confere a delegação, ativa o DNS
na Vertal se faltar, explica como trocar os nameservers no registrador e aplica o atalho `vertal_site`
(com o slug do app) ou o registro pedido.

## Confirmação — nunca automática

1. A 1ª chamada de uma mudança arriscada **não muda nada**: o Vertal.app devolve um resumo em português
   e um token de 10 minutos, preso ao usuário, à ferramenta e exatamente aos argumentos.
2. O servidor da Vertal (vertal.dev) **sela** esse token (AES-GCM) junto com a chamada, o usuário e a
   superfície. O modelo recebe só o resumo. Um `confirmationToken` que o modelo invente ou copie é descartado.
3. O cliente diz "sim":
   - **Vertal Chat**: aparece o cartão de aprovação com o resumo ("DNS da Vertal"). Só o clique em
     aprovar faz o navegador pedir `op:"confirm", approved:true`. "Sim" digitado no chat não aplica nada sozinho.
   - **Vibe Code**: a resposta da IA termina com o resumo e "Responda **sim** para eu aplicar". O selo fica
     gravado como passo da mensagem (`vibe_messages.steps`, coluna que já existe — sem migração). No pedido
     seguinte, o servidor aplica **só** se a mensagem do cliente for um "sim" explícito
     ("sim", "pode", "confirmo", "sim, pode fazer"…). "ok" sozinho, "talvez", "sim, mas…" e "não" cancelam.
   - **VERTAL Code AI**: `POST {action:"dns", op:"confirm", pending, userText}` com a mesma regra do "sim".
4. Só então a Vertal repete a chamada com o token. Se o Vertal.app pedir confirmação de novo (prazo vencido
   ou argumentos diferentes), nada é reenviado: a IA prepara de novo.

Selo de outra conta, de outra superfície, adulterado ou vencido é recusado (`confirmation_expired`).

## Identidade: como a conta do vertal.dev chega ao vertal.app (automático)

Pedido do Laércio (05/12/2026): "Ligue essa chave, o cliente não precisa saber dessas coisas".

- As contas ficam em bancos diferentes (vertal.dev = kubovibe; vertal.app = Lovable Cloud). A vertal.dev e a
  vertal.app compartilham **um segredo de serviço** (aqui `VERTAL_APP_SERVICE_SECRET`, lá `VERTAL_DEV_SERVICE_SECRET`,
  o **mesmo valor**). Ele só existe nas edge functions e no servidor do vertal.app; nunca vai para o navegador,
  para o modelo, para log ou para mensagem de erro.
- Em cada chamada, o servidor da vertal.dev lê o usuário logado **no Auth** (service role, `getUserById`) e só segue
  se o e-mail estiver **confirmado** (`email_confirmed_at`). Sem e-mail confirmado, nada é chamado e o cliente vê
  "confirme seu e-mail".
- A chamada vai assinada (HMAC-SHA256) com: método, caminho, horário (vale ±5 min), um nonce de uso único, o id do
  usuário vertal.dev, o e-mail confirmado e o hash do corpo. Cabeçalhos `x-vertal-dev-*`. Quem não tem o segredo não
  consegue montar uma chamada; a mesma chamada repetida é recusada.
- O vertal.app liga o usuário a uma conta dele **pelo e-mail confirmado** (tabela `external_identities`):
  já ligado → usa; existe conta com o mesmo e-mail confirmado → liga; não existe → cria uma conta sem senha (o
  cliente pode entrar depois com Google ou "esqueci minha senha"). Conta do vertal.app com o mesmo e-mail **não
  confirmado** é recusada (o cliente vê "fale com o suporte").
- O dono do domínio continua conferido pelo vertal.app em toda chamada, e o token de confirmação fica preso à
  conta ligada.

A chave `vt_` no Cofre (`VERTAL_APP_API_KEY`) **não é mais usada** por este caminho: o chat não pede, não abre o
Cofre e não menciona chave.

## Flags (secret próprio ou chave dentro de `VERTAL_GPU_CONFIG`; o secret próprio vence)

| Variável | Para quê |
| --- | --- |
| `VERTAL_CHAT_DNS_TOOLS_ENABLED` | `true` liga no Vertal Chat. Sem valor = desligado para todos. |
| `VERTAL_CHAT_DNS_TOOLS_USER_IDS` | vazio = só a conta do Laércio; lista de ids = só esses; `*` = todos. |
| `VERTAL_CODE_DNS_TOOLS_ENABLED` | `true` liga no Vibe Code e no VERTAL Code AI. |
| `VERTAL_CODE_DNS_TOOLS_USER_IDS` | mesma regra. |
| `VERTAL_DNS_TOOLS_BASE_URL` | opcional; padrão `https://vertal.app` (só https). |
| `VERTAL_DNS_TOOLS_SEAL_SECRET` | opcional (32+ caracteres); sem ele a chave do selo é derivada de `SUPABASE_SERVICE_ROLE_KEY`. |
| `VERTAL_APP_SERVICE_SECRET` | **obrigatório para funcionar**: o segredo compartilhado com o vertal.app (32+ caracteres; mesmo valor de `VERTAL_DEV_SERVICE_SECRET` lá). Só secret próprio — nunca dentro de `VERTAL_GPU_CONFIG`. Sem ele: "DNS da Vertal indisponível". |

Fora da flag: o prompt, as ações e as respostas ficam iguais a antes; a rota `tool:"dns"` responde 404.
Pedidos que o Vertal Chat delega ao Vibe Code não usam DNS (fica com o chat).

## Onde está o código

O motor (creative-router, chatAgent, runAction, vibe-code-agent) recebe só **uma linha por ponto de ligação**,
todas marcadas `DNS_TOOLS`; a guarda do motor (`scripts/vertal-code-ai/engine-guard.mjs`, `dnsToolsAllow`) aceita só
essas linhas novas. `vibeAgentCore.ts` não muda: as ações `{"type":"dns"}` são lidas à parte da resposta do modelo.

- `supabase/functions/_shared/vertalDns/core.ts` — ferramentas (formato OpenAI de function calling, reaproveitável
  na API Vertal AI), flags, intenção pt-BR, validação da chamada, cliente do Vertal.app, selo e "sim" explícito.
- `supabase/functions/_shared/vertalDns/server.ts` — `runDnsRequest` (op `call` / `confirm`), usado pelas 3 superfícies.
- `supabase/functions/_shared/vertalDns/code.ts` — confirmação pendente e leitura das ações dns do Vibe Code.
- `supabase/functions/_shared/vertalDns/edge.ts` — ligação Deno: e-mail confirmado (Auth), segredo de serviço, log, `dnsToolsEdge` (chat),
  `dnsVibeSetup` (Vibe Code) e `dnsToolsCodeAiEdge` (VERTAL Code AI).
- Navegador: `src/lib/vertalDns/client.ts` e `src/lib/vertalDns/runDns.ts` (cartão de confirmação).
- VERTAL Code AI: `vertal-code-ai` (`action:"dns"`; ainda sem tela).
- Testes: `src/test/vertal-dns-tools.test.ts` (endpoint simulado).

Compra de domínio no chat (botão "Comprar domínio →", PR #379) continua igual: pedido de DNS não é compra.

## Como ligar

1. **Gerar um segredo** (uma vez só), por exemplo `openssl rand -base64 48`. Guardar num lugar seguro.
2. **No vertal.app** (ver `docs/DNS.md` lá): mergear e publicar vertal#43, vertal#55 e a ligação vertal.dev; aplicar
   as migrations propostas (`20261130180000_domain_desk.sql`, `20261205120000_domain_dns.sql`,
   `20261205160000_dns_vertal_dev_link.sql`); `PDNS_API_URL`/`PDNS_API_KEY`; `DOMAINS_DNS_ENABLED=true`;
   `VERTAL_DEV_SERVICE_SECRET=<o segredo>`; `DOMAINS_DNS_VERTAL_DEV_LINK_ENABLED=true`; e em `DOMAINS_DESK_USER_IDS`
   o seu user id **do vertal.app** (para testar só com você) — ou `*` para todos.
3. **Aqui (Supabase do vertal.dev → Edge Functions → Secrets)**: `VERTAL_APP_SERVICE_SECRET=<o mesmo segredo>`.
4. Mergear este PR e publicar `creative-router`, `vibe-code-agent`, `vertal-code-ai` e o front.
5. `VERTAL_CHAT_DNS_TOOLS_ENABLED=true` e/ou `VERTAL_CODE_DNS_TOOLS_ENABLED=true` (lista vazia = só você).
6. Testar logado na vertal.dev (e-mail confirmado): "lista meu DNS do vertalcompany.com", depois uma mudança simples
   de TXT, depois "adiciona o MX do Google" (tem que aparecer o cartão/pedido de "sim" antes de qualquer mudança).
   Nada de chave, nada de Cofre.
7. Abrir para mais gente: `*_USER_IDS` aqui e `DOMAINS_DESK_USER_IDS=*` lá. Com a lista do vertal.app fechada, conta
   nova não é criada (a chamada responde 404).

Desligar na hora: `*_ENABLED=false` aqui, ou `DOMAINS_DNS_VERTAL_DEV_LINK_ENABLED=false` lá (sem deploy).
Trocar o segredo: gerar outro e trocar **nos dois lados** ao mesmo tempo (no intervalo as chamadas falham com
"ligação com o DNS da Vertal falhou").
