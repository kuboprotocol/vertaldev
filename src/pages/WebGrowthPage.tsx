// Crescer na internet (WEB_GROWTH) · tela /crescer. Desenho Hallmark (Console) do site: fundo grafite, regras de 1px,
// um botão âmbar por tela, números em fonte de medida. Sem gradiente, sem brilho, sem emoji.
// Fluxo: nicho → radar → cartões de oportunidade (o usuário escolhe/edita a resposta e publica ele mesmo) →
// posts próprios com fontes (publica pela ferramenta social, com confirmação) → ideias de artigo → relatório real.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import AppShell, { AppTopBar, PanelHeader } from '@/components/site/AppShell';
import { focusRing, primaryButton, secondaryButton, smallButton, surface, type } from '@/components/site/siteUi';
import { callScheduler } from '@/lib/chatScheduler/client';
import { callGrowth, growthUiLang, loadGrowthAccess, type GrowthAccess } from '@/lib/webGrowth/client';
import { growthError, GROWTH_UI, reasonLabel } from '@/lib/webGrowth/i18n';
import { CHANNELS, GROWTH_CHANNEL_ORDER, type GrowthChannel } from '../../supabase/functions/_shared/webGrowth/core';
import { cn } from '@/lib/utils';

interface Angle { angle: string; reply: string; why: string }
interface Opp {
  id: string; channel: GrowthChannel; kind: 'reply' | 'post' | 'article'; url: string; author: string | null; text: string | null; score: number;
  signal: { reasons?: string[]; metrics?: Record<string, number>; via?: string; lift?: number };
  draft: { angles?: Angle[]; postIdea?: string | null }; finalText: string | null; status: string; intent?: { url: string; copyText: boolean };
}
interface PostDraft { channel: GrowthChannel; text: string; angle: string; format: string; sources: Array<{ title: string; url: string }> }
interface Article { keyword: string; title: string; outline: string[]; why: string; sources: Array<{ title: string; url: string }> }

const input = cn('w-full rounded-md border bg-transparent px-3 py-2 text-[15px] outline-none', surface.hairline, focusRing);
const chip = 'inline-flex items-center rounded-md border px-2 py-0.5 text-[12px]';

function StatusTag({ s, t }: { s: string; t: { real: string; simulated: string; planned: string } }) {
  const label = s === 'real' ? t.real : s === 'simulated' ? t.simulated : t.planned;
  return <span className={cn(chip, surface.hairline, s === 'real' ? 'text-foreground' : 'text-muted-foreground')}>{label}</span>;
}

