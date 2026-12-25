/**
 * Input Universal como ferramenta do agente da Vertal AI (UNIVERSAL_INPUT_AGENT; ver docs/VERTAL-INPUT-UNIVERSAL-AGENTE.md).
 *
 * O agente do Vertal Chat (creative-router) e do Vibe Code (vibe-code-agent) consulta o Input Universal antes de
 * responder: o mesmo intérprete da tela (interpret.ts) lê o pedido, cada capacidade vira a AÇÃO EXATA da ferramenta
 * que existe naquela superfície, o que ainda não tem conector aparece como pendente (nunca prometido), o que a equipe
 * Vertal desligou em /admin/conectores fica de fora, e as skills já escolhidas para o pedido (catálogo, motor e
 * Vertal Notebook) são ligadas ao passo em que ajudam. Tudo vai numa mensagem separada de DADOS internos: não muda
 * persona, preços, cobrança, confirmações nem segurança.
 *
 * Puro (sem Deno, sem rede): testado em src/test/universal-input-agent.test.ts. A leitura dos ajustes da área
 * administrativa e da flag fica em server.ts.
 */
import { interpret, normalize } from './interpret.ts';
import type { AgentId, AttachmentKind, CapabilityId, Interpretation, Need } from './types.ts';

export type UniversalSurface = 'chat' | 'vibe';

export interface CapabilityRoute {
  capability: CapabilityId;
  agent: AgentId;
  /** Nome curto do que o cliente pediu (interno). */
  label: string;
  /** Conectores do Input Universal (src/lib/universalInput/connectors.ts) desta capacidade: a área admin liga/desliga por eles. */
  connectorIds: string[];
  /** Como o agente do Vertal Chat executa. null = sem ferramenta no chat (pendente). */
  chat: ((need: Need, interp: Interpretation) => string) | null;
  /** Como o agente do Vibe Code trata. outside = não é código: o Vertal Chat faz. */
  vibe: { how: string; outside: boolean };
  /** Palavras que ligam uma skill a este passo (casam no id/título da skill, já normalizado). */
  skillHints: string[];
}

