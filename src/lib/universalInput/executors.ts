/**
 * Adaptadores dos conectores "auto" (UNIVERSAL_INPUT). Cada um chama a função de servidor que o Painel Criativo já
 * usa, com o mesmo corpo, os mesmos créditos e o mesmo histórico (creative_assets / agent_jobs). Nenhuma
 * integração nova, nenhuma demonstração: se a função falhar, o erro vira ConnectorError e o orquestrador tenta a
 * alternativa ou mostra uma mensagem simples ao cliente.
 */
import { ConnectorError, type ConnectorErrorCode, type Executor } from './orchestrator';
import type { StepOutput } from './types';
import { isImageUrl } from '@/lib/agents/agentOutput';
import type { ProbeResults } from './connectors';

export type InvokeFn = (
  fn: string,
  options: { body: unknown; headers?: Record<string, string> },
) => Promise<{ data: unknown; error: unknown }>;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** Lê o código de erro do corpo da resposta (supabase-js esconde o corpo de respostas não-2xx em error.context). */
async function errorInfo(error: unknown): Promise<{ status?: number; code: string }> {
  const ctx = (error as { context?: Response } | null)?.context;
  let status: number | undefined;
  let code = '';
  if (ctx && typeof (ctx as Response).status === 'number') {
    status = (ctx as Response).status;
    try {
      const body = (await (ctx as Response).clone().json()) as Obj;
      code = String(body?.error ?? body?.code ?? body?.message ?? '');
    } catch {
      code = '';
    }
  }
  if (!code) code = error instanceof Error ? error.message : String(error ?? '');
  return { status, code };
}

export function classify(status: number | undefined, code: string): ConnectorErrorCode {
  const c = code.toLowerCase();
  if (status === 402 || /insufficient|deduction_failed|sem cr[eé]dito|no credits|cr[eé]ditos insuficientes/.test(c)) return 'insufficient_credits';
  if (status === 429 || /rate|too many|limit/.test(c)) return 'rate_limited';
  if (status === 400 || status === 422 || /invalid|missing_prompt|vazio/.test(c)) return 'invalid_input';
  if (status === 404 || status === 503 || /not_configured|not configured|unavailable|not found|agent_planned|agent_disabled/.test(c)) return 'unavailable';
  return 'failed';
}

