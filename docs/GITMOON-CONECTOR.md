# GitMoon em Conectores (automático)

O GitMoon é o lugar do código no ecossistema Vertal. Com o **Vertal ID** (docs/VERTAL-ID.md) a conta do Vertal.dev já vale
no GitMoon, e a sincronização Vertal Dev → GitMoon (função `gitmoon-sync`) manda cada app salvo para um repositório privado.
Por isso o conector **não tem configuração**: aparece em Conectores como "Connected · automatic".

## O que a pessoa vê (`/connectors/gitmoon`)
- Conectado · automático, e a conta GitMoon dela (o e-mail, quando o espaço já foi ligado à conta real pelo Vertal ID).
- Tokens grátis restantes (de 2.500), lidos da GitMoon Service API (`GET /tenants/vd_<id>` → `tokensRemaining`).
- Repositórios sincronizados (tabela `gitmoon_sync`): app, repositório, último commit, quando, estado (Synced / Needs attention / Waiting) e "Open".
- **Open GitMoon** (entra pelo Vertal ID, sem novo cadastro). Cada repositório abre direto em `/dashboard/repositories/<id>`.
- Chave **"Send every saved app to GitMoon"** (pausar/retomar por pessoa).
- **Sync now**: manda todos os apps com código (até `sync_now_limit`, padrão 25), útil para apps antigos que nunca foram sincronizados.
- GitHub continua opcional (link para o conector GitHub).

Ao abrir a página, o espaço GitMoon (`vd_<id>`) é criado se ainda não existe (idempotente; os 2.500 tokens só uma vez).

## Peças
| Onde | O quê |
|---|---|
| `supabase/migrations/20261202190000_gitmoon_connector.sql` | chave `gitmoon_connector` em `vertal_ecosystem_config`, tabela `gitmoon_sync_prefs`, gatilho que pula quem pausou, `vertal_ecosystem_access()` devolve `gitmoon_connector`; registra `gitmoon_sync`/`get_gitmoon_sync_config` (já estavam em produção) |
| `supabase/functions/gitmoon-sync` | além de `{project_id}`: ações `status`, `set_auto_sync`, `sync_all` (sessão da pessoa + liberação no servidor) |
| `supabase/functions/_shared/gitmoonConnector.ts` | funções puras (links, estado, erros amigáveis, leitura do status) |
| `src/lib/gitmoonConnector/*`, `src/pages/ConnectorGitMoonPage.tsx` | cartão fixado no topo de Conectores + página |
| GitMoon (`kuboprotocol/gitmoom`) | `tenantView` devolve `linkedAccount` (e-mail/nome/plano) quando o espaço já foi ligado pelo Vertal ID |

Sem novas Edge secrets (kubovibe está perto de 100): as chaves seguem no Vault (`gitmoon_service_key_vertal_dev`, `gitmoon_sync_secret`).
Nenhuma função nova (o plano limita o número de funções): tudo dentro da `gitmoon-sync`.

## Pausa
- Linha em `gitmoon_sync_prefs` com `auto_sync = false` → o gatilho `projects_gitmoon_sync` não chama a função, e a função
  também recusa chamadas do gatilho para essa pessoa (`skipped: "paused"`).
- Sem linha = ligado (comportamento de antes). "Sync now" funciona mesmo pausado (é um pedido explícito).

## Liga/desliga (sem deploy)
`vertal_ecosystem_config` chave `gitmoon_connector`: `{enabled, emails, gitmoon_url, free_tokens, sync_now_limit}`.
Hoje só kuboprotocol@gmail.com e brazilverde@gmail.com. `"*"` em `emails` = todos.

## Rollback
```sql
update public.vertal_ecosystem_config set value = jsonb_set(value, '{enabled}', 'false') where key = 'gitmoon_connector';
-- volta a sincronizar todo mundo, mesmo quem pausou:
update public.gitmoon_sync_prefs set auto_sync = true;
```
O cartão some, as ações respondem `{enabled:false}`, o gatilho segue como antes. Nada é apagado.

## Apps do Vibe Code (VIBE_GITMOON, 10/12/2026)

- Antes, só apps com `projects.generated_code` (Chat/Builder) iam para o GitMoon. Apps do Vibe Code guardam os arquivos no cofre (`vibe_project_files`) e ficavam de fora.
- Agora o gatilho `vibe_checkpoints_gitmoon_sync` (migração `20261210200000_gitmoon_sync_vibe_checkpoints.sql`) pede um sync a cada checkpoint do cofre de um projeto (`project_repo = 'cofre:<project_id>'`): um por "Aplicar alterações" ou rollback, sempre depois de todos os arquivos gravados. Mesma pausa por usuário e mesmo segredo do gatilho antigo.
- O gitmoon-sync monta o commit com `_shared/gitmoonVibeFiles.ts`: versão mais nova de cada arquivo do cofre (arquivo vazio ou caminho com `..` fica de fora) + `generated_code` como `index.html` quando o cofre não tem.
- Sem laço (o gitmoon-sync só grava em `gitmoon_sync`) e sem duplicata (conteúdo igual = sem commit; repositório criado por nome determinístico, idempotente no GitMoon).
- Desligar só esta parte: `drop trigger if exists vibe_checkpoints_gitmoon_sync on public.vibe_checkpoints;`

## Contagem e "Sync now" com apps do Vibe Code (VIBE_GITMOON_COUNT, 10/12/2026)

O status do conector (apps com código / não sincronizados) e o "Sync now" contam projetos com `generated_code` **e** apps do Vibe Code: projetos com checkpoint do cofre (`vibe_checkpoints.project_repo = "cofre:<project_id>"`), o mesmo critério do gatilho `vibe_checkpoints_gitmoon_sync`. Regra pura em `_shared/gitmoonVibeFiles.ts` (`vibeProjectIds`, `mergeSyncCandidates`). Sem SQL.
