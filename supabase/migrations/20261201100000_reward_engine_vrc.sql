-- Reward Engine + VRC (simulador estilo Miner). FASE 1: modo sombra.
--
-- Regra absoluta (pedido do Laércio, 2026-12-01): todo sistema que dá recompensa passa pelo
-- Reward Engine. Nenhum sistema cria VRC diretamente. Aqui o único caminho de escrita em VRC é
-- public.reward_engine_settle_user (liquidação) e public.reward_engine_convert (troca).
--
-- Como funciona:
--   1. Atividades entram em vrc_activity por gatilho em reward_events (status 'released') e em
--      reward_daily_completions. Só o que o checklist já liberou vira atividade: expirado não conta.
--      Os créditos atuais (reward_events / edits_limit) NÃO mudam nesta fase.
--   2. Liquidação diária (lazy: quando o usuário abre o painel, para os dias que já fecharam):
--      base do dia = tarefas + músicas + vídeos (com tetos diários);
--      multiplicador = (1 + bônus) x (2 se Vertal Node ativo no dia);
--      VRC do dia = min(base x multiplicador, teto diário do plano), respeitando o teto global de emissão.
--      Sem atividade, não há VRC: o bônus nunca gera VRC sozinho.
--   3. Troca VRC -> créditos: 1.000 VRC = 1 crédito, mínimo 5 créditos. DESLIGADA por padrão
--      (vrc_rules 'conversion.enabled' = 0). Só liga depois da aprovação da fase 3.
--
-- Valores: vrc_rules. Todos ajustáveis sem migração. Referência interna (não é preço de mercado,
-- não é direito de resgate em dinheiro): 1 VRC = US$ 0,0001 (ver SPEC da tarefa simulador-vrc).
--
-- Puramente aditivo e idempotente. Não altera nenhuma função existente nem o fluxo de créditos.

-- 1. Regras (configuração) ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vrc_rules (
  key          text PRIMARY KEY CHECK (char_length(key) BETWEEN 3 AND 80),
  value        numeric NOT NULL,
  description  text NOT NULL DEFAULT ''
);
ALTER TABLE public.vrc_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vrc_rules FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.vrc_rules TO service_role;

INSERT INTO public.vrc_rules (key, value, description) VALUES
  ('conversion.enabled',          0,      '0 = troca desligada (fase 3 ainda não aprovada). 1 = troca liberada.'),
  ('conversion.vrc_per_credit',   1000,   'VRC necessários para 1 crédito (US$ 0,10 de referência por crédito / US$ 0,0001 por VRC).'),
  ('conversion.min_credits',      5,      'Mínimo de créditos por troca.'),
  ('base.task',                   1,      'VRC base por tarefa (checklist diário concluído).'),
  ('cap.task_day',                1,      'Tarefas que contam por dia.'),
  ('base.music',                  1,      'VRC base por música do Kubo (prévia, ouvida até o fim do limite).'),
  ('cap.music_day',               5,      'Músicas que contam por dia (o checklist exige 5).'),
  ('base.video',                  1,      'VRC base por vídeo premiado.'),
  ('cap.video_day',               10,     'Vídeos que contam por dia (= REWARDED_VIDEO_DAILY_CAP padrão).'),
  ('bonus.node',                  3,      'Bônus de multiplicador por dia com Vertal Node ativo.'),
  ('bonus.node_multiplier',       2,      'Multiplicador total do dia com Vertal Node ativo ("Miner em dobro").'),
  ('bonus.video_threshold',       19,     'Vídeos no dia para ganhar o bônus de vídeo.'),
  ('bonus.video',                 1,      'Bônus de multiplicador ao atingir o limiar de vídeos.'),
  ('bonus.plan.starter',          1,      'Bônus do plano US$ 4,99.'),
  ('bonus.plan.pro',              3,      'Bônus do plano US$ 19,99.'),
  ('bonus.plan.premium_1',        5,      'Bônus do plano US$ 49,99.'),
  ('game.enabled',                0,      'Jogos ainda não lançados: 0 desliga atividade e bônus de jogos.'),
  ('bonus.game_threshold',        5,      'Jogos jogados para o bônus de jogos (quando ligado).'),
  ('bonus.game',                  2,      'Bônus de multiplicador por jogos (quando ligado; sem prazo).'),
  ('cap.user_day.default',        300,    'Teto de VRC por usuário por dia (planos sem teto próprio).'),
  ('cap.user_day.starter',        500,    'Teto de VRC por dia, plano starter.'),
  ('cap.user_day.pro',            1000,   'Teto de VRC por dia, plano pro.'),
  ('cap.user_day.premium_1',      2000,   'Teto de VRC por dia, plano premium_1.'),
  ('emission.daily_cap',          100000, 'Teto global de emissão por dia (VRC). 100.000 VRC = 100 créditos de referência por dia.'),
  ('presence.min_seconds',        180,    'Tempo mínimo no app por dia (segundos) para ganhar o bônus de permanência (3 minutos).'),
  ('presence.max_gap_seconds',    60,     'Teto de segundos contados por ping (evita contar tempo com o app fechado).'),
  ('bonus.presence',              1,      'Bônus de multiplicador por permanência de no mínimo 3 minutos no dia.'),
  ('penalty.violation',           2,      'Perda de multiplicador no dia em que há violação de regra registrada (não cai abaixo de 0).')