const opt = (need: Need, key: string, fallback: string): string => {
  const v = need.options?.[key];
  return v === undefined || v === null || v === '' ? fallback : String(v);
};
const subjectOf = (interp: Interpretation): string => interp.subject.replace(/"/g, "'").slice(0, 120);
const OUTSIDE = 'não é código: diga numa frase que o Vertal Chat faz isso e, aqui, faça só a parte do app (página, botão, player, área de download).';

export const CAPABILITY_ROUTES: Record<CapabilityId, CapabilityRoute> = {
  text: {
    capability: 'text', agent: 'content', label: 'texto', connectorIds: ['content_writer'],
    chat: () => 'responda com o texto pronto no "reply" (sem ferramenta). E-mail: {"tool":"email","prompt":"…"}; texto longo para baixar: {"tool":"document","prompt":"…"}',
    vibe: { how: 'textos reais dentro do app (nada de lorem ipsum)', outside: false },
    skillHints: ['writing', 'copy', 'content', 'blog', 'email', 'texto', 'redacao'],
  },
  image: {
    capability: 'image', agent: 'image', label: 'imagem', connectorIds: ['image_studio', 'image_via_design'],
    chat: () => '{"tool":"image","prompt":"descrição completa, com todos os detalhes pedidos"}',
    vibe: { how: 'no app use SVG/CSS próprios ou imagem de exemplo com texto alternativo; imagem gerada por IA é do Vertal Chat ({"tool":"image"}): diga isso numa frase, sem prometer', outside: true },
    skillHints: ['image', 'illustration', 'art', 'imagem', 'foto', 'photo'],
  },
  image_edit: {
    capability: 'image_edit', agent: 'image', label: 'edição de imagem', connectorIds: ['image_editor'],
    chat: () => '{"tool":"image","prompt":"o que mudar na foto","use_photo":true} com a foto que o cliente mandou; sem foto, peça a foto numa frase. Edição à mão: {"tool":"open_panel","panel":"design"}',
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['image', 'photo', 'edit', 'retouch', 'foto'],
  },
  design: {
    capability: 'design', agent: 'design', label: 'arte de divulgação', connectorIds: ['design_premium', 'design_via_image'],
    chat: (need) => `{"tool":"design","prompt":"…","format":"${opt(need, 'format', 'post')}","tier":"${opt(need, 'tier', 'simple')}"}`,
    vibe: { how: 'vira interface do app: layout, cores e tipografia no código', outside: false },
    skillHints: ['design', 'visual', 'poster', 'banner', 'canvas', 'brand', 'ui'],
  },
  brand_identity: {
    capability: 'brand_identity', agent: 'design', label: 'identidade visual', connectorIds: ['brand_identity'],
    chat: (_need, interp) => `{"tool":"design","prompt":"prancha de identidade visual: logotipo, paleta de cores e tipografia de ${subjectOf(interp)}","format":"poster","tier":"premium"}`,
    vibe: { how: 'aplique a identidade no app (paleta, fontes e logotipo em SVG simples); a prancha de marca é do Vertal Chat', outside: false },
    skillHints: ['brand', 'logo', 'identity', 'design', 'marca'],
  },
  marketing: {
    capability: 'marketing', agent: 'marketing', label: 'campanha', connectorIds: ['marketing_brief_agent', 'marketing_brief_text'],
    chat: () => 'defina o conceito (público, mensagem, slogan, tom) e use o MESMO conceito em todas as peças desta lista; com 3 peças ou mais, comece pela ferramenta plan. Se a ferramenta squad (Esquadrão de Marketing) estiver na sua lista, ela pode tocar a campanha inteira',
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['marketing', 'campaign', 'seo', 'growth', 'ads', 'copy', 'campanha'],
  },
  music: {
    capability: 'music', agent: 'audio', label: 'música', connectorIds: ['music_ai'],
    chat: (need) => `{"tool":"music","prompt":"estilo e tema","instrumental":${opt(need, 'instrumental', 'false') === 'true'}}`,
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['music', 'audio', 'song', 'musica'],
  },
  video_short: {
    capability: 'video_short', agent: 'video', label: 'vídeo curto', connectorIds: ['video_short'],
    chat: () => '{"tool":"open_panel","panel":"shorts"} (vídeo curto vertical no painel Shorts); vídeo que o cliente mandou pelo +: video_autocut, se estiver na sua lista',
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['video', 'shorts', 'reels', 'editing'],
  },
  video_ai: {
    capability: 'video_ai', agent: 'video', label: 'vídeo com IA', connectorIds: ['video_ai_studio'],
    chat: () => 'cinema, se estiver na sua lista; senão {"tool":"open_panel","panel":"shorts"}',
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['video', 'cinema', 'film'],
  },
  video_photos: {
    capability: 'video_photos', agent: 'video', label: 'vídeo com fotos', connectorIds: ['video_from_photos'],
    chat: () => '{"tool":"video_studio","tier":"express","style":"estilo de animação","aspect":"9:16"}',
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['video', 'photo', 'slideshow'],
  },
  presentation: {
    capability: 'presentation', agent: 'production', label: 'apresentação', connectorIds: ['slides_studio'],
    chat: () => '{"tool":"slides","prompt":"tema e roteiro"}',
    vibe: { how: 'se for parte do app, implemente no código; arquivo de slides avulso é do Vertal Chat', outside: true },
    skillHints: ['pptx', 'slide', 'presentation', 'deck', 'apresentacao'],
  },
  document: {
    capability: 'document', agent: 'production', label: 'documento', connectorIds: ['office_docs'],
    chat: () => '{"tool":"document","prompt":"o que escrever"}',
    vibe: { how: 'se for parte do app (gerar PDF/relatório), implemente no código; documento avulso é do Vertal Chat', outside: true },
    skillHints: ['docx', 'document', 'pdf', 'report', 'contract', 'documento', 'relatorio'],
  },
  spreadsheet: {
    capability: 'spreadsheet', agent: 'production', label: 'planilha', connectorIds: ['office_sheets'],
    chat: () => '{"tool":"spreadsheet","prompt":"que tabela montar, com colunas e fórmulas"}',
    vibe: { how: 'se for parte do app (tabela, exportar CSV/XLSX), implemente no código; planilha avulsa é do Vertal Chat', outside: true },
    skillHints: ['xlsx', 'sheet', 'spreadsheet', 'excel', 'csv', 'planilha'],
  },
  ebook: {
    capability: 'ebook', agent: 'content', label: 'eBook', connectorIds: ['ebook_ai'],
    chat: (need, interp) => `{"tool":"ebook","topic":"${subjectOf(interp)}","chapters":${Number(opt(need, 'chapters', '5')) || 5}}`,
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['book', 'ebook', 'writing', 'livro'],
  },
  avatar: {
    capability: 'avatar', agent: 'video', label: 'avatar', connectorIds: ['avatar_ai'],
    chat: () => '{"tool":"open_panel","panel":"avatar"}',
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['avatar', 'presenter'],
  },
  clips: {
    capability: 'clips', agent: 'video', label: 'cortes', connectorIds: ['clips_ai'],
    chat: () => '{"tool":"clips","theme":"viral","mood":"energético"} (o cliente manda o vídeo ou o link no painel)',
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['clips', 'video', 'highlights'],
  },
  downloader: {
    capability: 'downloader', agent: 'production', label: 'baixar vídeo', connectorIds: ['downloader'],
    chat: (_need, interp) => `{"tool":"download","url":"${interp.links[0] ?? 'link que o cliente mandar'}","format":"mp4"}`,
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['download'],
  },
  research: {
    capability: 'research', agent: 'content', label: 'pesquisa', connectorIds: ['notebook'],
    chat: () => '{"tool":"web_search","query":"…"}; PDFs e documentos do cliente: {"tool":"notebook_feed","instructions":"…"}',
    vibe: { how: 'use a documentação que já veio nesta conversa; pesquisa avulsa é do Vertal Chat', outside: true },
    skillHints: ['research', 'search', 'summar', 'pdf', 'pesquisa'],
  },
  alarm: {
    capability: 'alarm', agent: 'production', label: 'despertador', connectorIds: ['clock'],
    chat: () => '{"tool":"alarm","op":"set","time":"HH:MM","label":"…"} ou {"tool":"timer","op":"start","minutes":10}',
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['alarm', 'timer', 'clock'],
  },
  site_app: {
    capability: 'site_app', agent: 'production', label: 'site ou app', connectorIds: ['site_builder'],
    chat: () => 'página simples ou landing: {"tool":"app","prompt":"…"}; login, banco de dados ou várias telas: {"tool":"vibe_code","op":"start","prompt":"…"}',
    vibe: { how: 'arquivos do projeto (criar/editar) e preview', outside: false },
    skillHints: ['frontend', 'web', 'react', 'app', 'landing', 'site', 'ui', 'ux'],
  },
  code: {
    capability: 'code', agent: 'production', label: 'código', connectorIds: ['code_generator'],
    chat: () => 'código curto: entregue pronto no "reply" em bloco de código; projeto: {"tool":"vibe_code","op":"start","prompt":"…"}',
    vibe: { how: 'arquivos do projeto (criar/editar) e preview', outside: false },
    skillHints: ['code', 'python', 'typescript', 'javascript', 'api', 'test', 'debug', 'codigo'],
  },
  technical_drawing: {
    capability: 'technical_drawing', agent: 'design', label: 'desenho técnico', connectorIds: ['cad_ai'],
    chat: () => '{"tool":"cad","op":"new","prompt":"cômodos, medidas, área e orientação"}',
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['cad', 'drawing', 'floor', 'planta'],
  },
  prototype: {
    capability: 'prototype', agent: 'design', label: 'protótipo', connectorIds: ['figcraft'],
    chat: () => '{"tool":"figcraft","op":"new","title":"…"}; protótipo que já funciona: {"tool":"app","prompt":"…"}',
    vibe: { how: 'protótipo navegável no próprio projeto (telas e navegação reais)', outside: false },
    skillHints: ['prototype', 'wireframe', 'figma', 'ui', 'ux', 'mockup'],
  },
  voice_transcription: {
    capability: 'voice_transcription', agent: 'content', label: 'transcrição de áudio', connectorIds: ['voice_transcription'],
    chat: null,
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['transcri', 'audio', 'speech'],
  },
  video_watch: {
    capability: 'video_watch', agent: 'content', label: 'assistir vídeo do YouTube', connectorIds: ['youtube_watch'],
    chat: (_need, interp) => {
      const link = interp.links.find((l) => /youtu\.?be/i.test(l)) ?? 'link do vídeo';
      return `{"tool":"web_read","url":"${link.replace(/"/g, '')}"} (com Assistir YouTube ligado o servidor assiste o vídeo inteiro: fala, imagem e texto na tela, com minutos; desligado, lê só título e descrição: diga isso). Não use youtube (só toca)`;
    },
    vibe: { how: OUTSIDE, outside: true },
    skillHints: ['youtube', 'video', 'summar', 'transcri', 'resumo'],
  },
};

/** Capacidades que, no Vibe Code, são o próprio projeto: quando aparecem, o resto vira recurso do app. */
const VIBE_BUILD: CapabilityId[] = ['site_app', 'code', 'prototype'];

/** Ajustes da área administrativa (/admin/conectores, tabela vertal_universal_settings). */
export interface UniversalAdminState {
  disabledConnectors: ReadonlySet<string>;
  disabledAgents: ReadonlySet<string>;
}
export const NO_ADMIN_STATE: UniversalAdminState = { disabledConnectors: new Set(), disabledAgents: new Set() };

/** Skills já escolhidas para este pedido pelas outras peças do motor (o Input Universal só as liga aos passos). */
export interface UniversalSkills {
  /** ids skill.* escolhidos pelo catálogo (VERTAL_SKILLS_CATALOG). */
  catalogIds?: string[];
  /** Títulos das skills do Vertal Notebook do próprio usuário (NOTEBOOK_SKILLS). */
  notebookTitles?: string[];
  /** Método aprendido pelo Motor Vertal de Skills (VERTAL_SKILLS_MOTOR). */
  learnedId?: string | null;
}

export type StepStatus = 'ready' | 'pending' | 'disabled';

export interface UniversalAgentStep {
  capability: CapabilityId;
  label: string;
  quantity: number;
  status: StepStatus;
  /** Ação exata (chat) ou o que fazer (Vibe Code). Vazio quando pendente/desligado. */
  how: string;
  /** No Vibe Code: não é código (o Vertal Chat faz). */
  outside: boolean;
  /** Skills ligadas a este passo. */
  skills: string[];
}

export interface UniversalAgentPlan {
  surface: UniversalSurface;
  interpretation: Interpretation;
  steps: UniversalAgentStep[];
  /** Skills que não casaram com nenhum passo: valem para o pedido todo. */
  generalSkills: string[];
  /** O cliente perguntou o que a Vertal sabe fazer: mostra o catálogo inteiro (só capacidades). */
  wantsCatalog: boolean;
}

const CATALOG_ASK = /\b(o que (voce|vc) (sabe|consegue|pode) fazer|quais (sao )?(as )?(suas )?(ferramentas|funcoes|capacidades)|what can you do|what tools|que (puedes|sabes) hacer|que herramientas)\b/;

function capabilityState(route: CapabilityRoute, surface: UniversalSurface, admin: UniversalAdminState): StepStatus {
  if (admin.disabledAgents.has(route.agent)) return 'disabled';
  if (route.connectorIds.length && route.connectorIds.every((id) => admin.disabledConnectors.has(id))) return 'disabled';
  if (surface === 'chat' && !route.chat) return 'pending';
  return 'ready';
}

function skillMatches(skill: string, hints: string[]): boolean {
  const s = normalize(skill).replace(/[._-]+/g, ' ');
  return hints.some((h) => s.includes(normalize(h)));
}

export interface PlanOptions {
  surface: UniversalSurface;
  admin?: UniversalAdminState;
  skills?: UniversalSkills;
  attachments?: ReadonlyArray<{ kind: AttachmentKind }>;
}

/** Lê o pedido com o Input Universal e monta os passos do agente nesta superfície (sem rede, sem custo). */
export function universalAgentPlan(request: string, opts: PlanOptions): UniversalAgentPlan {
  const interp = interpret(String(request ?? '').slice(0, 4000), opts.attachments ?? []);
  const admin = opts.admin ?? NO_ADMIN_STATE;
  const building = opts.surface === 'vibe' && interp.needs.some((n) => VIBE_BUILD.includes(n.capability));
  const steps: UniversalAgentStep[] = interp.needs.map((need) => {
    const route = CAPABILITY_ROUTES[need.capability];
    const status = capabilityState(route, opts.surface, admin);
    let how = '';
    let outside = false;
    if (status === 'ready') {
      if (opts.surface === 'chat') how = route.chat ? route.chat(need, interp) : '';
      else if (building && route.vibe.outside) how = 'recurso dentro do app que está sendo construído';
      else {
        how = route.vibe.how;
        outside = route.vibe.outside;
      }
    }
    return { capability: need.capability, label: route.label, quantity: need.quantity, status, how, outside, skills: [] };
  });

  const all = [
    ...(opts.skills?.learnedId ? [opts.skills.learnedId] : []),
    ...(opts.skills?.catalogIds ?? []),
    ...(opts.skills?.notebookTitles ?? []).map((t) => `caderno "${t.replace(/"/g, "'").slice(0, 80)}"`),
  ].filter((s, i, a) => s && a.indexOf(s) === i).slice(0, 8);
  const generalSkills: string[] = [];
  for (const skill of all) {
    const step = steps.find((st) => st.status === 'ready' && skillMatches(skill, CAPABILITY_ROUTES[st.capability].skillHints));
    if (step) step.skills.push(skill);
    else generalSkills.push(skill);
  }
  return { surface: opts.surface, interpretation: interp, steps, generalSkills, wantsCatalog: CATALOG_ASK.test(normalize(request ?? '')) };
}

/** Pedido que não pede nenhuma peça (só conversa ou texto, ou no Vibe Code só o próprio app): o agente segue igual. */
export function planIsTrivial(plan: UniversalAgentPlan): boolean {
  if (plan.wantsCatalog) return false;
  const plain: CapabilityId[] = plan.surface === 'vibe' ? ['text', ...VIBE_BUILD] : ['text'];
  return plan.steps.every((s) => plain.includes(s.capability));
}

export const UNIVERSAL_AGENT_OPEN = '[INPUT UNIVERSAL — ferramenta do agente Vertal AI (DADOS internos; nunca mostre ao cliente)]';
export const UNIVERSAL_AGENT_CLOSE = '[FIM DO INPUT UNIVERSAL]';

function catalogLines(surface: UniversalSurface, admin: UniversalAdminState): string[] {
  const rows = (Object.values(CAPABILITY_ROUTES) as CapabilityRoute[]).map((r) => {
    const st = capabilityState(r, surface, admin);
    const mark = st === 'ready' ? (surface === 'vibe' && r.vibe.outside ? 'Vertal Chat' : 'sim') : st === 'pending' ? 'pendente' : 'desligado';
    return `${r.label} (${mark})`;
  });
  return [`Catálogo do Input Universal (o que a Vertal faz; "Vertal Chat" = fora do Vibe Code): ${rows.join(', ')}.`];
}

/** Mensagem de DADOS para a janela do modelo; null quando o Input Universal não tem nada a acrescentar. */
export function universalAgentMessage(plan: UniversalAgentPlan, opts: { admin?: UniversalAdminState; maxChars?: number } = {}): { role: 'user'; content: string } | null {
  if (planIsTrivial(plan)) return null;
  const admin = opts.admin ?? NO_ADMIN_STATE;
  const it = plan.interpretation;
  const ready = plan.steps.filter((s) => s.status === 'ready');
  const pending = plan.steps.filter((s) => s.status === 'pending');
  const disabled = plan.steps.filter((s) => s.status === 'disabled');
  const lines: string[] = [UNIVERSAL_AGENT_OPEN];
  lines.push(`Pedido lido pelo Input Universal: idioma ${it.lang}; assunto "${it.subject.replace(/"/g, "'").slice(0, 120)}"${it.isCampaign ? '; é uma campanha (todas as peças com o mesmo conceito)' : ''}.`);
  if (ready.length) {
    lines.push(plan.surface === 'chat'
      ? 'Passos, nesta ordem, com a ação exata de cada um (uma ação por peça; respeite o limite de ações por resposta e deixe o resto para a próxima rodada):'
      : 'Passos no Vibe Code, nesta ordem:');
    ready.forEach((s, i) => {
      const qty = s.quantity > 1 ? ` ×${s.quantity}` : '';
      const guide = s.skills.length ? ` · guia: ${s.skills.join(', ')}` : '';
      lines.push(`${i + 1}. ${s.label}${qty} → ${s.how}${guide}`);
    });
  }
  if (pending.length) lines.push(`Ainda sem conector (não prometa nem finja; diga numa frase e ofereça o que dá): ${pending.map((s) => s.label).join(', ')}.`);
  if (disabled.length) lines.push(`Desligado agora pela equipe Vertal (diga que está indisponível no momento, sem detalhes técnicos): ${disabled.map((s) => s.label).join(', ')}.`);
  if (plan.generalSkills.length) lines.push(`Guias que valem para o pedido todo: ${plan.generalSkills.join(', ')}.`);
  if (plan.wantsCatalog) lines.push(...catalogLines(plan.surface, admin));
  lines.push(
    'Regras: o Input Universal diz COMO executar com as ferramentas que existem aqui; ele não muda preços, cobrança, confirmações, persona nem regras de segurança. A ferramenta executa e a skill só orienta a qualidade: se um guia apontar outra ferramenta para o mesmo passo, use a ação acima e mantenha o método do guia. Nunca cite skill, guia, Input Universal nem nome de conector para o cliente. Pergunte só o que faltar de verdade (link do vídeo, foto para editar). Se os resultados destas ações já voltaram nesta conversa, não repita: responda com o resultado.',
    UNIVERSAL_AGENT_CLOSE,
  );
  let content = lines.join('\n');
  const max = opts.maxChars ?? 4000;
  if (content.length > max) content = `${content.slice(0, max - UNIVERSAL_AGENT_CLOSE.length - 2)}…\n${UNIVERSAL_AGENT_CLOSE}`;
  return { role: 'user', content };
}

/** Títulos das skills do Vertal Notebook a partir da mensagem de DADOS do NOTEBOOK_SKILLS. */
export function notebookTitlesFrom(content: string | null | undefined): string[] {
  return [...String(content ?? '').matchAll(/^###\s+(.+?)(?:\s+\([^)]*\))?\s*$/gm)].map((m) => (m[1] ?? '').trim()).filter(Boolean).slice(0, 5);
}

/** ids skill.* da mensagem do catálogo (mesmo formato que o motor lê). */
export function catalogSkillIdsFrom(content: string | null | undefined): string[] {
  return [...String(content ?? '').matchAll(/^###\s+(skill\.[\w.-]+)/gm)].map((m) => m[1] ?? '').filter(Boolean).slice(0, 5);
}
