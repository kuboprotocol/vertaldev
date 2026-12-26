/**
 * Agentes e planejamento (UNIVERSAL_INPUT).
 *
 * O cliente não escolhe agente: cada capacidade tem um agente responsável, e o Agente Criativo coordena quando o
 * pedido forma uma entrega única (campanha). Nesse caso o Agente de Marketing faz o briefing primeiro e todos os
 * outros recebem o mesmo contexto (conceito, slogan, tom, direção visual), para o resultado sair coerente.
 */
import type { AgentId, CapabilityId, ExecutionPlan, Interpretation, Lang, Localized, Need, PlanStep } from './types';
import { connectorsFor, type ConnectorDefinition, type ConnectorOverride, type ProbeResults, resolveStatus, withOverrides, CONNECTORS } from './connectors';

export interface AgentDefinition {
  id: AgentId;
  name: Localized;
  role: Localized;
  capabilities: CapabilityId[];
}

const L = (pt: string, en: string, es: string): Localized => ({ pt, en, es });

export const AGENTS: AgentDefinition[] = [
  { id: 'creative', name: L('Agente Criativo', 'Creative agent', 'Agente Creativo'), role: L('Entende o pedido, monta o plano e junta tudo numa entrega só', 'Understands the request, builds the plan and joins everything into one delivery', 'Entiende el pedido, arma el plan y une todo en una sola entrega'), capabilities: [] },
  { id: 'marketing', name: L('Agente de Marketing', 'Marketing agent', 'Agente de Marketing'), role: L('Conceito, slogan, público e mensagens', 'Concept, tagline, audience and messages', 'Concepto, eslogan, público y mensajes'), capabilities: ['marketing'] },
  { id: 'design', name: L('Agente de Design', 'Design agent', 'Agente de Diseño'), role: L('Identidade visual e artes de divulgação', 'Brand identity and promo art', 'Identidad visual y artes de difusión'), capabilities: ['design', 'brand_identity', 'technical_drawing', 'prototype'] },
  { id: 'image', name: L('Agente de Imagem', 'Image agent', 'Agente de Imagen'), role: L('Criação e edição de imagens', 'Image creation and editing', 'Creación y edición de imágenes'), capabilities: ['image', 'image_edit'] },
  { id: 'video', name: L('Agente de Vídeo', 'Video agent', 'Agente de Video'), role: L('Vídeos curtos, vídeos com fotos, avatar e cortes', 'Short videos, photo videos, avatar and clips', 'Videos cortos, videos con fotos, avatar y cortes'), capabilities: ['video_short', 'video_ai', 'video_photos', 'avatar', 'clips'] },
  { id: 'audio', name: L('Agente de Áudio', 'Audio agent', 'Agente de Audio'), role: L('Músicas e trilhas', 'Songs and soundtracks', 'Canciones y bandas sonoras'), capabilities: ['music'] },
  { id: 'content', name: L('Agente de Conteúdo', 'Content agent', 'Agente de Contenido'), role: L('Textos, eBooks, pesquisa e transcrição', 'Copy, eBooks, research and transcription', 'Textos, eBooks, investigación y transcripción'), capabilities: ['text', 'ebook', 'research', 'voice_transcription', 'video_watch'] },
  { id: 'production', name: L('Agente de Produção', 'Production agent', 'Agente de Producción'), role: L('Apresentações, documentos, planilhas, sites e utilidades', 'Presentations, documents, spreadsheets, sites and tools', 'Presentaciones, documentos, hojas, sitios y utilidades'), capabilities: ['presentation', 'document', 'spreadsheet', 'site_app', 'code', 'downloader', 'alarm'] },
];

export function agentFor(capability: CapabilityId): AgentDefinition {
  return AGENTS.find((a) => a.capabilities.includes(capability)) ?? AGENTS[0];
}

