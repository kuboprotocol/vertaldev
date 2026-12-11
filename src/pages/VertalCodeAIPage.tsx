// VERTAL Code AI · tela (pensada para celular primeiro).
// Modo novo, ao lado do Vibe Code: não usa nem altera o estado do Vibe Code (projeto ativo,
// conversas, fila de correções). Só aparece com VITE_VERTAL_CODE_AI=true.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Brain, Check, Eye, FileCode2, Hammer, ImagePlus, KeyRound, ListChecks, Loader2, Paperclip, Send, ShieldCheck, Sparkles, Square, Trash2, Users, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { VertalCodeAiGate } from '@/components/vertal-code-ai/VertalCodeAiGate';
import { VertalProspectorEntryButton } from '@/components/vertal-prospector/VertalProspectorEntryButton';
import { VertalGrowthEntryButton } from '@/components/vertal-growth/VertalGrowthEntryButton';
import { VideoCreditCard } from '@/components/media/VideoCreditCard'; // VIDEO_FREE_DAILY
import { fetchVideoQuote, videoLang, videoQuoteLine, type VideoQuote } from '@/lib/media/videoQuote'; // VIDEO_FREE_DAILY
import { PicuchoEntryButton } from '@/components/picucho/PicuchoParts'; // Picucho (desligado sem VITE_VERTAL_PICUCHO)
import { VertalSensesPanel } from '@/components/vertal-code-ai/VertalSensesPanel';
import { VertalTeamProgress } from '@/components/vertal-code-ai/VertalTeamProgress';
import { VertalCodeAiMemoryPanel } from '@/components/vertal-code-ai/VertalCodeAiMemoryPanel';
import { fetchTeamStatus, type TeamStatus } from '@/lib/vertalCodeAi/team';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { SITE_FONT, siteRootApp, surface } from '@/components/site/siteUi';
import {
  errorText,
  functionUrl,
  isMediaOption,
  postAction,
  readHandoff,
  streamRun,
  VERTAL_CODE_AI_NAME,
  VCA_UI_OPTION_LABEL,
  VCA_UI_TEXT_OPTIONS,
  type VcaStreamEvent,
  type VcaUiEffort,
  type VcaUiMode,
  type VcaUiOption,
} from '@/lib/vertalCodeAi/client';
import {
  type ChatItem,
  type DiffItem,
  type PlanData,
  reduceEvent,
  loadSession,
  saveSession,
  historyForModel,
  EFFORT_LABEL,
} from '@/lib/vertalCodeAi/session';
import { opsApi } from '@/lib/vertalCodeAi/platformApi';
import { VertalCodeAiKeysDialog } from '@/components/vertal-code-ai/VertalCodeAiKeysDialog';
import { VertalCreditNoticeBanner } from '@/components/vertal-code-ai/VertalCreditNoticeBanner';
import { VertalCodeAiOpsPanel } from '@/components/vertal-code-ai/VertalCodeAiOpsPanel';

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_TEXT_BYTES = 200 * 1024;

function readAs(file: File, kind: 'text' | 'dataUrl'): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ''));
    r.onerror = () => reject(r.error);
    if (kind === 'text') r.readAsText(file);
    else r.readAsDataURL(file);
  });
}

function DiffView({ diff }: { diff: string }) {
  return (
    <pre className="max-h-80 overflow-auto rounded-md bg-black/40 p-2 text-[11px] leading-4">
      {diff.split('\n').map((l, i) => (
        <div
          key={i}
          className={cn(
            'whitespace-pre',
            l.startsWith('+') && !l.startsWith('+++') && 'bg-emerald-500/15 text-emerald-300',
            l.startsWith('-') && !l.startsWith('---') && 'bg-rose-500/15 text-rose-300',
            l.startsWith('@@') && 'text-sky-300',
          )}
        >
          {l || ' '}
        </div>
      ))}
    </pre>
  );
}

function VertalCodeAIScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const handoff = useMemo(() => readHandoff(location.search), [location.search]);

  const [mode, setMode] = useState<VcaUiMode>('build');
  const [effort, setEffort] = useState<VcaUiEffort>('auto');
  const [option, setOption] = useState<VcaUiOption>('auto');
  const [options, setOptions] = useState<VcaUiOption[]>(VCA_UI_TEXT_OPTIONS);
  const [input, setInput] = useState(handoff.prompt);
  const [items, setItems] = useState<ChatItem[]>(() => loadSession());
  const [running, setRunning] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [attachments, setAttachments] = useState<Array<{ path: string; content: string }>>([]);
  const [projects, setProjects] = useState<Array<{ id: string; title: string }>>([]);
  const [projectId, setProjectId] = useState<string>(handoff.projectId ?? '');
  const [notice, setNotice] = useState<string | null>(null);
  // Equipe Vertal: só aparece se o servidor liberar (team_status); desligada por padrão.
  const [teamStatus, setTeamStatus] = useState<TeamStatus | null>(null);
  const [teamOn, setTeamOn] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const imageRef = useRef<HTMLInputElement | null>(null);

  // Corpo em bloco: o efeito NÃO pode devolver valor. No Chrome novo scrollIntoView() devolve uma Promise,
  // e o React chamava essa Promise como "limpeza" ao sair da tela → crash "n is not a function" no "Buscar clientes".
  useEffect(() => {
    saveSession(items);
  }, [items]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [items]);
  useEffect(() => {
    // Lista própria de projetos (não mexe no projeto ativo do Vibe Code).
    supabase
      .from('projects')
      .select('id,title')
      .order('updated_at', { ascending: false })
      .limit(50)
      .then(({ data }) => setProjects((data ?? []) as Array<{ id: string; title: string }>));
  }, []);

  const token = async () => (await supabase.auth.getSession()).data.session?.access_token ?? '';
  const [sensesOpen, setSensesOpen] = useState(false);
  const sensesToken = useCallback(async () => (await supabase.auth.getSession()).data.session?.access_token ?? '', []);

  useEffect(() => {
    // Opções que o servidor liberou (imagem/vídeo só aparecem quando ligados).
    (async () => {
      const t = await token();
      if (!t) return;
      try {
        const res = await postAction<{ options?: Array<{ id: VcaUiOption }> }>(t, { action: 'models' });
        const ids = (res.options ?? []).map((o) => o.id).filter((id) => id in VCA_UI_OPTION_LABEL);
        if (ids.length) setOptions(ids);
      } catch {
        /* mantém as opções de texto */
      }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      setTeamStatus(await fetchTeamStatus(await token()));
    })();
  }, []);

  // VCA_OPEN: conta aberta vê a tabela de preços antes de usar (o servidor manda em {action:"status"}).
  const [openPrices, setOpenPrices] = useState<Record<string, number | string | null> | null>(null);
  useEffect(() => {
    (async () => {
      const t = await token();
      if (!t) return;
      try {
        const r = await fetch(functionUrl(), { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'status' }) });
        const d = r.ok ? await r.json() : null;
        if (d?.open && d.prices) setOpenPrices(d.prices);
      } catch {
        /* sem tabela = conta da lista antiga (sem cobrança) */
      }
    })();
  }, []);
  // VIDEO_FREE_DAILY: aviso de preço/saldo antes de gerar o vídeo (cartão com Gerar / Recarregar).
  const [videoAsk, setVideoAsk] = useState<{ prompt: string; quote: VideoQuote; seconds?: number } | null>(null);
  /** Vertal Imagem / Vertal Vídeo: gera e mostra no balão do agente. */
  const runMedia = useCallback(
    async (prompt: string, kind: 'imagem' | 'video', confirmed = false, seconds?: number) => {
      const text = prompt.trim();
      if (!text || running) return;
      const t = await token();
      if (!t) {
        setNotice('Sign in to use VERTAL Code AI.');
        return;
      }
      if (kind === 'video' && !confirmed) {
        // VIDEO_FREE_DAILY: pergunta o preço primeiro; regra desligada (404) = segue como antes.
        const q = await fetchVideoQuote(functionUrl(), t).catch(() => null);
        if (q) {
          setVideoAsk({ prompt: text, quote: q });
          return;
        }
      }
      const runId = `r${Date.now()}`;
      const patch = (p: Partial<Extract<ChatItem, { type: 'agent' }>>) =>
        setItems((prev) => prev.map((it) => (it.type === 'agent' && it.id === runId ? { ...it, ...p } : it)));
      setItems((prev) => [
        ...prev,
        { type: 'user', id: `u${runId}`, text, mode: 'build', images: images.length, files: [] },
        { type: 'agent', id: runId, steps: [{ text: kind === 'imagem' ? 'Creating image' : 'Creating video (this can take a few minutes)' }], diffs: [], done: false, prompt: text },
      ]);
      setInput('');
      setRunning(true);
      setNotice(null);
      try {
        if (kind === 'imagem') {
          const res = await postAction<{ images: string[]; text?: string; model: { label: string; cost?: string } }>(t, { action: 'image', prompt: text, images });
          patch({ media: { kind: 'image', urls: res.images }, reply: res.text || undefined, steps: [{ text: `Model: ${res.model.label} (${res.model.cost === 'self_hosted' ? 'own' : 'paid'})` }] });
        } else {
          let sub: { job: string; model: { label: string; cost?: string }; billing?: VideoQuote };
          try {
            sub = await postAction<{ job: string; model: { label: string; cost?: string }; billing?: VideoQuote }>(t, { action: 'video', prompt: text, app: 'vertal_dev', ...(seconds ? { seconds } : {}) });
          } catch (e) {
            // VIDEO_FREE_DAILY / VIDEO_DAILY_CHARGED: sem saldo ou vídeo do dia já feito → mostra o cartão "precisa de X, tem Y" com Recarregar.
            if (e instanceof Error && ['insufficient_credits', 'daily_video_used', 'daily_video_too_long'].includes(e.message)) {
              const q = await fetchVideoQuote(functionUrl(), t, seconds).catch(() => null);
              if (q) setVideoAsk({ prompt: text, quote: q, seconds });
            }
            throw e;
          }
          if (sub.billing?.low_balance || sub.billing?.advise_short) setNotice(videoQuoteLine(videoLang(), sub.billing)); // VIDEO_FREE_DAILY
          patch({ steps: [{ text: `Model: ${sub.model.label} (${sub.model.cost === 'self_hosted' ? 'own' : 'paid'})` }, { text: 'In the queue…' }] });
          for (let i = 0; i < 60; i++) {
            await new Promise((r) => setTimeout(r, 10_000));
            const st = await postAction<{ status: string; url: string | null; needsProxy?: boolean; error?: string }>(t, { action: 'video_status', job: sub.job });
            if (st.error) throw new Error(st.error);
            if (st.status === 'completed') {
              let url = st.url;
              if (!url && st.needsProxy) {
                const r = await fetch(functionUrl(), { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'video_content', job: sub.job }) });
                if (!r.ok) throw new Error('vca_media_failed');
                url = URL.createObjectURL(await r.blob());
              }
              if (url) patch({ media: { kind: 'video', urls: [url] } });
              break;
            }
          }
        }
      } catch (err) {
        patch({ error: errorText(err instanceof Error ? err.message : '') });
      } finally {
        patch({ done: true });
        setRunning(false);
        setImages([]);
      }
    },
    [running, images],
  );
  // Plataforma: chaves da API VERTAL (todo usuário) e modo Operação (só o operador; o servidor decide).
  const [keysOpen, setKeysOpen] = useState(false);
  const [operator, setOperator] = useState(false);
  const [opsView, setOpsView] = useState(false);
  useEffect(() => {
    let alive = true;
    void opsApi.isOperator().then((ok) => alive && setOperator(ok));
    return () => {
      alive = false;
    };
  }, []);

  const run = useCallback(
    async (prompt: string, runMode: VcaUiMode, plan?: PlanData) => {
      const text = prompt.trim();
      if (!text || running) return;
      const t = await token();
      if (!t) {
        setNotice('Sign in to use VERTAL Code AI.');
        return;
      }
      const runId = `r${Date.now()}`;
      const history = historyForModel(items);
      setItems((prev) => [...prev, { type: 'user', id: `u${runId}`, text, mode: runMode, images: images.length, files: attachments.map((a) => a.path) }, { type: 'agent', id: runId, steps: [], diffs: [], done: false, prompt: text }]);
      setInput('');
      setRunning(true);
      setNotice(null);
      const ac = new AbortController();
      abortRef.current = ac;
      try {
        await streamRun(
          t,
          {
            mode: runMode,
            effort,
            option,
            prompt: text,
            history,
            images,
            attachments,
            plan,
            projectId: projectId || null,
            origin: handoff.from === 'chat' ? 'vertal_chat' : handoff.from === 'vibe' ? 'vibe_code' : 'vertal_code_ai',
            action: teamOn && teamStatus ? 'team_run' : 'run',
          },
          (e: VcaStreamEvent) => setItems((prev) => prev.map((it) => (it.type === 'agent' && it.id === runId ? reduceEvent(it, e) : it))),
          ac.signal,
        );
      } catch (err) {
        const code = err instanceof Error ? err.message : '';
        if (code !== 'AbortError' && !ac.signal.aborted) setNotice(errorText(code));
      } finally {
        setItems((prev) => prev.map((it) => (it.type === 'agent' && it.id === runId ? { ...it, done: true } : it)));
        setRunning(false);
        setImages([]);
        setAttachments([]);
        abortRef.current = null;
      }
    },
    [running, items, effort, option, images, attachments, projectId, handoff.from, teamOn, teamStatus],
  );

  const toggleDiff = (agentId: string, path: string) =>
    setItems((prev) =>
      prev.map((it) =>
        it.type === 'agent' && it.id === agentId
          ? { ...it, diffs: it.diffs.map((d) => (d.path === path ? { ...d, selected: !d.selected } : d)) }
          : it,
      ),
    );

  const apply = async (agentId: string, diffs: DiffItem[]) => {
    const chosen = diffs.filter((d) => d.selected && d.status === 'pending');
    if (!chosen.length) return;
    const t = await token();
    try {
      const res = await postAction<{ applied: string[]; conflicts: string[]; skipped: string[] }>(t, {
        action: 'apply',
        projectId: projectId || undefined,
        changes: chosen.map((d) => ({ path: d.path, after: d.after, baseHash: d.baseHash })),
      });
      setItems((prev) =>
        prev.map((it) =>
          it.type === 'agent' && it.id === agentId
            ? {
                ...it,
                diffs: it.diffs.map((d) =>
                  res.applied.includes(d.path) ? { ...d, status: 'applied' } : res.conflicts.includes(d.path) ? { ...d, status: 'conflict' } : res.skipped.includes(d.path) ? { ...d, status: 'skipped' } : d,
                ),
              }
            : it,
        ),
      );
      const parts = [`${res.applied.length} ${res.applied.length === 1 ? 'file' : 'files'} applied to the project`];
      if (res.conflicts.length) parts.push(`${res.conflicts.length} changed while you were reviewing (ask again)`);
      if (res.skipped.length) parts.push(`${res.skipped.length} not applied (delete files in Vibe Code)`);
      setNotice(parts.join(' · '));
    } catch (err) {
      setNotice(errorText(err instanceof Error ? err.message : ''));
    }
  };

  const onFiles = async (files: FileList | null) => {
    for (const f of Array.from(files ?? []).slice(0, 5)) {
      if (f.size > MAX_TEXT_BYTES) {
        setNotice(`${f.name} is too large (200 KB max.).`);
        continue;
      }
      const content = await readAs(f, 'text');
      setAttachments((prev) => [...prev.filter((a) => a.path !== f.name), { path: f.name, content }]);
    }
  };
  const onImages = async (files: FileList | null) => {
    for (const f of Array.from(files ?? []).slice(0, 4)) {
      if (!f.type.startsWith('image/') || f.size > MAX_IMAGE_BYTES) {
        setNotice(`${f.name}: images only, up to 4 MB.`);
        continue;
      }
      const url = await readAs(f, 'dataUrl');
      setImages((prev) => [...prev, url].slice(0, 4));
    }
  };

  return (
    <div className={cn('flex h-[100dvh] flex-col', siteRootApp)} style={SITE_FONT}>
      <header className={cn('flex h-14 shrink-0 items-center gap-2 border-b px-3', surface.bar)}>
        <button type="button" onClick={() => navigate(-1)} aria-label="Back" className="rounded-lg p-2 text-muted-foreground hover:bg-secondary">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <Sparkles className="h-5 w-5 text-primary" aria-hidden />
        <h1 className="flex-1 truncate text-sm font-semibold">{VERTAL_CODE_AI_NAME}</h1>
        <VertalProspectorEntryButton from="code" />
        <PicuchoEntryButton />
        <VertalGrowthEntryButton from="code" projectId={projectId || null} />
        <button type="button" aria-label="Vision, Listen and Story" onClick={() => setSensesOpen(true)} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary">
          <Eye className="h-4 w-4" />
        </button>
        <select
          aria-label="Project"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          className="max-w-[40vw] truncate rounded-md border border-border/60 bg-background px-2 py-1 text-xs"
        >
          <option value="">Personal vault</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
        {teamStatus?.memory && (
          <button type="button" aria-label="Team memory" onClick={() => setMemoryOpen(true)} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary">
            <Brain className="h-4 w-4" />
          </button>
        )}
        {operator && (
          <button type="button" aria-label="Modo Operação" aria-pressed={opsView} onClick={() => setOpsView((v) => !v)} className={cn('rounded-lg p-2 hover:bg-secondary', opsView ? 'text-primary' : 'text-muted-foreground')}>
            <ShieldCheck className="h-4 w-4" />
          </button>
        )}
        <button type="button" aria-label="Chaves da API" onClick={() => setKeysOpen(true)} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary">
          <KeyRound className="h-4 w-4" />
        </button>
        {items.length > 0 && (
          <button type="button" aria-label="Clear conversation" onClick={() => setItems([])} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary">
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </header>
      <VertalCodeAiKeysDialog open={keysOpen} onOpenChange={setKeysOpen} />
      <VertalCreditNoticeBanner />
      {opsView && operator && (
        <div className="max-h-[60dvh] shrink-0 overflow-y-auto border-b border-border/50 px-3 py-3">
          <VertalCodeAiOpsPanel />
        </div>
      )}

      <main className="flex-1 space-y-3 overflow-y-auto px-3 py-4">
        {items.length === 0 && (
          <div className="mx-auto mt-10 max-w-md space-y-2 text-center text-sm text-muted-foreground">
            <p className="text-xl font-semibold tracking-[-0.01em] text-foreground">What do you want to build?</p>
            <p>
              <b>Plan</b> writes the steps without changing anything. <b>Build</b> edits several files, runs the checks and
              fixes problems before it shows you the changes to approve.
            </p>
            {handoff.from === 'chat' && <p className="text-primary">Request sent from Vertal Chat.</p>}
          </div>
        )}

        {items.map((it) =>
          it.type === 'user' ? (
            <div key={it.id} className="ml-auto max-w-[90%] rounded-2xl bg-primary/15 px-3 py-2 text-sm">
              <div className="mb-1 text-[10px] uppercase tracking-wide text-primary">{it.mode === 'plan' ? 'Plan' : 'Build'}</div>
              <div className="whitespace-pre-wrap">{it.text}</div>
              {(it.images > 0 || it.files.length > 0) && (
                <div className="mt-1 text-[11px] text-muted-foreground">
                  {it.images > 0 && `${it.images} ${it.images === 1 ? 'image' : 'images'} `}
                  {it.files.length > 0 && `· ${it.files.join(', ')}`}
                </div>
              )}
            </div>
          ) : (
            <div key={it.id} className="max-w-full space-y-2 rounded-2xl border border-border/50 bg-secondary/30 p-3 text-sm">
              <ul className="space-y-1 text-xs text-muted-foreground">
                {it.steps.map((s, i) => (
                  <li key={i} className={cn(s.tone === 'bad' && 'text-rose-400', s.tone === 'good' && 'text-emerald-400')}>
                    {s.text}
                  </li>
                ))}
                {!it.done && (
                  <li className="flex items-center gap-1">
                    <Loader2 className="h-3 w-3 animate-spin" /> working…
                  </li>
                )}
              </ul>
              {it.team && <VertalTeamProgress team={it.team} live={!it.done} />}
              {it.reply && <p className="whitespace-pre-wrap">{it.reply}</p>}
              {it.media?.kind === 'image' &&
                it.media.urls.map((u, i) => <img key={i} src={u} alt="Generated image" className="max-h-96 w-full rounded-xl object-contain" />)}
              {it.media?.kind === 'video' && it.media.urls[0] && (
                <video src={it.media.urls[0]} controls playsInline className="max-h-96 w-full rounded-xl" />
              )}
              {it.error && <p className="text-rose-400">{it.error}</p>}

              {it.plan && (
                <div className="space-y-2 rounded-xl border border-border/60 p-2">
                  {it.plan.goal && <p className="font-medium">{it.plan.goal}</p>}
                  <ol className="list-decimal space-y-1 pl-5">
                    {it.plan.steps.map((s, i) => (
                      <li key={i}>
                        {s.title}
                        {s.files.length > 0 && <span className="block text-[11px] text-muted-foreground">{s.files.join(', ')}</span>}
                      </li>
                    ))}
                  </ol>
                  {it.plan.risks.length > 0 && <p className="text-xs text-amber-400">Risks: {it.plan.risks.join(' · ')}</p>}
                  {it.plan.questions.length > 0 && <p className="text-xs">Questions: {it.plan.questions.join(' · ')}</p>}
                  {it.done && (
                    <Button size="sm" className="w-full gap-2" disabled={running} onClick={() => run(it.prompt ?? 'Implemente o plano aprovado.', 'build', it.plan)}>
                      <Hammer className="h-4 w-4" /> Build this plan
                    </Button>
                  )}
                </div>
              )}

              {it.diffs.length > 0 && (
                <div className="space-y-2">
                  {it.diffs.map((d) => (
                    <details key={d.path} className="rounded-xl border border-border/60">
                      <summary className="flex cursor-pointer items-center gap-2 px-2 py-2 text-xs">
                        <input
                          type="checkbox"
                          aria-label={`Include ${d.path}`}
                          checked={d.selected}
                          disabled={d.status !== 'pending'}
                          onChange={() => toggleDiff(it.id, d.path)}
                          onClick={(e) => e.stopPropagation()}
                        />
                        <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate font-mono">{d.path}</span>
                        <span className="text-emerald-400">+{d.added}</span>
                        <span className="text-rose-400">-{d.removed}</span>
                        {d.status === 'applied' && <Check className="h-3.5 w-3.5 text-emerald-400" aria-label="applied" />}
                        {d.status === 'conflict' && <X className="h-3.5 w-3.5 text-amber-400" aria-label="conflict" />}
                      </summary>
                      <DiffView diff={d.diff} />
                    </details>
                  ))}
                  {it.done && it.diffs.some((d) => d.status === 'pending') && (
                    <Button size="sm" className="w-full gap-2" onClick={() => apply(it.id, it.diffs)}>
                      <Check className="h-4 w-4" /> Apply selected to the project
                    </Button>
                  )}
                </div>
              )}
            </div>
          ),
        )}
        <div ref={endRef} />
      </main>

      {videoAsk && (
        <div className="mx-auto w-full max-w-3xl px-4 pb-2">
          <VideoCreditCard
            quote={videoAsk.quote}
            lang={videoLang()}
            onConfirm={() => {
              const { prompt: p, seconds: secs } = videoAsk;
              setVideoAsk(null);
              void runMedia(p, 'video', true, secs ?? videoAsk.quote.seconds);
            }}
            onSeconds={async (secs) => {
              // VIDEO_PER_SECOND: nova cotação para a duração escolhida (4 s = 6 créditos, 10 s = 15).
              const t = await token();
              const q = t ? await fetchVideoQuote(functionUrl(), t, secs).catch(() => null) : null;
              if (q) setVideoAsk((cur) => (cur ? { ...cur, quote: q, seconds: secs } : cur));
            }}
            onCancel={() => setVideoAsk(null)}
          />
        </div>
      )}
      {openPrices && (
        <p data-testid="vca-open-prices" className="mx-3 mb-1 text-[11px] text-muted-foreground">
          {`Custos em créditos: texto nos modelos grátis 0 · GPU/modelos premium a partir de ${openPrices.text_gpu_or_paid_min} · imagem ${openPrices.image} (reserva ${openPrices.image_backup}) · vídeo ${openPrices.video_per_second ?? '—'}/s (4 s = ${Math.ceil(Number(openPrices.video_per_second ?? 0) * 4)}, 10 s = ${Math.ceil(Number(openPrices.video_per_second ?? 0) * 10)}) · foto/ouvir ${openPrices.photo} · novela ${openPrices.novela}. `}
          <a className="underline" href={String(openPrices.recharge_url)} target="_blank" rel="noopener noreferrer">Recarregar</a>
        </p>
      )}
      {notice && (
        <div role="status" className="mx-3 mb-2 rounded-lg border border-border/60 bg-secondary/50 px-3 py-2 text-xs">
          {notice}
        </div>
      )}

      <footer className={cn('shrink-0 space-y-2 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]', surface.bar)}>
        <div className="flex items-center gap-2">
          <div className="flex rounded-full border border-border/60 p-0.5" role="group" aria-label="Mode">
            {(['plan', 'build'] as VcaUiMode[]).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={cn('flex items-center gap-1 rounded-full px-3 py-1 text-xs', mode === m ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}
              >
                {m === 'plan' ? <ListChecks className="h-3.5 w-3.5" /> : <Hammer className="h-3.5 w-3.5" />}
                {m === 'plan' ? 'Plan' : 'Build'}
              </button>
            ))}
          </div>
          {teamStatus && !isMediaOption(option) && (
            <button
              type="button"
              aria-pressed={teamOn}
              aria-label="Vertal Team"
              title="Vertal Team: manager, lead, engineers, reviewer and delivery"
              onClick={() => setTeamOn((v) => !v)}
              className={cn('flex items-center gap-1 rounded-full border px-2 py-1 text-xs', teamOn ? 'border-primary bg-primary text-primary-foreground' : 'border-border/60 text-muted-foreground')}
            >
              <Users className="h-3.5 w-3.5" /> Team
            </button>
          )}
          <select
            aria-label="Vertal model"
            value={option}
            onChange={(e) => setOption(e.target.value as VcaUiOption)}
            className="max-w-[34vw] rounded-full border border-border/60 bg-background px-2 py-1 text-xs"
          >
            {options.map((k) => (
              <option key={k} value={k}>
                {VCA_UI_OPTION_LABEL[k]}
              </option>
            ))}
          </select>
          <select
            aria-label="Reasoning effort"
            value={effort}
            onChange={(e) => setEffort(e.target.value as VcaUiEffort)}
            className="rounded-full border border-border/60 bg-background px-2 py-1 text-xs"
          >
            {(Object.keys(EFFORT_LABEL) as VcaUiEffort[]).map((k) => (
              <option key={k} value={k}>
                {EFFORT_LABEL[k]}
              </option>
            ))}
          </select>
          <div className="ml-auto flex gap-1">
            <button type="button" aria-label="Attach file" onClick={() => fileRef.current?.click()} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary">
              <Paperclip className="h-4 w-4" />
            </button>
            <button type="button" aria-label="Attach image" onClick={() => imageRef.current?.click()} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary">
              <ImagePlus className="h-4 w-4" />
            </button>
          </div>
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => onFiles(e.target.files)} />
          <input ref={imageRef} type="file" accept="image/*" multiple hidden onChange={(e) => onImages(e.target.files)} />
        </div>
        {(images.length > 0 || attachments.length > 0) && (
          <div className="flex flex-wrap gap-1 text-[11px]">
            {attachments.map((a) => (
              <span key={a.path} className="rounded-full bg-secondary px-2 py-0.5">
                {a.path}
              </span>
            ))}
            {images.length > 0 && <span className="rounded-full bg-secondary px-2 py-0.5">{images.length} {images.length === 1 ? 'image' : 'images'}</span>}
          </div>
        )}
        <div className="flex items-end gap-2">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={mode === 'plan' ? 'Describe what you want to plan…' : 'Describe what you want to build or fix…'}
            rows={2}
            className="min-h-[44px] flex-1 resize-none text-base sm:text-sm"
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
              if (isMediaOption(option)) runMedia(input, option as 'imagem' | 'video');
              else run(input, mode);
            }}
          />
          {running ? (
            <Button size="icon" variant="outline" aria-label="Stop" onClick={() => abortRef.current?.abort()}>
              <Square className="h-4 w-4" />
            </Button>
          ) : (
            <Button size="icon" aria-label="Send" disabled={!input.trim()} onClick={() => {
                if (isMediaOption(option)) runMedia(input, option as 'imagem' | 'video');
                else run(input, mode);
              }}>
              <Send className="h-4 w-4" />
            </Button>
          )}
        </div>
      </footer>
      {sensesOpen && <VertalSensesPanel token={sensesToken} onClose={() => setSensesOpen(false)} />}
      {memoryOpen && <VertalCodeAiMemoryPanel getToken={token} projectId={projectId || null} onClose={() => setMemoryOpen(false)} />}
    </div>
  );
}

/** Rota: só usuários liberados pelo servidor (VERTAL_CODE_AI_USER_IDS) veem a tela; os demais, "não encontrada". */
export default function VertalCodeAIPage() {
  return (
    <VertalCodeAiGate>
      <VertalCodeAIScreen />
    </VertalCodeAiGate>
  );
}
