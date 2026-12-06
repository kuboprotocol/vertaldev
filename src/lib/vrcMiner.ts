// Simulador Miner (VRC). Os cálculos oficiais ficam no Postgres (migração 20261201100000,
// funções reward_engine_summary e reward_engine_convert). Aqui só formatação e regra de troca
// para a interface. VRC é token de simulação: sem valor de mercado e sem resgate em dinheiro.

export interface VrcToday {
  day: string;
  plan: string;
  tasks: number;
  music: number;
  video: number;
  node: boolean;
  games: number;
  /** Parte de jogos no multiplicador (migração 20261206200000). Ausente em servidores antigos. */
  game_bonus?: number;
  /** Atividades de hoje ainda pendentes do checklist (já incluídas nas contagens acima). Só na prévia de hoje. */
  pending?: number;
  presence_seconds: number;
  violation: boolean;
  penalty: number;
  base_vrc: number;
  bonus: number;
  multiplier: number;
  raw_vrc: number;
  user_cap_vrc: number;
  amount_vrc: number;
}

export interface VrcHistoryDay {
  day: string;
  amount_vrc: number;
  base_vrc: number;
  multiplier: number;
  global_capped: boolean;
}

export interface VrcSummary {
  balance_vrc: number;
  balance_credits_equivalent: number;
  vrc_per_credit: number;
  min_credits: number;
  conversion_enabled: boolean;
  today: VrcToday;
  history: VrcHistoryDay[];
}

/** Número inteiro de créditos que o saldo cobre (1.000 VRC = 1 crédito, sem fração). */
export function creditsFromVrc(vrc: number, perCredit: number): number {
  if (!Number.isFinite(vrc) || !Number.isFinite(perCredit) || perCredit <= 0) return 0;
  return Math.max(0, Math.floor(vrc / perCredit));
}

/** Tempo no app hoje, em minutos (inteiro para exibir). */
export function presenceMinutes(seconds: number): number {
  return Math.max(0, Math.floor(seconds / 60));
}

export function formatVrc(vrc: number): string {
  return Math.max(0, Math.round(vrc)).toLocaleString('en-US');
}

export type ConvertCheck = { ok: true } | { ok: false; reason: 'disabled' | 'below_minimum' | 'insufficient' };

