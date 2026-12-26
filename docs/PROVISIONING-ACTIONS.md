# Provisionamento pelo agente (Vertal Dev · Vertal Chat)

O agente pode criar, **para o próprio usuário e com a credencial que ele guardou no Cofre**, as peças que um app
precisa para ir ao ar: chave com escopo, token, variável de ambiente, webhook e acesso somente leitura ao banco.
Pedido do Laércio (2026-12-18): "que todos os agentes façam o que o Hark fez", sem segredo aparecer no chat.

Status: **ligado só para a conta do Laércio** (padrão). Abrir para mais gente é decisão dele.

## Regras que não mudam

1. **Credencial do usuário, nunca da Vertal.** O servidor lê do Cofre (`kubo_secrets`) só segredos que o usuário é
   **dono**. Segredo compartilhado com ele (grant) não serve de credencial.
2. **Segredo novo vai direto para o Cofre** (cifrado com `CONNECTOR_ENC_KEY`, grupo `provisionado`). A resposta, o chat,
   o modelo, os logs e a auditoria só veem o nome da variável e a dica mascarada (`abcd••••wxyz`).
3. **Nada executa sem o "sim" no cartão.** `provision_prepare` valida e devolve o texto do cartão + um token assinado
   (HMAC-SHA256, 5 min, amarrado ao usuário + ação + parâmetros exatos). `provision_execute` só roda com esse token,
   uma vez (marca de uso único na `kubo_secret_audit`). Parâmetro trocado, outro usuário, token vencido ou reusado = nada acontece.
4. O modelo nunca manda token nem valor de segredo: `parseProvisionAgentAction` descarta campos `token`, `confirm*`,
   `password`, `secret_value`. Valor literal com cara de segredo numa variável do Railway é recusado ("use from_cofre").
5. Credencial faltando → o agente diz **qual variável guardar no Cofre** (campo mascarado em Conectores → Cofre) e para.
   Nunca pede para colar no chat.

## Ações

| Ação | O que faz | Credencial no Cofre (a 1ª que existir) | Salva como (padrão) |
|---|---|---|---|
| `gitmoon_key` | Chave GitMoon com escopos (nunca `admin`), só para 1 repositório, validade sem validade (0, padrão) ou 7/30/90/365 dias (sem validade só se a chave do Cofre também não vence) | `GITMOON_ADMIN_TOKEN`, `GITMOON_TOKEN` (com escopo `keys:write`) | `GITMOON_API_KEY` |
| `gitmoon_webhook` | Webhook de repositório (padrão `push`) com segredo HMAC novo | `GITMOON_ADMIN_TOKEN`, `GITMOON_TOKEN`, `GITMOON_API_KEY` | `GITMOON_WEBHOOK_SECRET` |
| `cloudflare_token` | Token Cloudflare com as permissões pedidas por nome, sem validade (0, padrão: não manda `expires_on`) ou 1–365 dias. Recusa permissões que criam tokens ou mexem na conta | `CLOUDFLARE_TOKEN_CREATOR` + `CLOUDFLARE_ACCOUNT_ID` | `CLOUDFLARE_API_TOKEN` |
| `railway_variables` | Grava até 20 variáveis num serviço (`variableCollectionUpsert`, sem apagar as outras). Segredo só via `from_cofre` | `RAILWAY_API_TOKEN`, `RAILWAY_TOKEN` (Bearer) ou `RAILWAY_PROJECT_TOKEN` (`Project-Access-Token`) | — (não cria segredo) |
| `supabase_readonly_db` | Papel Postgres somente leitura (`default_transaction_read_only`, `NOINHERIT`, `NOBYPASSRLS`, limite de conexões, timeout) + URL do **session pooler** (porta 5432) | `SUPABASE_ACCESS_TOKEN` (personal access token) | `SUPABASE_DB_URL_RO` |

Detalhes:
- `save_as` nunca pode ser a própria credencial da ação (senão a ação apagaria a credencial).
- Se `save_as` já existe no Cofre, o cartão avisa que o valor novo **substitui** o atual.
- `supabase_readonly_db`: papéis reservados (`postgres`, `service_role`, `authenticator`, `supabase_*`, `pg_*`…) e schemas
  internos (`auth`, `vault`, `storage`…) são recusados. Papel que já existe só tem a senha trocada com `rotate: true` **e**
  se o comentário do papel começa com `vertal-provisioned` (criado por esta ação). `GRANT SELECT ON ALL TABLES` vale para as
  tabelas que existem hoje; tabelas novas precisam rodar de novo (rotate). RLS continua valendo para o papel.
- `cloudflare_token`: tenta primeiro token da conta (`/accounts/{id}/tokens`); se o criador for token de usuário (403/404),
  usa `/user/tokens`. Permissões de zona valem para todas as zonas da conta.
