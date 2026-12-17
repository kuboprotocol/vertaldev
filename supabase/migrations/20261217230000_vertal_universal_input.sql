-- Input Universal (UNIVERSAL_INPUT; ver docs/VERTAL-INPUT-UNIVERSAL.md).
-- Só tabelas novas: nada existente muda. Sem esta migração, o Input Universal funciona igual, guardando o histórico
-- no navegador e sem ajustes da área administrativa.

-- Histórico das solicitações e resultados do Input Universal (um registro por pedido).
create table if not exists public.vertal_universal_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  request text not null check (char_length(request) between 1 and 4000),
  lang text not null default 'pt' check (lang in ('pt', 'en', 'es')),
  status text not null default 'running' check (status in ('running', 'done', 'partial', 'failed')),
  credits_charged integer not null default 0 check (credits_charged >= 0),
  -- Plano e resultados como o orquestrador montou (sem anexos: arquivos não saem do navegador).
  plan jsonb not null default '{}'::jsonb,
  results jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists vertal_universal_runs_user_created_idx on public.vertal_universal_runs (user_id, created_at desc);
create index if not exists vertal_universal_runs_created_idx on public.vertal_universal_runs (created_at desc);

alter table public.vertal_universal_runs enable row level security;

drop policy if exists "universal runs: dono lê" on public.vertal_universal_runs;
create policy "universal runs: dono lê" on public.vertal_universal_runs
  for select to authenticated using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

drop policy if exists "universal runs: dono cria" on public.vertal_universal_runs;
create policy "universal runs: dono cria" on public.vertal_universal_runs
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "universal runs: dono atualiza" on public.vertal_universal_runs;
create policy "universal runs: dono atualiza" on public.vertal_universal_runs
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Ajustes da equipe Vertal: ligar/desligar conector ou agente e prioridade/alternativa de execução.
create table if not exists public.vertal_universal_settings (
  kind text not null check (kind in ('connector', 'agent')),
  key text not null check (char_length(key) between 1 and 80),
  enabled boolean not null default true,
  priority integer check (priority between 0 and 100),
  notes text check (notes is null or char_length(notes) <= 500),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (kind, key)
);

alter table public.vertal_universal_settings enable row level security;

-- Todo usuário logado lê (o Input Universal precisa saber o que está desligado); só admin escreve.
drop policy if exists "universal settings: logado lê" on public.vertal_universal_settings;
create policy "universal settings: logado lê" on public.vertal_universal_settings
  for select to authenticated using (true);

drop policy if exists "universal settings: admin escreve" on public.vertal_universal_settings;
create policy "universal settings: admin escreve" on public.vertal_universal_settings
  for all to authenticated using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

grant select, insert, update on public.vertal_universal_runs to authenticated;
grant select, insert, update, delete on public.vertal_universal_settings to authenticated;