ON CONFLICT (key) DO NOTHING;

-- Leitura de uma regra numérica, com valor padrão se a chave não existir.
CREATE OR REPLACE FUNCTION public.vrc_rule_num(_key text, _fallback numeric)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT COALESCE((SELECT r.value FROM public.vrc_rules r WHERE r.key = _key), _fallback)
$function$;
REVOKE ALL ON FUNCTION public.vrc_rule_num(text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vrc_rule_num(text, numeric) TO service_role;

-- 2. Atividades (entrada do engine; só gatilhos escrevem aqui) ---------------------------------------
CREATE TABLE IF NOT EXISTS public.vrc_activity (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reward_day       date NOT NULL,
  activity         text NOT NULL CHECK (activity IN ('task', 'music', 'video', 'node', 'game')),
  idempotency_key  text NOT NULL UNIQUE,
  created_at       timestamptz NOT NULL DEFAULT pg_catalog.now()
);
CREATE INDEX IF NOT EXISTS vrc_activity_user_day_idx ON public.vrc_activity (user_id, reward_day);
ALTER TABLE public.vrc_activity ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vrc_activity_select_own ON public.vrc_activity;
CREATE POLICY vrc_activity_select_own ON public.vrc_activity FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.vrc_activity FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.vrc_activity FROM authenticated;
GRANT SELECT ON public.vrc_activity TO authenticated;
GRANT ALL ON public.vrc_activity TO service_role;

-- 3. Liquidação por dia e teto global de emissão ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vrc_emission_daily (
  reward_day   date PRIMARY KEY,
  emitted_vrc  numeric NOT NULL DEFAULT 0 CHECK (emitted_vrc >= 0),
  cap_vrc      numeric NOT NULL CHECK (cap_vrc >= 0)
);
ALTER TABLE public.vrc_emission_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vrc_emission_daily FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.vrc_emission_daily TO service_role;

CREATE TABLE IF NOT EXISTS public.vrc_settlements (
  user_id        uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reward_day     date NOT NULL,
  plan           text NOT NULL,
  base_vrc       numeric NOT NULL,
  multiplier     numeric NOT NULL,
  requested_vrc  numeric NOT NULL,
  amount_vrc     numeric NOT NULL CHECK (amount_vrc >= 0),
  global_capped  boolean NOT NULL DEFAULT false,
  detail         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at     timestamptz NOT NULL DEFAULT pg_catalog.now(),
  PRIMARY KEY (user_id, reward_day)
);
ALTER TABLE public.vrc_settlements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vrc_settlements_select_own ON public.vrc_settlements;
CREATE POLICY vrc_settlements_select_own ON public.vrc_settlements FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.vrc_settlements FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.vrc_settlements FROM authenticated;
GRANT SELECT ON public.vrc_settlements TO authenticated;
GRANT ALL ON public.vrc_settlements TO service_role;

-- 3b. Permanência no app: o app manda ping a cada ~30 s com a aba visível. O servidor conta o tempo
-- pelo próprio relógio (cada intervalo conta no máximo presence.max_gap_seconds), então o cliente
-- não consegue inflar o tempo além do real.
CREATE TABLE IF NOT EXISTS public.vrc_presence (
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reward_day    date NOT NULL,
  seconds       integer NOT NULL DEFAULT 0 CHECK (seconds >= 0),
  last_ping_at  timestamptz,
  PRIMARY KEY (user_id, reward_day)
);
ALTER TABLE public.vrc_presence ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vrc_presence_select_own ON public.vrc_presence;
CREATE POLICY vrc_presence_select_own ON public.vrc_presence FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.vrc_presence FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.vrc_presence FROM authenticated;
GRANT SELECT ON public.vrc_presence TO authenticated;
GRANT ALL ON public.vrc_presence TO service_role;

CREATE OR REPLACE FUNCTION public.reward_engine_presence_ping(_visible boolean DEFAULT true, _tz text DEFAULT 'America/Sao_Paulo')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _today date := (pg_catalog.now() AT TIME ZONE _tz)::date;
  _now timestamptz := pg_catalog.now();
  _row public.vrc_presence%ROWTYPE;
  _delta integer := 0;
  _max_gap integer := public.vrc_rule_num('presence.max_gap_seconds', 60)::integer;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  INSERT INTO public.vrc_presence (user_id, reward_day) VALUES (_uid, _today)
  ON CONFLICT (user_id, reward_day) DO NOTHING;

  SELECT * INTO _row FROM public.vrc_presence
  WHERE user_id = _uid AND reward_day = _today
  FOR UPDATE;

  IF _row.last_ping_at IS NOT NULL THEN
    _delta := LEAST(GREATEST(FLOOR(EXTRACT(EPOCH FROM (_now - _row.last_ping_at)))::integer, 0), _max_gap);
  END IF;

  -- Aba oculta: credita o tempo visível até agora e para de contar (o próximo ping visível recomeça do zero).
  UPDATE public.vrc_presence
  SET seconds = seconds + _delta,
      last_ping_at = CASE WHEN _visible THEN _now ELSE NULL END
  WHERE user_id = _uid AND reward_day = _today;

  RETURN pg_catalog.jsonb_build_object(
    'day', _today,
    'seconds', _row.seconds + _delta,
    'qualifies', _row.seconds + _delta >= public.vrc_rule_num('presence.min_seconds', 180)
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.reward_engine_presence_ping(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reward_engine_presence_ping(boolean, text) TO authenticated, service_role;

-- 3c. Violações de regra: uma linha por usuário e dia, registrada pelo servidor ou por admin
-- (service role). No dia com violação, o multiplicador final perde penalty.violation (2x) e não cai
-- abaixo de 0. Só vale para dias ainda não liquidados: registrar antes do dia fechar.
CREATE TABLE IF NOT EXISTS public.vrc_violations (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reward_day    date NOT NULL,
  reason        text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 500),
  created_at    timestamptz NOT NULL DEFAULT pg_catalog.now()
);
CREATE INDEX IF NOT EXISTS vrc_violations_user_day_idx ON public.vrc_violations (user_id, reward_day);
ALTER TABLE public.vrc_violations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vrc_violations_select_own ON public.vrc_violations;
CREATE POLICY vrc_violations_select_own ON public.vrc_violations FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.vrc_violations FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.vrc_violations FROM authenticated;
GRANT SELECT ON public.vrc_violations TO authenticated;
GRANT ALL ON public.vrc_violations TO service_role;

-- Registro de violação (só service role: admin ou automação de antifraude).
CREATE OR REPLACE FUNCTION public.vrc_register_violation(_user_id uuid, _day date, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _id bigint;
BEGIN
  INSERT INTO public.vrc_violations (user_id, reward_day, reason)
  VALUES (_user_id, _day, _reason)
  RETURNING id INTO _id;
  RETURN pg_catalog.jsonb_build_object('ok', true, 'id', _id, 'penalty', public.vrc_rule_num('penalty.violation', 2));
END;
$function$;
REVOKE ALL ON FUNCTION public.vrc_register_violation(uuid, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vrc_register_violation(uuid, date, text) TO service_role;

-- 4. Ledger de VRC (append-only) --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vrc_ledger (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('settlement', 'conversion')),
  reward_day       date,
  amount_vrc       numeric NOT NULL,
  idempotency_key  text NOT NULL UNIQUE,
  created_at       timestamptz NOT NULL DEFAULT pg_catalog.now()
);
CREATE INDEX IF NOT EXISTS vrc_ledger_user_idx ON public.vrc_ledger (user_id, created_at);
ALTER TABLE public.vrc_ledger ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vrc_ledger_select_own ON public.vrc_ledger;
CREATE POLICY vrc_ledger_select_own ON public.vrc_ledger FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.vrc_ledger FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.vrc_ledger FROM authenticated;
GRANT SELECT ON public.vrc_ledger TO authenticated;
GRANT ALL ON public.vrc_ledger TO service_role;

-- 5. Cálculo do dia (sem gravar). Usado na prévia e na liquidação. ---------------------------------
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

  _bonus := CASE WHEN _node > 0 THEN public.vrc_rule_num('bonus.node', 3) ELSE 0 END
          + CASE WHEN _video >= public.vrc_rule_num('bonus.video_threshold', 19)
                 THEN public.vrc_rule_num('bonus.video', 1) ELSE 0 END
          + public.vrc_rule_num('bonus.plan.' || _plan, 0)
          + CASE WHEN _presence >= public.vrc_rule_num('presence.min_seconds', 180)
                 THEN public.vrc_rule_num('bonus.presence', 1) ELSE 0 END
          + CASE WHEN public.vrc_rule_num('game.enabled', 0) = 1
                  AND _game >= public.vrc_rule_num('bonus.game_threshold', 5)
                 THEN public.vrc_rule_num('bonus.game', 2) ELSE 0 END;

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

-- 6. Liquidação: só o Reward Engine grava VRC (settlement) --------------------------------------------
CREATE OR REPLACE FUNCTION public.reward_engine_settle_user(
  _user_id uuid,
  _tz text DEFAULT 'America/Sao_Paulo'
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _today date := (pg_catalog.now() AT TIME ZONE _tz)::date;
  _day date;
  _b jsonb;
  _requested numeric;
  _grant numeric;
  _emitted numeric;
  _cap numeric;
  _n integer := 0;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('vrc:' || _user_id::text));

  FOR _day IN
    SELECT DISTINCT a.reward_day
    FROM public.vrc_activity a
    WHERE a.user_id = _user_id
      AND a.reward_day < _today
      AND NOT EXISTS (
        SELECT 1 FROM public.vrc_settlements s
        WHERE s.user_id = _user_id AND s.reward_day = a.reward_day
      )
    ORDER BY a.reward_day
  LOOP
    _b := public.vrc_day_breakdown(_user_id, _day);
    _requested := (_b ->> 'amount_vrc')::numeric;
    _grant := 0;

    IF _requested > 0 THEN
      INSERT INTO public.vrc_emission_daily (reward_day, cap_vrc)
      VALUES (_day, public.vrc_rule_num('emission.daily_cap', 100000))
      ON CONFLICT (reward_day) DO NOTHING;

      SELECT e.emitted_vrc, e.cap_vrc INTO _emitted, _cap
      FROM public.vrc_emission_daily e
      WHERE e.reward_day = _day
      FOR UPDATE;

      _grant := LEAST(_requested, GREATEST(_cap - _emitted, 0));
      UPDATE public.vrc_emission_daily
      SET emitted_vrc = emitted_vrc + _grant
      WHERE reward_day = _day;
    END IF;

    INSERT INTO public.vrc_settlements
      (user_id, reward_day, plan, base_vrc, multiplier, requested_vrc, amount_vrc, global_capped, detail)
    VALUES
      (_user_id, _day, _b ->> 'plan', (_b ->> 'base_vrc')::numeric, (_b ->> 'multiplier')::numeric,
       _requested, _grant, _grant < _requested, _b);

    IF _grant > 0 THEN
      INSERT INTO public.vrc_ledger (user_id, kind, reward_day, amount_vrc, idempotency_key)
      VALUES (_user_id, 'settlement', _day, _grant, 'settle:' || _user_id::text || ':' || _day::text)
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;

    _n := _n + 1;
  END LOOP;

  RETURN _n;
END;
$function$;
REVOKE ALL ON FUNCTION public.reward_engine_settle_user(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reward_engine_settle_user(uuid, text) TO service_role;

-- 7. Painel: resumo do próprio usuário (liquida os dias fechados antes de responder) -----------------
CREATE OR REPLACE FUNCTION public.reward_engine_summary(_tz text DEFAULT 'America/Sao_Paulo')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _today date := (pg_catalog.now() AT TIME ZONE _tz)::date;
  _balance numeric;
  _per_credit numeric;
  _history jsonb;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  PERFORM public.reward_engine_settle_user(_uid, _tz);

  SELECT COALESCE(SUM(l.amount_vrc), 0) INTO _balance
  FROM public.vrc_ledger l WHERE l.user_id = _uid;

  _per_credit := public.vrc_rule_num('conversion.vrc_per_credit', 1000);

  SELECT COALESCE(pg_catalog.jsonb_agg(h ORDER BY h ->> 'day' DESC), '[]'::jsonb) INTO _history
  FROM (
    SELECT pg_catalog.jsonb_build_object(
      'day', s.reward_day,
      'amount_vrc', s.amount_vrc,
      'base_vrc', s.base_vrc,
      'multiplier', s.multiplier,
      'global_capped', s.global_capped
    ) AS h
    FROM public.vrc_settlements s
    WHERE s.user_id = _uid
    ORDER BY s.reward_day DESC
    LIMIT 7
  ) x;

  RETURN pg_catalog.jsonb_build_object(
    'balance_vrc', _balance,
    'balance_credits_equivalent', _balance / _per_credit,
    'vrc_per_credit', _per_credit,
    'min_credits', public.vrc_rule_num('conversion.min_credits', 5),
    'conversion_enabled', public.vrc_rule_num('conversion.enabled', 0) = 1,
    'today', public.vrc_day_breakdown(_uid, _today),
    'history', _history
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.reward_engine_summary(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reward_engine_summary(text) TO authenticated, service_role;

-- 8. Troca VRC -> créditos (FASE 3: desligada até aprovação) -------------------------------------------
CREATE OR REPLACE FUNCTION public.reward_engine_convert(_credits integer, _tz text DEFAULT 'America/Sao_Paulo')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _min integer;
  _per_credit numeric;
  _need numeric;
  _balance numeric;
  _ledger_id uuid := gen_random_uuid();
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF public.vrc_rule_num('conversion.enabled', 0) <> 1 THEN
    RAISE EXCEPTION 'conversion_disabled';
  END IF;

  _min := public.vrc_rule_num('conversion.min_credits', 5)::integer;
  IF _credits IS NULL OR _credits < _min THEN
    RAISE EXCEPTION 'below_minimum';
  END IF;

  _per_credit := public.vrc_rule_num('conversion.vrc_per_credit', 1000);
  _need := _credits * _per_credit;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('vrc:' || _uid::text));
  PERFORM public.reward_engine_settle_user(_uid, _tz);

  SELECT COALESCE(SUM(l.amount_vrc), 0) INTO _balance FROM public.vrc_ledger l WHERE l.user_id = _uid;
  IF _balance < _need THEN
    RAISE EXCEPTION 'insufficient_vrc';
  END IF;

  INSERT INTO public.vrc_ledger (id, user_id, kind, reward_day, amount_vrc, idempotency_key)
  VALUES (_ledger_id, _uid, 'conversion', NULL, -_need, 'convert:' || _ledger_id::text);

  PERFORM public.execute_atomic_credit_topup(
    _uid, _credits, 'vrc_conversion', 'vrc',
    pg_catalog.jsonb_build_object('vrc', _need, 'ledger_id', _ledger_id),
    'vrc_convert:' || _ledger_id::text
  );

  RETURN pg_catalog.jsonb_build_object('ok', true, 'credits', _credits, 'vrc_spent', _need);
END;
$function$;
REVOKE ALL ON FUNCTION public.reward_engine_convert(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reward_engine_convert(integer, text) TO authenticated, service_role;

-- 9. Gatilhos: entrada das atividades (só leitura de eventos que já existem) ---------------------------
CREATE OR REPLACE FUNCTION public.vrc_on_reward_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _activity text;
BEGIN
  IF NEW.status IS DISTINCT FROM 'released' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM 'released' THEN
    RETURN NEW;
  END IF;

  _activity := CASE NEW.source
    WHEN 'rewarded_video' THEN 'video'
    WHEN 'kubo_music' THEN 'music'
    WHEN 'vertal_node' THEN 'node'
    WHEN 'honeygain_node' THEN 'node'
    ELSE NULL
  END;
  IF _activity IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.vrc_activity (user_id, reward_day, activity, idempotency_key)
  VALUES (NEW.user_id, NEW.reward_day, _activity, 'event:' || NEW.id::text)
  ON CONFLICT (idempotency_key) DO NOTHING;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Nunca bloqueia o crédito atual: o engine é só sombra nesta fase.
  RAISE WARNING 'vrc_on_reward_event: % (%)', SQLERRM, NEW.id;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.vrc_on_reward_event() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS vrc_reward_events_activity ON public.reward_events;
CREATE TRIGGER vrc_reward_events_activity
  AFTER INSERT OR UPDATE OF status ON public.reward_events
  FOR EACH ROW EXECUTE FUNCTION public.vrc_on_reward_event();

CREATE OR REPLACE FUNCTION public.vrc_on_daily_completion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO public.vrc_activity (user_id, reward_day, activity, idempotency_key)
  VALUES (NEW.user_id, NEW.reward_day, 'task', 'task:' || NEW.user_id::text || ':' || NEW.reward_day::text)
  ON CONFLICT (idempotency_key) DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'vrc_on_daily_completion: % (%)', SQLERRM, NEW.user_id;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.vrc_on_daily_completion() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS vrc_daily_completion_activity ON public.reward_daily_completions;
CREATE TRIGGER vrc_daily_completion_activity
  AFTER INSERT ON public.reward_daily_completions
  FOR EACH ROW EXECUTE FUNCTION public.vrc_on_daily_completion();
