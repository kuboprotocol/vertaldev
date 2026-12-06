-- Games (offerwall) on /recompensas, wired into the Reward Engine / VRC Miner.
--
-- Pedido do Laércio (2026-12-06): seção de jogos como a do MusKAI; cada jogo só conta depois que a
-- rede confirma (postback servidor-a-servidor, dinheiro confirmado para nós). Cada jogo verificado no
-- dia soma +1x ao multiplicador do Miner, até 10x na parte de jogos.
--
-- Regras desta migração:
--   * Aditiva. Tabelas novas: games_offerwall_postbacks, games_offerwall_plays, games_offerwall_clicks.
--   * Única função existente substituída: public.vrc_day_breakdown. Com game.enabled = 0 (padrão,
--     mantido) o resultado é idêntico ao da migração 20261201100000; só ganha a chave 'game_bonus'
--     (sempre 0 com jogos desligados). Com game.enabled = 1 e game.per_play_mode = 1, a parte de jogos
--     vale LEAST(jogos x bonus.game_per_play, bonus.game_max_multiplier). game.per_play_mode = 0 volta
--     à regra antiga (limiar bonus.game_threshold -> bonus.game).
--   * Nada grava VRC aqui. O jogo vira atividade 'game' em vrc_activity (chave rede:transação) e o
--     Reward Engine liquida como sempre (tetos do plano e teto global de emissão continuam valendo).
--   * Estorno antes da liquidação apaga a atividade (o bônus some). Estorno depois da liquidação
--     registra um clawback estimado em games_offerwall_plays (não mexe no ledger; decisão do admin).
--   * O boost só existe depois do postback verificado da rede. Clique e instalação não contam.
--
-- Nome da rede: só no servidor e no admin. Nada aqui é exibido ao cliente com o nome da rede.

-- 1. Regras novas (configuração, sem efeito com game.enabled = 0) ---------------------------------
INSERT INTO public.vrc_rules (key, value, description) VALUES
  ('game.per_play_mode',          1,  '1 = cada jogo verificado no dia soma bonus.game_per_play (até bonus.game_max_multiplier). 0 = regra antiga por limiar.'),
  ('bonus.game_per_play',         1,  'Multiplicador somado por jogo verificado no dia (postback confirmado da rede).'),
  ('bonus.game_max_multiplier',   10, 'Teto da parte de jogos no multiplicador do dia (10 = até +10x).')
ON CONFLICT (key) DO NOTHING;

-- 2. Postbacks da rede (todos os verificados, inclusive teste e estorno) ----------------------------
CREATE TABLE IF NOT EXISTS public.games_offerwall_postbacks (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  network          text NOT NULL DEFAULT 'offerwall_gg' CHECK (char_length(network) BETWEEN 2 AND 40),
  transaction_id   text NOT NULL CHECK (char_length(transaction_id) BETWEEN 1 AND 200),
  status           text NOT NULL CHECK (status IN ('credited', 'reversed')),
  user_id          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  claimed_user_id  text NOT NULL,
  offer_id         text NOT NULL DEFAULT '',
  offer_name       text NOT NULL DEFAULT '',
  goal_id          text NOT NULL DEFAULT '',
  currency_amount  numeric,
  payout_usd       numeric,
  is_test          boolean NOT NULL DEFAULT false,
  outcome          text NOT NULL,
  raw              jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at      timestamptz NOT NULL DEFAULT pg_catalog.now()
);
-- Idempotência como a rede pede: (transação, status). Teste separado para não bloquear o real.
CREATE UNIQUE INDEX IF NOT EXISTS games_offerwall_postbacks_tx_uidx
  ON public.games_offerwall_postbacks (network, transaction_id, status, is_test);
