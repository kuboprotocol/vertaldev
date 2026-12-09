-- Vertal Trade AI · Fase 5 · endurecimento OPCIONAL dos privilégios das tabelas das Fases 1–3 (PROPOSTO — NÃO APLICADO).
-- Hoje (conferido em produção em 09/12/2026 com scripts/trade-rls-live-check.sql): as 14 tabelas têm RLS ligado, anon sem
-- acesso e nenhuma política de escrita — o cliente NÃO consegue gravar. Mas o papel "authenticated" ainda tem o privilégio
-- padrão de INSERT/UPDATE/DELETE (o RLS é quem barra). Defesa em profundidade: tirar o privilégio também, como já é na Fase 4.
-- Não muda dados nem colunas; o servidor usa service role (não é afetado). Nenhum código do front grava nessas tabelas
-- (conferido: nenhum supabase.from('trade_...') em src/). Desfazer: grant insert, update, delete on ... to authenticated.
revoke insert, update, delete on
  public.trade_users, public.trade_wallet_links, public.trade_proposals, public.trade_approvals, public.trade_transactions,
  public.trade_events, public.trade_fees, public.trade_wallet_addresses, public.trade_paper_accounts, public.trade_paper_fills,
  public.trade_alerts, public.trade_alert_notifications, public.trade_backtest_runs
from authenticated;
