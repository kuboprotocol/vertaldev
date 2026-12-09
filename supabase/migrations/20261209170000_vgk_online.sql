-- Vertal Game Kit 3D v3.2 · serviços online dos jogos publicados (salvamento na nuvem, conquistas, placar e
-- estatísticas anônimas só depois que o jogador aceita). Ver docs/VERTAL-GAME-KIT.md (v3.2).
-- Aditiva: quatro tabelas novas vgk_*, nada existente muda. RLS ligado e SEM policies: anon e authenticated não
-- leem nem escrevem nada; só a função get-games (?vgk=1, service role) usa estas tabelas.
-- Sem contas e sem nomes digitados: player_key é um UUID aleatório do aparelho; o nome no placar é gerado
-- ("Kind Otter 42"), seguro para crianças.

create table if not exists public.vgk_saves (
  project_id uuid not null references public.projects(id) on delete cascade,
  player_key uuid not null,
  data jsonb,
  updated_at timestamptz not null default now(),
  primary key (project_id, player_key)
);

create table if not exists public.vgk_unlocks (
  project_id uuid not null references public.projects(id) on delete cascade,
  player_key uuid not null,
  achievement text not null check (char_length(achievement) between 1 and 64),
  unlocked_at timestamptz not null default now(),
  primary key (project_id, player_key, achievement)
);

create table if not exists public.vgk_scores (
  project_id uuid not null references public.projects(id) on delete cascade,
  player_key uuid not null,
  name text not null check (char_length(name) <= 40),
  score integer not null check (score >= 0),
  updated_at timestamptz not null default now(),
  primary key (project_id, player_key)
);
create index if not exists vgk_scores_board_idx on public.vgk_scores (project_id, score);

create table if not exists public.vgk_events (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  player_key uuid not null,
  name text not null check (char_length(name) <= 64),
  props jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists vgk_events_project_idx on public.vgk_events (project_id, created_at desc);
create index if not exists vgk_events_player_idx on public.vgk_events (project_id, player_key, created_at desc);

alter table public.vgk_saves enable row level security;
alter table public.vgk_unlocks enable row level security;
alter table public.vgk_scores enable row level security;
alter table public.vgk_events enable row level security;

revoke all on public.vgk_saves, public.vgk_unlocks, public.vgk_scores, public.vgk_events from anon, authenticated;
-- Só a service role (get-games ?vgk=1) acessa; GRANT explícito exigido pelo lint de segurança.
grant select, insert, update, delete on table public.vgk_saves to service_role;
grant select, insert, update, delete on table public.vgk_unlocks to service_role;
grant select, insert, update, delete on table public.vgk_scores to service_role;
grant select, insert, update, delete on table public.vgk_events to service_role;
