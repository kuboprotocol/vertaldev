-- email_send_log: registro (só acréscimo) dos envios de e-mail transacional.
-- Usada por send-welcome-email (dedupe "nunca duas boas-vindas"), handle-email-events, email-dashboard
-- e _shared/email-send-log.ts, mas não existia em produção (a dedupe do v2 falhava fechada e os logs
-- davam erro). Puramente aditivo: cria se não existir; não altera nada existente.
create table if not exists public.email_send_log (
  id uuid primary key default gen_random_uuid(),
  message_id text,
  template_name text not null,
  recipient_email text not null,
  status text not null,
  error_message text,
  metadata jsonb,
  created_at timestamptz not null default now(),
  constraint email_send_log_status_check
    check (status in ('sent', 'suppressed', 'failed', 'bounced', 'complained'))
);

create index if not exists email_send_log_recipient_template_idx
  on public.email_send_log (recipient_email, template_name, status);
create index if not exists email_send_log_created_at_idx
  on public.email_send_log (created_at desc);
create index if not exists email_send_log_message_id_idx
  on public.email_send_log (message_id);

-- Tem e-mails de clientes: só o servidor (service_role) escreve; no site, só admins leem.
alter table public.email_send_log enable row level security;
revoke all on table public.email_send_log from anon;
revoke insert, update, delete on table public.email_send_log from authenticated;
grant select on table public.email_send_log to authenticated;
grant all on table public.email_send_log to service_role;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'email_send_log'
      and policyname = 'email_send_log_admin_select'
  ) then
    create policy email_send_log_admin_select on public.email_send_log
      for select to authenticated
      using (public.has_role(auth.uid(), 'admin'));
  end if;
end
$$;

comment on table public.email_send_log is
  'Registro dos envios de e-mail transacional (Resend). Só service_role escreve; admins leem.';