export default function WebGrowthPage() {
  const lang = growthUiLang();
  const t = GROWTH_UI[lang];
  const [access, setAccess] = useState<GrowthAccess | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [opps, setOpps] = useState<Opp[]>([]);
  const [today, setToday] = useState<{ replies: number; replyCap: number } | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [posts, setPosts] = useState<PostDraft[]>([]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [report, setReport] = useState<{ title: string; lines: string[] } | null>(null);
  const [readNotes, setReadNotes] = useState<string[]>([]);
  const [postChannel, setPostChannel] = useState<GrowthChannel>('x');
  const [paste, setPaste] = useState({ url: '', text: '' });
  const [form, setForm] = useState({ niche: '', topics: '', voice: '', langs: '', channels: ['x'] as GrowthChannel[], watchX: '', handleX: '', siteUrl: '', followers: '', byDate: '', repliesPerDay: '' });

  const run = useCallback(async <T,>(key: string, fn: () => Promise<T>): Promise<T | null> => {
    setBusy(key);
    try { return await fn(); } finally { setBusy(null); }
  }, []);

  const loadList = useCallback(async () => {
    const r = await callGrowth({ op: 'list' });
    if (r.ok) {
      setOpps(((r.data.opportunities as Opp[]) ?? []).filter((o) => o.kind === 'reply' && (o.status === 'new' || o.status === 'approved')));
      const td = r.data.today as { replies: number; replyCap: number } | undefined;
      if (td) setToday({ replies: td.replies, replyCap: td.replyCap });
    }
  }, []);

  useEffect(() => {
    void loadGrowthAccess(callGrowth, true).then((a) => {
      setAccess(a);
      const p = (a?.profile ?? null) as Record<string, unknown> | null;
      if (p) {
        const goals = (p.goals ?? {}) as Record<string, unknown>;
        setForm({
          niche: String(p.niche ?? ''), topics: ((p.topics as string[]) ?? []).join(', '), voice: String(p.voice ?? ''), langs: ((p.langs as string[]) ?? []).join(', '),
          channels: ((p.channels as GrowthChannel[]) ?? ['x']), watchX: (((p.watch as Record<string, string[]>)?.x) ?? []).join(', '), handleX: String((p.handles as Record<string, string>)?.x ?? ''),
          siteUrl: String(p.siteUrl ?? ''), followers: goals.followers ? String(goals.followers) : '', byDate: String(goals.byDate ?? ''), repliesPerDay: p.repliesPerDay != null ? String(p.repliesPerDay) : '',
        });
      }
      if (a?.configured) void loadList();
    });
  }, [loadList]);

  const save = () => run('save', async () => {
    const r = await callGrowth({ op: 'setup_save', profile: {
      niche: form.niche, topics: form.topics, voice: form.voice, langs: form.langs || lang, channels: form.channels,
      watch: { x: form.watchX }, handles: { x: form.handleX }, siteUrl: form.siteUrl || null,
      goals: { followers: form.followers || null, byDate: form.byDate || null }, repliesPerDay: form.repliesPerDay === '' ? null : Number(form.repliesPerDay),
    } });
    if (!r.ok) { toast.error(growthError(lang, r.data.error)); return; }
    toast.success(t.saved);
    setAccess(await loadGrowthAccess(callGrowth, true));
  });

  const radar = () => run('radar', async () => {
    const r = await callGrowth({ op: 'radar', draftTop: 5, lang });
    if (!r.ok) { toast.error(growthError(lang, r.data.error)); return; }
    const reads = (r.data.reads as Array<{ channel: GrowthChannel; via: string; count: number; stop?: string }>) ?? [];
    setReadNotes(reads.map((x) => `${CHANNELS[x.channel]?.name[lang] ?? x.channel}: ${x.count} · ${x.via}${x.stop ? ` · ${growthError(lang, x.stop)}` : ''}`));
    await loadList();
    void loadReport(); // o relatório ("Oportunidades achadas hoje") acompanha o radar que acabou de rodar
  });

  const draftOne = (o: Opp) => run(`draft-${o.id}`, async () => {
    const r = await callGrowth({ op: 'draft_reply', id: o.id, lang });
    if (!r.ok) { toast.error(growthError(lang, r.data.error)); return; }
    const u = r.data.opportunity as Opp;
    setOpps((xs) => xs.map((x) => (x.id === u.id ? u : x)));
  });

  const approve = (o: Opp) => run(`ok-${o.id}`, async () => {
    const text = (edits[o.id] ?? o.draft.angles?.[0]?.reply ?? '').trim();
    if (!text || !window.confirm(`${t.confirmReply}\n\n${text}`)) return;
    const r = await callGrowth({ op: 'approve_reply', id: o.id, text, approved: true });
    if (!r.ok) { toast.error(growthError(lang, r.data.error)); return; }
    const intent = r.data.intent as { url: string; copyText: boolean };
    if (intent.copyText) await navigator.clipboard?.writeText(text).catch(() => undefined);
    window.open(intent.url, '_blank', 'noopener,noreferrer');
    setToday((d) => (d ? { ...d, replies: Number(r.data.today ?? d.replies + 1) } : d));
    setOpps((xs) => xs.map((x) => (x.id === o.id ? { ...x, status: 'approved', finalText: text, intent } : x)));
  });

  const decide = (o: Opp, op: 'skip' | 'mark_sent') => run(`${op}-${o.id}`, async () => {
    const r = await callGrowth({ op, id: o.id });
    if (!r.ok) { toast.error(growthError(lang, r.data.error)); return; }
    setOpps((xs) => xs.filter((x) => x.id !== o.id));
  });

  const makeDrafts = () => run('drafts', async () => {
    const r = await callGrowth({ op: 'drafts', channel: postChannel, count: 3, lang });
    if (!r.ok) { toast.error(growthError(lang, r.data.error)); return; }
    setPosts((r.data.posts as PostDraft[]) ?? []);
  });

  const publish = (p: PostDraft, i: number, via?: 'browser') => run(`pub-${i}`, async () => {
    if (!window.confirm(`${t.confirmPublish}\n\n${p.text}`)) return;
    const r = await callGrowth({ op: 'publish', channel: p.channel, text: p.text, angle: p.angle, format: p.format, sources: p.sources, approved: true, chargeKey: crypto.randomUUID(), ...(via ? { via } : {}) });
    if (!r.ok) { toast.error(String(r.data.message ?? growthError(lang, r.data.error))); return; }
    toast.success(String(r.data.url ?? 'ok'));
    setPosts((xs) => xs.filter((_, k) => k !== i));
  });

  const makeArticles = () => run('articles', async () => {
    const r = await callGrowth({ op: 'articles', count: 3, lang, force: true });
    if (!r.ok) { toast.error(growthError(lang, r.data.error)); return; }
    setArticles((r.data.articles as Article[]) ?? []);
  });

  const loadReport = () => run('report', async () => {
    const r = await callGrowth({ op: 'report', lang });
    if (!r.ok) { toast.error(growthError(lang, r.data.error)); return; }
    setReport(r.data.report as { title: string; lines: string[] });
  });

  const syncMetrics = () => run('sync', async () => {
    const r = await callGrowth({ op: 'metrics_sync' });
    if (!r.ok) { toast.error(String(r.data.message ?? growthError(lang, r.data.error))); return; }
    await loadReport();
  });

  const addMetrics = () => run('paste', async () => {
    const r = await callGrowth({ op: 'metrics_add', url: paste.url.trim(), text: paste.text, channel: postChannel });
    if (!r.ok) { toast.error(growthError(lang, r.data.error)); return; }
    setPaste({ url: '', text: '' });
    await loadReport();
  });

  const nightly = () => run('nightly', async () => {
    const hour = Number((access?.profile as Record<string, unknown> | null)?.reportHour ?? 22);
    const r = await callScheduler('create', { spec: { kind: 'reminder', title: `${t.title}: ${t.report.toLowerCase()} → https://vertal.dev/crescer`, repeat: { every: 'day', time: `${String(hour).padStart(2, '0')}:00` }, lang } });
    if (r.ok) toast.success(t.nightlyDone); else toast.error(r.message);
  });

  useEffect(() => { if (access?.configured) void loadReport(); }, [access?.configured]); // eslint-disable-line react-hooks/exhaustive-deps

  const channelList = useMemo(() => GROWTH_CHANNEL_ORDER.map((k) => ({ key: k, spec: CHANNELS[k] })), []);

  if (access === undefined) return <AppShell topBar={<AppTopBar back={{ to: '/creative/chat', label: 'Vertal Chat' }} />}><p className={cn(type.caption, 'pt-12')}>…</p></AppShell>;
  if (access === null) return <AppShell topBar={<AppTopBar back={{ to: '/creative/chat', label: 'Vertal Chat' }} />}><PanelHeader title={t.title} description={t.notEnabled} /></AppShell>;

  return (
    <AppShell width="wide" topBar={<AppTopBar back={{ to: '/creative/chat', label: 'Vertal Chat' }} title={t.title} />}>
      <PanelHeader
        title={t.title}
        description={t.lead}
        actions={access.configured ? <button type="button" className={primaryButton} disabled={!!busy} onClick={() => void radar()}>{busy === 'radar' ? t.running : t.radar}</button> : undefined}
      />
      <p className={cn(type.caption, 'mb-6 max-w-2xl')}>{t.safety}</p>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          {access.configured && (
            <section aria-labelledby="opp-h" className={cn(surface.panel, 'p-5')}>
              <div className="mb-4 flex items-baseline justify-between gap-3">
                <h2 id="opp-h" className={type.heading}>{t.opportunities}</h2>
                {today && <span className={cn(type.caption)}>{t.today}: <span className={type.measured}>{today.replies}</span> {t.of} <span className={type.measured}>{today.replyCap}</span> {t.replies}</span>}
              </div>
              {readNotes.length > 0 && <p className={cn(type.caption, 'mb-4')}>{readNotes.join(' · ')}</p>}
              {opps.length === 0 && <p className={type.caption}>{t.none}</p>}
              <ol className="space-y-4">
                {opps.map((o) => {
                  const m = o.signal.metrics ?? {};
                  const angles = o.draft.angles ?? [];
                  const val = edits[o.id] ?? o.finalText ?? angles[0]?.reply ?? '';
                  return (
                    <li key={o.id} className={cn('rounded-[10px] border p-4', surface.hairline)} data-testid="growth-opp">
                      <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                        <span className="text-foreground">{CHANNELS[o.channel].name[lang]}</span>
                        {o.author && <span>@{o.author}</span>}
                        <span>{t.score} <span className={type.measured}>{o.score}</span></span>
                        {(['views', 'likes', 'replies', 'bookmarks'] as const).filter((k) => m[k]).map((k) => <span key={k}><span className={type.measured}>{m[k]}</span> {k}</span>)}
                      </div>
                      <p className="mt-2 text-[15px] leading-relaxed">{o.text}</p>
                      <a className="mt-1 inline-block break-all text-[13px] text-primary underline-offset-4 hover:underline" href={o.url} target="_blank" rel="noreferrer">{o.url}</a>
                      {(o.signal.reasons ?? []).length > 0 && <p className={cn(type.caption, 'mt-2')}>{t.why}: {(o.signal.reasons ?? []).map((r) => reasonLabel(lang, r)).join(', ')}</p>}
                      {angles.length > 0 ? (
                        <div className="mt-3">
                          <p className={type.label}>{t.angles}</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {angles.map((a, k) => (
                              <button key={k} type="button" title={a.why} className={cn(chip, surface.hairline, val === a.reply ? 'border-primary text-foreground' : 'text-muted-foreground', focusRing)} onClick={() => setEdits((e) => ({ ...e, [o.id]: a.reply }))}>{a.angle}</button>
                            ))}
                          </div>
                          <textarea aria-label={t.angles} className={cn(input, 'mt-3 min-h-[96px]')} value={val} disabled={o.status === 'approved'} onChange={(e) => setEdits((x) => ({ ...x, [o.id]: e.target.value }))} />
                        </div>
                      ) : (
                        <button type="button" className={cn(secondaryButton, 'mt-3')} disabled={!!busy} onClick={() => void draftOne(o)}>{busy === `draft-${o.id}` ? t.running : t.draft}</button>
                      )}
                      <div className="mt-3 flex flex-wrap gap-2">
                        {o.status === 'approved' ? (
                          <>
                            {o.intent && <a className={smallButton} href={o.intent.url} target="_blank" rel="noreferrer">{o.intent.copyText ? t.copyOpen : t.approveOpen}</a>}
                            <button type="button" className={secondaryButton} onClick={() => void decide(o, 'mark_sent')}>{t.markSent}</button>
                          </>
                        ) : (
                          <>
                            {angles.length > 0 && <button type="button" className={smallButton} disabled={!!busy || !val.trim()} onClick={() => void approve(o)}>{CHANNELS[o.channel].replyIntent && o.channel === 'x' ? t.approveOpen : t.copyOpen}</button>}
                            <button type="button" className={cn('rounded-md px-3 py-1.5 text-[13px] text-muted-foreground hover:text-foreground', focusRing)} onClick={() => void decide(o, 'skip')}>{t.skip}</button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}

          {access.configured && (
            <section aria-labelledby="posts-h" className={cn(surface.panel, 'p-5')}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 id="posts-h" className={type.heading}>{t.posts}</h2>
                <div className="flex items-center gap-2">
                  <select aria-label={t.channels} className={cn(input, 'w-auto py-1.5')} value={postChannel} onChange={(e) => setPostChannel(e.target.value as GrowthChannel)}>
                    {channelList.filter((c) => c.spec.socialNetwork).map((c) => <option key={c.key} value={c.key}>{c.spec.name[lang]}</option>)}
                  </select>
                  <button type="button" className={secondaryButton} disabled={!!busy} onClick={() => void makeDrafts()}>{busy === 'drafts' ? t.running : t.makeDrafts}</button>
                </div>
              </div>
              <ul className="space-y-3">
                {posts.map((p, i) => (
                  <li key={i} className={cn('rounded-[10px] border p-4', surface.hairline)}>
                    <p className={type.caption}>{p.angle} · {p.format}</p>
                    <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed">{p.text}</p>
                    {p.sources.length > 0 && <p className={cn(type.caption, 'mt-2 break-all')}>{t.sources}: {p.sources.map((s) => <a key={s.url} className="mr-2 text-primary underline-offset-4 hover:underline" href={s.url} target="_blank" rel="noreferrer">{s.title}</a>)}</p>}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" className={smallButton} disabled={!!busy} onClick={() => void publish(p, i)}>{t.publish}</button>
                      <button type="button" className={secondaryButton} disabled={!!busy} onClick={() => void publish(p, i, 'browser')}>{t.publishBrowser}</button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {access.configured && form.channels.includes('web') && (
            <section aria-labelledby="art-h" className={cn(surface.panel, 'p-5')}>
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 id="art-h" className={type.heading}>{t.articles}</h2>
                <button type="button" className={secondaryButton} disabled={!!busy} onClick={() => void makeArticles()}>{busy === 'articles' ? t.running : t.makeArticles}</button>
              </div>
              <ul className="space-y-3">
                {articles.map((a, i) => (
                  <li key={i} className={cn('rounded-[10px] border p-4', surface.hairline)}>
                    <p className="text-[15px] font-medium">{a.title}</p>
                    <p className={type.caption}>{a.keyword} · {a.why}</p>
                    <ul className="mt-2 list-disc pl-5 text-[14px] text-muted-foreground">{a.outline.map((x, k) => <li key={k}>{x}</li>)}</ul>
                    {a.sources.length > 0 && <p className={cn(type.caption, 'mt-2 break-all')}>{t.sources}: {a.sources.map((s) => <a key={s.url} className="mr-2 text-primary underline-offset-4 hover:underline" href={s.url} target="_blank" rel="noreferrer">{s.title}</a>)}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="space-y-6">
          {access.configured && (
            <section aria-labelledby="rep-h" className={cn(surface.panel, 'p-5')}>
              <h2 id="rep-h" className={type.heading}>{t.report}</h2>
              {report && <ul className="mt-3 space-y-1.5 text-[14px]">{report.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className={secondaryButton} disabled={!!busy} onClick={() => void syncMetrics()}>{busy === 'sync' ? t.running : t.readMetrics}</button>
                <button type="button" className={cn('rounded-md px-3 py-1.5 text-[13px] text-muted-foreground hover:text-foreground', focusRing)} onClick={() => void nightly()}>{t.nightly}</button>
              </div>
              <div className="mt-5 space-y-2">
                <p className={type.label}>{t.paste}</p>
                <input className={input} placeholder={t.pasteUrl} value={paste.url} onChange={(e) => setPaste((p) => ({ ...p, url: e.target.value }))} />
                <input className={input} placeholder={t.pasteText} value={paste.text} onChange={(e) => setPaste((p) => ({ ...p, text: e.target.value }))} />
                <button type="button" className={secondaryButton} disabled={!!busy || !paste.url || !paste.text} onClick={() => void addMetrics()}>{t.add}</button>
              </div>
            </section>
          )}

          <section aria-labelledby="setup-h" className={cn(surface.panel, 'p-5')}>
            <h2 id="setup-h" className={type.heading}>{t.setup}</h2>
            <div className="mt-4 space-y-3">
              <label className="block"><span className={type.label}>{t.niche}</span><input className={cn(input, 'mt-1')} value={form.niche} onChange={(e) => setForm({ ...form, niche: e.target.value })} /></label>
              <label className="block"><span className={type.label}>{t.topics}</span><input className={cn(input, 'mt-1')} value={form.topics} onChange={(e) => setForm({ ...form, topics: e.target.value })} /></label>
              <label className="block"><span className={type.label}>{t.voice}</span><textarea className={cn(input, 'mt-1 min-h-[72px]')} value={form.voice} onChange={(e) => setForm({ ...form, voice: e.target.value })} /></label>
              <label className="block"><span className={type.label}>{t.langs}</span><input className={cn(input, 'mt-1')} value={form.langs} onChange={(e) => setForm({ ...form, langs: e.target.value })} /></label>
              <fieldset>
                <legend className={type.label}>{t.channels}</legend>
                <ul className="mt-2 space-y-2">
                  {channelList.map(({ key, spec }) => {
                    const st = access.channels.find((c) => c.key === key)?.status ?? spec.status;
                    return (
                      <li key={key} className="flex items-start gap-2">
                        <input id={`ch-${key}`} type="checkbox" className="mt-1" checked={form.channels.includes(key)} onChange={(e) => setForm({ ...form, channels: e.target.checked ? [...form.channels, key] : form.channels.filter((c) => c !== key) })} />
                        <label htmlFor={`ch-${key}`} className="min-w-0 text-[14px]">
                          <span>{spec.name[lang]}</span>
                          <span className="mt-1 flex flex-wrap gap-1 text-[12px] text-muted-foreground">
                            {t.read} <StatusTag s={st.read} t={t} /> {t.publishS} <StatusTag s={st.publish} t={t} /> {t.measure} <StatusTag s={st.measure} t={t} />
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
              <label className="block"><span className={type.label}>{t.handleX}</span><input className={cn(input, 'mt-1')} value={form.handleX} onChange={(e) => setForm({ ...form, handleX: e.target.value })} /></label>
              <label className="block"><span className={type.label}>{t.watch}</span><input className={cn(input, 'mt-1')} value={form.watchX} onChange={(e) => setForm({ ...form, watchX: e.target.value })} /></label>
              <label className="block"><span className={type.label}>{t.site}</span><input className={cn(input, 'mt-1')} value={form.siteUrl} onChange={(e) => setForm({ ...form, siteUrl: e.target.value })} /></label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block"><span className={type.label}>{t.goalFollowers}</span><input inputMode="numeric" className={cn(input, 'mt-1')} value={form.followers} onChange={(e) => setForm({ ...form, followers: e.target.value.replace(/\D/g, '') })} /></label>
                <label className="block"><span className={type.label}>{t.goalDate}</span><input type="date" className={cn(input, 'mt-1')} value={form.byDate} onChange={(e) => setForm({ ...form, byDate: e.target.value })} /></label>
              </div>
              <label className="block"><span className={type.label}>{t.repliesPerDay} (≤ {access.caps.repliesPerDay})</span><input inputMode="numeric" className={cn(input, 'mt-1')} value={form.repliesPerDay} onChange={(e) => setForm({ ...form, repliesPerDay: e.target.value.replace(/\D/g, '') })} /></label>
              <button type="button" className={access.configured ? secondaryButton : primaryButton} disabled={!!busy} onClick={() => void save()}>{t.save}</button>
            </div>
          </section>
        </aside>
      </div>
    </AppShell>
  );
}
