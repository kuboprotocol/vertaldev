// Esquadrão de Marketing (MARKETING_SQUAD) no Vertal Chat: executa a ação "squad".
//  - menu: cartão (documento) com os 15 agentes, o que cada um faz hoje e o que ainda está bloqueado. Grátis.
//  - run: o orquestrador do servidor escolhe a ordem; cada agente roda numa chamada própria (o chat nunca fica
//    preso numa chamada longa), recebe o trabalho dos anteriores e devolve um trabalho real. No fim sai UM
//    documento (no chat e no Vertal Office) e os próximos passos sugeridos voltam para o agente do chat, que
//    OFERECE usar as ferramentas de sempre (design, social, clips, fluxos…) com os cartões de aprovação de sempre.
// Servidor: creative-router {tool:"marketing_squad"} (fora da flag/allowlist → 404).
// Preço (config VERTAL_MARKETING_SQUAD_CREDITS*/_MAP): 6 créditos por agente de texto, 12 no Designer e no Editor de vídeo.
// Antes de rodar, o plano traz o preço de cada agente e o total: o cartão mostra e só roda com "Aprovar".
// Saldo curto → nada roda. Cada agente é cobrado ao rodar e devolvido se falhar (withRefundOnFailure).
import { supabase } from '@/integrations/supabase/client';
import { functionErrorCode } from '@/lib/functionError';
import { navUiLang } from '@/lib/navigator/navLang';
import {
  SQUAD_NAME, squadAgent, squadProgressLabel,
  type MarketingSquadAction, type SquadAgentId, type SquadBlock, type SquadHandoff, type SquadLang,
} from '../../../supabase/functions/_shared/marketingSquad/core';
import type { DocData } from '@/lib/office/documentModel';

export interface SquadCatalogItem { id: SquadAgentId; name: string; role: string; status: 'ready' | 'partial'; blocked?: string; credits?: number }

export interface SquadAgentResult {
  agent: SquadAgentId;
  name: string;
  title: string;
  blocks: SquadBlock[];
  handoffs: SquadHandoff[];
  assumptions: string[];
  sources: Array<{ title: string; url: string }>;
  research?: 'ok' | 'empty' | 'failed';
  credits: number;
}

export interface SquadOutcome {
  artifact?: { id: string; kind: 'doc'; title: string; doc: DocData; officeId?: string };
  error?: string;
  result: { tool: 'squad'; ok: boolean; summary: string };
  needsFollowUp?: boolean;
}

export function squadUiLang(): SquadLang {
  const l = String(navUiLang() ?? (typeof navigator !== 'undefined' ? navigator.language : 'pt')).toLowerCase();
  return l.startsWith('en') ? 'en' : l.startsWith('es') ? 'es' : 'pt';
}