CREATE INDEX IF NOT EXISTS games_offerwall_postbacks_received_idx ON public.games_offerwall_postbacks (received_at DESC);
CREATE INDEX IF NOT EXISTS games_offerwall_postbacks_user_idx ON public.games_offerwall_postbacks (user_id, received_at DESC);
ALTER TABLE public.games_offerwall_postbacks ENABLE ROW LEVEL SECURITY;
-- Só admin (pela RPC admin_games_offerwall_summary). A policy existe para o scan de segurança;
-- sem GRANT para authenticated, o cliente não lê nada daqui.
DROP POLICY IF EXISTS games_offerwall_postbacks_admin_select ON public.games_offerwall_postbacks;
CREATE POLICY games_offerwall_postbacks_admin_select ON public.games_offerwall_postbacks
  FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));
REVOKE ALL ON public.games_offerwall_postbacks FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.games_offerwall_postbacks TO service_role;

-- 3. Jogos verificados (um por conversão real). O cliente lê só as próprias linhas e só colunas
--    sem receita (payout_usd e o nome da rede ficam fora do grant).
CREATE TABLE IF NOT EXISTS public.games_offerwall_plays (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  network          text NOT NULL DEFAULT 'offerwall_gg',
  transaction_id   text NOT NULL,
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  offer_id         text NOT NULL DEFAULT '',
  offer_name       text NOT NULL DEFAULT '',
  payout_usd       numeric,
  reward_day       date NOT NULL,
  status           text NOT NULL DEFAULT 'verified' CHECK (status IN ('verified', 'reversed')),
  boost_counted    boolean NOT NULL DEFAULT false,
  verified_at      timestamptz NOT NULL DEFAULT pg_catalog.now(),
  reversed_at      timestamptz,
  reversed_after_settlement boolean NOT NULL DEFAULT false,
  clawback_vrc     numeric NOT NULL DEFAULT 0 CHECK (clawback_vrc >= 0),
  clawback_status  text NOT NULL DEFAULT 'none' CHECK (clawback_status IN ('none', 'open', 'resolved', 'waived')),
  UNIQUE (network, transaction_id)
);
CREATE INDEX IF NOT EXISTS games_offerwall_plays_user_day_idx ON public.games_offerwall_plays (user_id, reward_day);
ALTER TABLE public.games_offerwall_plays ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS games_offerwall_plays_select_own ON public.games_offerwall_plays;
CREATE POLICY games_offerwall_plays_select_own ON public.games_offerwall_plays
  FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.games_offerwall_plays FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, user_id, offer_name, reward_day, status, boost_counted, verified_at, reversed_at)
  ON public.games_offerwall_plays TO authenticated;
GRANT ALL ON public.games_offerwall_plays TO service_role;

-- 4. Cliques (só para mostrar "pendente" ao cliente; nunca dão bônus) --------------------------------
CREATE TABLE IF NOT EXISTS public.games_offerwall_clicks (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  network      text NOT NULL DEFAULT 'offerwall_gg',
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  offer_id     text NOT NULL CHECK (char_length(offer_id) BETWEEN 1 AND 64),
  external_id  text NOT NULL DEFAULT '',
  offer_name   text NOT NULL DEFAULT '',
  clicked_at   timestamptz NOT NULL DEFAULT pg_catalog.now()
);
CREATE INDEX IF NOT EXISTS games_offerwall_clicks_user_idx ON public.games_offerwall_clicks (user_id, clicked_at DESC);
ALTER TABLE public.games_offerwall_clicks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS games_offerwall_clicks_select_own ON public.games_offerwall_clicks;
CREATE POLICY games_offerwall_clicks_select_own ON public.games_offerwall_clicks
  FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.games_offerwall_clicks FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, user_id, offer_id, external_id, offer_name, clicked_at) ON public.games_offerwall_clicks TO authenticated;
GRANT ALL ON public.games_offerwall_clicks TO service_role;

