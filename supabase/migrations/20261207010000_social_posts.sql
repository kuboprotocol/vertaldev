-- Posts automáticos nas redes do próprio usuário (Vertal Chat). Ver docs/POSTS-AUTOMATICOS-REDES.md.
-- Aditiva: duas tabelas novas, nada existente muda. O job do pg_cron NÃO é criado aqui
-- (aplicar à mão, com a chave no Vault, quando a flag SOCIAL_POSTS_ENABLED for ligada).

create table if not exists public.social_post_series (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid,
  title text not null check (char_length(title) <= 200),
  -- redes, itens do rodízio, intervalo, menções, hashtags, destinos e rascunho aprovado (validados no servidor)
  spec jsonb not null,
  status text not null default 'pending_approval'
    check (status in ('pending_approval', 'active', 'paused', 'stopped', 'cancelled', 'done')),
  cursor integer not null default 0,
  run_count integer not null default 0,
  attempts integer not null default 0 check (attempts between 0 and 10),
  next_run_at timestamptz,
  last_run_at timestamptz,
  stop_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists social_post_series_due_idx on public.social_post_series (next_run_at) where status = 'active';
create index if not exists social_post_series_user_idx on public.social_post_series (user_id, created_at desc);

create table if not exists public.social_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  series_id uuid references public.social_post_series(id) on delete set null,
  network text not null check (network in ('x', 'instagram', 'facebook', 'linkedin', 'threads', 'bluesky', 'tiktok', 'youtube')),
  text text not null,
  item_name text,
  status text not null check (status in ('posted', 'failed')),
  external_id text,
  error text,
  error_class text,
  credits integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists social_posts_user_net_idx on public.social_posts (user_id, network, created_at desc);

alter table public.social_post_series enable row level security;
alter table public.social_posts enable row level security;

-- O usuário só LÊ o que é dele; gravação só pelo servidor (service role), como fluxos_connections.
drop policy if exists "social_post_series_select_own" on public.social_post_series;
create policy "social_post_series_select_own" on public.social_post_series for select to authenticated using (auth.uid() = user_id);
drop policy if exists "social_posts_select_own" on public.social_posts;
create policy "social_posts_select_own" on public.social_posts for select to authenticated using (auth.uid() = user_id);

revoke insert, update, delete on public.social_post_series from anon, authenticated;
revoke insert, update, delete on public.social_posts from anon, authenticated;
grant select on public.social_post_series to authenticated;
grant select on public.social_posts to authenticated;
