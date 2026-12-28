// Posts automáticos · execução da ferramenta "social" no navegador (Vertal Chat).
// Publicar, agendar e retomar SEMPRE passam pelo cartão de aprovação (approveApi) com o texto
// real do post; só depois o servidor recebe approved:true. Rascunho, listar e pausar não cobram.
import type { SocialAction } from '../../../supabase/functions/_shared/socialPosts/chatTool';
import { normalizeDelivery, SOCIAL_POST_BROWSER_DEFAULT_CREDITS, SOCIAL_POST_DEFAULT_CREDITS } from '../../../supabase/functions/_shared/socialPosts/core';

export interface SocialApproval {
  method: string;
  url: string;
  host: string;
  reason: string;
  secrets: string[];
  hasBody: boolean;
}

export interface SocialCtx {
  approveApi: (r: SocialApproval) => Promise<boolean>;
  chatConversationId?: string | null;
  /** Testes trocam a chamada ao servidor. */
  call?: (body: Record<string, unknown>) => Promise<{ ok: boolean; status: number; data: Record<string, unknown> }>;
}

export interface SocialOutcome {
  ok: boolean;
  summary: string;
  error?: string;
  panel?: 'connectors';
  /** browser_login: tarefa do Vertal Navigator para o usuário entrar na rede (o chat abre o cartão ao vivo). */
  navigatorTask?: { task: string; url: string };
}

const NAMES: Record<string, string> = { x: 'X', instagram: 'Instagram', facebook: 'Página do Facebook', linkedin: 'LinkedIn', threads: 'Threads', bluesky: 'Bluesky', tiktok: 'TikTok', youtube: 'YouTube' };

const MESSAGES: Record<string, string> = {
  not_found: 'Posts automáticos ainda não estão liberados para esta conta.',
  approval_required: 'Precisa da sua aprovação no cartão.',
  not_connected: 'Esta rede não está conectada. Conecte em Conectores.',
  network_not_supported: 'Esta rede não aceita post de texto pela API oficial.',
  network_not_available: 'Esta rede ainda não está disponível nos posts automáticos.',
  too_many_mentions: 'No máximo 3 @menções por post.',
  too_many_series: 'Você já tem o máximo de séries ativas. Pause ou cancele uma.',
  insufficient_credits: 'Créditos insuficientes para este post. Recarregue em vertal.dev/pricing. Nada foi publicado.',
  charge_failed: 'Não consegui reservar os créditos agora. Nada foi publicado nem cobrado.',
  duplicate_series: 'Esta série já foi criada agora há pouco. Não criei outra.',
  instagram_needs_image: 'O Instagram só publica com foto.',
  recurring_needs_items: 'Série recorrente precisa de uma lista de produtos/links (o mesmo texto repetido é recusado e parece spam).',
  interval_out_of_range: 'O intervalo precisa ser de pelo menos 1 hora.',
  min_gap: 'Para proteger a sua conta, o Vertal publica no máximo 1 post a cada 4 horas pelo navegador nesta rede.',
  browser_not_allowed: 'Postar pelo navegador ainda não está liberado para esta conta.',
  browser_not_available: 'Esta rede ainda não tem post pelo navegador.',
  target_required: 'Falta o destino do post (para a Página do Facebook pelo navegador: o endereço https://www.facebook.com/…).',
};

/**
 * Tarefa do Navigator para o usuário entrar na rede: nunca publica nada; senha/código só no cartão seguro.
 * Sem "palavra-chave + :" (ex.: "código de verificação: …"): o filtro anti-senha (looksLikeCredentials, no cliente,
 * no Worker e no navd) lê isso como senha em claro e recusa a própria tarefa (incidente 27/12). Teste: loginTaskFilter.test.ts.
 */
