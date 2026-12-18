-- VERTAL AI EDITOR: receitas de estilo de vídeo (salvar um estilo uma vez e aplicar por nome; "copiar vídeo de
-- referência" também grava aqui). Migração ADITIVA: só cria a tabela nova, nada existente muda.
-- end_user = usuário final de um app que usa a API com a chave do dono (ex.: LOUCA, Picucho, MABUX); '' = o próprio dono.
create table if not exists public.vertal_video_recipes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  end_user text not null default '',
  name text not null check (char_length(name) between 1 and 40),
  recipe jsonb not null default '{}'::jsonb,
  source text not null default 'manual' check (source in ('manual', 'reference')),
  metrics jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vertal_video_recipes_owner_name unique (owner_id, end_user, name)
);

create index if not exists vertal_video_recipes_owner_idx on public.vertal_video_recipes (owner_id, end_user, updated_at desc);

alter table public.vertal_video_recipes enable row level security;

-- A pessoa vê e mexe só nas próprias receitas (end_user vazio). A API (service role) passa por cima do RLS.
drop policy if exists "vertal_video_recipes_owner_select" on public.vertal_video_recipes;
create policy "vertal_video_recipes_owner_select" on public.vertal_video_recipes
  for select to authenticated using (owner_id = auth.uid());
drop policy if exists "vertal_video_recipes_owner_write" on public.vertal_video_recipes;
create policy "vertal_video_recipes_owner_write" on public.vertal_video_recipes
  for all to authenticated using (owner_id = auth.uid() and end_user = '') with check (owner_id = auth.uid() and end_user = '');

comment on table public.vertal_video_recipes is 'Vertal AI Editor: estilos de vídeo salvos (receitas). Ver docs/VERTAL-AI-EDITOR.md.';

-- Permissões: a pessoa logada lê/grava as próprias (RLS acima); a API usa service_role. anon não tem acesso.
revoke all on public.vertal_video_recipes from anon;
grant select, insert, update, delete on public.vertal_video_recipes to authenticated;
grant all on public.vertal_video_recipes to service_role;