/** Checagem local da troca. O servidor refaz a mesma checagem; isto só evita pedido inútil. */
export function checkConversion(summary: VrcSummary, credits: number): ConvertCheck {
  if (!summary.conversion_enabled) return { ok: false, reason: 'disabled' };
  if (!Number.isInteger(credits) || credits < summary.min_credits) return { ok: false, reason: 'below_minimum' };
  if (credits * summary.vrc_per_credit > summary.balance_vrc) return { ok: false, reason: 'insufficient' };
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------
// Simulador ao vivo (painel "Miner" em /recompensas).
//
// O servidor liquida o dia só depois que ele fecha, e só conta o que o checklist já liberou. Para o
// usuário ver a mineração subir a cada tarefa, o painel:
//   1. soma às contagens de hoje os eventos ainda pendentes do checklist (reward_events 'pending',
//      lidos pelo próprio usuário via RLS) — é só prévia; se expirarem, não viram VRC;
//   2. projeta o VRC do dia (base x multiplicador, até o teto do plano) e mostra um contador que
//      sobe ao longo do dia (fração do dia já passada em America/Sao_Paulo).
// Os tetos abaixo espelham os padrões de public.vrc_rules (migração 20261201100000).
// ---------------------------------------------------------------------------------------------

export const MINER_CAPS = { task: 1, music: 5, video: 10 } as const;
export const MINER_PRESENCE_MIN_SECONDS = 180;
export const MINER_VIDEO_BONUS_THRESHOLD = 19;

export interface PendingCounts {
  music: number;
  video: number;
}

/** Hoje com os eventos pendentes somados, base/multiplicador/VRC recalculados (estimativa). */
export function withPending(today: VrcToday, pending: PendingCounts): VrcToday {
  const addMusic = Math.max(0, Math.floor(pending.music || 0));
  const addVideo = Math.max(0, Math.floor(pending.video || 0));
  if (addMusic === 0 && addVideo === 0) return { ...today, pending: today.pending ?? 0 };

  const music = today.music + addMusic;
  const video = today.video + addVideo;
  const baseGain =
    Math.min(music, MINER_CAPS.music) - Math.min(today.music, MINER_CAPS.music) +
    (Math.min(video, MINER_CAPS.video) - Math.min(today.video, MINER_CAPS.video));
  const base = today.base_vrc + baseGain;

  let bonus = today.bonus;
  let multiplier = today.multiplier;
  if (today.video < MINER_VIDEO_BONUS_THRESHOLD && video >= MINER_VIDEO_BONUS_THRESHOLD) {
    bonus += 1;
    multiplier = Math.max(0, (1 + bonus) * (today.node ? 2 : 1) - today.penalty);
  }
  const raw = base * multiplier;
  return {
    ...today,
    music,
    video,
    pending: (today.pending ?? 0) + addMusic + addVideo,
    base_vrc: base,
    bonus,
    multiplier,
    raw_vrc: raw,
    amount_vrc: Math.min(raw, today.user_cap_vrc),
  };
}

/** Fração (0..1) do dia já passada em America/Sao_Paulo. */
export function dayFraction(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const secs = get('hour') * 3600 + get('minute') * 60 + get('second') + now.getMilliseconds() / 1000;
  return Math.min(1, Math.max(0, secs / 86400));
}

/** VRC "minerado" até agora na animação: projeção do dia x fração do dia. */
export function minedSoFar(projectedVrc: number, fraction: number): number {
  if (!Number.isFinite(projectedVrc) || projectedVrc <= 0) return 0;
  return projectedVrc * Math.min(1, Math.max(0, fraction));
}

/** Velocidade de mineração em VRC por hora (projeção do dia / 24). */
export function ratePerHour(projectedVrc: number): number {
  return Math.max(0, projectedVrc) / 24;
}

export interface MinerBoost {
  id: 'task' | 'music' | 'video' | 'presence' | 'node' | 'game';
  label: string;
  detail: string;
  done: number;
  goal: number;
  active: boolean;
}

/** Jogos (offerwall): +1x por jogo verificado no dia, até 10x (espelha vrc_rules). */
export const MINER_GAME_PER_PLAY = 1;
export const MINER_GAME_MAX_MULTIPLIER = 10;

export interface MinerBoostOptions {
  /** Mostra a linha "Games" (VITE_GAMES_OFFERWALL_ENABLED). Sem a opção, a lista é a de sempre. */
  games?: boolean;
}

/** Lista dos impulsos do dia, na ordem em que o usuário costuma fazê-los. */
export function minerBoosts(today: VrcToday, opts: MinerBoostOptions = {}): MinerBoost[] {
  const presenceMin = Math.floor(today.presence_seconds / 60);
  const list: MinerBoost[] = [
    { id: 'task', label: 'Daily checklist', detail: '+1 VRC base', done: Math.min(today.tasks, MINER_CAPS.task), goal: MINER_CAPS.task, active: today.tasks > 0 },
    { id: 'music', label: 'Kubo songs', detail: '+1 VRC base each', done: Math.min(today.music, MINER_CAPS.music), goal: MINER_CAPS.music, active: today.music > 0 },
    { id: 'video', label: 'Reward videos', detail: '+1 VRC base each', done: Math.min(today.video, MINER_CAPS.video), goal: MINER_CAPS.video, active: today.video > 0 },
    { id: 'presence', label: 'Time in app', detail: '3 min = +1x multiplier', done: Math.min(presenceMin, 3), goal: 3, active: today.presence_seconds >= MINER_PRESENCE_MIN_SECONDS },
    { id: 'node', label: 'Vertal Node', detail: 'Doubles the day (x2)', done: today.node ? 1 : 0, goal: 1, active: today.node },
  ];
  if (opts.games) {
    const steps = Math.ceil(MINER_GAME_MAX_MULTIPLIER / MINER_GAME_PER_PLAY);
    const games = Math.max(0, Math.floor(today.games || 0));
    list.push({
      id: 'game',
      label: 'Games',
      detail: `+${MINER_GAME_PER_PLAY}x per verified game, up to ${MINER_GAME_MAX_MULTIPLIER}x`,
      done: Math.min(games, steps),
      goal: steps,
      active: games > 0,
    });
  }
  return list;
}
