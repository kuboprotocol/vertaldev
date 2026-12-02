-- Teste do ledger de afiliados v2 (roda dentro de BEGIN ... ROLLBACK; nada fica gravado).
-- Uso: (echo begin; cat supabase/migrations/20261202220000_affiliates_v2.sql; cat tests/sql/affiliates_v2.sql; echo rollback) | psql
-- Precisa da conta kuboprotocol@gmail.com (afiliado liberado em affiliates_v2).
create temp table _t (n serial, name text, ok boolean, detail jsonb);

do $$
declare
  aff uuid; code text; r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); r3 uuid := gen_random_uuid();
  res jsonb; res2 jsonb; pid uuid; bal jsonb;
begin
  select id into aff from auth.users where lower(email) = 'kuboprotocol@gmail.com';
  select referral_code into code from public.profiles where id = aff;

  -- 1. cadastro por e-mail com ?ref -> referrals -> atribuição v2 (gatilho)
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values (r1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'aff-test-r1@example.invalid',
          jsonb_build_object('display_name', 'R1', 'referral_code', code), now(), now());
  insert into _t (name, ok, detail) select 'signup_ref_mirrored',
    exists (select 1 from public.aff_attributions where referred_user_id = r1 and affiliate_user_id = aff and method = 'signup'), null;

  -- 2. comissão 5% retida 30 dias
  res := public.aff_record_commission('live', 'gitmoon', r1, null, 'ch_TEST_1', 'evt_1', 10000, 'brl', 10000, 'brl', 'fp_r1');
  insert into _t (name, ok, detail) values ('commission_5pct_held',
    (res->>'commission_minor')::int = 500 and res->>'status' = 'held', res);

  -- 3. idempotente
  res := public.aff_record_commission('live', 'gitmoon', r1, null, 'ch_TEST_1', 'evt_1b', 10000, 'brl', 10000, 'brl', 'fp_r1');
  insert into _t (name, ok, detail) values ('commission_idempotent', (res->>'duplicate')::boolean, res);

  -- 4. autoindicação recusada
  res := public.aff_attribute(aff, null, code, 'vertal_dev', 'claim', now());
  insert into _t (name, ok, detail) values ('self_referral_refused', res->>'reason' = 'self_referral', res);

  -- 5. mesmo cartão do afiliado -> bloqueada
  insert into public.aff_payer_cards (user_id, email, fingerprint) values (aff, 'kuboprotocol@gmail.com', 'fp_aff');
  res := public.aff_record_commission('live', 'vertal_app', r1, null, 'ch_TEST_2', 'evt_2', 2000, 'usd', 11000, 'brl', 'fp_aff');
  insert into _t (name, ok, detail) values ('same_card_blocked', res->>'status' = 'blocked' and res->'flags' ? 'same_card_as_affiliate', res);

  -- 6. compra em dólar usa o valor liquidado em BRL
  insert into _t (name, ok, detail) values ('usd_uses_settled_brl', (res->>'commission_minor')::int = 550, res);

  -- 7. reembolso de 50% antes do repasse -> -250 disponível
  res := public.aff_record_reversal('live', 'refund', 'ch_TEST_1', 're_TEST_1', 'evt_3', 5000);
  insert into _t (name, ok, detail) values ('refund_half_negative', (res->>'delta_minor')::int = -250, res);

  -- 8. carência: nada disponível antes de 30 dias (só o negativo)
  bal := public.aff_balance(aff, 'live');
  insert into _t (name, ok, detail) values ('hold_30_days', (bal->>'held')::int = 500 and (bal->>'available')::int = -250, bal);
  res := public.aff_claim_payout(aff, 'live', 'stripe_transfer', 5000);
  insert into _t (name, ok, detail) values ('below_minimum_no_payout', res->>'reason' = 'below_minimum', res);

  -- 9. passada a carência e mínimo de 1 centavo: repasse de 250, linhas travadas
  update public.aff_ledger set available_at = now() - interval '1 minute' where source_key = 'ch_TEST_1';
  res := public.aff_claim_payout(aff, 'live', 'stripe_transfer', 1);
  pid := (res->>'payout_id')::uuid;
  insert into _t (name, ok, detail) values ('claim_payout_net_250', (res->>'amount_minor')::int = 250, res);
  res2 := public.aff_claim_payout(aff, 'live', 'stripe_transfer', 1);
  insert into _t (name, ok, detail) values ('no_double_claim', res2->>'reason' = 'payout_pending', res2);
  perform public.aff_finish_payout(pid, 'paid', 'tr_TEST_1', 'acct_TEST', null, null);
  insert into _t (name, ok, detail) select 'payout_paid',
    (select status from public.aff_payouts where id = pid) = 'paid'
    and (select count(*) from public.aff_ledger where payout_id = pid and status = 'paid') = 2, null;

  -- 10. reembolso total depois do repasse -> devolve o transfer para reverter
  res := public.aff_record_reversal('live', 'refund', 'ch_TEST_1', 're_TEST_2', 'evt_4', 10000);
  insert into _t (name, ok, detail) values ('refund_after_payout_points_transfer',
    (res->>'delta_minor')::int = -250 and res->>'stripe_transfer_id' = 'tr_TEST_1', res);
  perform public.aff_mark_reversed((res->>'ledger_id')::uuid, pid, 250);
  insert into _t (name, ok, detail) select 'transfer_marked_reversed',
    (select status from public.aff_payouts where id = pid) = 'reversed', null;

  -- 11. chargeback e disputa ganha
  res := public.aff_record_commission('live', 'vertal_run', r1, null, 'ch_TEST_3', 'evt_5', 14900, 'brl', 14900, 'brl', 'fp_r1');
  res := public.aff_record_reversal('live', 'dispute', 'ch_TEST_3', 'dp_TEST_1', 'evt_6', 14900);
  insert into _t (name, ok, detail) values ('dispute_full_negative', (res->>'delta_minor')::int = -745, res);
  res := public.aff_record_reversal('live', 'dispute_won', 'ch_TEST_3', 'dp_TEST_1:won', 'evt_7', 14900);
  insert into _t (name, ok, detail) values ('dispute_won_restores', (res->>'delta_minor')::int = 745, res);

  -- 12. cliente sem Vertal ID: checkout com ?ref vira atribuição por e-mail; depois o cadastro liga o user_id
  res := public.aff_record_commission('live', 'vertal_run', null, 'Buyer-X@Example.invalid', 'ch_TEST_4', 'evt_8', 2900, 'usd', 16000, 'brl', null, code, now() - interval '10 days');
  insert into _t (name, ok, detail) values ('checkout_ref_email_attribution', (res->>'commission_minor')::int = 800, res);
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values (r3, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'buyer-x@example.invalid',
          '{}'::jsonb, now(), now());
  res := public.aff_attribute(r3, null, code, 'vertal_dev', 'signup', now());
  insert into _t (name, ok, detail) select 'email_attribution_upgraded', res->>'reason' = 'already_attributed'
    and exists (select 1 from public.aff_attributions where referred_user_id = r3 and method = 'checkout_ref'), res;

  -- 13. ?ref vencido (> 90 dias) não atribui
  res := public.aff_attribute(null, 'late@example.invalid', code, 'gitmoon', 'checkout_ref', now() - interval '91 days');
  insert into _t (name, ok, detail) values ('cookie_window_90_days', res->>'reason' = 'expired', res);

  -- 14. Google (OAuth): conta nova sem ref reivindica o código guardado
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values (r2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'aff-test-r2@example.invalid',
          jsonb_build_object('full_name', 'R2 Google'), now(), now());
  perform set_config('request.jwt.claims', jsonb_build_object('sub', r2, 'role', 'authenticated')::text, true);
  res := public.aff_claim_referral(code, now() - interval '1 hour');
  insert into _t (name, ok, detail) select 'google_claim_ok', (res->>'ok')::boolean
    and exists (select 1 from public.referrals where referred_id = r2 and referrer_id = aff), res;
  res := public.aff_claim_referral(code, null);
  insert into _t (name, ok, detail) values ('google_claim_once', res->>'reason' = 'already_referred', res);

  -- 15. painel do afiliado
  perform set_config('request.jwt.claims', jsonb_build_object('sub', aff, 'role', 'authenticated')::text, true);
  res := public.aff_dashboard();
  insert into _t (name, ok, detail) values ('dashboard', (res->>'enabled')::boolean and (res->>'referred')::int >= 3, res - 'recent' - 'payouts');

  -- 16. conta fora da lista: fica de fora enquanto o programa está restrito; com emails ["*"] entra
  perform set_config('request.jwt.claims', jsonb_build_object('sub', r2, 'role', 'authenticated')::text, true);
  res := public.aff_dashboard();
  insert into _t (name, ok, detail) values ('gated_other_accounts',
    coalesce((res->>'enabled')::boolean, false) = (public.aff_config()->'emails' ? '*'), res - 'recent' - 'payouts');

  -- 17. comissão recorrente sem limite de meses: cliente indicado há 3 anos, 36 pagamentos -> 36 comissões
  update public.aff_attributions set created_at = now() - interval '3 years', first_touch_at = now() - interval '3 years'
   where referred_user_id = r1;
  for i in 1..36 loop
    res := public.aff_record_commission('live', 'vertal_dev', r1, null, 'ch_TEST_REC_' || i, 'evt_rec_' || i, 2900, 'brl', 2900, 'brl', null);
  end loop;
  insert into _t (name, ok, detail) select 'recurring_no_month_cap',
    count(*) = 36 and bool_and(commission_minor = 145), jsonb_build_object('rows', count(*))
    from public.aff_ledger where charge_id like 'ch_TEST_REC_%' and entry_type = 'commission';

  -- 18. afiliado fora do Brasil: saldo vira créditos uma vez só (idempotente por repasse)
  update public.aff_ledger set available_at = now() - interval '1 day'
   where charge_id like 'ch_TEST_REC_%' and payout_id is null and status in ('held', 'available');
  res := public.aff_claim_payout(aff, 'live', 'vertal_credits', 1, 'test');
  pid := (res->>'payout_id')::uuid;
  perform public.aff_credit_topup(aff, 100, pid, (res->>'amount_minor')::bigint);
  perform public.aff_credit_topup(aff, 100, pid, (res->>'amount_minor')::bigint);
  perform public.aff_finish_payout(pid, 'credited', null, null, 100, null);
  res2 := public.aff_claim_payout(aff, 'live', 'vertal_credits', 1, 'test');
  insert into _t (name, ok, detail) select 'credits_once_per_payout',
    (res->>'ok')::boolean
    and (select count(*) from public.credit_transactions where user_id = aff and idempotency_key = 'aff_payout:' || pid) = 1
    and not exists (select 1 from public.aff_ledger where payout_id = pid and status <> 'credited')
    and (res2->>'ok')::boolean is not true,
    jsonb_build_object('claim', res, 'second', res2);
end $$;

select name, ok, detail from _t order by n;
