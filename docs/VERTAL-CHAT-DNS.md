# DNS do cliente pelo Vertal Chat e pelo Vertal Code

O cliente pede em linguagem simples — "aponta meu domínio para meu site", "adiciona o MX do Google",
"lista meu DNS", "conecta meu domínio a este app" — e a IA da Vertal mexe no DNS do domínio dele nos
servidores da Vertal (`ns1.vertal.app` / `ns2.vertal.app`).

As ferramentas são as do balcão de domínios do Vertal.app (repositório `kuboprotocol/vertal`, PR #55,
`docs/DNS.md`): `POST https://vertal.app/api/public/v1/domains/dns/tools/<nome>` com a chave `vt_` do cliente.

**Desligado por padrão.** Depende de vertal#43 e vertal#55 estarem mergeados e publicados.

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

## Identidade: como a conta do vertal.dev chega ao vertal.app

As contas ficam em bancos diferentes (vertal.dev = kubovibe; vertal.app = Lovable Cloud) e o Vertal.app não
tem uma chave de serviço que aja "em nome de" um usuário. Por isso a escolha é **conexão por usuário**:

- O cliente cria uma chave `vt_` no vertal.app (escopos `project:read` e `project:write`) e salva no
  **Cofre** do vertal.dev com o nome **`VERTAL_APP_API_KEY`**.
- A chave só é lida no servidor (`resolveEnvForRun`) no momento da chamada. Nunca vai para o navegador, para
  o modelo, para o log ou para mensagem de erro. Sem ela, o chat abre o painel do Cofre e diz o nome.
- Cada chamada acontece com a identidade do próprio cliente no vertal.app; o Vertal.app confere o dono do
  domínio em toda chamada.

Próximo passo possível (exige mudança no vertal.app, fora deste PR): uma chave de serviço do vertal.dev +
mapeamento por e-mail confirmado (como o Vertal ID faz), para o cliente não precisar colar a chave.

## Flags (secret próprio ou chave dentro de `VERTAL_GPU_CONFIG`; o secret próprio vence)

| Variável | Para quê |
| --- | --- |
| `VERTAL_CHAT_DNS_TOOLS_ENABLED` | `true` liga no Vertal Chat. Sem valor = desligado para todos. |
| `VERTAL_CHAT_DNS_TOOLS_USER_IDS` | vazio = só a conta do Laércio; lista de ids = só esses; `*` = todos. |
| `VERTAL_CODE_DNS_TOOLS_ENABLED` | `true` liga no Vibe Code e no VERTAL Code AI. |
| `VERTAL_CODE_DNS_TOOLS_USER_IDS` | mesma regra. |
| `VERTAL_DNS_TOOLS_BASE_URL` | opcional; padrão `https://vertal.app` (só https). |
| `VERTAL_DNS_TOOLS_SEAL_SECRET` | opcional (32+ caracteres); sem ele a chave do selo é derivada de `SUPABASE_SERVICE_ROLE_KEY`. |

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
- `supabase/functions/_shared/vertalDns/edge.ts` — ligação Deno: Cofre, log, `dnsToolsEdge` (chat),
  `dnsVibeSetup` (Vibe Code) e `dnsToolsCodeAiEdge` (VERTAL Code AI).
- Navegador: `src/lib/vertalDns/client.ts` e `src/lib/vertalDns/runDns.ts` (cartão de confirmação).
- VERTAL Code AI: `vertal-code-ai` (`action:"dns"`; ainda sem tela).
- Testes: `src/test/vertal-dns-tools.test.ts` (endpoint simulado).

Compra de domínio no chat (botão "Comprar domínio →", PR #379) continua igual: pedido de DNS não é compra.

## Como ligar

1. No vertal.app: mergear e publicar vertal#43 e vertal#55, aplicar as migrations, `PDNS_API_URL`/`PDNS_API_KEY`,
   `DOMAINS_DNS_ENABLED=true` e o seu user id em `DOMAINS_DESK_USER_IDS` (ver `docs/DNS.md` lá).
2. Aqui: mergear este PR e publicar `creative-router`, `vibe-code-agent`, `vertal-code-ai` e o front.
3. Criar uma chave `vt_` no vertal.app e salvar no Cofre do vertal.dev como `VERTAL_APP_API_KEY`.
4. `VERTAL_CHAT_DNS_TOOLS_ENABLED=true` e/ou `VERTAL_CODE_DNS_TOOLS_ENABLED=true` (lista vazia = só você).
5. Testar: "lista meu DNS do vertalcompany.com", depois uma mudança simples de TXT, depois "adiciona o MX do Google"
   (tem que aparecer o cartão/pedido de "sim" antes de qualquer mudança).
6. Abrir para mais gente trocando `*_USER_IDS`.

Desligar na hora: `*_ENABLED=false` (sem deploy).
