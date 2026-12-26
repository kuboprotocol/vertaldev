-- VERTAL_LINUX (2026-12-11, pedido do Laércio): agente de código dentro de um projeto + terminal Linux.
-- A pessoa escolhe por projeto: Nuvem (sandbox do Vertal, um volume por projeto) ou Local (Linux no celular, app Android).
-- Migração SÓ ADITIVA: três tabelas novas, nada existente é alterado. Só o servidor (service_role, função vertal-linux)
-- lê e escreve; nada exposto ao navegador. Tempos em milissegundos (bigint), como no LOUCA de onde veio o código.
create table if not exists public.vertal_linux_projects (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  mode text not null check (mode in ('cloud', 'local')),
  created_at bigint not null,
  updated_at bigint not null
);
create index if not exists vertal_linux_projects_user on public.vertal_linux_projects (user_id, updated_at desc);

create table if not exists public.vertal_linux_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null,
  sandbox text,
  status text not null check (status in ('on', 'off')),
  started_at bigint not null,
  last_at bigint not null,
  paid_until bigint not null,
  charged integer not null default 0
);
create index if not exists vertal_linux_sessions_project on public.vertal_linux_sessions (project_id, status);
create index if not exists vertal_linux_sessions_user on public.vertal_linux_sessions (user_id, status);

create table if not exists public.vertal_linux_runs (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null,
  mode text not null check (mode in ('cloud', 'local')),
  prompt text not null,
  status text not null,
  hold integer not null default 0,
  held integer not null default 0,
  wholesale double precision not null default 0,
  steps integer not null default 0,
  history jsonb not null default '[]'::jsonb,
  pending jsonb,
  final text,
  charged integer,
  refunded integer,
  created_at bigint not null,
  updated_at bigint not null
);
create index if not exists vertal_linux_runs_user on public.vertal_linux_runs (user_id, status, updated_at);
create index if not exists vertal_linux_runs_project on public.vertal_linux_runs (project_id, created_at desc);

alter table public.vertal_linux_projects enable row level security;
alter table public.vertal_linux_sessions enable row level security;
alter table public.vertal_linux_runs enable row level security;
revoke all on table public.vertal_linux_projects from anon, authenticated;
revoke all on table public.vertal_linux_sessions from anon, authenticated;
revoke all on table public.vertal_linux_runs from anon, authenticated;
grant select, insert, update, delete on table public.vertal_linux_projects to service_role;
grant select, insert, update, delete on table public.vertal_linux_sessions to service_role;
grant select, insert, update, delete on table public.vertal_linux_runs to service_role;
