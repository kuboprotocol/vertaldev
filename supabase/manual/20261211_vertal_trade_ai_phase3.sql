-- Vertal Trade AI · Fase 3 (PROPOSTO — NÃO APLICADO; acompanha o PR rascunho da Fase 3).
-- Fica em supabase/manual/ de propósito (a integração do Supabase aplica supabase/migrations/ no merge).
-- Puramente aditivo: só CREATE ... IF NOT EXISTS; não altera nem apaga nada das Fases 1 e 2.
-- Tudo aqui é SIMULADO ou de aviso: carteira virtual (paper), execuções simuladas, alertas e execuções do laboratório.
-- Nenhuma chave/semente é guardada. RLS: o cliente só LÊ as próprias linhas; escrita só service role (edge function).
-- Nomes conferidos em produção em 09/12/2026 (só leitura): nenhuma tabela trade_paper_*, trade_alert* ou trade_backtest_*.

begin;

create table if not exists public.trade_paper_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  epoch integer not null default 1 check (epoch >= 1),
  start_usd numeric(20,8) not null default 10000 check (start_usd > 0),
  cash_usd numeric(20,8) not null check (cash_usd >= 0),
  positions jsonb not null default '[]'::jsonb,
  realized_pnl_usd numeric(20,8) not null default 0,
  fees_paid_usd numeric(20,8) not null default 0 check (fees_paid_usd >= 0),
  gas_paid_usd numeric(20,8) not null default 0 check (gas_paid_usd >= 0),
  last_tick_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.trade_paper_fills (
  id text primary key check (id like 'pf\_%'),
  user_id uuid not null references auth.users(id) on delete cascade,
  epoch integer not null,
  asset text not null,
  side text not null check (side in ('buy','sell')),
  qty numeric(38,18) not null check (qty > 0),
  mid_price_usd numeric(30,12) not null check (mid_price_usd > 0),
  fill_price_usd numeric(30,12) not null check (fill_price_usd > 0),
  notional_usd numeric(20,8) not null check (notional_usd >= 0),
  fee_usd numeric(20,8) not null check (fee_usd >= 0),
  gas_usd numeric(20,8) not null check (gas_usd >= 0),
  slippage_bps numeric(10,2) not null,
  slippage_model text not null check (slippage_model in ('jupiter','orderbook','fallback')),
  price_sources jsonb not null default '[]'::jsonb,
  realized_pnl_usd numeric(20,8),
  source text not null check (source in ('manual','agent')),
  strategy text,
  signal_id text,
  reason text,
  label text not null default 'simulado' check (label = 'simulado'),
  created_at timestamptz not null default now()
);
create index if not exists trade_paper_fills_user_idx on public.trade_paper_fills (user_id, created_at desc);

create table if not exists public.trade_alerts (
  id text primary key check (id like 'al\_%'),
  user_id uuid not null references auth.users(id) on delete cascade,
  asset text not null,
  rule jsonb not null,
  active boolean not null default true,
  last_triggered_at timestamptz,
  last_value jsonb,
  created_at timestamptz not null default now()
);
create index if not exists trade_alerts_user_idx on public.trade_alerts (user_id);

create table if not exists public.trade_alert_notifications (
  id bigserial primary key,
  alert_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  asset text not null,
  kind text not null check (kind in ('price','regime','risk')),
  message text not null,
  value jsonb,
  action text not null default 'notify_only' check (action = 'notify_only'),
  created_at timestamptz not null default now()
);
create index if not exists trade_alert_notifications_user_idx on public.trade_alert_notifications (user_id, created_at desc);

create table if not exists public.trade_backtest_runs (
  id text primary key check (id like 'bt\_%'),
  user_id uuid not null references auth.users(id) on delete cascade,
  asset text not null,
  interval_min integer not null,
  source text not null,
  settings jsonb not null,
  summary jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists trade_backtest_runs_user_idx on public.trade_backtest_runs (user_id, created_at desc);

alter table public.trade_paper_accounts enable row level security;
alter table public.trade_paper_fills enable row level security;
alter table public.trade_alerts enable row level security;
alter table public.trade_alert_notifications enable row level security;
alter table public.trade_backtest_runs enable row level security;

revoke all on public.trade_paper_accounts, public.trade_paper_fills, public.trade_alerts, public.trade_alert_notifications, public.trade_backtest_runs from anon;

drop policy if exists trade_paper_accounts_own_read on public.trade_paper_accounts;
create policy trade_paper_accounts_own_read on public.trade_paper_accounts for select to authenticated using (user_id = auth.uid());
drop policy if exists trade_paper_fills_own_read on public.trade_paper_fills;
create policy trade_paper_fills_own_read on public.trade_paper_fills for select to authenticated using (user_id = auth.uid());
drop policy if exists trade_alerts_own_read on public.trade_alerts;
create policy trade_alerts_own_read on public.trade_alerts for select to authenticated using (user_id = auth.uid());
drop policy if exists trade_alert_notifications_own_read on public.trade_alert_notifications;
create policy trade_alert_notifications_own_read on public.trade_alert_notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists trade_backtest_runs_own_read on public.trade_backtest_runs;
create policy trade_backtest_runs_own_read on public.trade_backtest_runs for select to authenticated using (user_id = auth.uid());

commit;
