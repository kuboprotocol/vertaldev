-- Vertal ID (conta Vertal.dev = conta mestra do ecossistema) + aviso do primeiro app.
-- Aditivo e idempotente (pode rodar de novo). Docs: docs/VERTAL-ID.md
-- Rollback: drop trigger projects_vertal_first_app on public.projects;
--           drop function public.vertal_first_app_enqueue(); (o resto pode ficar).

-- Chaves de liga/desliga do ecossistema (fora dos secrets: o projeto está no limite de 100).
-- Só o servidor lê; o app só recebe booleanos pela RPC vertal_ecosystem_access().
create table if not exists public.vertal_ecosystem_config (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.vertal_ecosystem_config enable row level security;
revoke all on public.vertal_ecosystem_config from anon, authenticated;
grant all on public.vertal_ecosystem_config to service_role;

-- Valores iniciais: tudo só para as contas do dono. "*" na lista = todos.
insert into public.vertal_ecosystem_config (key, value) values
  ('vertal_id', jsonb_build_object(
     'enabled', true,
     'emails', jsonb_build_array('kuboprotocol@gmail.com', 'brazilverde@gmail.com'),
     'gitmoon_url', 'https://gitmoon.dev/api/auth/vertal/start?next=/dashboard')),
  ('first_app_notice', jsonb_build_object(
     'enabled', true,
     'emails', jsonb_build_array('kuboprotocol@gmail.com', 'brazilverde@gmail.com'),
     'test_emails', jsonb_build_array('kuboprotocol@gmail.com', 'brazilverde@gmail.com'),
     'inbox', true,
     'email', true,
     'from', 'Vertal <ola@vertalrun.com>',
     'reply_to', 'contato@vertal.dev',
     'free_tokens', 2500))
on conflict (key) do nothing;

create or replace function public.vertal_config_allows(p_key text, p_email text)
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select (c.value->>'enabled')::boolean
       and (c.value->'emails' ? '*' or c.value->'emails' ? lower(coalesce(p_email, '')))
    from public.vertal_ecosystem_config c where c.key = p_key
  ), false);
$$;
revoke all on function public.vertal_config_allows(text, text) from public, anon, authenticated;
grant execute on function public.vertal_config_allows(text, text) to service_role;

-- O que a pessoa logada pode ver (entrada do GitMoon no Vertal.dev, Vertal ID automático).
create or replace function public.vertal_ecosystem_access()
returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare
  em text;
  ok boolean;
begin
  select lower(email) into em from auth.users where id = auth.uid();
  if em is null then
    return jsonb_build_object('vertal_id', false, 'gitmoon', false);
  end if;
  ok := public.vertal_config_allows('vertal_id', em);
  return jsonb_build_object(
    'vertal_id', ok,
    'gitmoon', ok,
    'gitmoon_url', case when ok then (select value->>'gitmoon_url' from public.vertal_ecosystem_config where key = 'vertal_id') end
  );
end;
$$;
revoke all on function public.vertal_ecosystem_access() from public, anon;
grant execute on function public.vertal_ecosystem_access() to authenticated, service_role;

-- Um aviso de "primeiro app" por pessoa, para sempre (dedupe).
create table if not exists public.vertal_first_app_notices (
  user_id uuid primary key,
  project_id uuid,
  status text not null default 'pending',  -- pending | sent | skipped_not_first | skipped_disabled | failed
  inbox_message_id uuid,
  email_id text,
  email_to text,
  lang text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.vertal_first_app_notices enable row level security;
revoke all on public.vertal_first_app_notices from anon, authenticated;
grant all on public.vertal_first_app_notices to service_role;
drop policy if exists "first_app_notice owner read" on public.vertal_first_app_notices;
create policy "first_app_notice owner read" on public.vertal_first_app_notices
  for select to authenticated using (user_id = auth.uid());
grant select on public.vertal_first_app_notices to authenticated;

-- Segredos que só a função vertal-first-app lê (Vault; sem novos Edge secrets).
create or replace function public.get_first_app_notice_config()
returns table (config jsonb, resend_api_key text, notice_secret text)
language sql security definer set search_path = public, vault as $$
  select
    (select value from public.vertal_ecosystem_config where key = 'first_app_notice'),
    (select decrypted_secret from vault.decrypted_secrets where name = 'resend_api_key_vertalrun' limit 1),
    (select decrypted_secret from vault.decrypted_secrets where name = 'gitmoon_sync_secret' limit 1);
$$;
revoke all on function public.get_first_app_notice_config() from public, anon, authenticated;
grant execute on function public.get_first_app_notice_config() to service_role;

-- Gatilho: quando um app ganha código pela primeira vez e a pessoa ainda não tem aviso, chama a função.
-- Nunca bloqueia nem falha o salvamento.
create or replace function public.vertal_first_app_enqueue()
returns trigger language plpgsql security definer set search_path = public, auth, vault, net as $$
declare
  secret text;
  em text;
begin
  if new.user_id is null or new.generated_code is null or length(btrim(new.generated_code)) = 0 then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.generated_code is not null and length(btrim(old.generated_code)) > 0 then
    return new;  -- só a primeira vez que este projeto ganha código
  end if;
  begin
    if exists (select 1 from public.vertal_first_app_notices where user_id = new.user_id) then
      return new;
    end if;
    select lower(email) into em from auth.users where id = new.user_id;
    if not public.vertal_config_allows('first_app_notice', em) then
      return new;
    end if;
    select decrypted_secret into secret from vault.decrypted_secrets where name = 'gitmoon_sync_secret' limit 1;
    if secret is null then return new; end if;
    perform net.http_post(
      url := 'https://sccizjlpwezsgaxkclot.supabase.co/functions/v1/vertal-first-app',
      body := jsonb_build_object('project_id', new.id, 'user_id', new.user_id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-vertal-notice-secret', secret),
      timeout_milliseconds := 30000
    );
  exception when others then
    raise warning 'vertal_first_app_enqueue failed for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists projects_vertal_first_app on public.projects;
create trigger projects_vertal_first_app
  after insert or update of generated_code on public.projects
  for each row execute function public.vertal_first_app_enqueue();
