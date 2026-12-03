-- Supabase security review 2026-11-30 — "Alto" findings.
--
-- 1. storage bucket "uploads": add a 50 MB per-file limit.
--    The bucket stays PUBLIC for now: images attached in Vibe Code are embedded
--    by public URL into generated apps (projects.generated_code), and Vertal
--    Chat / ebook / Video Studio rehosted assets are stored and validated by
--    public URL. Signed URLs would expire inside published apps. Moving those
--    flows to signed URLs is a separate change. Per-user folder policies are
--    unchanged.
-- 2. public.profiles: other users' stripe_customer_id / referral_code were
--    readable through the leaderboard policy (USING true). Column privileges now
--    expose only id, display_name, avatar_url, created_at, updated_at to
--    anon/authenticated, and clients can no longer write stripe_customer_id or
--    referral_code. Leaderboard reads go through public_profiles
--    (security_invoker, same safe columns). Edge functions use service_role and
--    are unaffected. The user's own referral code keeps coming from
--    get_my_referral_code() (security definer).
-- 3. kubo_domains / kubo_domain_transfers: clients could set status,
--    expires_at, credits_spent, ionos_domain_id, contract_id (and move rows to
--    another user / domain). A BEFORE trigger forces safe values for
--    anon/authenticated; service_role, postgres and SQL editor are untouched.
--    The Entri flow (client insert source 'purchase', status 'pending',
--    metadata.via 'entri') keeps working.

-- 1 ─ uploads bucket size limit ------------------------------------------------
update storage.buckets
   set file_size_limit = 52428800  -- 50 MB
 where id = 'uploads';

-- 2 ─ profiles column privileges ----------------------------------------------
revoke select, insert, update on table public.profiles from anon, authenticated;

grant select (id, display_name, avatar_url, created_at, updated_at)
  on table public.profiles to anon, authenticated;
grant insert (id, display_name, avatar_url, created_at, updated_at)
  on table public.profiles to authenticated;
grant update (display_name, avatar_url, updated_at)
  on table public.profiles to authenticated;

-- 3 ─ domain tables: only privileged roles set server-owned columns ------------
create or replace function public.kubo_domains_guard_client_write()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- Only end-user API roles are restricted; service_role / postgres pass through.
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status          := 'pending';
    new.ssl_status      := 'pending';
    new.expires_at      := null;
    new.credits_spent   := 0;
    new.ionos_domain_id := null;
    new.contract_id     := null;
  elsif tg_op = 'UPDATE' then
    new.user_id         := old.user_id;
    new.domain_name     := old.domain_name;
    new.tld             := old.tld;
    new.source          := old.source;
    new.status          := old.status;
    new.ssl_status      := old.ssl_status;
    new.expires_at      := old.expires_at;
    new.credits_spent   := old.credits_spent;
    new.ionos_domain_id := old.ionos_domain_id;
    new.contract_id     := old.contract_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_kubo_domains_guard_client_write on public.kubo_domains;
create trigger trg_kubo_domains_guard_client_write
  before insert or update on public.kubo_domains
  for each row execute function public.kubo_domains_guard_client_write();

create or replace function public.kubo_domain_transfers_guard_client_write()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status               := 'pending';
    new.status_message       := null;
    new.ionos_transfer_id    := null;
    new.domain_id            := null;
    new.completed_at         := null;
    new.retry_count          := 0;
    new.last_retry_at        := null;
    new.next_retry_at        := null;
    new.last_error           := null;
    new.last_notified_status := null;
    new.last_notified_at     := null;
  elsif tg_op = 'UPDATE' then
    -- No client UPDATE policy exists today; keep server-owned columns fixed anyway.
    new.user_id              := old.user_id;
    new.domain_id            := old.domain_id;
    new.domain_name          := old.domain_name;
    new.status               := old.status;
    new.status_message       := old.status_message;
    new.ionos_transfer_id    := old.ionos_transfer_id;
    new.completed_at         := old.completed_at;
    new.retry_count          := old.retry_count;
    new.last_retry_at        := old.last_retry_at;
    new.next_retry_at        := old.next_retry_at;
    new.last_error           := old.last_error;
    new.last_notified_status := old.last_notified_status;
    new.last_notified_at     := old.last_notified_at;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_kubo_domain_transfers_guard_client_write on public.kubo_domain_transfers;
create trigger trg_kubo_domain_transfers_guard_client_write
  before insert or update on public.kubo_domain_transfers
  for each row execute function public.kubo_domain_transfers_guard_client_write();

revoke all on function public.kubo_domains_guard_client_write() from public, anon, authenticated;
revoke all on function public.kubo_domain_transfers_guard_client_write() from public, anon, authenticated;
