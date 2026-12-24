// Posts automáticos · execução da ferramenta "social" no navegador (Vertal Chat).
// Publicar, agendar e retomar SEMPRE passam pelo cartão de aprovação (approveApi) com o texto
// real do post; só depois o servidor recebe approved:true. Rascunho, listar e pausar não cobram.
import type { SocialAction } from '../../../supabase/functions/_shared/socialPosts/chatTool';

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

export interface SocialOutcome { ok: boolean; summary: string; error?: string; panel?: 'connectors' }

const NAMES: Record<string, string> = { x: 'X', instagram: 'Instagram', facebook: 'Página do Facebook', linkedin: 'LinkedIn', threads: 'Threads', bluesky: 'Bluesky', tiktok: 'TikTok', youtube: 'YouTube' };

const MESSAGES: Record<string, string> = {
  not_found: 'Posts automáticos ainda não estão liberados para esta conta.',
  approval_required: 'Precisa da sua aprovação no cartão.',
  not_connected: 'Esta rede não está conectada. Conecte em Conectores.',
  network_not_supported: 'Esta rede não aceita post de texto pela API oficial.',
  network_not_available: 'Esta rede ainda não está disponível nos posts automáticos.',
  too_many_mentions: 'No máximo 3 @menções por post.',
  too_many_series: 'Você já tem o máximo de séries ativas. Pause ou cancele uma.',
  insufficient_credits: 'Créditos insuficientes.',
  instagram_needs_image: 'O Instagram só publica com foto.',
  recurring_needs_items: 'Série recorrente precisa de uma lista de produtos/links (o mesmo texto repetido é recusado e parece spam).',
  interval_out_of_range: 'O intervalo precisa ser de pelo menos 1 hora.',
};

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
  // SOCIAL_BROWSER_FALLBACK: sem saldo na API do X o servidor manda o plano B (um post pelo navegador, com o sim do usuário).
  const fallback = typeof data.fallback === 'string' ? `\n${data.fallback.slice(0, 2500)}` : '';
  return { ok: false, summary: `${msg}${note}${fallback}`, error: msg, ...(code === 'not_connected' ? { panel: 'connectors' as const } : {}) };
}

const dados = (s: string) => `${s}\n(DADOS dos posts automáticos)`;

export async function runSocial(action: SocialAction, ctx: SocialCtx): Promise<SocialOutcome> {
  const call = ctx.call ?? defaultCall;
  const args = { ...action.args, conversationId: ctx.chatConversationId ?? undefined };
  delete (args as Record<string, unknown>).approved;

  if (action.op === 'networks' || action.op === 'list' || action.op === 'compose' || action.op === 'pause' || action.op === 'cancel') {
    const r = await call({ ...args, op: action.op });
    if (!r.ok) return fail(r.data);
    return { ok: true, summary: dados(JSON.stringify(r.data).slice(0, 6000)) };
  }

  if (action.op === 'publish') {
    const network = String(args.network ?? '');
    // O cartão mostra o texto exato; o servidor ainda revalida (limite, menções, repetição) antes de publicar.
    const text = String(args.text ?? '');
    const ok = await ctx.approveApi({
      method: 'PUBLICAR', url: `${NAMES[network] ?? network}`, host: 'Posts automáticos',
      reason: `Publicar AGORA na sua conta ${NAMES[network] ?? network}:\n\n${text}${args.link && !text.includes(String(args.link)) ? `\n${args.link}` : ''}\n\nCusta 2 créditos (devolvidos se falhar).`,
      secrets: [], hasBody: true,
    });
    if (!ok) return { ok: false, summary: 'O usuário não autorizou a publicação.', error: 'Publicação não autorizada.' };
    const r = await call({ ...args, op: 'publish', approved: true, chargeKey: crypto.randomUUID() });
    if (!r.ok) return fail(r.data);
    return { ok: true, summary: dados(`Publicado no ${NAMES[network] ?? network}: ${JSON.stringify(r.data).slice(0, 1500)}`) };
  }

  if (action.op === 'schedule') {
    const nets = (Array.isArray(args.networks) ? args.networks : [args.network]).map(String).filter(Boolean);
    const items = Array.isArray(args.items) ? args.items as Array<Record<string, unknown> | string> : [];
    const every = args.everyHours ? Number(args.everyHours) : null;
    // 1º rascunho real (por rede) para o cartão; vira o 1º post da série se aprovado.
    let firstTexts: Record<string, string> = {};
    if (!args.text && items.length) {
      const first = typeof items[0] === 'string' ? { name: items[0] } : items[0];
      const d = await call({ op: 'compose', networks: nets, item: first, mentions: args.mentions, hashtags: args.hashtags, lang: args.lang, tone: args.tone });
      if (!d.ok) return fail(d.data);
      for (const x of (d.data.drafts as Array<{ network: string; text?: string; error?: string }>) ?? []) if (x.text) firstTexts[x.network] = x.text;
      if (!Object.keys(firstTexts).length) firstTexts = {};
    }
    const names = items.map((i) => (typeof i === 'string' ? i : String(i.name ?? ''))).filter(Boolean);
    const preview = args.text ? String(args.text) : Object.entries(firstTexts).map(([n, t]) => `${NAMES[n] ?? n}:\n${t}`).join('\n\n');
    const plan = every
      ? `Depois, um post novo a cada ${every}h${names.length > 1 ? `, girando: ${names.slice(0, 10).join(', ')}${names.length > 10 ? '…' : ''}` : ''}. O texto muda a cada vez (sem repetir). Você pode pausar ou cancelar quando quiser; se a rede reclamar de spam, eu paro e aviso.`
      : `Uma vez só${args.startAt ? `, em ${new Date(String(args.startAt)).toLocaleString('pt-BR')}` : ', agora'}.`;
    const ok = await ctx.approveApi({
      method: every ? 'LIGAR SÉRIE' : 'AGENDAR',
      url: nets.map((n) => NAMES[n] ?? n).join(' + '), host: 'Posts automáticos',
      reason: `1º post:\n\n${preview}\n\n${plan}\n\nCusta 2 créditos por post publicado (devolvidos se falhar).`,
      secrets: [], hasBody: true,
    });
    if (!ok) return { ok: false, summary: 'O usuário não aprovou a série.', error: 'Série não aprovada.' };
    const r = await call({ ...args, op: 'schedule', approved: true, firstTexts });
    if (!r.ok) return fail(r.data);
    return { ok: true, summary: dados(`Série ligada: ${JSON.stringify(r.data).slice(0, 1500)}`) };
  }

  if (action.op === 'resume') {
    const ok = await ctx.approveApi({
      method: 'RETOMAR', url: String(args.id ?? ''), host: 'Posts automáticos',
      reason: 'Voltar a publicar esta série sozinha nos próximos horários (texto novo a cada vez). Custa 2 créditos por post.',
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
    default: return 'Consultando seus posts automáticos';
  }
}