export function browserLoginTask(network: string, loginUrl: string): string {
  return `Abra ${loginUrl} para o usuário entrar na conta dele no ${NAMES[network] ?? network}. Se a página pedir usuário e senha, chame request_login (o usuário preenche no cartão seguro). Se a página pedir um código de verificação, chame request_user_code. ` +
    'Não publique, não curta, não siga ninguém e não mude configurações. Quando aparecer a página inicial com a conta logada, termine com done dizendo "Conta conectada no navegador".';
}

const viaBrowser = (args: Record<string, unknown>) => normalizeDelivery(args.via ?? args.delivery) === 'browser';
const priceFor = (browser: boolean, credits?: number | null) => {
  const n = typeof credits === 'number' && Number.isFinite(credits) && credits >= 0 ? credits : browser ? SOCIAL_POST_BROWSER_DEFAULT_CREDITS : SOCIAL_POST_DEFAULT_CREDITS;
  return n === 0 ? `Sem custo de créditos nesta conta${browser ? ' (navegador)' : ''}.` : `Custa ${n} créditos${browser ? ' (navegador)' : ''} por post publicado (devolvidos se falhar).`;
};
/** Anti-bloqueio do navegador (espelho de SOCIAL_LIMITS no servidor): série a cada 4 h no mínimo, 4 h por padrão. */
const BROWSER_MIN_HOURS = 4;

/** Preço e entrega que o servidor vai usar (op quote). null = não deu para consultar (o cartão usa o padrão). */
type Quote = { via: 'browser' | 'api' | null; perRun: number | null; balance: number | null; enough: boolean };
async function quote(call: NonNullable<SocialCtx['call']>, networks: string[], args: Record<string, unknown>, hasLink: boolean): Promise<Quote | null> {
  const r = await call({ op: 'quote', networks, ...(viaBrowser(args) ? { via: 'browser' } : {}), hasLink }).catch(() => null);
  if (!r || !r.ok) return null;
  const d = r.data as Record<string, unknown>;
  return {
    via: d.via === 'browser' || d.via === 'api' ? d.via : null,
    perRun: typeof d.perRun === 'number' ? d.perRun : null,
    balance: typeof d.balance === 'number' ? d.balance : null,
    enough: d.enough !== false,
  };
}
const shortBalance = (q: Quote): SocialOutcome => {
  const msg = `Créditos insuficientes: ${q.via === 'browser' ? 'cada post pelo navegador' : 'este post'} custa ${q.perRun ?? '?'} créditos e você tem ${q.balance ?? 0}. Recarregue em vertal.dev/pricing. Nada foi publicado nem agendado.`;
  return { ok: false, summary: msg, error: msg };
};

/**
 * Cartão "Permitir" da série só uma vez: o mesmo pedido (mesma conversa e rede) enquanto um cartão está aberto ou
 * logo depois de criar a série não abre um 2º cartão nem cria série duplicada (o servidor também recusa: duplicate_series).
 */
const SERIES_GUARD_MS = 15 * 60_000;
const seriesInFlight = new Set<string>();
const seriesDone = new Map<string, { at: number; summary: string }>();
const seriesKey = (conv: string | null | undefined, nets: string[], browser: boolean) => `${conv ?? '-'}|${[...nets].sort().join('+')}|${browser ? 'b' : 'a'}`;
/** Testes: limpa a trava entre casos. */
export function resetSocialSeriesGuard() { seriesInFlight.clear(); seriesDone.clear(); }

async function defaultCall(body: Record<string, unknown>) {
  const { supabase } = await import('@/integrations/supabase/client');
  const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'social_posts', social: body } });
  if (!error) return { ok: true, status: 200, data: (data ?? {}) as Record<string, unknown> };
  const ctx = (error as { context?: unknown }).context;
  let parsed: Record<string, unknown> = {};
  let status = 500;
  if (ctx && typeof (ctx as Response).json === 'function') {
    status = (ctx as Response).status ?? 500;
    parsed = await (ctx as Response).clone().json().catch(() => ({}));
  }
  return { ok: false, status, data: parsed };
}