const MSG: Record<SquadLang, Record<string, string>> = {
  pt: {
    not_found: 'O Esquadrão de Marketing ainda não está liberado para esta conta.',
    insufficient_credits: 'Créditos insuficientes para o Esquadrão de Marketing.',
    squad_rate_limited: 'Muitos agentes nesta hora. Tente daqui a pouco.',
    generic: 'Este agente não conseguiu terminar agora. Os créditos dele voltaram.',
    none: 'Nenhum agente conseguiu terminar agora. Nada foi cobrado.',
    ready: 'Pronto hoje', partial: 'Funciona com limites', how: 'Como chamar',
    howText: 'Escreva o pedido normalmente ("faz 3 roteiros de Reels para minha padaria") ou use o + → Esquadrão de Marketing. Os agentes passam o trabalho um para o outro e o revisor fecha. Nada é publicado, enviado ou pago sem você aprovar.',
    limits: 'Limite de hoje', assumptions: 'O que foi suposto (confira)', next: 'Próximos passos sugeridos (você aprova cada um)',
    menuTitle: 'Esquadrão de Marketing: 15 agentes',
    price: 'Preço', credits: 'créditos', free: 'grátis',
    notEnough: 'Créditos insuficientes para o Esquadrão de Marketing: este pedido custa {total} créditos e você tem {have}. Nada foi cobrado.',
    declined: 'Esquadrão de Marketing cancelado. Nada foi cobrado.',
    approveTitle: 'ESQUADRÃO DE MARKETING',
    approveReason: 'Rodar {n} agente(s) do Esquadrão de Marketing, nesta ordem:\n{lines}\n\nTotal: {total} créditos. Cada agente é cobrado só quando roda e devolvido se falhar.',
  },
  en: {
    not_found: 'The Marketing Squad is not enabled for this account yet.',
    insufficient_credits: 'Not enough credits for the Marketing Squad.',
    squad_rate_limited: 'Too many agents this hour. Try again shortly.',
    generic: 'This agent could not finish right now. Its credits were returned.',
    none: 'No agent could finish right now. Nothing was charged.',
    ready: 'Ready today', partial: 'Works with limits', how: 'How to call it',
    howText: 'Just ask ("write 3 Reels scripts for my bakery") or use + → Marketing Squad. Agents hand work to each other and the reviewer closes. Nothing is posted, sent or paid without your approval.',
    limits: 'Limit today', assumptions: 'Assumptions (check them)', next: 'Suggested next steps (you approve each one)',
    menuTitle: 'Marketing Squad: 15 agents',
    price: 'Price', credits: 'credits', free: 'free',
    notEnough: 'Not enough credits for the Marketing Squad: this request costs {total} credits and you have {have}. Nothing was charged.',
    declined: 'Marketing Squad cancelled. Nothing was charged.',
    approveTitle: 'MARKETING SQUAD',
    approveReason: 'Run {n} Marketing Squad agent(s), in this order:\n{lines}\n\nTotal: {total} credits. Each agent is charged only when it runs and refunded if it fails.',
  },
  es: {
    not_found: 'El Escuadrón de Marketing aún no está habilitado para esta cuenta.',
    insufficient_credits: 'Créditos insuficientes para el Escuadrón de Marketing.',
    squad_rate_limited: 'Demasiados agentes en esta hora. Intenta en un rato.',
    generic: 'Este agente no pudo terminar ahora. Se devolvieron sus créditos.',
    none: 'Ningún agente pudo terminar ahora. No se cobró nada.',
    ready: 'Listo hoy', partial: 'Funciona con límites', how: 'Cómo llamarlo',
    howText: 'Pide normalmente ("haz 3 guiones de Reels para mi panadería") o usa + → Escuadrón de Marketing. Los agentes se pasan el trabajo y el revisor cierra. Nada se publica, envía ni paga sin tu aprobación.',
    limits: 'Límite de hoy', assumptions: 'Suposiciones (revísalas)', next: 'Próximos pasos sugeridos (tú apruebas cada uno)',
    menuTitle: 'Escuadrón de Marketing: 15 agentes',
    price: 'Precio', credits: 'créditos', free: 'gratis',
    notEnough: 'Créditos insuficientes para el Escuadrón de Marketing: este pedido cuesta {total} créditos y tienes {have}. No se cobró nada.',
    declined: 'Escuadrón de Marketing cancelado. No se cobró nada.',
    approveTitle: 'ESCUADRÓN DE MARKETING',
    approveReason: 'Ejecutar {n} agente(s) del Escuadrón de Marketing, en este orden:\n{lines}\n\nTotal: {total} créditos. Cada agente se cobra solo cuando trabaja y se devuelve si falla.',
  },
};

export function squadMessage(code: string | null | undefined, lang: SquadLang): string {
  return (code && MSG[lang][code]) || MSG[lang].generic;
}

// ─── acesso (menu "+") ───────────────────────────────────────────────────

let accessCache: Promise<SquadCatalogItem[] | null> | null = null;
let accessLang: SquadLang | null = null;

