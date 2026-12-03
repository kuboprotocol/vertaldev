-- GitMoon connector (Conectores) + automatic Vertal Dev -> GitMoon sync with a per-user pause.
-- Additive and idempotent (safe to run again). Docs: docs/GITMOON-CONECTOR.md
--
-- What it does
--   1. Records the Vertal Dev -> GitMoon sync objects that already run in production (they were
--      applied by hand on 2026-12-02; draft PR #394): table gitmoon_sync, get_gitmoon_sync_config().
--   2. New switch vertal_ecosystem_config 'gitmoon_connector' (only the owner's 2 accounts).
--   3. New table gitmoon_sync_prefs (auto_sync on/off per user). No row = on (today's behaviour).
--   4. gitmoon_sync_enqueue() skips users who paused auto-sync.
--   5. vertal_ecosystem_access() also returns gitmoon_connector (the card in Conectores).
--
-- Rollback (nothing is deleted):
--   update public.vertal_ecosystem_config set value = jsonb_set(value, '{enabled}', 'false') where key = 'gitmoon_connector';
--   (hides the card and the actions; the trigger keeps syncing everyone, as before)
--   To ignore pauses too: delete from public.gitmoon_sync_prefs;  (or update ... set auto_sync = true)

-- 1. Sync state (already in production; create only if missing).
create table if not exists public.gitmoon_sync (
  project_id uuid primary key references public.projects(id) on delete cascade,
  user_id uuid not null,
  tenant_external_id text not null,
  repository_id uuid,
  repository_slug text,
  repository_full_name text,
  head_sha text,
  code_sha256 text,
  file_count integer,
  last_synced_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);
alter table public.gitmoon_sync enable row level security;
drop policy if exists "gitmoon_sync owner read" on public.gitmoon_sync;
create policy "gitmoon_sync owner read" on public.gitmoon_sync for select to authenticated using (user_id = auth.uid());
create index if not exists gitmoon_sync_user_idx on public.gitmoon_sync (user_id);

create or replace function public.get_gitmoon_sync_config()
returns table (service_key text, sync_secret text)
language sql security definer set search_path = public, vault as $$
  select
    (select decrypted_secret from vault.decrypted_secrets where name = 'gitmoon_service_key_vertal_dev' limit 1),
    (select decrypted_secret from vault.decrypted_secrets where name = 'gitmoon_sync_secret' limit 1);
$$;
revoke all on function public.get_gitmoon_sync_config() from public, anon, authenticated;
grant execute on function public.get_gitmoon_sync_config() to service_role;

-- 2. Switch (outside Edge secrets: the project is at the 100 secrets limit).
create table if not exists public.vertal_ecosystem_config (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.vertal_ecosystem_config (key, value) values
  ('gitmoon_connector', jsonb_build_object(
     'enabled', true,
     'emails', jsonb_build_array('kuboprotocol@gmail.com', 'brazilverde@gmail.com'),
     'gitmoon_url', 'https://gitmoon.dev/api/auth/vertal/start?next=/dashboard',
     'free_tokens', 2500,
     'sync_now_limit', 25))
on conflict (key) do nothing;

-- 3. Per-user pause. Writes only through the gitmoon-sync function (service role).
create table if not exists public.gitmoon_sync_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  auto_sync boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.gitmoon_sync_prefs enable row level security;
revoke all on public.gitmoon_sync_prefs from anon, authenticated;
grant all on public.gitmoon_sync_prefs to service_role;
grant select on public.gitmoon_sync_prefs to authenticated;
drop policy if exists "gitmoon_sync_prefs owner read" on public.gitmoon_sync_prefs;
create policy "gitmoon_sync_prefs owner read" on public.gitmoon_sync_prefs
  for select to authenticated using (user_id = auth.uid());

-- 4. Trigger: same as before, plus "paused = skip". Never blocks or fails the save.
create or replace function public.gitmoon_sync_enqueue()
returns trigger language plpgsql security definer set search_path = public, vault, net as $$
declare
  secret text;
begin
  if new.generated_code is null or length(btrim(new.generated_code)) = 0 then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.generated_code is not distinct from old.generated_code then
    return new;
  end if;
  begin
    if new.user_id is not null and exists (
      select 1 from public.gitmoon_sync_prefs p where p.user_id = new.user_id and p.auto_sync = false
    ) then
      return new;  -- the user paused automatic sync in Conectores > GitMoon
    end if;
    select decrypted_secret into secret from vault.decrypted_secrets where name = 'gitmoon_sync_secret' limit 1;
    if secret is null then return new; end if;
    perform net.http_post(
      url := 'https://sccizjlpwezsgaxkclot.supabase.co/functions/v1/gitmoon-sync',
      body := jsonb_build_object('project_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-gitmoon-sync-secret', secret),
      timeout_milliseconds := 30000
    );
  exception when others then
    raise warning 'gitmoon_sync_enqueue failed for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists projects_gitmoon_sync on public.projects;
create trigger projects_gitmoon_sync
  after insert or update of generated_code on public.projects
  for each row execute function public.gitmoon_sync_enqueue();

-- 5. What the signed-in account may see (adds gitmoon_connector; the rest is unchanged).
create or replace function public.vertal_ecosystem_access()
returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare
  em text;
  ok boolean;
  gm boolean;
begin
  select lower(email) into em from auth.users where id = auth.uid();
  if em is null then
    return jsonb_build_object('vertal_id', false, 'gitmoon', false, 'gitmoon_connector', false);
  end if;
  ok := public.vertal_config_allows('vertal_id', em);
  gm := public.vertal_config_allows('gitmoon_connector', em);
  return jsonb_build_object(
    'vertal_id', ok,
    'gitmoon', ok,
    'gitmoon_url', case when ok then (select value->>'gitmoon_url' from public.vertal_ecosystem_config where key = 'vertal_id') end,
    'gitmoon_connector', gm
  );
end;
$$;
revoke all on function public.vertal_ecosystem_access() from public, anon;
grant execute on function public.vertal_ecosystem_access() to authenticated, service_role;
