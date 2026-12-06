-- Teste dos jogos (offerwall) no Reward Engine (roda dentro de BEGIN ... ROLLBACK; nada fica gravado).
-- Uso: (echo begin; cat supabase/migrations/20261206200000_games_offerwall.sql; cat tests/sql/games_offerwall.sql; echo rollback) | psql
-- Precisa da migração 20261201100000 (Reward Engine) já aplicada. Cria usuários de teste em auth.users.
create temp table _t (n serial, name text, ok boolean, detail jsonb);

do $$
declare
  u uuid := gen_random_uuid();
  u2 uuid := gen_random_uuid();
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  yday date := today - 1;
  res jsonb; b jsonb; i int; n int;
begin
  insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
  values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'games-test-u1@example.invalid', now(), now()),
         (u2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'games-test-u2@example.invalid', now(), now());

  -- 0. jogos desligados (padrão): o dia não muda com atividade de jogo
  update public.vrc_rules set value = 0 where key = 'game.enabled';
  insert into public.vrc_activity (user_id, reward_day, activity, idempotency_key) values (u2, today, 'task', 't:' || u2);
  b := public.vrc_day_breakdown(u2, today);
  insert into public.vrc_activity (user_id, reward_day, activity, idempotency_key) values (u2, today, 'game', 'g:' || u2);
  insert into _t (name, ok, detail) values ('disabled_no_change',
    (public.vrc_day_breakdown(u2, today) ->> 'multiplier') = (b ->> 'multiplier')
    and (public.vrc_day_breakdown(u2, today) ->> 'game_bonus')::numeric = 0, public.vrc_day_breakdown(u2, today));

  update public.vrc_rules set value = 1 where key = 'game.enabled';

  -- 1. teste nunca credita
  res := public.games_offerwall_record_postback('offerwall_gg', 'tx-test', 'credited', u::text, 'o1', 'Sea Battle', '', 10, 0.5, true, '{}');
  insert into _t (name, ok, detail) values ('test_not_credited',
    res ->> 'outcome' = 'test' and not exists (select 1 from public.vrc_activity where idempotency_key = 'offerwall_gg:tx-test'), res);

  -- 2. crédito real vira atividade 'game' com chave rede:transação
  res := public.games_offerwall_record_postback('offerwall_gg', 'tx-1', 'credited', u::text, 'o1', 'Sea Battle', '', 10, 0.5, false, '{}');
  insert into _t (name, ok, detail) values ('credit_creates_activity',
    res ->> 'outcome' = 'played' and exists (select 1 from public.vrc_activity where idempotency_key = 'offerwall_gg:tx-1' and activity = 'game'), res);

  -- 3. idempotente (mesma transação e status)
  res := public.games_offerwall_record_postback('offerwall_gg', 'tx-1', 'credited', u::text, 'o1', 'Sea Battle', '', 10, 0.5, false, '{}');
  select count(*) into n from public.vrc_activity where user_id = u and activity = 'game';
  insert into _t (name, ok, detail) values ('credit_idempotent', (res ->> 'duplicate')::boolean and n = 1, res);

  -- 4. +1x por jogo, teto 10x
  insert into public.vrc_activity (user_id, reward_day, activity, idempotency_key) values (u, today, 'task', 't:' || u);
  insert into _t (name, ok, detail) values ('one_game_plus_1x',
    (public.vrc_day_breakdown(u, today) ->> 'game_bonus')::numeric = 1, public.vrc_day_breakdown(u, today));
  for i in 2..14 loop
    perform public.games_offerwall_record_postback('offerwall_gg', 'tx-' || i, 'credited', u::text, 'o' || i, 'Game ' || i, '', 10, 0.5, false, '{}');
  end loop;
  b := public.vrc_day_breakdown(u, today);
  insert into _t (name, ok, detail) values ('capped_at_10x',
    (b ->> 'games')::int = 14 and (b ->> 'game_bonus')::numeric = 10, b);
  insert into _t (name, ok, detail) values ('plan_cap_kept',
    (b ->> 'amount_vrc')::numeric <= (b ->> 'user_cap_vrc')::numeric, b);

  -- 5. estorno antes da liquidação remove a atividade (o bônus some)
  res := public.games_offerwall_record_postback('offerwall_gg', 'tx-1', 'reversed', u::text, 'o1', 'Sea Battle', '', -10, -0.5, false, '{}');
  insert into _t (name, ok, detail) values ('reversal_removes_boost',
    res ->> 'outcome' = 'reversed' and not exists (select 1 from public.vrc_activity where idempotency_key = 'offerwall_gg:tx-1')
    and exists (select 1 from public.games_offerwall_plays where transaction_id = 'tx-1' and status = 'reversed'), res);

  -- 6. estorno repetido não faz nada
  res := public.games_offerwall_record_postback('offerwall_gg', 'tx-1', 'reversed', u::text, 'o1', 'Sea Battle', '', -10, -0.5, false, '{}');
  insert into _t (name, ok, detail) values ('reversal_idempotent', (res ->> 'duplicate')::boolean, res);

  -- 7. estorno depois da liquidação registra clawback (ledger intocado)
  insert into public.vrc_activity (user_id, reward_day, activity, idempotency_key) values (u2, yday, 'task', 'ty:' || u2);
  insert into public.games_offerwall_plays (network, transaction_id, user_id, offer_name, reward_day, status, boost_counted)
    values ('offerwall_gg', 'tx-old', u2, 'Old Game', yday, 'verified', true);
  insert into public.vrc_activity (user_id, reward_day, activity, idempotency_key) values (u2, yday, 'game', 'offerwall_gg:tx-old');
  perform public.reward_engine_settle_user(u2);
  select count(*) into n from public.vrc_ledger where user_id = u2;
  res := public.games_offerwall_record_postback('offerwall_gg', 'tx-old', 'reversed', u2::text, '', 'Old Game', '', -1, -0.2, false, '{}');
  insert into _t (name, ok, detail) values ('settled_reversal_clawback',
    (res ->> 'settled')::boolean and (res ->> 'clawback_vrc')::numeric > 0
    and (select count(*) from public.vrc_ledger where user_id = u2) = n
    and exists (select 1 from public.games_offerwall_plays where transaction_id = 'tx-old' and clawback_status = 'open'), res);

  -- 8. estorno antes do crédito bloqueia o crédito atrasado
  res := public.games_offerwall_record_postback('offerwall_gg', 'tx-late', 'reversed', u::text, 'o9', 'Late', '', -1, -0.1, false, '{}');
  res := public.games_offerwall_record_postback('offerwall_gg', 'tx-late', 'credited', u::text, 'o9', 'Late', '', 1, 0.1, false, '{}');
  insert into _t (name, ok, detail) values ('late_credit_after_reversal_blocked',
    res ->> 'outcome' = 'credit_after_reversal' and not exists (select 1 from public.vrc_activity where idempotency_key = 'offerwall_gg:tx-late'), res);

  -- 9. usuário desconhecido só fica registrado
  res := public.games_offerwall_record_postback('offerwall_gg', 'tx-ghost', 'credited', gen_random_uuid()::text, 'o1', 'X', '', 1, 0.1, false, '{}');
  insert into _t (name, ok, detail) values ('unknown_user_logged_only', res ->> 'outcome' = 'unknown_user', res);

  update public.vrc_rules set value = 0 where key = 'game.enabled';
end $$;

select n, name, ok, case when ok then null else detail end as detail from _t order by n;
select case when bool_and(ok) then 'ALL PASS' else 'FAIL' end as result from _t;
