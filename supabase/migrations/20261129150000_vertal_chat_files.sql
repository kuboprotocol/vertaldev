-- Vertal Chat · Arquivos (botão "+" → "Enviar arquivos"; ver docs/VERTAL-CHAT-ARQUIVOS.md). Puramente aditivo:
-- um bucket privado novo, duas tabelas novas e as políticas delas. Nada existente muda.
-- Nada usa isto enquanto a conta não estiver na allowlist VERTAL_CHAT_FILES_USER_IDS (padrão: só a conta do Laércio).
--
-- ATENÇÃO: merge no main aplica esta migration em produção (integração Supabase ↔ GitHub). O PR fica em DRAFT
-- até o OK do Laércio.
--
-- Escrita nas tabelas: só a edge function creative-router (service role), que confere dono, tamanho real,
-- primeiros bytes, cota e limites. O usuário só LÊ as próprias linhas.
-- Bucket: o navegador envia para a PRÓPRIA pasta (<user_id>/…) e lê/apaga só nela; o servidor confere de novo.

-- 1) Bucket privado (50 MB por arquivo; o limite fino fica em VERTAL_CHAT_FILES_MAX_MB).
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-files', 'chat-files', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "chat_files_insert_own" on storage.objects;
create policy "chat_files_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'chat-files' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "chat_files_select_own" on storage.objects;
create policy "chat_files_select_own" on storage.objects
  for select to authenticated
  using (bucket_id = 'chat-files' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "chat_files_update_own" on storage.objects;
create policy "chat_files_update_own" on storage.objects
  for update to authenticated
  using (bucket_id = 'chat-files' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'chat-files' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "chat_files_delete_own" on storage.objects;
create policy "chat_files_delete_own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'chat-files' and (storage.foldername(name))[1] = auth.uid()::text);

-- 2) Arquivos do chat (enviados pelo usuário, de dentro de compactados e criados pelo chat).
create table if not exists public.vertal_chat_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- Conversa em creative_conversations (sem FK: o arquivo continua pesquisável se a conversa for apagada).
  conversation_id uuid,
  -- Arquivo de dentro de um compactado: aponta para o ZIP/TAR enviado (sem objeto próprio no bucket).
  parent_id uuid references public.vertal_chat_files(id) on delete cascade,
  source text not null default 'upload' check (source in ('upload', 'chat_generated')),
  -- Artefato do chat (a1, a2…) quando source = chat_generated; edição do mesmo artefato substitui a linha.
  artifact_id text check (artifact_id is null or artifact_id ~ '^a[0-9]{1,6}$'),
  name text not null check (char_length(name) between 1 and 200),
  ext text not null default '',
  mime text not null default 'application/octet-stream',
  category text not null default 'other',
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  -- Objeto no bucket chat-files, sempre <user_id>/… (null para arquivo de dentro de compactado).
  storage_path text check (storage_path is null or storage_path like (user_id::text || '/%')),
  status text not null default 'pending' check (status in ('pending', 'ready', 'stored_only', 'failed', 'blocked')),
  status_detail text,
  meta jsonb not null default '{}'::jsonb,
  text_chars integer not null default 0,
  chunk_count integer not null default 0,
  excerpt text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists vertal_chat_files_user_idx on public.vertal_chat_files (user_id, created_at desc) where parent_id is null;
create index if not exists vertal_chat_files_conv_idx on public.vertal_chat_files (user_id, conversation_id);
create index if not exists vertal_chat_files_parent_idx on public.vertal_chat_files (parent_id) where parent_id is not null;
create unique index if not exists vertal_chat_files_generated_uidx
  on public.vertal_chat_files (user_id, coalesce(conversation_id, '00000000-0000-0000-0000-000000000000'::uuid), artifact_id)
  where source = 'chat_generated';

-- 3) Texto em partes (busca por palavras; 'simple' serve para qualquer idioma).
create table if not exists public.vertal_chat_file_chunks (
  id bigint generated always as identity primary key,
  file_id uuid not null references public.vertal_chat_files(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  idx integer not null check (idx >= 0),
  content text not null,
  tsv tsvector generated always as (to_tsvector('simple'::regconfig, content)) stored,
  unique (file_id, idx)
);

create index if not exists vertal_chat_file_chunks_tsv_idx on public.vertal_chat_file_chunks using gin (tsv);
create index if not exists vertal_chat_file_chunks_user_idx on public.vertal_chat_file_chunks (user_id, file_id);

-- 4) RLS: cada um só vê o que é seu; escrita só pelo service role (edge function).
alter table public.vertal_chat_files enable row level security;
alter table public.vertal_chat_file_chunks enable row level security;

drop policy if exists "vertal_chat_files_select_own" on public.vertal_chat_files;
create policy "vertal_chat_files_select_own" on public.vertal_chat_files
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "vertal_chat_file_chunks_select_own" on public.vertal_chat_file_chunks;
create policy "vertal_chat_file_chunks_select_own" on public.vertal_chat_file_chunks
  for select to authenticated using (auth.uid() = user_id);

revoke all on public.vertal_chat_files from anon;
revoke all on public.vertal_chat_file_chunks from anon;
revoke insert, update, delete on public.vertal_chat_files from authenticated;
revoke insert, update, delete on public.vertal_chat_file_chunks from authenticated;
grant select on public.vertal_chat_files to authenticated;
grant select on public.vertal_chat_file_chunks to authenticated;
