/**
 * Área administrativa do Input Universal (UNIVERSAL_INPUT; rota /admin/conectores, só admin).
 *
 * Aqui (e só aqui) aparecem funções, provedores e nomes de Secrets. A equipe Vertal liga/desliga conectores e
 * agentes, define a prioridade (ordem das alternativas), vê execuções, falhas e créditos. Valores de Secrets nunca
 * passam por esta tela: são criados no painel do Supabase (Edge Functions → Secrets).
 */
import { useEffect, useMemo, useState } from 'react';
import { Navigate, Link } from 'react-router-dom';
import { ArrowLeft, Loader2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import {
  AGENTS,
  CONNECTORS,
  connectorStats,
  EMPTY_SETTINGS,
  loadSettings,
  resolveStatus,
  runProbes,
  saveSetting,
  type ConnectorStatus,
  type InvokeFn,
  type ProbeResults,
  type RunRecord,
  type TableClient,
  type UniversalSettings,
} from '@/lib/universalInput';

const table = supabase as unknown as TableClient;
const invoke: InvokeFn = (fn, options) => supabase.functions.invoke(fn, options as never) as never;

const STATUS_LABEL: Record<ConnectorStatus, string> = {
  connected: 'Conectado',
  checking: 'Verificando',
  pending: 'Pendente de conexão',
  disabled: 'Desligado',
};
const STATUS_CLASS: Record<ConnectorStatus, string> = {
  connected: 'bg-emerald-500/15 text-emerald-300',
  checking: 'bg-sky-500/15 text-sky-300',
  pending: 'bg-amber-500/15 text-amber-300',
  disabled: 'bg-zinc-500/20 text-zinc-300',
};

type RegistryRow = { slug: string; edge_function: string; status: string; credit_cost: number; category: string };
type RunRow = Pick<RunRecord, 'status' | 'creditsCharged'> & { id: string; request: string; created_at: string; credits_charged: number; results: RunRecord['results'] };

export default function AdminUniversalConnectorsPage() {
  const { user, isAdmin, loading } = useAuth();
  const [settings, setSettings] = useState<UniversalSettings>(EMPTY_SETTINGS);
  const [probes, setProbes] = useState<ProbeResults>({});
  const [registry, setRegistry] = useState<RegistryRow[]>([]);
  const [runs, setRuns] = useState<RunRow[] | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    loadSettings(table).then(setSettings);
    runProbes(invoke).then(setProbes).catch(() => setProbes({ audio: false, video_ai: false, avatar: false }));
    supabase
      .from('agent_registry' as never)
      .select('slug,edge_function,status,credit_cost,category')
      .order('slug')
      .then(({ data }) => setRegistry(((data as unknown) as RegistryRow[]) ?? []));
    table
      .from('vertal_universal_runs')
      .select('id,request,status,credits_charged,created_at,results')
      .order('created_at', { ascending: false })
      .limit(100)
      .then(({ data, error }: { data: RunRow[] | null; error: unknown }) => setRuns(error ? [] : data ?? []));
  }, [isAdmin]);

  const stats = useMemo(() => connectorStats(runs ?? []), [runs]);
  const totalCredits = (runs ?? []).reduce((n, r) => n + (r.credits_charged ?? 0), 0);

  if (!loading && !isAdmin) return <Navigate to="/" replace />;

  const save = async (kind: 'connector' | 'agent', key: string, enabled: boolean, priority?: number | null) => {
    if (!settings.available) {
      toast.error('A tabela de ajustes ainda não existe neste ambiente. A migração do Input Universal precisa ser aplicada.');
      return;
    }
    setSaving(`${kind}:${key}`);
    const ok = await saveSetting(table, { kind, key, enabled, priority: priority ?? null, updated_by: user?.id ?? null });
    setSaving(null);
    if (!ok) {
      toast.error('Não foi possível salvar.');
      return;
    }
    toast.success('Salvo. Vale para os próximos pedidos.');
    setSettings(await loadSettings(table));
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8">
        <header className="space-y-2">
          <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" aria-hidden /> Admin
          </Link>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <ShieldCheck className="h-6 w-6 text-primary" aria-hidden /> Conectores e agentes · Input Universal
          </h1>
          <p className="text-sm text-muted-foreground">
            Camada técnica da Vertal. O cliente nunca vê esta tela: no Painel Criativo ele só vê capacidades, progresso e resultados.
          </p>
          {!settings.available && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
              A tabela de ajustes (migração 20261217230000_vertal_universal_input) ainda não foi aplicada. Tudo funciona com os valores padrão; as mudanças daqui só são salvas depois dela.
            </p>
          )}
          <p className="rounded-lg border border-white/[0.08] bg-card/40 p-3 text-xs text-muted-foreground">
            Secrets: os nomes abaixo são só referência. Os valores são criados e trocados no painel do Supabase (projeto kubovibe → Edge Functions → Secrets), nunca nesta tela nem no código.
          </p>
        </header>

        <section aria-labelledby="adm-connectors" className="space-y-3">
          <h2 id="adm-connectors" className="text-lg font-semibold">Conectores ({CONNECTORS.length})</h2>
          <div className="overflow-x-auto rounded-xl border border-white/[0.08]">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="bg-card/60 text-xs text-muted-foreground">
                <tr>
                  <th className="p-3">Conector</th>
                  <th className="p-3">Estado</th>
                  <th className="p-3">Execução</th>
                  <th className="p-3">Provedores</th>
                  <th className="p-3">Secrets</th>
                  <th className="p-3">Execuções</th>
                  <th className="p-3">Prioridade</th>
                  <th className="p-3">Ligado</th>
                </tr>
              </thead>
              <tbody>
                {CONNECTORS.map((c) => {
                  const o = settings.connectors[c.id];
                  const status = resolveStatus(c, probes, o);
                  const st = stats[c.id];
                  const busy = saving === `connector:${c.id}`;
                  return (
                    <tr key={c.id} className="border-t border-white/[0.06] align-top">
                      <td className="p-3">
                        <p className="font-medium">{c.name.pt}</p>
                        <p className="text-xs text-muted-foreground">{c.id} · {c.capability} · {c.mode === 'auto' ? 'executa sozinho' : 'abre ferramenta'}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{c.admin.notes}</p>
                      </td>
                      <td className="p-3"><span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_CLASS[status]}`}>{STATUS_LABEL[status]}</span></td>
                      <td className="p-3 font-mono text-xs">{c.admin.backend}</td>
                      <td className="p-3 text-xs">{c.admin.providers.join(', ') || '—'}</td>
                      <td className="p-3 font-mono text-[11px]">{c.admin.secrets.join(', ') || '—'}</td>
                      <td className="p-3 text-xs">{st ? `${st.ok} ok · ${st.fail} falha` : '—'}</td>
                      <td className="p-3">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          defaultValue={o?.priority ?? c.priority}
                          aria-label={`Prioridade de ${c.name.pt}`}
                          disabled={c.baseStatus === 'pending' || busy}
                          onBlur={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v) && v !== (o?.priority ?? c.priority)) save('connector', c.id, o?.enabled !== false, v);
                          }}
                          className="w-16 rounded border border-white/[0.1] bg-background px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="p-3">
                        {c.baseStatus === 'pending' ? (
                          <span className="text-xs text-muted-foreground">sem integração</span>
                        ) : (
                          <label className="inline-flex items-center gap-2 text-xs">
                            <input
                              type="checkbox"
                              checked={o?.enabled !== false}
                              disabled={busy}
                              onChange={(e) => save('connector', c.id, e.target.checked, o?.priority ?? null)}
                            />
                            {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : null}
                          </label>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="adm-agents" className="space-y-3">
          <h2 id="adm-agents" className="text-lg font-semibold">Agentes do Input Universal</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {AGENTS.map((a) => {
              const off = settings.disabledAgents.includes(a.id);
              const conns = CONNECTORS.filter((c) => a.capabilities.includes(c.capability));
              return (
                <li key={a.id} className="rounded-xl border border-white/[0.08] bg-card/40 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-medium">{a.name.pt}</p>
                    {a.id !== 'creative' && (
                      <label className="inline-flex items-center gap-2 text-xs">
                        <input type="checkbox" checked={!off} disabled={saving === `agent:${a.id}`} onChange={(e) => save('agent', a.id, e.target.checked)} /> ligado
                      </label>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{a.role.pt}</p>
                  <p className="mt-2 text-xs">{a.id === 'creative' ? 'Coordena todos os agentes (sempre ligado).' : conns.map((c) => c.name.pt).join(' · ')}</p>
                </li>
              );
            })}
          </ul>
          <h3 className="pt-2 text-sm font-semibold">Agentes já cadastrados no servidor (agent_registry)</h3>
          <p className="text-xs text-muted-foreground">Reaproveitados pelos conectores (ex.: “creative-panel” faz o briefing de campanha). Alterar estes registros continua sendo feito no banco.</p>
          <ul className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
            {registry.map((r) => (
              <li key={r.slug} className="rounded-lg border border-white/[0.06] p-2 font-mono">
                {r.slug} · {r.status} · {r.credit_cost} cr · {r.edge_function}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="adm-runs" className="space-y-3">
          <h2 id="adm-runs" className="text-lg font-semibold">Execuções recentes</h2>
          {runs === null ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-label="Carregando" />
          ) : runs.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma execução registrada no servidor ainda (ou a migração não foi aplicada).</p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">{runs.length} pedidos · {totalCredits} créditos cobrados</p>
              <ul className="space-y-2 text-sm">
                {runs.slice(0, 30).map((r) => (
                  <li key={r.id} className="rounded-lg border border-white/[0.06] p-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{new Date(r.created_at).toLocaleString('pt-BR')}</span>
                      <span>· {r.status}</span>
                      <span>· {r.credits_charged} cr</span>
                    </div>
                    <p className="mt-1 truncate">{r.request}</p>
                    <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                      {(r.results ?? []).map((x) => `${x.stepId}:${x.state}${x.connectorId ? `@${x.connectorId}` : ''}${x.attempts?.some((a) => !a.ok) ? ` (${x.attempts.filter((a) => !a.ok).map((a) => `${a.connectorId} ${a.error ?? ''}`).join(', ')})` : ''}`).join(' · ')}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="space-y-2 rounded-xl border border-white/[0.08] bg-card/40 p-4 text-sm">
          <h2 className="font-semibold">Como ligar uma tecnologia nova</h2>
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>Acrescente o conector em src/lib/universalInput/connectors.ts (nome para o cliente, capacidade, agente, prioridade e a parte “admin”).</li>
            <li>Se ele executa sozinho, escreva o adaptador em executors.ts chamando a função do servidor.</li>
            <li>Crie os Secrets no painel do Supabase. A tela do cliente não muda: a capacidade aparece sozinha no Input Universal.</li>
          </ol>
        </section>
      </main>
    </div>
  );
}
