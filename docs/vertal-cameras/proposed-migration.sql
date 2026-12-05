-- Vertal Câmeras · migração PROPOSTA (NÃO aplicada). Fase 2: levar o cadastro, as regras e o registro de acesso
-- para o servidor (hoje ficam no navegador do dono). Nada no código atual depende destas tabelas: sem elas, a
-- operação "audit" do servidor responde serverAudit:false e o registro fica só no aparelho.
-- Revisar com o Laércio antes de aplicar (nome das tabelas, prazo de guarda, quem pode ler).

create table if not exists public.vertal_camera_audit (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('view','record_start','record_stop','snapshot','describe','transcribe','email','pair','remove','delete_all','consent','rule_add','rule_remove')),
  camera_id uuid,
  detail text check (char_length(detail) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists vertal_camera_audit_user_created on public.vertal_camera_audit (user_id, created_at desc);
alter table public.vertal_camera_audit enable row level security;
-- O dono lê o próprio registro; só o servidor (service role) escreve. Ninguém edita nem apaga pelo navegador.
create policy vertal_camera_audit_owner_read on public.vertal_camera_audit for select using (auth.uid() = user_id);

-- Fase 2 (opcional): câmeras e regras no servidor, para o dono ver de qualquer aparelho e as regras rodarem
-- sem o Hub aberto. A chave de sala NÃO vai em texto puro: guardar cifrada (pgsodium/Vault) ou só o hash do canal.
create table if not exists public.vertal_cameras (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  kind text not null check (kind in ('device','bridge')),
  source_key text not null default 'main',
  brand text,
  audio boolean not null default false,
  secret_ciphertext bytea,
  created_at timestamptz not null default now()
);
alter table public.vertal_cameras enable row level security;
create policy vertal_cameras_owner on public.vertal_cameras for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.vertal_camera_rules (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  rule jsonb not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.vertal_camera_rules enable row level security;
create policy vertal_camera_rules_owner on public.vertal_camera_rules for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Guarda do registro: apagar linhas com mais de 180 dias (pg_cron, se ligado no projeto).
-- select cron.schedule('vertal_camera_audit_retention', '17 4 * * *', $$delete from public.vertal_camera_audit where created_at < now() - interval '180 days'$$);