/** Catálogo se a conta está liberada; null fora da allowlist (404). Uma chamada por idioma por sessão. */
export function loadSquadAccess(lang: SquadLang = squadUiLang()): Promise<SquadCatalogItem[] | null> {
  if (accessCache && accessLang === lang) return accessCache;
  accessLang = lang;
  accessCache = Promise.resolve()
    .then(() => supabase.functions.invoke('creative-router', { body: { tool: 'marketing_squad', squad: { op: 'access', lang } } }))
    .then(({ data, error }) => (error || !data?.enabled || !Array.isArray(data.agents) ? null : (data.agents as SquadCatalogItem[])))
    .catch(() => null)
    .then((c) => { if (!c) accessCache = null; return c; }); // falha/404 não fica guardada: a próxima abertura do menu pergunta de novo
  return accessCache;
}

/** Só para testes. */
export function resetSquadAccessCache(): void { accessCache = null; accessLang = null; }

// ─── documento ───────────────────────────────────────────────────────────

type Block = { type: 'heading' | 'paragraph' | 'bullet'; text: string };

export function menuBlocks(catalog: SquadCatalogItem[], lang: SquadLang): Block[] {
  const t = MSG[lang];
  const blocks: Block[] = [{ type: 'paragraph', text: t.howText }];
  for (const a of catalog) {
    blocks.push({ type: 'heading', text: a.name });
    blocks.push({ type: 'paragraph', text: a.role });
    blocks.push({ type: 'bullet', text: a.status === 'ready' ? t.ready : t.partial });
    if (typeof a.credits === 'number') blocks.push({ type: 'bullet', text: `${t.price}: ${creditsText(a.credits, lang)}` });
    if (a.blocked) blocks.push({ type: 'bullet', text: `${t.limits}: ${a.blocked}` });
  }
  return blocks;
}

export function creditsText(n: number, lang: SquadLang): string {
  return n > 0 ? `${n} ${MSG[lang].credits}` : MSG[lang].free;
}

const fill = (tpl: string, v: Record<string, string | number>) => tpl.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));

/** Texto do cartão de preço antes do run (o usuário vê o preço de cada agente e o total). */
export function squadApprovalReason(order: SquadAgentId[], costs: Partial<Record<SquadAgentId, number>>, total: number, lang: SquadLang): string {
  const lines = order.map((id, i) => `${i + 1}. ${squadAgent(id)?.name[lang] ?? id}: ${creditsText(Number(costs[id] ?? 0), lang)}`).join('\n');
  return fill(MSG[lang].approveReason, { n: order.length, lines, total });
}

/** Nome da ferramenta para o usuário ler no documento (nunca o JSON da chamada). */
const TOOL_LABEL: Record<SquadLang, Record<string, string>> = {
  pt: { design: 'Design do chat', image: 'Imagem', spreadsheet: 'Planilha', document: 'Documento', social: 'Redes sociais (agendador)', clips: 'Cortes', video_studio: 'Estúdio de Vídeo', open_panel: 'Painel', fluxos: 'Vertal Fluxos', gmail_draft: 'Rascunho no Gmail', email: 'E-mail', channel_inbox: 'Caixa de mensagens', web_growth: 'Crescer na internet', game_agent: 'Agente de jogos (anúncio jogável)' },
  en: { design: 'Chat Design', image: 'Image', spreadsheet: 'Spreadsheet', document: 'Document', social: 'Social (scheduler)', clips: 'Clips', video_studio: 'Video Studio', open_panel: 'Panel', fluxos: 'Vertal Fluxos', gmail_draft: 'Gmail draft', email: 'Email', channel_inbox: 'Inbox', web_growth: 'Grow online', game_agent: 'Game agent (playable ad)' },
  es: { design: 'Diseño del chat', image: 'Imagen', spreadsheet: 'Hoja de cálculo', document: 'Documento', social: 'Redes sociales (programador)', clips: 'Cortes', video_studio: 'Estudio de Video', open_panel: 'Panel', fluxos: 'Vertal Fluxos', gmail_draft: 'Borrador en Gmail', email: 'Correo', channel_inbox: 'Bandeja de mensajes', web_growth: 'Crecer en internet', game_agent: 'Agente de juegos (anuncio jugable)' },
};

/** Linha do próximo passo no documento: o porquê + o nome da ferramenta. Os argumentos ficam só no resumo do agente do chat. */
export function handoffLine(h: SquadHandoff, lang: SquadLang = 'pt'): string {
  const label = TOOL_LABEL[lang]?.[h.tool] ?? TOOL_LABEL.pt[h.tool] ?? h.tool;
  const why = (h.why ?? '').trim();
  return why ? `${why} (${label})` : label;
}

