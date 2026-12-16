-- NOTEBOOK_SKILLS (2026-12-16, pedido do Laércio): o Vertal Chat grava no Notebook o que cria e transforma isso em
-- skills. A versão compartilhada entre usuários fica aqui: só o ESQUELETO anônimo do documento (títulos, tópicos e a
-- 1ª frase de cada parágrafo), sem id de usuário, sem e-mail e sem o documento original.
--  - hash único: a mesma skill não entra duas vezes;
--  - contributor: HMAC do id do usuário (não dá para voltar ao id), só para ele poder apagar as próprias skills;
--  - status: 'approved' entra no chat; 'pending' espera revisão (VERTAL_NOTEBOOK_SKILLS_REVIEW=1); 'hidden' sai do chat.
-- Só o servidor (service_role) lê e escreve; nada exposto ao navegador.
create table if not exists public.vertal_notebook_skills (
  id uuid primary key default gen_random_uuid(),
  hash text not null unique,
  title text not null check (char_length(title) <= 120),
  summary text not null default '' check (char_length(summary) <= 400),
  body text not null check (char_length(body) <= 6000),
  tags text[] not null default '{}',
  kind text not null default 'note' check (kind in ('doc', 'sheet', 'slides', 'email', 'ebook', 'note')),
  status text not null default 'approved' check (status in ('approved', 'pending', 'hidden')),
  contributor text,
  uses integer not null default 0,
  search tsvector generated always as (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(summary, '') || ' ' || coalesce(body, ''))
  ) stored,
  created_at timestamptz not null default now()
);

create index if not exists vertal_notebook_skills_search on public.vertal_notebook_skills using gin (search);
create index if not exists vertal_notebook_skills_status_created on public.vertal_notebook_skills (status, created_at desc);
create index if not exists vertal_notebook_skills_contributor on public.vertal_notebook_skills (contributor) where contributor is not null;

alter table public.vertal_notebook_skills enable row level security;
revoke all on table public.vertal_notebook_skills from anon, authenticated;
grant select, insert, update, delete on table public.vertal_notebook_skills to service_role;
