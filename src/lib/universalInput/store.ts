/**
 * Histórico e ajustes do Input Universal (UNIVERSAL_INPUT).
 * - Histórico: sempre no navegador (últimos 30 pedidos); também na tabela vertal_universal_runs quando ela existe.
 * - Ajustes da área administrativa: tabela vertal_universal_settings. Sem a tabela, nada muda (tudo ligado).
 * Anexos nunca são gravados: só nome e tipo ficam no plano.
 */
import type { AttachmentKind, RunRecord, StepResult } from './types';
import type { ConnectorOverride } from './connectors';
import type { AgentId } from './types';

export const LOCAL_HISTORY_KEY = 'vertal_universal_history_v1';
const LOCAL_MAX = 30;

/** Cliente mínimo do Supabase usado aqui (facilita os testes). */
// Construtor de consulta do supabase-js (encadeável e "awaitable"); tipado de forma solta de propósito.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type QueryChain = any;
export interface TableClient {
  from(table: string): {
    select(cols: string): QueryChain;
    insert(row: unknown): QueryChain;
    update(row: unknown): QueryChain;
    upsert(row: unknown, opts?: unknown): QueryChain;
  };
}

/** Resultado sem detalhes técnicos das tentativas: o histórico do cliente não guarda nomes de conector nem erros. */
export function clientSafeResults(results: StepResult[]): StepResult[] {
  return results.map(({ attempts, connectorId: _c, ...rest }) => ({ ...rest, attempts: attempts.map((a) => ({ connectorId: '', ok: a.ok, ms: a.ms })) }));
}

export function readLocalHistory(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): RunRecord[] {
  try {
    const raw = storage?.getItem(LOCAL_HISTORY_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? (list as RunRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalRun(run: RunRecord, storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage): RunRecord[] {
  const safe: RunRecord = { ...run, results: clientSafeResults(run.results) };
  const list = [safe, ...readLocalHistory(storage).filter((r) => r.id !== run.id)].slice(0, LOCAL_MAX);
  try {
    storage?.setItem(LOCAL_HISTORY_KEY, JSON.stringify(list));
  } catch {
    // Cota cheia: o histórico do servidor continua.
  }
  return list;
}

/** Grava/atualiza o pedido na tabela. Devolve false se a tabela ainda não existe (migração não aplicada). */
export async function saveRemoteRun(client: TableClient, run: RunRecord, remoteId?: string): Promise<{ ok: boolean; id?: string }> {
  const row = {
    request: run.request.slice(0, 4000),
    lang: run.lang,
    status: run.status,
    credits_charged: Math.max(0, Math.round(run.creditsCharged)),
    plan: run.plan,
    // Na tabela, as tentativas ficam completas: a equipe Vertal monitora falhas e alternativas.
    results: run.results,
    finished_at: run.finishedAt ?? null,
  };
  try {
    if (remoteId) {
      const { error } = await client.from('vertal_universal_runs').update(row).eq('id', remoteId);
      return { ok: !error, id: remoteId };
    }
    const { data, error } = await client.from('vertal_universal_runs').insert(row).select('id').single();
    if (error || !data?.id) return { ok: false };
    return { ok: true, id: data.id as string };
  } catch {
    return { ok: false };
  }
}

export interface UniversalSettings {
  connectors: Record<string, ConnectorOverride>;
  disabledAgents: AgentId[];
  /** false = tabela ainda não existe (migração não aplicada). */
  available: boolean;
}

export const EMPTY_SETTINGS: UniversalSettings = { connectors: {}, disabledAgents: [], available: false };

export async function loadSettings(client: TableClient): Promise<UniversalSettings> {
  try {
    const { data, error } = await client.from('vertal_universal_settings').select('kind,key,enabled,priority');
    if (error || !Array.isArray(data)) return EMPTY_SETTINGS;
    const out: UniversalSettings = { connectors: {}, disabledAgents: [], available: true };
    for (const r of data as Array<{ kind: string; key: string; enabled: boolean; priority: number | null }>) {
      if (r.kind === 'connector') out.connectors[r.key] = { enabled: r.enabled, priority: r.priority ?? undefined };
      if (r.kind === 'agent' && r.enabled === false) out.disabledAgents.push(r.key as AgentId);
    }
    return out;
  } catch {
    return EMPTY_SETTINGS;
  }
}

export async function saveSetting(
  client: TableClient,
  row: { kind: 'connector' | 'agent'; key: string; enabled: boolean; priority?: number | null; notes?: string | null; updated_by?: string | null },
): Promise<boolean> {
  try {
    const { error } = await client
      .from('vertal_universal_settings')
      .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'kind,key' });
    return !error;
  } catch {
    return false;
  }
}

/** Tipo do anexo pelo MIME do arquivo. */
export function kindOf(file: Pick<File, 'type'>): AttachmentKind {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('audio/')) return 'audio';
  if (file.type.startsWith('video/')) return 'video';
  return 'document';
}

/** Sucessos e falhas por conector a partir das execuções (área administrativa). */
export function connectorStats(runs: Array<{ results: StepResult[] }>): Record<string, { ok: number; fail: number }> {
  const out: Record<string, { ok: number; fail: number }> = {};
  for (const run of runs) {
    for (const r of run.results ?? []) {
      for (const a of r.attempts ?? []) {
        if (!a.connectorId) continue;
        const s = (out[a.connectorId] ??= { ok: 0, fail: 0 });
        if (a.ok) s.ok++;
        else s.fail++;
      }
    }
  }
  return out;
}
