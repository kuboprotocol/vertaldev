-- Vertal Dev -> GitMoon sync (additive, reversible).
-- Every app saved in public.projects (generated_code) is committed to GitMoon through the
-- GitMoon Service API (client app "vertal-dev"), by the edge function gitmoon-sync.
-- Rollback: drop trigger projects_gitmoon_sync on public.projects; drop function public.gitmoon_sync_enqueue();
--           (state table public.gitmoon_sync and the vault secrets can stay or be dropped).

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

-- Service-role-only readers of the vault secrets (same pattern as get_entri_client_secret).
create or replace function public.get_gitmoon_sync_config()
returns table (service_key text, sync_secret text)
language sql security definer set search_path = public, vault as $$
  select
    (select decrypted_secret from vault.decrypted_secrets where name = 'gitmoon_service_key_vertal_dev' limit 1),
    (select decrypted_secret from vault.decrypted_secrets where name = 'gitmoon_sync_secret' limit 1);
$$;
revoke all on function public.get_gitmoon_sync_config() from public, anon, authenticated;
grant execute on function public.get_gitmoon_sync_config() to service_role;

-- Trigger: fire-and-forget call to the edge function (pg_net). Never blocks or fails the save.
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