async function call(invoke: InvokeFn, fn: string, body: unknown, headers?: Record<string, string>): Promise<Obj> {
  let res: { data: unknown; error: unknown };
  try {
    res = await invoke(fn, { body, headers });
  } catch (e) {
    throw new ConnectorError('unavailable', `${fn}: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (res.error) {
    const { status, code } = await errorInfo(res.error);
    throw new ConnectorError(classify(status, code), `${fn}: ${status ?? ''} ${code}`.trim());
  }
  if (!isObj(res.data)) throw new ConnectorError('failed', `${fn}: resposta inesperada`);
  if ((res.data as Obj).error) throw new ConnectorError(classify(undefined, String((res.data as Obj).error)), `${fn}: ${String((res.data as Obj).error)}`);
  return res.data as Obj;
}

const idem = (): Record<string, string> => ({
  'X-Idempotency-Key': typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
});

function textFromChat(data: Obj): string {
  const choices = Array.isArray(data.choices) ? data.choices : [];
  const msg = isObj(choices[0]) && isObj((choices[0] as Obj).message) ? ((choices[0] as Obj).message as Obj) : null;
  const text = typeof msg?.content === 'string' ? msg.content : typeof data.content === 'string' ? data.content : '';
  if (!text.trim()) throw new ConnectorError('failed', 'chat_json: resposta vazia');
  return text.trim();
}

/** Transforma o briefing JSON do agente de campanha em texto simples para o cliente e para os outros agentes. */
export function briefToText(brief: unknown): string {
  if (!isObj(brief)) return typeof brief === 'string' ? brief : '';
  const line = (label: string, v: unknown) => {
    if (Array.isArray(v)) return v.length ? `${label}: ${v.map(String).join('; ')}` : '';
    return typeof v === 'string' && v.trim() ? `${label}: ${v.trim()}` : '';
  };
  return [
    line('Conceito', brief.concept),
    line('Slogan', brief.tagline),
    line('Tom', brief.tone),
    line('Público', brief.audience),
    line('Canais', brief.channels),
    line('Direção visual', brief.visual_direction),
    line('Mensagens', brief.key_messages),
    line('Entregas', brief.deliverables),
  ]
    .filter(Boolean)
    .join('\n');
}

const BRIEF_PROMPT =
  'Você é o diretor criativo da Vertal. Escreva um briefing curto da campanha, no idioma do pedido, com estas linhas: ' +
  'Conceito, Slogan, Tom, Público, Canais, Direção visual (cores e estilo), Mensagens principais. Sem markdown. Pedido: ';

export interface ExecutorDeps {
  invoke: InvokeFn;
  sleep?: (ms: number) => Promise<void>;
  /** Tempo máximo esperando a música ficar pronta. */
  musicTimeoutMs?: number;
}

export function createExecutors(deps: ExecutorDeps): Record<string, Executor> {
  const { invoke } = deps;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  const chat = async (prompt: string): Promise<StepOutput> => {
    const data = await call(invoke, 'creative-router', { tool: 'chat_json', messages: [{ role: 'user', content: prompt }], temperature: 0.7, max_tokens: 1200 });
    return { text: textFromChat(data) };
  };

  const image = async (prompt: string): Promise<StepOutput> => {
    // Mesmo pedido do painel (TOOL_REQUESTS.nano_banana): GPU própria primeiro, reserva no servidor.
    const data = await call(invoke, 'creative-router', { tool: 'image', prompt, metadata: { source: 'creative_panel', origin: 'universal_input' } }, idem());
    const url = data.image_url;
    if (!isImageUrl(url)) throw new ConnectorError('failed', 'image: sem image_url');
    return { images: [url as string], creditsCharged: 1 };
  };

  const design = async (prompt: string, format: string, tier: 'simple' | 'premium'): Promise<StepOutput> => {
    const data = await call(invoke, 'creative-design', { prompt: prompt.slice(0, 1000), format, tier }, idem());
    const images = (Array.isArray(data.images) ? data.images : [])
      .map((i) => (isObj(i) ? i.url : null))
      .filter(isImageUrl) as string[];
    if (!images.length) throw new ConnectorError('failed', 'creative-design: sem imagens');
    return { images, creditsCharged: Number(data.credits_spent ?? (tier === 'premium' ? 2 : 1)) };
  };

  return {
    content_writer: ({ prompt }) => chat(prompt),
    image_studio: ({ prompt }) => image(prompt),
    image_via_design: ({ prompt }) => design(prompt, 'post', 'simple'),
    design_premium: ({ prompt, need }) =>
      design(prompt, String(need?.options?.format ?? 'post'), need?.options?.tier === 'premium' ? 'premium' : 'simple'),
    design_via_image: ({ prompt }) => image(prompt),
    brand_identity: ({ prompt }) => design(prompt, 'poster', 'premium'),
    marketing_brief_agent: async ({ prompt }) => {
      const data = await call(invoke, 'agent-route', { agent: 'creative-panel', input: { prompt: prompt.slice(0, 2000), language: 'pt-BR' } });
      const out = isObj(data.output) ? data.output : data;
      const text = briefToText(out.brief) || (typeof out.raw === 'string' ? out.raw : '');
      if (!text.trim()) throw new ConnectorError('failed', 'agent-route creative-panel: briefing vazio');
      return { text, title: 'Briefing da campanha', creditsCharged: typeof data.credits_charged === 'number' ? data.credits_charged : 2 };
    },
    marketing_brief_text: async ({ prompt }) => ({ ...(await chat(BRIEF_PROMPT + prompt)), title: 'Briefing da campanha' }),
    music_ai: async ({ prompt, need }) => {
      const start = await call(invoke, 'creative-music', { action: 'generate', prompt: prompt.slice(0, 1000), instrumental: need?.options?.instrumental === true }, idem());
      const assetId = start.asset_id;
      if (typeof assetId !== 'string') throw new ConnectorError('failed', 'creative-music: sem asset_id');
      const deadline = Date.now() + (deps.musicTimeoutMs ?? 6 * 60_000);
      while (Date.now() < deadline) {
        await sleep(6000);
        const st = await call(invoke, 'creative-music', { action: 'status', asset_id: assetId });
        if (st.status === 'completed') {
          const items = (Array.isArray(st.items) ? st.items : []).filter(isObj);
          const audio = items
            .map((i) => ({ url: String(i.audio_url ?? i.audioUrl ?? ''), title: typeof i.title === 'string' ? i.title : undefined }))
            .filter((a) => /^https?:\/\//.test(a.url));
          if (!audio.length) throw new ConnectorError('failed', 'creative-music: concluída sem áudio');
          return { audio, title: typeof st.title === 'string' ? st.title : undefined, text: typeof st.lyrics === 'string' ? st.lyrics : undefined, creditsCharged: st.charged ? Number(st.cost ?? 1) : 0 };
        }
        if (st.status === 'failed') throw new ConnectorError('failed', 'creative-music: falhou (crédito devolvido pelo servidor)');
      }
      // Ainda processando: a música continua no histórico de Músicas do painel.
      throw new ConnectorError('failed', 'creative-music: tempo esgotado esperando');
    },
    video_short: async ({ prompt }) => {
      const data = await call(invoke, 'creative-video', { mode: 'shorts', prompt: prompt.slice(0, 2000), duration: 30 }, idem());
      const script = typeof data.script === 'string' ? data.script : '';
      if (!script.trim()) throw new ConnectorError('failed', 'creative-video shorts: sem roteiro');
      return { title: 'Roteiro do vídeo curto', text: script, images: isImageUrl(data.cover) ? [data.cover as string] : [], creditsCharged: 3 };
    },
    ebook_ai: async ({ prompt, need }) => {
      const data = await call(invoke, 'creative-ebook', { topic: prompt.slice(0, 1000), chapters: Number(need?.options?.chapters ?? 5) }, idem());
      const links: StepOutput['links'] = [];
      for (const [k, label] of [['doc', 'Baixar eBook'], ['download_url', 'Baixar eBook']] as const) {
        const v = data[k];
        if (typeof v === 'string' && /^https?:\/\//.test(v)) links.push({ url: v, label });
      }
      return {
        title: typeof data.title === 'string' ? data.title : 'eBook',
        text: typeof data.content === 'string' ? data.content.slice(0, 4000) : undefined,
        images: isImageUrl(data.cover) ? [data.cover as string] : [],
        links,
        creditsCharged: Number(data.credits ?? 0) || undefined,
      };
    },
  };
}

/** Verificações grátis no servidor: se falharem, a capacidade fica pendente (melhor "pendente" do que erro na hora). */
export async function runProbes(invoke: InvokeFn): Promise<ProbeResults> {
  const out: ProbeResults = {};
  const [music, video] = await Promise.allSettled([
    invoke('creative-music', { body: { action: 'config' } }),
    invoke('creative-video', { body: { action: 'capabilities' } }),
  ]);
  const ok = (r: PromiseSettledResult<{ data: unknown; error: unknown }>): Obj | null =>
    r.status === 'fulfilled' && !r.value.error && isObj(r.value.data) ? (r.value.data as Obj) : null;
  const m = ok(music);
  out.audio = m ? m.available === true : false;
  const v = ok(video);
  out.video_ai = v ? v.video_ai === true : false;
  out.avatar = v ? v.avatar === true : false;
  return out;
}