/** Restos de página lida da web que não são texto do agente (player de vídeo, avisos de cookie). */
const JUNK_LINE = /^(video unavailable|v[íi]deo indispon[íi]vel|this video is unavailable|watch on youtube|assistir no youtube)\b/i;

/** Texto do bloco para o documento: link em markdown vira "texto (url)"; o editor não renderiza markdown. */
export function cleanBlockText(text: string): string {
  return String(text ?? '')
    .replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)/g, (_, t: string, u: string) => (t.trim() === u ? u : `${t.trim()} (${u})`))
    .trim();
}

export function isJunkBlock(text: string): boolean {
  return JUNK_LINE.test(String(text ?? '').trim());
}

/** Título curto sem cortar palavra no meio. */
export function squadDocTopic(brief: string, max = 60): string {
  const one = String(brief ?? '').split('\n')[0].replace(/\s+/g, ' ').trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max + 1);
  const sp = cut.lastIndexOf(' ');
  const base = (sp > max * 0.5 ? cut.slice(0, sp) : one.slice(0, max)).replace(/[\s,;:·–—-]+$/, '');
  return `${base}…`;
}

export function runBlocks(results: SquadAgentResult[], lang: SquadLang): Block[] {
  const t = MSG[lang];
  const blocks: Block[] = [];
  for (const r of results) {
    blocks.push({ type: 'heading', text: `${r.name} · ${r.title}` });
    for (const b of r.blocks) {
      if (isJunkBlock(b.text)) continue;
      const text = cleanBlockText(b.text);
      if (text) blocks.push({ type: b.type, text });
    }
    if (r.assumptions.length) blocks.push({ type: 'paragraph', text: `${t.assumptions}: ${r.assumptions.join('; ')}` });
  }
  const handoffs = results.flatMap((r) => r.handoffs.map((h) => ({ r, h })));
  if (handoffs.length) {
    blocks.push({ type: 'heading', text: t.next });
    for (const { r, h } of handoffs) blocks.push({ type: 'bullet', text: `${r.name}: ${handoffLine(h, lang)}` });
  }
  return blocks;
}

/** Resumo que volta ao agente do chat (DADOS): o que cada agente fez e os próximos passos para OFERECER. */
export function squadSummary(results: SquadAgentResult[], failed: Array<{ agent: SquadAgentId; error: string }>, docTitle: string, credits: number): string {
  const lines = [
    `Esquadrão de Marketing: ${results.length} de ${results.length + failed.length} agentes terminaram (${credits} crédito(s) cobrado(s)). Documento "${docTitle}" está no chat e no Vertal Office.`,
  ];
  for (const r of results) {
    const first = r.blocks.find((b) => b.type !== 'heading')?.text ?? '';
    lines.push(`- ${r.name}: ${r.title}. ${first.slice(0, 220)}${r.research === 'failed' ? ' (a pesquisa na web falhou: diga isso)' : ''}`);
  }
  for (const f of failed) lines.push(`- ${squadAgent(f.agent)?.name.pt ?? f.agent}: não terminou (${f.error}); créditos devolvidos.`);
  const handoffs = results.flatMap((r) => r.handoffs.map((h) => `- [${r.agent}] ${JSON.stringify({ tool: h.tool, ...h.args }).slice(0, 400)} — ${h.why}`));
  if (handoffs.length) {
    lines.push('Próximos passos sugeridos pelos agentes (OFEREÇA ao usuário com o preço de cada ferramenta; nada foi publicado, enviado, pago nem ativado; só execute o que ele pedir, e tudo que publica/envia/gasta passa pelo cartão de aprovação):');
    lines.push(...handoffs);
  }
  return lines.join('\n').slice(0, 5_500);
}