-- 5. Cálculo do dia: mesma função da 20261201100000, só a parte de jogos muda (com jogos ligados). ---
CREATE OR REPLACE FUNCTION public.vrc_day_breakdown(_user_id uuid, _day date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _plan text;
  _task integer := 0;
  _music integer := 0;
  _video integer := 0;
  _node integer := 0;
  _game integer := 0;
  _presence integer := 0;
  _violation boolean;
  _penalty numeric;
  _base numeric;
  _game_bonus numeric := 0;
  _bonus numeric;
  _mult numeric;
  _raw numeric;
  _cap numeric;
  _amount numeric;
BEGIN
  SELECT s.plan INTO _plan
  FROM public.subscriptions s
  WHERE s.user_id = _user_id AND s.is_active = true
  LIMIT 1;
  _plan := COALESCE(_plan, 'free');

  SELECT
    COUNT(*) FILTER (WHERE a.activity = 'task'),
    COUNT(*) FILTER (WHERE a.activity = 'music'),
    COUNT(*) FILTER (WHERE a.activity = 'video'),
    COUNT(*) FILTER (WHERE a.activity = 'node'),
    COUNT(*) FILTER (WHERE a.activity = 'game')
  INTO _task, _music, _video, _node, _game
  FROM public.vrc_activity a
  WHERE a.user_id = _user_id AND a.reward_day = _day;

  SELECT COALESCE(MAX(p.seconds), 0) INTO _presence
  FROM public.vrc_presence p
  WHERE p.user_id = _user_id AND p.reward_day = _day;

  _base := LEAST(_task::numeric, public.vrc_rule_num('cap.task_day', 1)) * public.vrc_rule_num('base.task', 1)
         + LEAST(_music::numeric, public.vrc_rule_num('cap.music_day', 5)) * public.vrc_rule_num('base.music', 1)
         + LEAST(_video::numeric, public.vrc_rule_num('cap.video_day', 10)) * public.vrc_rule_num('base.video', 1);

  IF public.vrc_rule_num('game.enabled', 0) = 1 THEN
    IF public.vrc_rule_num('game.per_play_mode', 1) = 1 THEN
      _game_bonus := LEAST(
        GREATEST(_game, 0)::numeric * GREATEST(public.vrc_rule_num('bonus.game_per_play', 1), 0),
        GREATEST(public.vrc_rule_num('bonus.game_max_multiplier', 10), 0));
    ELSIF _game >= public.vrc_rule_num('bonus.game_threshold', 5) THEN
      _game_bonus := public.vrc_rule_num('bonus.game', 2);
    END IF;
  END IF;

  _bonus := CASE WHEN _node > 0 THEN public.vrc_rule_num('bonus.node', 3) ELSE 0 END
          + CASE WHEN _video >= public.vrc_rule_num('bonus.video_threshold', 19)
                 THEN public.vrc_rule_num('bonus.video', 1) ELSE 0 END
          + public.vrc_rule_num('bonus.plan.' || _plan, 0)
          + CASE WHEN _presence >= public.vrc_rule_num('presence.min_seconds', 180)
                 THEN public.vrc_rule_num('bonus.presence', 1) ELSE 0 END
          + _game_bonus;

  SELECT EXISTS (SELECT 1 FROM public.vrc_violations v WHERE v.user_id = _user_id AND v.reward_day = _day)
  INTO _violation;
  _penalty := CASE WHEN _violation THEN public.vrc_rule_num('penalty.violation', 2) ELSE 0 END;

  _mult := GREATEST(0,
    (1 + _bonus) * CASE WHEN _node > 0 THEN public.vrc_rule_num('bonus.node_multiplier', 2) ELSE 1 END
    - _penalty);
  _raw := _base * _mult;
  _cap := public.vrc_rule_num('cap.user_day.' || _plan, public.vrc_rule_num('cap.user_day.default', 300));
  _amount := LEAST(_raw, _cap);

  RETURN pg_catalog.jsonb_build_object(
    'day', _day,
    'plan', _plan,
    'tasks', _task,
    'music', _music,
    'video', _video,
    'node', _node > 0,
    'games', _game,
    'game_bonus', _game_bonus,
    'presence_seconds', _presence,
    'violation', _violation,
    'penalty', _penalty,
    'base_vrc', _base,
    'bonus', _bonus,
    'multiplier', _mult,
    'raw_vrc', _raw,
    'user_cap_vrc', _cap,
    'amount_vrc', _amount
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.vrc_day_breakdown(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vrc_day_breakdown(uuid, date) TO service_role;

-- 6. Registro do postback (só a edge function games-offerwall-postback chama, com service role) ----
--    A assinatura já foi conferida na função. Aqui: idempotência, teste, usuário, crédito e estorno.
CREATE OR REPLACE FUNCTION public.games_offerwall_record_postback(
  _network          text,
  _transaction_id   text,
  _status           text,
  _claimed_user_id  text,
  _offer_id         text,
  _offer_name       text,
  _goal_id          text,
  _currency_amount  numeric,
  _payout_usd       numeric,
  _is_test          boolean,
  _raw              jsonb,
  _tz               text DEFAULT 'America/Sao_Paulo'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _uid uuid;
  _pb_id bigint;
  _outcome text;
  _today date := (pg_catalog.now() AT TIME ZONE _tz)::date;
  _play public.games_offerwall_plays%ROWTYPE;
  _key text := _network || ':' || _transaction_id;
  _settled public.vrc_settlements%ROWTYPE;
  _clawback numeric := 0;
  _d jsonb;
  _games integer;
  _per numeric;
  _max numeric;
  _old_gb numeric;
  _new_gb numeric;
  _node_mult numeric;
  _new_mult numeric;
  _new_amount numeric;
BEGIN
  IF _status NOT IN ('credited', 'reversed') THEN
    RAISE EXCEPTION 'bad_status';
  END IF;

  BEGIN
    _uid := _claimed_user_id::uuid;
  EXCEPTION WHEN OTHERS THEN
    _uid := NULL;
  END;
  IF _uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = _uid) THEN
    _uid := NULL;
  END IF;

  _outcome := CASE
    WHEN COALESCE(_is_test, false) THEN 'test'
    WHEN _uid IS NULL THEN 'unknown_user'
    WHEN _status = 'credited' THEN 'played'
    ELSE 'reversed'
  END;

  INSERT INTO public.games_offerwall_postbacks
    (network, transaction_id, status, user_id, claimed_user_id, offer_id, offer_name, goal_id,
     currency_amount, payout_usd, is_test, outcome, raw)
  VALUES
    (_network, _transaction_id, _status, _uid, LEFT(COALESCE(_claimed_user_id, ''), 200),
     LEFT(COALESCE(_offer_id, ''), 200), LEFT(COALESCE(_offer_name, ''), 300), LEFT(COALESCE(_goal_id, ''), 200),
     _currency_amount, _payout_usd, COALESCE(_is_test, false), _outcome, COALESCE(_raw, '{}'::jsonb))
  ON CONFLICT (network, transaction_id, status, is_test) DO NOTHING
  RETURNING id INTO _pb_id;

  IF _pb_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('ok', true, 'duplicate', true);
  END IF;

  -- Teste nunca credita; usuário desconhecido fica só registrado (a rede para de reenviar).
  IF _outcome IN ('test', 'unknown_user') THEN
    RETURN pg_catalog.jsonb_build_object('ok', true, 'outcome', _outcome);
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('vrc:' || _uid::text));

  IF _status = 'credited' THEN
    INSERT INTO public.games_offerwall_plays
      (network, transaction_id, user_id, offer_id, offer_name, payout_usd, reward_day, status, boost_counted)
    VALUES
      (_network, _transaction_id, _uid, LEFT(COALESCE(_offer_id, ''), 200), LEFT(COALESCE(_offer_name, ''), 300),
       _payout_usd, _today, 'verified', true)
    ON CONFLICT (network, transaction_id) DO NOTHING
    RETURNING * INTO _play;

    IF _play.id IS NULL THEN
      -- Já existe (ex.: o estorno chegou antes do crédito): não cria bônus.
      UPDATE public.games_offerwall_postbacks SET outcome = 'credit_after_reversal' WHERE id = _pb_id;
      RETURN pg_catalog.jsonb_build_object('ok', true, 'outcome', 'credit_after_reversal');
    END IF;

    INSERT INTO public.vrc_activity (user_id, reward_day, activity, idempotency_key)
    VALUES (_uid, _today, 'game', _key)
    ON CONFLICT (idempotency_key) DO NOTHING;

    RETURN pg_catalog.jsonb_build_object('ok', true, 'outcome', 'played', 'reward_day', _today);
  END IF;

  -- Estorno ---------------------------------------------------------------------------------------
  SELECT * INTO _play FROM public.games_offerwall_plays p
  WHERE p.network = _network AND p.transaction_id = _transaction_id
  FOR UPDATE;

  IF _play.id IS NULL THEN
    -- Estorno sem crédito conhecido: guarda uma linha já estornada para bloquear um crédito atrasado.
    INSERT INTO public.games_offerwall_plays
      (network, transaction_id, user_id, offer_id, offer_name, payout_usd, reward_day, status, boost_counted, reversed_at)
    VALUES
      (_network, _transaction_id, _uid, LEFT(COALESCE(_offer_id, ''), 200), LEFT(COALESCE(_offer_name, ''), 300),
       _payout_usd, _today, 'reversed', false, pg_catalog.now())
    ON CONFLICT (network, transaction_id) DO NOTHING;
    UPDATE public.games_offerwall_postbacks SET outcome = 'reversal_without_credit' WHERE id = _pb_id;
    RETURN pg_catalog.jsonb_build_object('ok', true, 'outcome', 'reversal_without_credit');
  END IF;

  IF _play.status = 'reversed' THEN
    RETURN pg_catalog.jsonb_build_object('ok', true, 'outcome', 'already_reversed');
  END IF;

  SELECT * INTO _settled FROM public.vrc_settlements s
  WHERE s.user_id = _play.user_id AND s.reward_day = _play.reward_day;

  IF _settled.user_id IS NULL THEN
    -- Dia ainda aberto: o bônus some antes de virar VRC.
    DELETE FROM public.vrc_activity a WHERE a.idempotency_key = _key;
    UPDATE public.games_offerwall_plays
    SET status = 'reversed', reversed_at = pg_catalog.now(), boost_counted = false
    WHERE id = _play.id;
    RETURN pg_catalog.jsonb_build_object('ok', true, 'outcome', 'reversed', 'settled', false);
  END IF;

  -- Dia já liquidado: estima quanto VRC esse jogo rendeu (clawback) a partir do detalhe gravado.
  -- A atividade fica (o histórico da liquidação continua coerente); o admin decide o clawback.
  _d := _settled.detail;
  _games := COALESCE((_d ->> 'games')::integer, 0);
  _per := public.vrc_rule_num('bonus.game_per_play', 1);
  _max := public.vrc_rule_num('bonus.game_max_multiplier', 10);
  _old_gb := COALESCE((_d ->> 'game_bonus')::numeric, 0);
  _new_gb := CASE WHEN _old_gb > 0 THEN LEAST(GREATEST(_games - 1, 0)::numeric * _per, _max) ELSE 0 END;
  _node_mult := CASE WHEN COALESCE((_d ->> 'node')::boolean, false)
                     THEN public.vrc_rule_num('bonus.node_multiplier', 2) ELSE 1 END;
  _new_mult := GREATEST(0, (1 + COALESCE((_d ->> 'bonus')::numeric, 0) - (_old_gb - _new_gb)) * _node_mult
                           - COALESCE((_d ->> 'penalty')::numeric, 0));
  _new_amount := LEAST(COALESCE((_d ->> 'base_vrc')::numeric, 0) * _new_mult,
                       COALESCE((_d ->> 'user_cap_vrc')::numeric, 0));
  _clawback := GREATEST(_settled.amount_vrc - LEAST(_new_amount, _settled.amount_vrc), 0);

  UPDATE public.games_offerwall_plays
  SET status = 'reversed', reversed_at = pg_catalog.now(), boost_counted = false,
      reversed_after_settlement = true,
      clawback_vrc = _clawback,
      clawback_status = CASE WHEN _clawback > 0 THEN 'open' ELSE 'none' END
  WHERE id = _play.id;

  RETURN pg_catalog.jsonb_build_object('ok', true, 'outcome', 'reversed', 'settled', true, 'clawback_vrc', _clawback);
END;
$function$;
REVOKE ALL ON FUNCTION public.games_offerwall_record_postback(text, text, text, text, text, text, text, numeric, numeric, boolean, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.games_offerwall_record_postback(text, text, text, text, text, text, text, numeric, numeric, boolean, jsonb, text) TO service_role;

-- 7. Clique (games-offerwall-offers, service role). Só histórico "pendente"; nunca dá bônus. --------
CREATE OR REPLACE FUNCTION public.games_offerwall_record_click(
  _user_id uuid, _offer_id text, _external_id text, _offer_name text, _network text DEFAULT 'offerwall_gg'
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  INSERT INTO public.games_offerwall_clicks (network, user_id, offer_id, external_id, offer_name)
  VALUES (_network, _user_id, LEFT(_offer_id, 64), LEFT(COALESCE(_external_id, ''), 200), LEFT(COALESCE(_offer_name, ''), 300));
$function$;
REVOKE ALL ON FUNCTION public.games_offerwall_record_click(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.games_offerwall_record_click(uuid, text, text, text, text) TO service_role;

-- 8. Painel do cliente: jogos de hoje, multiplicador de jogos e histórico (sem receita, sem rede) ----
CREATE OR REPLACE FUNCTION public.games_offerwall_my_summary(_tz text DEFAULT 'America/Sao_Paulo')
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _today date := (pg_catalog.now() AT TIME ZONE _tz)::date;
  _verified integer;
  _enabled boolean := public.vrc_rule_num('game.enabled', 0) = 1;
  _per numeric := public.vrc_rule_num('bonus.game_per_play', 1);
  _max numeric := public.vrc_rule_num('bonus.game_max_multiplier', 10);
  _done jsonb;
  _pending jsonb;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  SELECT COUNT(*) INTO _verified FROM public.games_offerwall_plays p
  WHERE p.user_id = _uid AND p.reward_day = _today AND p.status = 'verified';

  SELECT COALESCE(pg_catalog.jsonb_agg(h ORDER BY h ->> 'at' DESC), '[]'::jsonb) INTO _done
  FROM (
    SELECT pg_catalog.jsonb_build_object('name', p.offer_name, 'status', p.status,
             'at', COALESCE(p.reversed_at, p.verified_at), 'day', p.reward_day) AS h
    FROM public.games_offerwall_plays p
    WHERE p.user_id = _uid
    ORDER BY COALESCE(p.reversed_at, p.verified_at) DESC
    LIMIT 20
  ) a;

  -- Pendentes: clique nos últimos 14 dias sem conversão do mesmo jogo depois do clique.
  SELECT COALESCE(pg_catalog.jsonb_agg(h ORDER BY h ->> 'at' DESC), '[]'::jsonb) INTO _pending
  FROM (
    SELECT DISTINCT ON (c.offer_id)
      pg_catalog.jsonb_build_object('name', c.offer_name, 'status', 'pending', 'at', c.clicked_at,
        'day', (c.clicked_at AT TIME ZONE _tz)::date) AS h
    FROM public.games_offerwall_clicks c
    WHERE c.user_id = _uid
      AND c.clicked_at > pg_catalog.now() - interval '14 days'
      AND NOT EXISTS (
        SELECT 1 FROM public.games_offerwall_plays p
        WHERE p.user_id = _uid AND p.verified_at >= c.clicked_at
          AND ((c.external_id <> '' AND p.offer_id = c.external_id) OR p.offer_name = c.offer_name)
      )
    ORDER BY c.offer_id, c.clicked_at DESC
    LIMIT 20
  ) b;

  RETURN pg_catalog.jsonb_build_object(
    'enabled', _enabled,
    'day', _today,
    'verified_today', _verified,
    'per_play', _per,
    'max_multiplier', _max,
    'game_multiplier', CASE WHEN _enabled THEN LEAST(_verified * _per, _max) ELSE 0 END,
    'history', _pending || _done
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.games_offerwall_my_summary(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.games_offerwall_my_summary(text) TO authenticated, service_role;

-- 9. Admin: postbacks, receita, jogos por usuário, estornos (só admin) --------------------------------
CREATE OR REPLACE FUNCTION public.admin_games_offerwall_summary(_days integer DEFAULT 7, _tz text DEFAULT 'America/Sao_Paulo')
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _since timestamptz := (((pg_catalog.now() AT TIME ZONE _tz)::date - GREATEST(COALESCE(_days, 7), 1) + 1)::timestamp) AT TIME ZONE _tz;
  _totals jsonb;
  _users jsonb;
  _recent jsonb;
BEGIN
  IF NOT (public.is_admin(auth.uid()) OR session_user IN ('postgres', 'supabase_admin')) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.jsonb_build_object(
    'postbacks', COUNT(*),
    'played', COUNT(*) FILTER (WHERE b.outcome = 'played'),
    'reversed', COUNT(*) FILTER (WHERE b.status = 'reversed' AND NOT b.is_test),
    'tests', COUNT(*) FILTER (WHERE b.is_test),
    'unknown_user', COUNT(*) FILTER (WHERE b.outcome = 'unknown_user'),
    'revenue_usd', COALESCE(SUM(b.payout_usd) FILTER (WHERE b.status = 'credited' AND NOT b.is_test), 0),
    'reversed_usd', COALESCE(-SUM(b.payout_usd) FILTER (WHERE b.status = 'reversed' AND NOT b.is_test), 0),
    'net_usd', COALESCE(SUM(b.payout_usd) FILTER (WHERE NOT b.is_test), 0),
    'open_clawback_vrc', (SELECT COALESCE(SUM(p.clawback_vrc), 0) FROM public.games_offerwall_plays p WHERE p.clawback_status = 'open'),
    'game_enabled', public.vrc_rule_num('game.enabled', 0) = 1
  ) INTO _totals
  FROM public.games_offerwall_postbacks b
  WHERE b.received_at >= _since;

  SELECT COALESCE(pg_catalog.jsonb_agg(u ORDER BY (u ->> 'verified')::int DESC), '[]'::jsonb) INTO _users
  FROM (
    SELECT pg_catalog.jsonb_build_object(
      'user_id', p.user_id,
      'email', (SELECT au.email FROM auth.users au WHERE au.id = p.user_id),
      'verified', COUNT(*) FILTER (WHERE p.status = 'verified'),
      'reversed', COUNT(*) FILTER (WHERE p.status = 'reversed'),
      'revenue_usd', COALESCE(SUM(p.payout_usd) FILTER (WHERE p.status = 'verified'), 0),
      'clawback_vrc', COALESCE(SUM(p.clawback_vrc), 0)
    ) AS u
    FROM public.games_offerwall_plays p
    WHERE p.verified_at >= _since
    GROUP BY p.user_id
    LIMIT 200
  ) x;

  SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r ->> 'received_at' DESC), '[]'::jsonb) INTO _recent
  FROM (
    SELECT pg_catalog.jsonb_build_object(
      'received_at', b.received_at, 'network', b.network, 'transaction_id', b.transaction_id,
      'status', b.status, 'outcome', b.outcome, 'is_test', b.is_test, 'user_id', b.user_id,
      'email', (SELECT au.email FROM auth.users au WHERE au.id = b.user_id),
      'offer_name', b.offer_name, 'payout_usd', b.payout_usd
    ) AS r
    FROM public.games_offerwall_postbacks b
    WHERE b.received_at >= _since
    ORDER BY b.received_at DESC
    LIMIT 100
  ) y;

  RETURN pg_catalog.jsonb_build_object('since', _since, 'totals', _totals, 'users', _users, 'recent', _recent);
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_games_offerwall_summary(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_games_offerwall_summary(integer, text) TO authenticated, service_role;
