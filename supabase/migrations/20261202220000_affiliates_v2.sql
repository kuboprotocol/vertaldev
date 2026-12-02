-- Programa de afiliados único do ecossistema Vertal (affiliates_v2).
-- Um código por Vertal ID (profiles.referral_code), 5% do valor bruto pago em
-- qualquer produto que cobra na conta Stripe Vertal Company (Vertal.dev, GitMoon,
-- Vertal App, Vertal Run...), carência de 30 dias, repasse via Stripe Connect
-- (só Brasil) ou créditos Vertal.dev (fora do Brasil), estorno em reembolso e
-- chargeback. Docs: docs/AFILIADOS-V2.md
--
-- Aditivo e idempotente. Nada antigo é apagado: referrals e affiliate_commissions
-- continuam como estão (o webhook antigo segue gravando lá; nunca pagou nada).
--
-- Liga/desliga: public.vertal_ecosystem_config chave 'affiliates_v2'.
--   enabled         false desliga tudo (webhook só registra o evento)
--   emails          contas de AFILIADO liberadas ("*" = todas)
--   payouts_auto    false = só registra; o job de repasse não transfere nada
--   credits_auto    false = afiliados de fora do Brasil acumulam, sem virar crédito
--   require_mfa     true  = onboarding Connect e repasse exigem 2FA (TOTP) verificado
-- Rollback: update public.vertal_ecosystem_config set value = jsonb_set(value,'{enabled}','false') where key='affiliates_v2';

-- ── Configuração ───────────────────────────────────────────────────────────
insert into public.vertal_ecosystem_config (key, value) values
  ('affiliates_v2', jsonb_build_object(
     'enabled', true,
     'emails', jsonb_build_array('kuboprotocol@gmail.com', 'brazilverde@gmail.com'),
     'rate', 0.05,
     'hold_days', 30,
     'cookie_days', 90,
     'min_payout_brl_cents', 5000,
     'payouts_auto', false,
     'credits_auto', false,
     'require_mfa', true,
     'foreign_payout', 'credits',
     'credit_usd', 0.03,
     'brl_per_usd', 5.5,
     'claim_window_hours', 24,
     'products', jsonb_build_array('vertal_dev', 'gitmoon', 'vertal_app', 'vertal_run')))
on conflict (key) do nothing;

create or replace function public.aff_config()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.vertal_ecosystem_config where key = 'affiliates_v2'), '{}'::jsonb);
$$;
revoke all on function public.aff_config() from public, anon, authenticated;
grant execute on function public.aff_config() to service_role;

-- A conta (afiliado) participa do programa v2?
create or replace function public.aff_user_allowed(p_user uuid)
returns boolean language sql stable security definer set search_path = public, auth as $$
  select public.vertal_config_allows('affiliates_v2', (select lower(email) from auth.users where id = p_user));
$$;
revoke all on function public.aff_user_allowed(uuid) from public, anon, authenticated;
grant execute on function public.aff_user_allowed(uuid) to service_role;

-- 2FA por app autenticador (TOTP) verificado na conta.
create or replace function public.aff_mfa_ok(p_user uuid)
returns boolean language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from auth.mfa_factors f
                 where f.user_id = p_user and f.factor_type = 'totp' and f.status = 'verified');
$$;
revoke all on function public.aff_mfa_ok(uuid) from public, anon, authenticated;
grant execute on function public.aff_mfa_ok(uuid) to service_role;