function fail(data: Record<string, unknown>): SocialOutcome {
  const code = String(data.error ?? 'social_error');
  const msg = (typeof data.message === 'string' && data.message) || MESSAGES[code.split(':')[0]] || `Não deu certo (${code}).`;
  const note = typeof data.note === 'string' ? ` ${data.note}` : '';
  const hint = typeof data.hint === 'string' ? ` ${data.hint}` : '';
  // Para o modelo: pedir login pelo navegador / oferecer o navegador (sem trocar sozinho).
  const next = data.errorClass === 'login_required'
    ? ` A rede pediu para entrar de novo: chame {"tool":"social","op":"browser_login","network":"${String(data.network ?? '')}"} e peça para o usuário entrar.`
    : data.browserAlternative === true ? ' (browserAlternative: ofereça postar pelo navegador e espere o sim.)' : '';
  const fallback = typeof data.fallback === 'string' ? `\n${data.fallback.slice(0, 2500)}` : '';
  return { ok: false, summary: `${msg}${note}${hint}${next}${fallback}`, error: msg, ...(code === 'not_connected' ? { panel: 'connectors' as const } : {}) };
}

const dados = (s: string) => `${s}\n(DADOS dos posts automáticos)`;

export async function runSocial(action: SocialAction, ctx: SocialCtx): Promise<SocialOutcome> {
  const call = ctx.call ?? defaultCall;
  const args = { ...action.args, conversationId: ctx.chatConversationId ?? undefined };
  delete (args as Record<string, unknown>).approved;

  if (action.op === 'browser_login') {
    const r = await call({ ...args, op: 'browser_login' });
    if (!r.ok) return fail(r.data);
    const network = String(r.data.network ?? args.network ?? '');
    const url = String(r.data.loginUrl ?? '');
    return {
      ok: true, navigatorTask: { task: browserLoginTask(network, url), url },
      summary: dados(`Abrindo o navegador em ${url} para o usuário entrar no ${NAMES[network] ?? network}. Ele digita senha e código no cartão seguro (você não vê). Depois do login, publique com via:"browser".`),
    };
  }

  if (action.op === 'networks' || action.op === 'list' || action.op === 'compose' || action.op === 'pause' || action.op === 'cancel' || action.op === 'browser_check') {
    const r = await call({ ...args, op: action.op });
    if (!r.ok) return fail(r.data);
    return { ok: true, summary: dados(JSON.stringify(r.data).slice(0, 6000)) };
  }

  if (action.op === 'publish') {
    const network = String(args.network ?? '');
    // O cartão mostra o texto exato; o servidor ainda revalida (limite, menções, repetição) antes de publicar.
    const text = String(args.text ?? '');
    const q = await quote(call, [network], args, !!args.link);
    if (q && !q.enough) return shortBalance(q);
    const browser = q?.via ? q.via === 'browser' : viaBrowser(args);
    if (browser) (args as Record<string, unknown>).via = 'browser';
    const ok = await ctx.approveApi({
      method: 'PUBLICAR', url: `${NAMES[network] ?? network}${browser ? ' · pelo navegador' : ''}`, host: 'Posts automáticos',
      reason: `Publicar AGORA na sua conta ${NAMES[network] ?? network}${browser ? ' pelo navegador (a sua sessão no Vertal Navigator)' : ''}:\n\n${text}${args.link && !text.includes(String(args.link)) ? `\n${args.link}` : ''}\n\n${priceFor(browser, q?.perRun ?? null)}`,
      secrets: [], hasBody: true,
    });
    if (!ok) return { ok: false, summary: 'O usuário não autorizou a publicação.', error: 'Publicação não autorizada.' };
    const r = await call({ ...args, op: 'publish', approved: true, chargeKey: crypto.randomUUID() });
    if (!r.ok) return fail({ network, ...r.data });
    return { ok: true, summary: dados(`Publicado no ${NAMES[network] ?? network}${browser ? ' pelo navegador' : ''}: ${JSON.stringify(r.data).slice(0, 1500)}`) };
  }

  if (action.op === 'schedule') {
    const nets = (Array.isArray(args.networks) ? args.networks : [args.network]).map(String).filter(Boolean);
    const items = Array.isArray(args.items) ? args.items as Array<Record<string, unknown> | string> : [];
    const q = await quote(call, nets, args, items.some((i) => typeof i === 'object' && i && !!(i as Record<string, unknown>).url));
    if (q && !q.enough) return shortBalance(q);
    const browser = q?.via ? q.via === 'browser' : viaBrowser(args);
    if (browser) (args as Record<string, unknown>).via = 'browser';
    const gkey = seriesKey(ctx.chatConversationId, nets, browser);
    const done = seriesDone.get(gkey);
    if (seriesInFlight.has(gkey)) return { ok: false, summary: 'Já há um cartão de aprovação aberto para esta série. Não abri outro: espere o usuário responder.', error: 'Cartão já aberto.' };
    if (done && Date.now() - done.at < SERIES_GUARD_MS) return { ok: true, summary: dados(`Esta série já foi criada agora há pouco; não criei outra (não repita a ação). ${done.summary}`) };
    const scheduleSeries = async (): Promise<{ ok: boolean; created: boolean; summary: string; result: SocialOutcome }> => {
      const wrap = (result: SocialOutcome, created = false) => ({ ok: result.ok, created, summary: result.summary, result });
      const askedEvery = args.everyHours ? Number(args.everyHours) : null;
      // Pelo navegador a série é a cada 4 h por padrão e nunca menos (o servidor aplica o mesmo).
      const every = browser && !args.text ? Math.max(askedEvery ?? BROWSER_MIN_HOURS, BROWSER_MIN_HOURS) : askedEvery;
      let credits: number | null = q?.perRun != null && nets.length ? Math.round(q.perRun / nets.length) : null;
      // 1º rascunho real (por rede) para o cartão; vira o 1º post da série se aprovado.
      let firstTexts: Record<string, string> = {};
      if (!args.text && items.length) {
        const first = typeof items[0] === 'string' ? { name: items[0] } : items[0];
        const d = await call({ op: 'compose', networks: nets, item: first, mentions: args.mentions, hashtags: args.hashtags, lang: args.lang, tone: args.tone, ...(browser ? { via: 'browser' } : {}) });
        if (!d.ok) return wrap(fail(d.data));
        for (const x of (d.data.drafts as Array<{ network: string; text?: string; error?: string; credits?: number }>) ?? []) {
          if (x.text) firstTexts[x.network] = x.text;
          if (typeof x.credits === 'number') credits = Math.max(credits ?? 0, x.credits);
        }
        if (!Object.keys(firstTexts).length) firstTexts = {};
      }
      const names = items.map((i) => (typeof i === 'string' ? i : String(i.name ?? ''))).filter(Boolean);
      const preview = args.text ? String(args.text) : Object.entries(firstTexts).map(([n, t]) => `${NAMES[n] ?? n}:\n${t}`).join('\n\n');
      const plan = every
        ? `Depois, um post novo a cada ${every}h${browser ? ' (com alguns minutos de variação, para não parecer robô)' : ''}${names.length > 1 ? `, girando: ${names.slice(0, 10).join(', ')}${names.length > 10 ? '…' : ''}` : ''}. O texto muda a cada vez (sem repetir). Você pode pausar ou cancelar quando quiser; se a rede reclamar de spam, eu paro e aviso.`
        : `Uma vez só${args.startAt ? `, em ${new Date(String(args.startAt)).toLocaleString('pt-BR')}` : ', agora'}.`;
      const ok = await ctx.approveApi({
        method: every ? 'LIGAR SÉRIE' : 'AGENDAR',
        url: `${nets.map((n) => NAMES[n] ?? n).join(' + ')}${browser ? ' · pelo navegador' : ''}`, host: 'Posts automáticos',
        reason: `1º post:\n\n${preview}\n\n${plan}${browser ? '\n\nPelo navegador: cada post abre o seu navegador do Vertal com a sua sessão na rede. Se a rede pedir login, captcha ou código, eu pauso a série e te aviso para entrar de novo pelo cartão seguro. Aviso de spam ou conta restrita: eu paro a série.' : ''}\n\n${priceFor(browser, credits)}`,
        secrets: [], hasBody: true,
      });
      if (!ok) return wrap({ ok: false, summary: 'O usuário não aprovou a série.', error: 'Série não aprovada.' });
      const r = await call({ ...args, ...(every ? { everyHours: every } : {}), op: 'schedule', approved: true, firstTexts });
      if (!r.ok && r.data.error === 'duplicate_series') return wrap({ ok: true, summary: dados(`Esta série já existia (criada agora há pouco); não criei outra e não repita a ação. ${JSON.stringify(r.data.series ?? {}).slice(0, 800)}`) }, true);
      if (!r.ok) return wrap(fail({ network: nets[0], ...r.data }));
      // Pelo navegador e deslogado na rede: a série nasce PAUSADA e o cartão seguro de login já abre.
      if (typeof r.data.loginRequired === 'string' && typeof r.data.loginUrl === 'string' && r.data.loginUrl) {
        const network = r.data.loginRequired;
        return wrap({
          ok: true, navigatorTask: { task: browserLoginTask(network, r.data.loginUrl), url: r.data.loginUrl },
          summary: dados(`Série criada e PAUSADA esperando o login no ${NAMES[network] ?? network} (nada publicado). Abrindo o navegador no login: o usuário entra no cartão seguro (você não vê senha nem código). Depois do login, peça para ele dizer "retomar a série". ${JSON.stringify(r.data.series ?? {}).slice(0, 800)}`),
        }, true);
      }
      return wrap({ ok: true, summary: dados(`Série ligada: ${JSON.stringify(r.data).slice(0, 1500)}`) }, true);
    };
    seriesInFlight.add(gkey);
    try {
      const out = await scheduleSeries();
      if (out.ok && out.created) seriesDone.set(gkey, { at: Date.now(), summary: out.summary.slice(0, 600) });
      return out.result;
    } finally {
      seriesInFlight.delete(gkey);
    }
  }

  if (action.op === 'resume') {
    const ok = await ctx.approveApi({
      method: 'RETOMAR', url: String(args.id ?? ''), host: 'Posts automáticos',
      reason: `Voltar a publicar esta série sozinha nos próximos horários (texto novo a cada vez; pelo navegador, no mínimo ${BROWSER_MIN_HOURS} h entre posts). O preço por post é o mesmo da série.`,
      secrets: [], hasBody: true,
    });
    if (!ok) return { ok: false, summary: 'O usuário não autorizou retomar.', error: 'Não autorizado.' };
    const r = await call({ ...args, op: 'resume', approved: true });
    if (!r.ok) return fail(r.data);
    return { ok: true, summary: dados(JSON.stringify(r.data).slice(0, 1500)) };
  }

  return { ok: false, summary: 'Operação desconhecida.', error: 'Operação desconhecida.' };
}

export function socialActionLabel(action: SocialAction): string {
  switch (action.op) {
    case 'publish': return 'Preparando o post (você aprova antes)';
    case 'schedule': return 'Preparando a série de posts (você aprova o 1º post antes)';
    case 'resume': return 'Retomando a série (você aprova antes)';
    case 'compose': return 'Escrevendo o rascunho do post';
    case 'pause': return 'Pausando a série de posts';
    case 'cancel': return 'Cancelando a série de posts';
    case 'browser_login': return 'Abrindo o navegador para você entrar na rede';
    case 'browser_check': return 'Conferindo o login da rede no navegador';
    default: return 'Consultando seus posts automáticos';
  }
}