- `gitmoon_key`: chama `POST /api/v1/user/keys` (ferramenta `create_api_key` do GitMoon, gitmoom PR #89) com
  `{name, scopes, repositories:[repo], expiresInDays}` e recebe `{key: "gitmoon_…", apiKey: {id, expiresAt}}` (a chave
  aparece só nessa resposta e vai direto para o Cofre). A credencial do Cofre (`GITMOON_ADMIN_TOKEN`/`GITMOON_TOKEN`)
  precisa ter o escopo **`keys:write`**, que nunca vem implícito (chaves antigas "todas as permissões" e OAuth não têm).
  O GitMoon garante: escopos ⊆ os da chave que chama, repositórios ⊆ os dela, validade ≤ a dela, mesmo limite de chaves
  ativas do plano do site (STARTER 1, PRO 5). `dono/nome` vira `nome` (repos do próprio dono; id UUID também vale).
  Erros: `plan_limit` → `provider_plan_limit`; `insufficient_scope`/`oauth_not_allowed` → `provider_missing_scope`;
  `*_escalation` → `provider_escalation`. Revogar: `DELETE /api/v1/user/keys/{id}` (a chave do Cofre só revoga as que criou).

## Onde está o código

- `supabase/functions/_shared/provisioning/core.ts` — puro: flag/allowlist, validação, texto do cartão, token HMAC,
  mensagens, ferramenta do chat (`PROVISION_TOOL_PROMPT`, `PROVISION_CHAT_RULES`, `parseProvisionAgentAction`).
- `supabase/functions/_shared/provisioning/providers.ts` — chamadas a GitMoon, Cloudflare, Railway e Supabase (fetch injetado).
- `supabase/functions/_shared/provisioning/server.ts` — Cofre: lê credencial do dono, executa, grava o segredo, audita.
- Rota: `kubo-secrets` (`POST {action: "provision_catalog" | "provision_prepare" | "provision_execute"}`).
- Chat: ferramenta `provision` (`src/lib/provisioning/runProvision.ts` → cartão `approveApi` → execute); linhas marcadas
  `PROVISIONING` em `_shared/chatAgent.ts`, `creative-router/index.ts` e `src/lib/chatAgent/runAction.ts`
  (liberadas no engine guard por `provisioningAllow`).
- Testes: `src/test/provisioning.test.ts`, `src/test/provisioning-engine.test.ts`.

## Flag (segredo avulso vence o `VERTAL_GPU_CONFIG`)

| Chave | Efeito |
|---|---|
| `VERTAL_PROVISIONING_ENABLED` | `"false"` desliga tudo na hora (interruptor, sem deploy). Ausente = ligado para a lista. |
| `VERTAL_PROVISIONING_USER_IDS` | vazio = só a conta do Laércio (`5441b397-…`); lista de UUIDs; `"*"` = todos (decisão dele). |
| `VERTAL_PROVISIONING_ACTIONS` | vazio = todas; lista = só essas (ex.: `["gitmoon_webhook","railway_variables"]`). |

O interruptor vale também entre o cartão e o "sim": desligou, o execute responde `not_enabled`.

## Como Picucho, LOUCA e MABUX reaproveitam

Os três rodam fora do Supabase (Workers/Railway), mas o usuário é o mesmo Vertal ID. O caminho recomendado é **não
duplicar a lógica** e chamar a rota do Vertal Dev com o JWT do usuário:

1. O agente do produto monta `params` (mesmo formato da tabela acima) e chama
   `POST https://sccizjlpwezsgaxkclot.supabase.co/functions/v1/kubo-secrets` com
   `{action: "provision_prepare", params}` e o `Authorization: Bearer <JWT Vertal ID do usuário>`.
2. Mostra `summary` no cartão de confirmação do próprio produto (Picucho/LOUCA/MABUX já têm cartão de aprovação).
3. Só no clique "Confirmar": `{action: "provision_execute", params: pending.params, token: pending.token}`.
4. Mostra ao usuário só `saved.env_key` + `saved.masked_hint` e os ids de `info`. Nunca guarda o token do cartão.

Se o produto ainda não tem o JWT do Vertal ID do usuário (ex.: login próprio), use o núcleo direto: copie
`_shared/provisioning/{core,providers}.ts` (sem dependências; rodam em Workers/Node 18+) e implemente o equivalente a
`server.ts` sobre o cofre do produto (D1/Postgres), mantendo as 5 regras do topo e os testes de
`src/test/provisioning.test.ts`. A allowlist de cada produto é dele (ex.: D1 `provisioning_emails` com o padrão das 3
contas do Laércio), separada da do Vertal Dev.

Ordem sugerida: Picucho (já tem Cofre + cartão) → LOUCA (Cofre + navegador) → MABUX.

## Teste ao vivo (manual, conta do Laércio)

1. Logado em vertal.dev, no console: `supabase.functions.invoke('kubo-secrets', {body: {action: 'provision_catalog'}})`
   → lista as ações e o que falta no Cofre (só nomes).
2. No Vertal Chat: "crie um webhook de push no repositório X do GitMoon apontando para https://…" → cartão → Confirmar
   → resposta com `GITMOON_WEBHOOK_SECRET (abcd••••wxyz)` e o id do webhook.


## Sem validade (2026-12-19)

Pedido do Laércio: "Tem que ser validade eterna". `expires_days` aceita `0` (também `"never"`, `"nunca"`,
`"sem validade"`), e 0 é o padrão em `gitmoon_key` e `cloudflare_token`. O GitMoon só cria chave sem validade
quando a chave do Cofre também não vence (senão `expiry_escalation` → `provider_escalation`, nada é criado).
A Cloudflare recebe o pedido sem `expires_on`. Cartão e descrição no Cofre dizem "sem validade".

## Testar credenciais (`provision_check`)

`kubo-secrets` `{action:"provision_check"}` (mesma flag/allowlist) testa SÓ COM LEITURA as credenciais do Cofre do
próprio usuário: `SUPABASE_ACCESS_TOKEN` → `GET /v1/projects` (quantos projetos), `CLOUDFLARE_TOKEN_CREATOR` →
`/user/tokens/verify` ou `/accounts/{id}/tokens/verify` (situação e validade), `GITMOON_ADMIN_TOKEN` → `GET /user/keys`.
A resposta nunca leva valor; a auditoria registra o uso.

## Valor pelo cabeçalho (`value_from_header`)

`create`/`rotate` do Cofre aceitam `value_from_header: true` e leem o valor de `X-Kubo-Secret-Value` em vez do corpo.
Mesmas regras (só o dono, mesmas validações). Serve a ferramentas que injetam o valor na rede, para ele nunca passar
por arquivo, log ou chat.