-- ── Tabelas ────────────────────────────────────────────────────────────────
-- Afiliado inscrito (um por Vertal ID). O código é o profiles.referral_code.
create table if not exists public.aff_affiliates (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique,
  country text not null default 'BR',
  terms_version text,
  status text not null default 'active' check (status in ('active', 'suspended')),
  enrolled_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Cliques nos links (?ref=) de qualquer site do ecossistema.
create table if not exists public.aff_clicks (
  id bigserial primary key,
  code text not null,
  product text,
  landing text,
  referrer_host text,
  visitor_hash text,
  created_at timestamptz not null default now()
);
create index if not exists aff_clicks_code_idx on public.aff_clicks (code, created_at desc);

-- Quem indicou cada cliente (primeiro toque vale; uma linha por cliente).
-- referred_user_id = Vertal ID; referred_email só quando o cliente ainda não tem
-- Vertal ID (comprou num produto com conta própria); vira user_id quando ele criar.
create table if not exists public.aff_attributions (
  id uuid primary key default gen_random_uuid(),
  referred_user_id uuid unique references auth.users(id) on delete cascade,
  referred_email text unique,
  affiliate_user_id uuid not null references auth.users(id) on delete cascade,
  code text not null,
  product text,
  method text not null check (method in ('signup', 'claim', 'checkout_ref', 'migrated', 'product_report')),
  first_touch_at timestamptz,
  status text not null default 'active' check (status in ('active', 'blocked')),
  block_reason text,
  created_at timestamptz not null default now(),
  check (referred_user_id is not null or referred_email is not null),
  check (referred_user_id is null or referred_user_id <> affiliate_user_id)
);
create index if not exists aff_attributions_affiliate_idx on public.aff_attributions (affiliate_user_id, created_at desc);

-- Razão (ledger) de comissões: positivo = comissão, negativo = reembolso/chargeback.
-- Valores em centavos. commission_minor/settled_* em BRL (moeda de liquidação da
-- conta); gross_minor/currency = o que o cliente pagou.
create table if not exists public.aff_ledger (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('live', 'test')),
  affiliate_user_id uuid not null references auth.users(id) on delete cascade,
  referred_user_id uuid references auth.users(id) on delete set null,
  referred_email text,
  attribution_id uuid references public.aff_attributions(id) on delete set null,
  product text not null default 'unknown',
  entry_type text not null check (entry_type in ('commission', 'refund', 'dispute', 'dispute_won', 'adjustment')),
  source_key text not null,            -- ch_ (comissão), re_/ch_:amount (reembolso), dp_ (disputa)
  charge_id text,
  stripe_event_id text,
  gross_minor bigint not null default 0,
  currency text not null default 'brl',
  settled_gross_minor bigint,
  settled_currency text,
  rate numeric(6,4) not null default 0.05,
  commission_minor bigint not null,     -- na moeda de liquidação (settled_currency, BRL)
  status text not null check (status in ('held', 'available', 'paid', 'credited', 'reversed', 'blocked', 'void')),
  available_at timestamptz not null default now(),
  payout_id uuid,
  fraud_flags jsonb not null default '[]'::jsonb,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (environment, entry_type, source_key)
);
create index if not exists aff_ledger_affiliate_idx on public.aff_ledger (affiliate_user_id, environment, status, available_at);
create index if not exists aff_ledger_charge_idx on public.aff_ledger (environment, charge_id);

-- Conta Stripe Connect (Accounts v2, BR) de cada afiliado.
create table if not exists public.aff_payout_accounts (
  user_id uuid not null references auth.users(id) on delete cascade,
  environment text not null check (environment in ('live', 'test')),
  stripe_account_id text not null unique,
  country text not null default 'BR',
  payouts_enabled boolean not null default false,
  requirements_due integer not null default 0,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (user_id, environment)
);

