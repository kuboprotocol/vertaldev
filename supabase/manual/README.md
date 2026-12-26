# SQL manual (não é migration automática)

Arquivos aplicados uma única vez, à mão, no banco de produção
(`sccizjlpwezsgaxkclot`). Ficam fora de `supabase/migrations/` de propósito:
um banco novo montado pelas migrations já tem esses objetos, e rodar estes
arquivos de novo nele duplicaria políticas.

| Arquivo | O que faz | Aplicado em |
|---|---|---|
| `20261102_restore_missing_objects.sql` | Cria os objetos (tabelas, funções, views, políticas e triggers) que existem nas migrations mas nunca chegaram à produção, que foi montada com os blocos consolidados `part_001`–`part_005`. Extraído só com comandos sobre objetos ausentes; funções e views na definição mais recente. Não redefine nada que já existe. | 2026-11-01, migration `restore_missing_objects` |
| `20261204_backfill_vertalcompany_entri.sql` | Proposto: grava em Mine o vertalcompany.com comprado pela Entri antes de o app mandar userId. Só se a sincronização não cobrir. | não aplicado |
| `20261205_vertal_domain_buy_orders.sql` | Proposto: livro de pedidos do "compro o domínio pra você" (idempotência, tetos, auditoria). Sem ela o modo real recusa a compra. Ver docs/VERTAL-COMPRA-DE-DOMINIO.md. | não aplicado |
| `20261209_vertal_trade_ai.sql` | Tabelas do Vertal Trade AI (Fase 1, testnet): propostas, aprovações, transações (anti-replay), eventos, taxas (registradas, não cobradas), carteiras Solana, risco, segurança. RLS em tudo. Ver docs/VERTAL-TRADE-AI.md. | 2026-12-09 (Management API, com o OK do Laércio; nomes conferidos sem colisão) |
| `20261210_vertal_trade_ai_phase2.sql` | Proposto (Fase 2): `trade_wallet_addresses` para endereços Nervos `ckt1...` (passam de 64 caracteres). Só CREATE IF NOT EXISTS + RLS. | **aplicado em 09/12/2026** |
| `20261211_vertal_trade_ai_phase3.sql` | Proposto (Fase 3): paper trading (`trade_paper_accounts`, `trade_paper_fills`), alertas só-aviso (`trade_alerts`, `trade_alert_notifications`) e `trade_backtest_runs`. Só CREATE IF NOT EXISTS + RLS (cliente só lê as próprias linhas). | não aplicado |
| `20261102_harden_restored_objects.sql` | Views restauradas com `security_invoker` (`affiliate_install_stats` exporia todos os afiliados), `detect_fraud_by_ip` só para service role, `can_be_affiliate` fora do acesso anônimo, `search_path` fixo em `update_shortlinks_updated_at`. | 2026-11-01, migration `harden_restored_objects` |

Desvio intencional: as tabelas `app_logos`, `logo_ai_generations`,
`app_integrations`, `app_deployments`, `app_navbar_configs`, `app_analytics` e
`stripe_transactions` são criadas sem a FK `app_id -> public.apps(id)`, porque a
tabela `apps` não existe em nenhuma migration nem em produção.

Endurecimento adicional (não estava nas migrations): RLS em `oauth_states`
(o usuário só insere o próprio state; o callback lê com a service role) e em
`stripe_webhook_events` (só service role).

Também ficaram de fora `enqueue_email`, `delete_email`, `move_to_dlq` e
`read_email_batch`: são atalhos para funções `internal.*` que dependem da
extensão `pgmq`, que não está instalada, e nada no código as chama.

Objetos deixados de fora porque uma migration posterior os removeu de
propósito: `mcp_api_keys`, `mcp_tool_calls`, `validate_mcp_api_key`,
`find_referrer_by_code`, `get_creative_audit_logs`, `api_credentials_safe`,
`web3_connections_safe`.