async function saveDoc(userId: string, doc: DocData): Promise<string | undefined> {
  try {
    const [{ saveStructuredItem }, { describeDraft }] = await Promise.all([
      import('@/services/officeDocsService'),
      import('@/lib/office/galleryModel'),
    ]);
    const { title, excerpt } = describeDraft('doc', doc as Parameters<typeof describeDraft>[1]);
    const item = await saveStructuredItem({ userId, kind: 'doc', title, excerpt, content: doc });
    return item.id;
  } catch {
    return undefined; // a galeria é um bônus: o documento continua no chat
  }
}

// ─── execução ────────────────────────────────────────────────────────────

export interface SquadRunContext {
  userId: string;
  newId: () => string;
  onProgress?: (label: string) => void;
  /** Para testes: troca a chamada ao servidor. */
  invoke?: (body: Record<string, unknown>, idempotencyKey?: string) => Promise<{ data: Record<string, unknown> | null; error: unknown }>;
  /** Para testes: não grava no Vertal Office. */
  save?: (doc: DocData) => Promise<string | undefined>;
  /** Cartão de aprovação do chat: mostra o preço e o total; só roda com "Aprovar". Sem ele (chamada antiga), não roda nada pago. */
  approveApi?: (request: { method: string; url: string; host: string; reason: string; secrets: string[]; hasBody: boolean }) => Promise<boolean>;
}