-- Repasses (um por afiliado por rodada; Stripe transfer ou créditos).
create table if not exists public.aff_payouts (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('live', 'test')),
  affiliate_user_id uuid not null references auth.users(id) on delete cascade,
  method text not null check (method in ('stripe_transfer', 'vertal_credits')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'brl',
  credits integer,
  stripe_account_id text,
  stripe_transfer_id text,
  reversed_minor bigint not null default 0,
  status text not null default 'pending' check (status in ('pending', 'paid', 'credited', 'failed', 'partially_reversed', 'reversed')),
  error text,
  triggered_by text not null default 'schedule',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists aff_payouts_one_pending_idx
  on public.aff_payouts (affiliate_user_id, environment) where status = 'pending';

-- Impressões de cartão (fingerprint do Stripe) por pagador: mesmo cartão do afiliado = fraude.
create table if not exists public.aff_payer_cards (
  user_id uuid references auth.users(id) on delete cascade,
  email text,
  fingerprint text not null,
  first_seen timestamptz not null default now(),
  unique (fingerprint, user_id),
  unique (fingerprint, email)
);
create index if not exists aff_payer_cards_fp_idx on public.aff_payer_cards (fingerprint);

-- Eventos do webhook (idempotência + auditoria).
create table if not exists public.aff_webhook_events (
  event_id text primary key,
  type text not null,
  livemode boolean not null,
  result text,
  detail jsonb,
  received_at timestamptz not null default now()
);

-- RLS: o cliente só lê o próprio (e pelo RPC aff_dashboard). Escrita só no servidor.
alter table public.aff_affiliates enable row level security;
alter table public.aff_clicks enable row level security;
alter table public.aff_attributions enable row level security;
alter table public.aff_ledger enable row level security;
alter table public.aff_payout_accounts enable row level security;
alter table public.aff_payouts enable row level security;
alter table public.aff_payer_cards enable row level security;
alter table public.aff_webhook_events enable row level security;
revoke all on public.aff_affiliates, public.aff_clicks, public.aff_attributions, public.aff_ledger,
  public.aff_payout_accounts, public.aff_payouts, public.aff_payer_cards, public.aff_webhook_events
  from anon, authenticated;
grant all on public.aff_affiliates, public.aff_clicks, public.aff_attributions, public.aff_ledger,
  public.aff_payout_accounts, public.aff_payouts, public.aff_payer_cards, public.aff_webhook_events
  to service_role;
grant usage, select on sequence public.aff_clicks_id_seq to service_role;

-- ── Atribuição ─────────────────────────────────────────────────────────────
-- Código -> afiliado (só contas liberadas no v2 e inscrição não suspensa).
create or replace function public.aff_affiliate_for_code(p_code text)
returns uuid language sql stable security definer set search_path = public as $$
  select p.id from public.profiles p
  where p.referral_code = p_code
    and public.aff_user_allowed(p.id)
    and not exists (select 1 from public.aff_affiliates a where a.user_id = p.id and a.status = 'suspended')
  limit 1;
$$;
revoke all on function public.aff_affiliate_for_code(text) from public, anon, authenticated;
grant execute on function public.aff_affiliate_for_code(text) to service_role;

-- Grava a atribuição (primeiro toque). Devolve {ok, reason, affiliate_user_id, attribution_id}.
create or replace function public.aff_attribute(
  p_referred_user uuid, p_referred_email text, p_code text, p_product text,
  p_method text, p_first_touch_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare
  cfg jsonb := public.aff_config();
  aff uuid;
  em text := lower(nullif(trim(coalesce(p_referred_email, '')), ''));
  existing uuid;
  att uuid;
  days int := coalesce((cfg->>'cookie_days')::int, 90);
begin
  if coalesce((cfg->>'enabled')::boolean, false) is not true then
    return jsonb_build_object('ok', false, 'reason', 'disabled');
  end if;
  if p_code is null or p_code !~ '^[A-Za-z0-9_-]{4,64}$' then
    return jsonb_build_object('ok', false, 'reason', 'bad_code');
  end if;
  if p_first_touch_at is not null and p_first_touch_at < now() - make_interval(days => days) then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  aff := public.aff_affiliate_for_code(p_code);
  if aff is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown_code');
  end if;
  if p_referred_user is not null and em is null then
    select lower(email) into em from auth.users where id = p_referred_user;
  end if;
  -- Autoindicação: mesma conta ou mesmo e-mail do afiliado.
  if p_referred_user = aff or (em is not null and em = (select lower(email) from auth.users where id = aff)) then
    return jsonb_build_object('ok', false, 'reason', 'self_referral');
  end if;
  -- Primeiro toque: se já existe, não troca.
  select id into existing from public.aff_attributions
   where (p_referred_user is not null and referred_user_id = p_referred_user)
      or (em is not null and referred_email = em)
   order by created_at limit 1;
  if existing is not null then
    -- Completa o user_id numa atribuição feita só por e-mail.
    if p_referred_user is not null then
      update public.aff_attributions set referred_user_id = p_referred_user
       where id = existing and referred_user_id is null
         and not exists (select 1 from public.aff_attributions x where x.referred_user_id = p_referred_user);
    end if;
    return jsonb_build_object('ok', false, 'reason', 'already_attributed', 'attribution_id', existing);
  end if;
  insert into public.aff_attributions (referred_user_id, referred_email, affiliate_user_id, code, product, method, first_touch_at)
  values (p_referred_user, case when p_referred_user is null then em else null end, aff, p_code, p_product, p_method, p_first_touch_at)
  returning id into att;
  return jsonb_build_object('ok', true, 'affiliate_user_id', aff, 'attribution_id', att);
end;
$$;
revoke all on function public.aff_attribute(uuid, text, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.aff_attribute(uuid, text, text, text, text, timestamptz) to service_role;

-- Novo cadastro por e-mail/GitHub com ?ref (handle_new_user já gravou em referrals):
-- espelha na atribuição v2. Não mexe em handle_new_user.
create or replace function public.aff_mirror_referral()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  select referral_code into v_code from public.profiles where id = new.referrer_id;
  if v_code is not null then
    perform public.aff_attribute(new.referred_id, null, v_code, 'vertal_dev', 'signup', now());
  end if;
  return new;
exception when others then
  raise warning 'aff_mirror_referral: %', sqlerrm;
  return new;
end;
$$;
revoke all on function public.aff_mirror_referral() from public, anon, authenticated;
drop trigger if exists referrals_aff_mirror on public.referrals;
create trigger referrals_aff_mirror after insert on public.referrals
  for each row execute function public.aff_mirror_referral();

-- Correção do Google: o cadastro OAuth não leva o ?ref nos metadados. Depois do
-- login, o app chama esta RPC com o código guardado. Só vale para conta recém-criada
-- (claim_window_hours, padrão 24 h) e que ainda não tem indicação. Faz o mesmo que
-- o cadastro por e-mail faria (linha em referrals + bônus de 50 créditos do indicador)
-- e grava a atribuição v2. Ligado só para códigos de afiliados liberados no v2.
create or replace function public.aff_claim_referral(p_code text, p_first_touch_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare
  me uuid := auth.uid();
  cfg jsonb := public.aff_config();
  created timestamptz;
  aff uuid;
  hours int := coalesce((cfg->>'claim_window_hours')::int, 24);
  bonus constant integer := 50;
  res jsonb;
begin
  if me is null then return jsonb_build_object('ok', false, 'reason', 'not_signed_in'); end if;
  select created_at into created from auth.users where id = me;
  if created < now() - make_interval(hours => hours) then
    return jsonb_build_object('ok', false, 'reason', 'account_too_old');
  end if;
  if exists (select 1 from public.referrals where referred_id = me) then
    return jsonb_build_object('ok', false, 'reason', 'already_referred');
  end if;
  aff := public.aff_affiliate_for_code(p_code);
  if aff is null then return jsonb_build_object('ok', false, 'reason', 'unknown_code'); end if;
  if aff = me then return jsonb_build_object('ok', false, 'reason', 'self_referral'); end if;
  res := public.aff_attribute(me, null, p_code, 'vertal_dev', 'claim', coalesce(p_first_touch_at, now()));
  if (res->>'ok')::boolean is not true then return res; end if;
  -- Mesma regra do cadastro por e-mail (handle_new_user): referrals + bônus.
  -- (o gatilho referrals_aff_mirror vê a atribuição já feita e não duplica)
  insert into public.referrals (referrer_id, referred_id, credits_awarded) values (aff, me, bonus);
  begin
    perform public.execute_atomic_credit_topup(aff, bonus, 'referral_bonus', 'referral',
      jsonb_build_object('referred_id', me, 'via', 'oauth_claim'), 'referral:' || me);
  exception when others then
    raise warning 'aff_claim_referral bonus: %', sqlerrm;
  end;
  return res;
end;
$$;
revoke all on function public.aff_claim_referral(text, timestamptz) from public, anon;
grant execute on function public.aff_claim_referral(text, timestamptz) to authenticated, service_role;

-- ── Ledger ─────────────────────────────────────────────────────────────────
-- Comissão de um pagamento (idempotente por charge). Faz as checagens de fraude.
create or replace function public.aff_record_commission(
  p_env text, p_product text, p_referred_user uuid, p_referred_email text,
  p_charge_id text, p_event_id text, p_gross_minor bigint, p_currency text,
  p_settled_gross_minor bigint, p_settled_currency text, p_card_fingerprint text,
  p_ref_code text default null, p_ref_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare
  cfg jsonb := public.aff_config();
  v_rate numeric := coalesce((cfg->>'rate')::numeric, 0.05);
  hold int := coalesce((cfg->>'hold_days')::int, 30);
  em text := lower(nullif(trim(coalesce(p_referred_email, '')), ''));
  uid uuid := p_referred_user;
  aff_email text;
  a record;
  flags jsonb := '[]'::jsonb;
  st text := 'held';
  base bigint;
  comm bigint;
  v_id uuid;
begin
  if coalesce((cfg->>'enabled')::boolean, false) is not true then
    return jsonb_build_object('ok', false, 'reason', 'disabled');
  end if;
  if p_charge_id is null or coalesce(p_gross_minor, 0) <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'no_amount');
  end if;
  if uid is null and em is not null then
    select u.id into uid from auth.users u where lower(u.email) = em limit 1;
  end if;
  if uid is not null and em is null then
    select lower(email) into em from auth.users where id = uid;
  end if;
  -- Guarda o cartão do pagador (para a checagem "mesmo cartão" de agora e do futuro).
  if p_card_fingerprint is not null then
    insert into public.aff_payer_cards (user_id, email, fingerprint) values (uid, em, p_card_fingerprint)
    on conflict do nothing;
  end if;
  select * into a from public.aff_attributions
   where (uid is not null and referred_user_id = uid) or (em is not null and referred_email = em)
   order by created_at limit 1;
  -- Sem atribuição, mas o checkout trouxe o ?ref (produto com conta própria): primeiro toque.
  if a.id is null and p_ref_code is not null then
    perform public.aff_attribute(uid, em, p_ref_code, p_product, 'checkout_ref', p_ref_at);
    select * into a from public.aff_attributions
     where (uid is not null and referred_user_id = uid) or (em is not null and referred_email = em)
     order by created_at limit 1;
  end if;
  if a.id is null then return jsonb_build_object('ok', false, 'reason', 'not_referred'); end if;
  if not public.aff_user_allowed(a.affiliate_user_id) then
    return jsonb_build_object('ok', false, 'reason', 'affiliate_not_in_program');
  end if;
  -- Fraude: autoindicação (mesma conta/e-mail) e mesmo cartão do afiliado.
  select lower(email) into aff_email from auth.users where auth.users.id = a.affiliate_user_id;
  if uid = a.affiliate_user_id or em = aff_email then
    flags := flags || '"self_referral"'::jsonb;
  end if;
  if p_card_fingerprint is not null and exists (
      select 1 from public.aff_payer_cards c
       where c.fingerprint = p_card_fingerprint
         and (c.user_id = a.affiliate_user_id or c.email = aff_email)) then
    flags := flags || '"same_card_as_affiliate"'::jsonb;
  end if;
  if a.status = 'blocked' then flags := flags || '"attribution_blocked"'::jsonb; end if;
  if jsonb_array_length(flags) > 0 then st := 'blocked'; end if;
  base := coalesce(nullif(p_settled_gross_minor, 0), p_gross_minor);
  comm := round(base * v_rate);
  insert into public.aff_ledger (environment, affiliate_user_id, referred_user_id, referred_email, attribution_id,
      product, entry_type, source_key, charge_id, stripe_event_id, gross_minor, currency,
      settled_gross_minor, settled_currency, rate, commission_minor, status, available_at, fraud_flags)
  values (p_env, a.affiliate_user_id, uid, em, a.id, coalesce(p_product, 'unknown'), 'commission', p_charge_id, p_charge_id,
      p_event_id, p_gross_minor, lower(coalesce(p_currency, 'brl')), p_settled_gross_minor,
      lower(coalesce(p_settled_currency, p_currency, 'brl')), v_rate, comm, st,
      now() + make_interval(days => hold), flags)
  on conflict (environment, entry_type, source_key) do nothing
  returning aff_ledger.id into v_id;
  if v_id is null then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  return jsonb_build_object('ok', true, 'ledger_id', v_id, 'commission_minor', comm, 'status', st, 'flags', flags,
                            'affiliate_user_id', a.affiliate_user_id);
end;
$$;
revoke all on function public.aff_record_commission(text, text, uuid, text, text, text, bigint, text, bigint, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.aff_record_commission(text, text, uuid, text, text, text, bigint, text, bigint, text, text, text, timestamptz) to service_role;

-- Reembolso / chargeback: lança o negativo proporcional ao que foi devolvido.
-- p_kind: refund | dispute | dispute_won. p_total_reversed_minor = valor acumulado
-- reembolsado (refund) ou valor da disputa, na moeda do pagamento.
-- Devolve também o repasse já feito (para o webhook reverter o transfer).
create or replace function public.aff_record_reversal(
  p_env text, p_kind text, p_charge_id text, p_source_key text, p_event_id text, p_total_reversed_minor bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c record;
  already bigint;
  target bigint;
  delta bigint;
  st text;
  v_id uuid;
  p_id uuid; p_method text; p_transfer text; p_amount bigint; p_reversed bigint;
begin
  select * into c from public.aff_ledger
   where environment = p_env and entry_type = 'commission' and source_key = p_charge_id;
  if c.id is null then return jsonb_build_object('ok', false, 'reason', 'no_commission'); end if;
  if p_kind = 'dispute_won' then
    select coalesce(sum(-commission_minor), 0) into delta from public.aff_ledger
     where environment = p_env and entry_type = 'dispute' and charge_id = p_charge_id;
    select coalesce(sum(commission_minor), 0) into already from public.aff_ledger
     where environment = p_env and entry_type = 'dispute_won' and charge_id = p_charge_id;
    delta := delta - already;
    if delta <= 0 then return jsonb_build_object('ok', true, 'nothing', true); end if;
  else
    target := least(c.commission_minor,
                    round(c.commission_minor * least(1.0, greatest(0.0, p_total_reversed_minor::numeric / nullif(c.gross_minor, 0)))));
    select coalesce(sum(-commission_minor), 0) into already from public.aff_ledger
     where environment = p_env and charge_id = p_charge_id and entry_type = p_kind;
    delta := -(target - already);
    if delta >= 0 then return jsonb_build_object('ok', true, 'nothing', true); end if;
  end if;
  -- Comissão bloqueada/anulada: só registra o negativo também como bloqueado (não mexe em saldo).
  st := case when c.status in ('blocked', 'void') then 'blocked' else 'available' end;
  insert into public.aff_ledger (environment, affiliate_user_id, referred_user_id, referred_email, attribution_id,
      product, entry_type, source_key, charge_id, stripe_event_id, gross_minor, currency, settled_gross_minor,
      settled_currency, rate, commission_minor, status, available_at)
  values (p_env, c.affiliate_user_id, c.referred_user_id, c.referred_email, c.attribution_id, c.product, p_kind,
      p_source_key, p_charge_id, p_event_id, p_total_reversed_minor, c.currency, null, c.settled_currency, c.rate,
      delta, st, now())
  on conflict (environment, entry_type, source_key) do nothing
  returning aff_ledger.id into v_id;
  if v_id is null then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  if c.status = 'paid' and c.payout_id is not null then
    select x.id, x.method, x.stripe_transfer_id, x.amount_minor, x.reversed_minor
      into p_id, p_method, p_transfer, p_amount, p_reversed
      from public.aff_payouts x where x.id = c.payout_id;
  end if;
  return jsonb_build_object('ok', true, 'ledger_id', v_id, 'delta_minor', delta, 'commission_status', c.status,
    'payout_id', p_id, 'payout_method', p_method, 'stripe_transfer_id', p_transfer,
    'payout_amount_minor', p_amount, 'payout_reversed_minor', p_reversed);
end;
$$;
revoke all on function public.aff_record_reversal(text, text, text, text, text, bigint) from public, anon, authenticated;
grant execute on function public.aff_record_reversal(text, text, text, text, text, bigint) to service_role;

-- O webhook reverteu parte de um transfer: o negativo fica quitado ali (não desconta de novo).
create or replace function public.aff_mark_reversed(p_ledger_id uuid, p_payout_id uuid, p_reversed_minor bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.aff_ledger set status = 'reversed', payout_id = p_payout_id, updated_at = now()
   where id = p_ledger_id and status = 'available';
  update public.aff_payouts set reversed_minor = reversed_minor + p_reversed_minor,
         status = case when reversed_minor + p_reversed_minor >= amount_minor then 'reversed' else 'partially_reversed' end,
         updated_at = now()
   where id = p_payout_id;
end;
$$;
revoke all on function public.aff_mark_reversed(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.aff_mark_reversed(uuid, uuid, bigint) to service_role;

-- Saldo de um afiliado: retido, disponível (já líquido de negativos), pago.
create or replace function public.aff_balance(p_user uuid, p_env text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'held',      coalesce(sum(commission_minor) filter (where status in ('held', 'available') and commission_minor > 0 and available_at > now()), 0),
    'available', coalesce(sum(commission_minor) filter (where status in ('held', 'available') and (available_at <= now() or commission_minor < 0)), 0),
    'paid',      coalesce(sum(commission_minor) filter (where status in ('paid', 'credited')), 0),
    'reversed',  coalesce(sum(-commission_minor) filter (where status = 'reversed'), 0),
    'blocked',   coalesce(sum(commission_minor) filter (where status = 'blocked' and commission_minor > 0), 0),
    'total',     coalesce(sum(commission_minor) filter (where entry_type = 'commission' and status not in ('blocked', 'void')), 0))
  from public.aff_ledger where affiliate_user_id = p_user and environment = p_env;
$$;
revoke all on function public.aff_balance(uuid, text) from public, anon, authenticated;
grant execute on function public.aff_balance(uuid, text) to service_role;

-- Separa o saldo disponível de um afiliado num repasse "pending" (trava as linhas).
-- Devolve null quando não há o mínimo. Negativos entram sempre (descontam).
create or replace function public.aff_claim_payout(p_user uuid, p_env text, p_method text, p_min_minor bigint, p_triggered_by text default 'schedule')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  total bigint;
  pid uuid;
begin
  perform pg_advisory_xact_lock(hashtext('aff_payout:' || p_user::text || ':' || p_env));
  if exists (select 1 from public.aff_payouts where affiliate_user_id = p_user and environment = p_env and status = 'pending') then
    return jsonb_build_object('ok', false, 'reason', 'payout_pending');
  end if;
  select coalesce(sum(commission_minor), 0) into total from public.aff_ledger
   where affiliate_user_id = p_user and environment = p_env and status in ('held', 'available')
     and (available_at <= now() or commission_minor < 0);
  if total < greatest(p_min_minor, 1) then
    return jsonb_build_object('ok', false, 'reason', 'below_minimum', 'available_minor', total);
  end if;
  insert into public.aff_payouts (environment, affiliate_user_id, method, amount_minor, currency, triggered_by)
  values (p_env, p_user, p_method, total, 'brl', p_triggered_by) returning id into pid;
  update public.aff_ledger set payout_id = pid, updated_at = now()
   where affiliate_user_id = p_user and environment = p_env and status in ('held', 'available')
     and (available_at <= now() or commission_minor < 0);
  return jsonb_build_object('ok', true, 'payout_id', pid, 'amount_minor', total);
end;
$$;
revoke all on function public.aff_claim_payout(uuid, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.aff_claim_payout(uuid, text, text, bigint, text) to service_role;

-- Fecha o repasse: pago (transfer), creditado (créditos) ou falhou (solta as linhas).
create or replace function public.aff_finish_payout(p_payout_id uuid, p_status text, p_transfer_id text,
  p_account_id text, p_credits integer, p_error text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_status in ('paid', 'credited') then
    update public.aff_payouts set status = p_status, stripe_transfer_id = p_transfer_id, stripe_account_id = p_account_id,
           credits = p_credits, error = null, updated_at = now() where id = p_payout_id;
    update public.aff_ledger set status = p_status, updated_at = now() where payout_id = p_payout_id and status in ('held', 'available');
  else
    update public.aff_payouts set status = 'failed', error = left(p_error, 500), updated_at = now() where id = p_payout_id;
    update public.aff_ledger set payout_id = null, updated_at = now() where payout_id = p_payout_id and status in ('held', 'available');
  end if;
end;
$$;
revoke all on function public.aff_finish_payout(uuid, text, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.aff_finish_payout(uuid, text, text, text, integer, text) to service_role;

-- Painel do afiliado (/affiliate-program). Só a própria conta.
create or replace function public.aff_dashboard()
returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
declare
  me uuid := auth.uid();
  cfg jsonb := public.aff_config();
  v_code text;
  aff record;
  acct record;
begin
  if me is null or not public.aff_user_allowed(me) then
    return jsonb_build_object('enabled', false);
  end if;
  select referral_code into v_code from public.profiles where id = me;
  select * into aff from public.aff_affiliates where user_id = me;
  select * into acct from public.aff_payout_accounts where user_id = me and environment = 'live';
  return jsonb_build_object(
    'enabled', true,
    'enrolled', aff.user_id is not null,
    'code', v_code,
    'country', aff.country,
    'mfa', public.aff_mfa_ok(me),
    'require_mfa', coalesce((cfg->>'require_mfa')::boolean, true),
    'rate', coalesce((cfg->>'rate')::numeric, 0.05),
    'hold_days', coalesce((cfg->>'hold_days')::int, 30),
    'cookie_days', coalesce((cfg->>'cookie_days')::int, 90),
    'min_payout_brl_cents', coalesce((cfg->>'min_payout_brl_cents')::int, 5000),
    'payouts_auto', coalesce((cfg->>'payouts_auto')::boolean, false),
    'clicks', (select count(*) from public.aff_clicks k where k.code = v_code),
    'referred', (select count(*) from public.aff_attributions where affiliate_user_id = me and status = 'active'),
    'balance', public.aff_balance(me, 'live'),
    'connect', case when acct.user_id is null then null else jsonb_build_object(
        'connected', true, 'payouts_enabled', acct.payouts_enabled, 'requirements_due', acct.requirements_due) end,
    'recent', coalesce((select jsonb_agg(r order by r.created_at desc) from (
        select l.created_at, l.product, l.entry_type, l.commission_minor, l.settled_currency as currency, l.status, l.available_at
          from public.aff_ledger l where l.affiliate_user_id = me and l.environment = 'live'
         order by l.created_at desc limit 20) r), '[]'::jsonb),
    'payouts', coalesce((select jsonb_agg(r order by r.created_at desc) from (
        select p.created_at, p.method, p.amount_minor, p.currency, p.credits, p.status
          from public.aff_payouts p where p.affiliate_user_id = me and p.environment = 'live'
         order by p.created_at desc limit 10) r), '[]'::jsonb));
end;
$$;
revoke all on function public.aff_dashboard() from public, anon;
grant execute on function public.aff_dashboard() to authenticated, service_role;

-- Inscrição (passo de cadastro do afiliado). País decide Connect (BR) x créditos.
create or replace function public.aff_enroll(p_country text, p_terms_version text default 'v1-2026-12')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  v_code text;
  c text := upper(coalesce(nullif(trim(p_country), ''), 'BR'));
begin
  if me is null or not public.aff_user_allowed(me) then
    return jsonb_build_object('ok', false, 'reason', 'not_enabled');
  end if;
  if c !~ '^[A-Z]{2}$' then return jsonb_build_object('ok', false, 'reason', 'bad_country'); end if;
  select referral_code into v_code from public.profiles where id = me;
  if v_code is null then return jsonb_build_object('ok', false, 'reason', 'no_code'); end if;
  insert into public.aff_affiliates (user_id, code, country, terms_version)
  values (me, v_code, c, p_terms_version)
  on conflict (user_id) do update set country = excluded.country, terms_version = excluded.terms_version, updated_at = now();
  return jsonb_build_object('ok', true, 'code', v_code, 'country', c);
end;
$$;
revoke all on function public.aff_enroll(text, text) from public, anon;
grant execute on function public.aff_enroll(text, text) to authenticated, service_role;

-- O que a conta logada vê (a página decide o layout v1 x v2 por aqui).
create or replace function public.aff_access()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return jsonb_build_object('affiliates_v2', false); end if;
  return jsonb_build_object('affiliates_v2', public.aff_user_allowed(me), 'mfa', public.aff_mfa_ok(me));
end;
$$;
revoke all on function public.aff_access() from public, anon;
grant execute on function public.aff_access() to authenticated, service_role;

-- Repasse diário (pg_cron -> função vertal-affiliates /payouts/run). O job só
-- transfere com payouts_auto=true; sem isso ele só responde "record only".
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'affiliates-v2-payouts-daily';
    perform cron.schedule('affiliates-v2-payouts-daily', '20 12 * * *', $cron$
      select net.http_post(
        url := 'https://sccizjlpwezsgaxkclot.supabase.co/functions/v1/vertal-affiliates/payouts/run',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-vertal-aff-cron',
          (select decrypted_secret from vault.decrypted_secrets where name = 'vertal_affiliates_cron_key')),
        body := '{"environment":"live"}'::jsonb, timeout_milliseconds := 60000)
    $cron$);
  end if;
end $$;

-- Migração das indicações antigas do Vertal.dev (referrals) para a atribuição v2.
-- Hoje são 0 linhas; idempotente.
insert into public.aff_attributions (referred_user_id, affiliate_user_id, code, product, method, first_touch_at, created_at)
select r.referred_id, r.referrer_id, p.referral_code, 'vertal_dev', 'migrated', r.created_at, r.created_at
  from public.referrals r join public.profiles p on p.id = r.referrer_id
 where r.referrer_id <> r.referred_id and p.referral_code is not null
on conflict do nothing;

-- ── Apoio à função vertal-affiliates (só service_role) ─────────────────────
-- Evento novo? (reprocessa os que terminaram em erro, para o reenvio do Stripe funcionar)
create or replace function public.aff_begin_event(p_id text, p_type text, p_livemode boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare prev text;
begin
  insert into public.aff_webhook_events (event_id, type, livemode, result) values (p_id, p_type, p_livemode, 'processing')
  on conflict (event_id) do nothing;
  if found then return true; end if;
  select result into prev from public.aff_webhook_events where event_id = p_id for update;
  if prev = 'error' then
    update public.aff_webhook_events set result = 'processing', received_at = now() where event_id = p_id;
    return true;
  end if;
  return false;
end;
$$;

create or replace function public.aff_finish_event(p_id text, p_result text, p_detail jsonb)
returns void language sql security definer set search_path = public as $$
  update public.aff_webhook_events set result = p_result, detail = p_detail where event_id = p_id;
$$;

-- Afiliados com algo a receber (já líquido de negativos).
create or replace function public.aff_affiliates_with_balance(p_env text)
returns table (user_id uuid, country text, available_minor bigint)
language sql stable security definer set search_path = public as $$
  select l.affiliate_user_id, coalesce(a.country, 'BR'), sum(l.commission_minor)::bigint
    from public.aff_ledger l left join public.aff_affiliates a on a.user_id = l.affiliate_user_id
   where l.environment = p_env and l.status in ('held', 'available') and l.payout_id is null
     and (l.available_at <= now() or l.commission_minor < 0)
   group by l.affiliate_user_id, a.country
  having sum(l.commission_minor) > 0;
$$;

create or replace function public.aff_save_payout_account(p_user uuid, p_env text, p_account text, p_enabled boolean, p_due integer)
returns void language sql security definer set search_path = public as $$
  insert into public.aff_payout_accounts (user_id, environment, stripe_account_id, payouts_enabled, requirements_due)
  values (p_user, p_env, p_account, p_enabled, p_due)
  on conflict (user_id, environment) do update
    set payouts_enabled = excluded.payouts_enabled, requirements_due = excluded.requirements_due, updated_at = now();
$$;

-- Afiliado de fora do Brasil: comissão vira crédito Vertal.dev (uma vez por repasse).
create or replace function public.aff_credit_topup(p_user uuid, p_credits integer, p_payout_id uuid, p_amount_minor bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.execute_atomic_credit_topup(p_user, p_credits, 'affiliate_commission', 'referral',
    jsonb_build_object('payout_id', p_payout_id, 'brl_cents', p_amount_minor), 'aff_payout:' || p_payout_id);
end;
$$;

-- Segredos da função no Vault (o projeto está no limite de 100 secrets).
create or replace function public.aff_get_secret(p_name text)
returns text language sql stable security definer set search_path = public, vault as $$
  select decrypted_secret from vault.decrypted_secrets
   where name = p_name
     and p_name in ('stripe_aff_whsec_live', 'stripe_aff_whsec_test', 'stripe_test_secret_key', 'vertal_affiliates_cron_key')
   limit 1;
$$;

revoke all on function public.aff_begin_event(text, text, boolean), public.aff_finish_event(text, text, jsonb),
  public.aff_affiliates_with_balance(text), public.aff_save_payout_account(uuid, text, text, boolean, integer),
  public.aff_credit_topup(uuid, integer, uuid, bigint), public.aff_get_secret(text) from public, anon, authenticated;
grant execute on function public.aff_begin_event(text, text, boolean), public.aff_finish_event(text, text, jsonb),
  public.aff_affiliates_with_balance(text), public.aff_save_payout_account(uuid, text, text, boolean, integer),
  public.aff_credit_topup(uuid, integer, uuid, bigint), public.aff_get_secret(text) to service_role;
