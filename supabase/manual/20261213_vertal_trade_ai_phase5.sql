-- Vertal Trade AI · Fase 5 (PROPOSTO — NÃO APLICADO; acompanha o PR rascunho da Fase 5).
-- Fica em supabase/manual/ de propósito (a integração do Supabase aplica supabase/migrations/ no merge).
-- Puramente aditivo: só CREATE ... IF NOT EXISTS / CREATE OR REPLACE de objetos NOVOS; não altera nem apaga nada das Fases 1–4.
-- Cada recurso só é usado com o próprio flag ligado (VERTAL_TRADE_RATE_LIMITS, _METRICS, _ADMIN_CONSOLE, _ONBOARDING,
-- _ALERT_NOTIFY/_ALERT_EMAIL, _SCHEDULED_PAPER). Sem estas tabelas, os recursos respondem "migration_pending" (o resto segue).
--
-- RLS: escrita SÓ service role (edge function). O cliente lê apenas as próprias linhas onde faz sentido (avisos, tutorial,
-- agendamento, métricas próprias). Lista de beta e auditoria do admin: nenhum acesso do cliente (nem leitura).

-- 1) Limite por usuário e por op (janela de 60 s) ------------------------------------------------------------
create table if not exists public.trade_rate_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  op text not null check (char_length(op) between 1 and 40),
  window_start timestamptz not null,
  hits integer not null default 0 check (hits >= 0),
  primary key (user_id, op, window_start)
);
create index if not exists trade_rate_limits_window_idx on public.trade_rate_limits (window_start);
alter table public.trade_rate_limits enable row level security;
revoke all on public.trade_rate_limits from anon, authenticated;

-- +1 atômico (upsert) e devolve o total da janela. Só o service role executa.
create or replace function public.trade_rate_hit(p_user_id uuid, p_op text, p_window_start timestamptz)
returns integer
language sql
security invoker
set search_path = public
as $$
  insert into public.trade_rate_limits as t (user_id, op, window_start, hits)
  values (p_user_id, left(p_op, 40), p_window_start, 1)
  on conflict (user_id, op, window_start) do update set hits = t.hits + 1
  returning t.hits;
$$;
revoke all on function public.trade_rate_hit(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.trade_rate_hit(uuid, text, timestamptz) to service_role;

-- 2) Métricas e erros ----------------------------------------------------------------------------------------
create table if not exists public.trade_metrics (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  op text not null check (char_length(op) between 1 and 40),
  status integer not null,
  ms integer not null check (ms >= 0),
  error text check (error is null or char_length(error) <= 80),
  sources_failed text[] not null default '{}',
  scheduled boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists trade_metrics_user_time_idx on public.trade_metrics (user_id, created_at desc);
create index if not exists trade_metrics_time_idx on public.trade_metrics (created_at desc);
alter table public.trade_metrics enable row level security;
revoke all on public.trade_metrics from anon;
revoke insert, update, delete on public.trade_metrics from authenticated;
drop policy if exists trade_metrics_own_read on public.trade_metrics;
create policy trade_metrics_own_read on public.trade_metrics for select to authenticated using (user_id = auth.uid());

-- 3) Console de beta (admin) ---------------------------------------------------------------------------------
-- A lista raiz continua no VERTAL_GPU_CONFIG (VERTAL_TRADE_USER_IDS). Esta tabela só ACRESCENTA quem um admin liberar
-- (com VERTAL_TRADE_ADMIN_CONSOLE ligado). Começa VAZIA: ninguém é liberado por esta migração.
create table if not exists public.trade_beta_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null check (status in ('allowed', 'revoked')),
  limits jsonb not null default '{}'::jsonb,
  note text check (note is null or char_length(note) <= 200),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.trade_beta_access enable row level security;
revoke all on public.trade_beta_access from anon, authenticated;

create table if not exists public.trade_admin_audit (
  id text primary key,
  admin_id uuid not null references auth.users(id),
  action text not null check (action in ('beta_allow', 'beta_revoke', 'beta_limits', 'beta_note')),
  target_user_id uuid not null,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index if not exists trade_admin_audit_time_idx on public.trade_admin_audit (created_at desc);
alter table public.trade_admin_audit enable row level security;
revoke all on public.trade_admin_audit from anon, authenticated;

-- 4) Avisos dos alertas (opt-in) -----------------------------------------------------------------------------
create table if not exists public.trade_notify_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  in_app boolean not null default true,
  browser boolean not null default false,
  email boolean not null default false,
  email_daily_max integer not null default 3 check (email_daily_max between 1 and 5),
  updated_at timestamptz not null default now()
);
alter table public.trade_notify_prefs enable row level security;
revoke all on public.trade_notify_prefs from anon;
revoke insert, update, delete on public.trade_notify_prefs from authenticated;
drop policy if exists trade_notify_prefs_own_read on public.trade_notify_prefs;
create policy trade_notify_prefs_own_read on public.trade_notify_prefs for select to authenticated using (user_id = auth.uid());

