-- VIDEO_FREE_DAILY (2026-12-10, pedido do Laércio): 1 vídeo grátis por dia (até 10 s) para quem nunca pagou; quem pagou usa
-- créditos com o preço de sempre. Esta tabela guarda cada vídeo iniciado nos chats (Vertal Dev, LOUCA, Picucho) para:
--  - a cota grátis ser atômica (índice único parcial: 1 vídeo grátis ativo por usuário por dia de São Paulo);
--  - devolver crédito ou cota quando o trabalho falha ou passa do prazo (idempotente pela chave do débito).
-- Só o servidor (service_role) lê e escreve; nada exposto ao navegador.
create table if not exists public.video_charge_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  day date not null,
  mode text not null check (mode in ('free', 'paid', 'admin')),
  seconds integer not null default 4,
  credits integer not null default 0,
  charge_key text,
  job text unique,
  status text not null default 'reserved' check (status in ('reserved', 'running', 'done', 'released', 'refunded')),
  app text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists video_charge_jobs_one_free_per_day
  on public.video_charge_jobs (user_id, day)
  where mode = 'free' and status in ('reserved', 'running', 'done');

create index if not exists video_charge_jobs_user_created on public.video_charge_jobs (user_id, created_at desc);

alter table public.video_charge_jobs enable row level security;
revoke all on table public.video_charge_jobs from anon, authenticated;
grant select, insert, update, delete on table public.video_charge_jobs to service_role;
