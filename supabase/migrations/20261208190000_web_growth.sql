-- Crescer na internet (VERTAL_WEB_GROWTH, desligado por padrão). Ver docs/VERTAL-WEB-GROWTH.md.
-- Aditiva: três tabelas novas, nada existente muda. Sem pg_cron aqui (o relatório da noite usa o Agendador do chat).
-- Gravação só pelo servidor (service role, creative-router); o usuário só LÊ o que é dele.

create table if not exists public.web_growth_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  -- nicho, tópicos, voz, idiomas, metas, canais, contas vigiadas, perfis próprios, site, tetos (validado no servidor)
  profile jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.web_growth_opportunities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  channel text not null check (channel in ('x', 'linkedin', 'threads', 'instagram', 'facebook', 'bluesky', 'communities', 'web')),
  kind text not null check (kind in ('reply', 'post', 'article')),
  source_url text not null check (char_length(source_url) <= 600),
  source_post_id text,
  source_author text,
  source_text text check (char_length(source_text) <= 1200),
  -- métricas públicas lidas, motivos do radar, de onde veio (navigator/api/web/rss)
  signal jsonb not null default '{}'::jsonb,
  score integer not null default 0 check (score between 0 and 100),
  -- ângulos de resposta / rascunho / ideia de artigo, com fontes
  draft jsonb not null default '{}'::jsonb,
  final_text text check (char_length(final_text) <= 3000),
  status text not null default 'new' check (status in ('new', 'approved', 'sent', 'skipped', 'published', 'failed', 'expired')),
  sent_url text,
  lang text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists web_growth_opp_unique_idx on public.web_growth_opportunities (user_id, channel, kind, source_url);
create index if not exists web_growth_opp_user_idx on public.web_growth_opportunities (user_id, created_at desc);
create index if not exists web_growth_opp_decided_idx on public.web_growth_opportunities (user_id, decided_at desc) where status in ('approved', 'sent', 'published');

create table if not exists public.web_growth_metrics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  channel text not null check (channel in ('x', 'linkedin', 'threads', 'instagram', 'facebook', 'bluesky', 'communities', 'web')),
  post_url text not null check (char_length(post_url) <= 600),
  opportunity_id uuid references public.web_growth_opportunities(id) on delete set null,
  angle text,
  format text,
  posted_at timestamptz,
  captured_at timestamptz not null default now(),
  impressions bigint check (impressions >= 0),
  likes bigint check (likes >= 0),
  replies bigint check (replies >= 0),
  reposts bigint check (reposts >= 0),
  bookmarks bigint check (bookmarks >= 0),
  clicks bigint check (clicks >= 0),
  followers bigint check (followers >= 0),
  source text not null check (source in ('api', 'navigator', 'manual'))
);

create index if not exists web_growth_metrics_user_idx on public.web_growth_metrics (user_id, captured_at desc);
create index if not exists web_growth_metrics_post_idx on public.web_growth_metrics (user_id, post_url, captured_at desc);

alter table public.web_growth_profiles enable row level security;
alter table public.web_growth_opportunities enable row level security;
alter table public.web_growth_metrics enable row level security;

drop policy if exists "web_growth_profiles_select_own" on public.web_growth_profiles;
create policy "web_growth_profiles_select_own" on public.web_growth_profiles for select to authenticated using (auth.uid() = user_id);
drop policy if exists "web_growth_opp_select_own" on public.web_growth_opportunities;
create policy "web_growth_opp_select_own" on public.web_growth_opportunities for select to authenticated using (auth.uid() = user_id);
drop policy if exists "web_growth_metrics_select_own" on public.web_growth_metrics;
create policy "web_growth_metrics_select_own" on public.web_growth_metrics for select to authenticated using (auth.uid() = user_id);

revoke insert, update, delete on public.web_growth_profiles from anon, authenticated;
revoke insert, update, delete on public.web_growth_opportunities from anon, authenticated;
revoke insert, update, delete on public.web_growth_metrics from anon, authenticated;
revoke all on public.web_growth_profiles from anon;
revoke all on public.web_growth_opportunities from anon;
revoke all on public.web_growth_metrics from anon;
grant select on public.web_growth_profiles to authenticated;
grant select on public.web_growth_opportunities to authenticated;
grant select on public.web_growth_metrics to authenticated;