create table if not exists public.trade_notify_log (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  channel text not null check (channel in ('email')),
  alert_id text not null,
  status text not null check (status in ('sent', 'skipped', 'failed')),
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists trade_notify_log_user_time_idx on public.trade_notify_log (user_id, created_at desc);
alter table public.trade_notify_log enable row level security;
revoke all on public.trade_notify_log from anon;
revoke insert, update, delete on public.trade_notify_log from authenticated;
drop policy if exists trade_notify_log_own_read on public.trade_notify_log;
create policy trade_notify_log_own_read on public.trade_notify_log for select to authenticated using (user_id = auth.uid());

-- 5) Tutorial ------------------------------------------------------------------------------------------------
create table if not exists public.trade_onboarding (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version integer not null check (version >= 1),
  completed_at timestamptz not null default now()
);
alter table public.trade_onboarding enable row level security;
revoke all on public.trade_onboarding from anon;
revoke insert, update, delete on public.trade_onboarding from authenticated;
drop policy if exists trade_onboarding_own_read on public.trade_onboarding;
create policy trade_onboarding_own_read on public.trade_onboarding for select to authenticated using (user_id = auth.uid());

-- 6) Agentes do paper agendados (opt-in por usuário; só a conta SIMULADA) ------------------------------------
create table if not exists public.trade_paper_schedules (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  interval_min integer not null check (interval_min in (60, 240, 720, 1440)),
  assets text[] not null check (cardinality(assets) between 1 and 3),
  next_run_at timestamptz not null,
  last_run_at timestamptz,
  last_status text,
  updated_at timestamptz not null default now()
);
create index if not exists trade_paper_schedules_due_idx on public.trade_paper_schedules (next_run_at) where enabled;
alter table public.trade_paper_schedules enable row level security;
revoke all on public.trade_paper_schedules from anon;
revoke insert, update, delete on public.trade_paper_schedules from authenticated;
drop policy if exists trade_paper_schedules_own_read on public.trade_paper_schedules;
create policy trade_paper_schedules_own_read on public.trade_paper_schedules for select to authenticated using (user_id = auth.uid());

-- 7) Limpeza (função; o job abaixo só é criado no passo opcional) --------------------------------------------
create or replace function public.trade_phase5_cleanup()
returns void
language sql
security invoker
set search_path = public
as $$
  delete from public.trade_rate_limits where window_start < now() - interval '1 day';
  delete from public.trade_metrics where created_at < now() - interval '30 days';
  delete from public.trade_notify_log where created_at < now() - interval '90 days';
$$;
revoke all on function public.trade_phase5_cleanup() from public, anon, authenticated;
grant execute on function public.trade_phase5_cleanup() to service_role;

-- 8) PASSO OPCIONAL (só depois do OK do Laércio para os agentes agendados): NÃO roda junto com o resto.
-- Pré-requisitos: VERTAL_TRADE_CRON_KEY (≥ 32 caracteres) dentro do VERTAL_GPU_CONFIG e a MESMA chave no Vault como
-- 'vertal_trade_cron_key'. O job chama a edge function existente vertal-code-ai (?app=trade_cron) a cada 15 min; com
-- VERTAL_TRADE_SCHEDULED_PAPER / VERTAL_TRADE_ALERT_EMAIL desligados, a resposta é só "nada a fazer".
--
-- select cron.schedule('vertal-trade-scheduled-tick', '*/15 * * * *', $cron$
--   select net.http_post(
--     url := 'https://sccizjlpwezsgaxkclot.supabase.co/functions/v1/vertal-code-ai?app=trade_cron',
--     headers := jsonb_build_object('Content-Type', 'application/json', 'x-vertal-trade-cron',
--       (select decrypted_secret from vault.decrypted_secrets where name = 'vertal_trade_cron_key')),
--     body := '{}'::jsonb, timeout_milliseconds := 55000);
-- $cron$);
-- select cron.schedule('vertal-trade-phase5-cleanup', '37 4 * * *', $cron$ select public.trade_phase5_cleanup(); $cron$);
--
-- Desligar: select cron.unschedule('vertal-trade-scheduled-tick'); select cron.unschedule('vertal-trade-phase5-cleanup');
