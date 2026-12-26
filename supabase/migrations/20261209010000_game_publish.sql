-- Publicar jogo (itch.io + Steam). Ver docs/PUBLICAR-JOGO.md.
-- Aditiva: duas tabelas novas, um bucket privado e uma função de leitura do Vault. Nada existente muda.
-- Tudo passa pelo servidor (creative-router, service role): as tabelas guardam chaves cifradas
-- (AES-GCM com CONNECTOR_ENC_KEY), então anon e authenticated não têm nenhum acesso direto.

-- Conta de cada loja por usuário: itch.io (chave de API cifrada) e Steam (App ID, depots e o
-- usuário de build; a senha da Steam NUNCA fica aqui).
create table if not exists public.game_publish_accounts (
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('itch', 'steam')),
  -- itch: chave de API cifrada {ciphertext, iv, tag}. steam: vazio.
  secret jsonb,
  -- itch: {username, user_id, url}. steam: {app_id, depots:{windows,linux,mac}, builder, set_live}
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);

-- Fila de publicação. O executor (GitHub Actions, workflow game-publish.yml, autenticado por OIDC)
-- pega o trabalho, monta e envia. Segredos de uso único (senha/código da Steam) ficam cifrados aqui
-- só enquanto o trabalho roda e são apagados no fim (ou em 30 min).
create table if not exists public.game_publish_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  provider text not null check (provider in ('itch', 'steam', 'desktop')),
  status text not null default 'queued' check (status in ('queued', 'running', 'needs_guard_code', 'done', 'failed', 'canceled')),
  title text not null default '' check (char_length(title) <= 120),
  -- itch: {target, channel, version}. steam: {app_id, depots, set_live, desc}. desktop: {platforms}
  target jsonb not null default '{}'::jsonb,
  source_path text not null check (char_length(source_path) <= 300),
  message text check (char_length(message) <= 600),
  result jsonb not null default '{}'::jsonb,
  -- senha da Steam (cifrada) e código Steam Guard (cifrado, uso único)
  login_secret jsonb,
  guard_secret jsonb,
  runner_run_id text,
  claimed_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists game_publish_jobs_user_idx on public.game_publish_jobs (user_id, created_at desc);
create index if not exists game_publish_jobs_queue_idx on public.game_publish_jobs (created_at) where status = 'queued';

alter table public.game_publish_accounts enable row level security;
alter table public.game_publish_jobs enable row level security;

-- Só o servidor (service role) lê e grava; policy explícita para o verificador de RLS.
drop policy if exists "game_publish_accounts_service_only" on public.game_publish_accounts;
create policy "game_publish_accounts_service_only" on public.game_publish_accounts for all to service_role using (true) with check (true);
drop policy if exists "game_publish_jobs_service_only" on public.game_publish_jobs;
create policy "game_publish_jobs_service_only" on public.game_publish_jobs for all to service_role using (true) with check (true);

revoke all on public.game_publish_accounts from anon, authenticated;
revoke all on public.game_publish_jobs from anon, authenticated;
grant all on public.game_publish_accounts to service_role;
grant all on public.game_publish_jobs to service_role;

-- Pacotes do jogo (zip HTML5) e versões para PC. Privado: só URLs assinadas geradas no servidor.
insert into storage.buckets (id, name, public, file_size_limit)
values ('game-publish', 'game-publish', false, 209715200)
on conflict (id) do nothing;

-- Configuração opcional no Supabase Vault (o projeto está no teto de 100 segredos das Edge Functions).
-- Nomes (inseridos à mão no SQL editor, nunca no repositório):
--   game_publish_enabled       'false' desliga tudo; 'all' libera para todos; vazio = só a conta do Laércio
--   game_publish_user_ids      uuids separados por vírgula (vazio = só a conta do Laércio)
--   game_publish_github_token  token fine-grained (Actions: write em kuboprotocol/vertaldev) para disparar
--                              o workflow na hora; sem ele o workflow roda pelo agendamento (a cada ~10 min)
create or replace function public.get_game_publish_config()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'enabled', (select decrypted_secret from vault.decrypted_secrets
                where name = 'game_publish_enabled' order by created_at desc limit 1),
    'user_ids', (select decrypted_secret from vault.decrypted_secrets
                 where name = 'game_publish_user_ids' order by created_at desc limit 1),
    'github_token', (select decrypted_secret from vault.decrypted_secrets
                     where name = 'game_publish_github_token' order by created_at desc limit 1)
  );
$$;

revoke all on function public.get_game_publish_config() from public;
revoke all on function public.get_game_publish_config() from anon;
revoke all on function public.get_game_publish_config() from authenticated;
grant execute on function public.get_game_publish_config() to service_role;