export interface PlanContext {
  probes: ProbeResults;
  overrides?: Record<string, ConnectorOverride>;
  /** Agentes desligados na área administrativa. */
  disabledAgents?: AgentId[];
  connectors?: ConnectorDefinition[];
  now?: () => Date;
  newId?: () => string;
}

const BRIEF_STEP = 'brief';

/** Instrução que cada agente manda ao conector. O briefing entra depois, em tempo de execução (shared context). */
function stepPrompt(need: Need, interp: Interpretation, index: number, total: number): string {
  const r = interp.request;
  const which = total > 1 ? ` (${index}/${total})` : '';
  switch (need.capability) {
    case 'marketing':
      return r;
    case 'brand_identity':
      return `Prancha de identidade visual${which}: logotipo, paleta de cores e tipografia para: ${interp.subject}. Pedido do cliente: ${r}`;
    case 'design':
      return total > 1 ? `Peça ${index} de ${total}, com variação de composição. ${r}` : r;
    case 'image':
      return total > 1 ? `Imagem ${index} de ${total}, variando o ângulo e a composição. ${r}` : r;
    case 'text':
      return interp.isCampaign
        ? `Escreva os textos de divulgação (legendas para redes sociais, chamada curta e descrição) no idioma do pedido. Pedido: ${r}`
        : r;
    case 'music':
      return interp.isCampaign ? `Trilha/jingle para a campanha: ${interp.subject}. Pedido: ${r}` : r;
    case 'video_short':
      return interp.isCampaign ? `Vídeo curto vertical de divulgação: ${interp.subject}. Pedido: ${r}` : r;
    default:
      return r;
  }
}

export function buildPlan(interp: Interpretation, ctx: PlanContext): ExecutionPlan {
  const list = withOverrides(ctx.overrides ?? {}, ctx.connectors ?? CONNECTORS);
  const disabledAgents = new Set(ctx.disabledAgents ?? []);
  const steps: PlanStep[] = [];
  const pending: ExecutionPlan['pending'] = [];
  const newId = ctx.newId ?? (() => Math.random().toString(36).slice(2, 10));

  const hasBrief = interp.needs.some((n) => n.capability === 'marketing');
  for (const need of interp.needs) {
    const agent = agentFor(need.capability);
    const usable = connectorsFor(need.capability, list).filter((c) => {
      const st = resolveStatus(c, ctx.probes, ctx.overrides?.[c.id]);
      return st === 'connected' || st === 'checking';
    });
    if (!usable.length || disabledAgents.has(agent.id)) {
      pending.push({ capability: need.capability, quantity: need.quantity });
      continue;
    }
    const main = usable[0];
    // Peças "open" (abrir ferramenta) não se multiplicam: uma ferramenta aberta resolve todas.
    const total = main.mode === 'open' ? 1 : need.quantity;
    for (let i = 1; i <= total; i++) {
      const isBrief = need.capability === 'marketing';
      steps.push({
        id: isBrief ? BRIEF_STEP : `${need.capability}-${i}`,
        agent: agent.id,
        capability: need.capability,
        connectorIds: usable.filter((c) => c.mode === main.mode).map((c) => c.id),
        index: i,
        total,
        dependsOn: !isBrief && hasBrief && main.mode === 'auto' ? [BRIEF_STEP] : [],
        prompt: stepPrompt(need, interp, i, total),
        estimatedCredits: main.estimatedCredits(need),
        mode: main.mode,
      });
    }
  }
  // O briefing vem primeiro.
  steps.sort((a, b) => (a.id === BRIEF_STEP ? -1 : b.id === BRIEF_STEP ? 1 : 0));
  return {
    id: newId(),
    interpretation: interp,
    steps,
    pending,
    estimatedCredits: steps.reduce((n, s) => n + s.estimatedCredits, 0),
    createdAt: (ctx.now ?? (() => new Date()))().toISOString(),
  };
}

export function agentName(id: AgentId, lang: Lang): string {
  return (AGENTS.find((a) => a.id === id) ?? AGENTS[0]).name[lang];
}