export async function runMarketingSquad(action: MarketingSquadAction, ctx: SquadRunContext): Promise<SquadOutcome> {
  const lang = squadUiLang();
  const invoke = ctx.invoke ?? (async (body: Record<string, unknown>, key?: string) => {
    const { data, error } = await supabase.functions.invoke('creative-router', {
      body: { tool: 'marketing_squad', squad: body },
      ...(key ? { headers: { 'X-Idempotency-Key': key } } : {}),
    });
    return { data: (data ?? null) as Record<string, unknown> | null, error };
  });
  const errCode = async (error: unknown, data: Record<string, unknown> | null) =>
    (await functionErrorCode(error).catch(() => null)) ?? (typeof data?.error === 'string' ? data.error : null);
  const { docFromAi } = await import('@/lib/office/documentModel');

  if (action.op === 'menu') {
    ctx.onProgress?.(squadProgressLabel(lang, null));
    const { data, error } = await invoke({ op: 'access', lang });
    if (error || !data?.enabled || !Array.isArray(data.agents)) {
      const m = squadMessage(await errCode(error, data), lang);
      return { error: m, result: { tool: 'squad', ok: false, summary: m } };
    }
    const catalog = data.agents as SquadCatalogItem[];
    const doc = docFromAi(MSG[lang].menuTitle, menuBlocks(catalog, lang));
    return {
      artifact: { id: ctx.newId(), kind: 'doc', title: doc.title, doc },
      result: {
        tool: 'squad', ok: true,
        summary: `Menu do Esquadrão de Marketing mostrado no chat (15 agentes, ${Number(data.credits_per_agent ?? 6)} créditos por agente de texto, ${Number(data.credits_heavy ?? 12)} no Designer e no Editor de vídeo; o total aparece num cartão para aprovar antes de rodar). Agentes: ${catalog.map((a) => `${a.id} = ${a.name}`).join('; ')}. Pergunte o que o usuário quer fazer primeiro (sugira a campanha completa).`,
      },
      needsFollowUp: true,
    };
  }

  ctx.onProgress?.(squadProgressLabel(lang, null));
  const planRes = await invoke({ op: 'plan', brief: action.brief, agents: action.agents ?? [], lang });
  if (planRes.error || !Array.isArray(planRes.data?.agents) || !planRes.data.agents.length) {
    const m = squadMessage(await errCode(planRes.error, planRes.data), lang);
    return { error: m, result: { tool: 'squad', ok: false, summary: m } };
  }
  const order = planRes.data.agents as SquadAgentId[];
  const total = Number(planRes.data.credits_estimate ?? 0) || 0;
  const costs = (planRes.data.costs && typeof planRes.data.costs === 'object' ? planRes.data.costs : {}) as Partial<Record<SquadAgentId, number>>;
  if (total > 0) {
    if (planRes.data.enough === false) {
      const m = fill(MSG[lang].notEnough, { total, have: Number(planRes.data.credits_available ?? 0) });
      return { error: m, result: { tool: 'squad', ok: false, summary: `${m} (nenhum agente rodou)` } };
    }
    const approved = ctx.approveApi
      ? await ctx.approveApi({ method: MSG[lang].approveTitle, url: `${SQUAD_NAME[lang]} · ${total} ${MSG[lang].credits}`, host: SQUAD_NAME[lang], reason: squadApprovalReason(order, costs, total, lang), secrets: [], hasBody: false })
      : false;
    if (!approved) {
      const m = MSG[lang].declined;
      return { error: m, result: { tool: 'squad', ok: false, summary: `${m} O usuário não aprovou o preço (${total} créditos); nenhum agente rodou.` } };
    }
  }
  const results: SquadAgentResult[] = [];
  const failed: Array<{ agent: SquadAgentId; error: string }> = [];
  const runId = crypto.randomUUID();
  for (const [i, agentId] of order.entries()) {
    ctx.onProgress?.(squadProgressLabel(lang, agentId, i + 1, order.length));
    const previous = results.map((r) => ({ agent: r.agent, title: r.title, text: r.blocks.map((b) => b.text).join('\n').slice(0, 1_600) }));
    const { data, error } = await invoke({ op: 'agent', agent: agentId, brief: action.brief, lang, previous }, `squad:${runId}:${agentId}`);
    if (error || !data?.ok) {
      const code = (await errCode(error, data)) ?? 'generic';
      failed.push({ agent: agentId, error: code });
      // Sem créditos ou fora da lista: os próximos falhariam igual. Para aqui.
      if (code === 'insufficient_credits' || code === 'not_found' || code === 'squad_rate_limited') break;
      continue;
    }
    results.push({
      agent: agentId,
      name: String(data.name ?? squadAgent(agentId)?.name[lang] ?? agentId),
      title: String(data.title ?? ''),
      blocks: Array.isArray(data.blocks) ? (data.blocks as SquadBlock[]) : [],
      handoffs: Array.isArray(data.handoffs) ? (data.handoffs as SquadHandoff[]) : [],
      assumptions: Array.isArray(data.assumptions) ? (data.assumptions as string[]) : [],
      sources: Array.isArray(data.sources) ? (data.sources as Array<{ title: string; url: string }>) : [],
      ...(typeof data.research === 'string' ? { research: data.research as SquadAgentResult['research'] } : {}),
      credits: Number(data.credits ?? 0) || 0,
    });
  }
  if (!results.length) {
    const code = failed[0]?.error;
    const m = code === 'insufficient_credits' || code === 'not_found' || code === 'squad_rate_limited' ? squadMessage(code, lang) : MSG[lang].none;
    return { error: m, result: { tool: 'squad', ok: false, summary: m } };
  }
  const topic = squadDocTopic(action.brief);
  const title = topic ? `${SQUAD_NAME[lang]} · ${topic}` : SQUAD_NAME[lang];
  const doc = docFromAi(title, runBlocks(results, lang));
  const officeId = await (ctx.save ?? ((d: DocData) => saveDoc(ctx.userId, d)))(doc);
  const credits = results.reduce((s, r) => s + r.credits, 0);
  return {
    artifact: { id: ctx.newId(), kind: 'doc', title: doc.title, doc, ...(officeId ? { officeId } : {}) },
    result: { tool: 'squad', ok: true, summary: squadSummary(results, failed, doc.title, credits) },
    needsFollowUp: true,
    ...(failed.length ? { error: failed.map((f) => `${squadAgent(f.agent)?.name[lang] ?? f.agent}: ${squadMessage(f.error, lang)}`).join(' ') } : {}),
  };
}

/** Texto que o item do agente no menu "+" põe na caixa (o servidor reconhece "Esquadrão de Marketing · Nome: pedido"). */
export function squadAgentFill(lang: SquadLang, agentName: string): string {
  return `${SQUAD_NAME[lang]} · ${agentName}: `;
}

export function squadActionLabel(_action: MarketingSquadAction): string {
  return squadProgressLabel(squadUiLang(), null);
}
