// @vitest-environment node
//
// Regressões do Painel Criativo / hub /agents (2026-12-07, "Deixe tudo pronto para lançar"):
//  1. Hub /agents inteiro 500 "job_create_failed": agentRuntime inseria `correlation_id`, coluna que não existe
//     em agent_jobs. E o reembolso nunca devolvia o saldo (insert com balance_after null).
//  2. agent-image-editor (e opusclip/short-video/pdf-creator) só usavam o gateway da Lovable, sem chave em produção.
//  3. creative_assets_tool_check recusava design/emo/groq_*/transcribe_audio (insert falhava em silêncio).
//  4. Shorts cobrava 3 créditos com roteiro vazio e deixava o asset "processing" para sempre; capa só via Lovable.
//  5. Imagem do Painel Criativo ia direto ao OpenRouter: agora GPU própria (FLUX) primeiro, como o Vertal Imagem.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  AGENT_JOB_COLUMNS,
  agentRefundKey,
  buildAgentJobInsert,
  chargedFromDebit,
  refundAgentJob,
} from '../../supabase/functions/_shared/agentJobRow';
import {
  CREATIVE_OWN_MAX_MS,
  creativeOwnSize,
  generateCreativeImage,
  hostCreativeImage,
  shapeFromSize,
} from '../../supabase/functions/_shared/creativeImageGen';
import { SHORTS_MIN_SCRIPT_CHARS, shortsOutcome } from '../../supabase/functions/_shared/shortsOutcome';
import { CHAT_IMAGE_ENDPOINT } from '../../supabase/functions/_shared/chatImage';
import { TOOL_REQUESTS } from '@/components/creative/toolRequests';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');

const OWN = 'https://own-image.example.modal.run';
const gpuCfg = JSON.stringify({ VERTAL_OWN_IMAGE_URL: OWN, VERTAL_OWN_IMAGE_TOKEN: 'tok' });
const JPG = 'data:image/jpeg;base64,/9j/4AAQ';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const res = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('hub /agents: linha de agent_jobs', () => {
  it('só usa colunas que existem em agent_jobs (sem correlation_id)', () => {
    const row = buildAgentJobInsert({ userId: 'u', agentSlug: 'chat-agent', input: { prompt: 'oi' }, requestId: 'r' });
    expect(Object.keys(row)).not.toContain('correlation_id');
    for (const k of Object.keys(row)) expect(AGENT_JOB_COLUMNS as readonly string[]).toContain(k);
    expect(row).toEqual({ user_id: 'u', agent_slug: 'chat-agent', status: 'queued', input: { prompt: 'oi' }, request_id: 'r' });
  });

  it('agentRuntime monta o insert com buildAgentJobInsert e não escreve correlation_id na tabela', () => {
    const src = read('supabase/functions/_shared/agentRuntime.ts');
    expect(src).toContain('buildAgentJobInsert(');
    const insertBlock = src.slice(src.indexOf('.from("agent_jobs")'), src.indexOf('.select("id")'));
    expect(insertBlock).not.toMatch(/correlation_id/);
    // reembolso pelo RPC atômico, não por insert cru no ledger
    expect(src).toContain('refundAgentJob(');
    expect(src).not.toMatch(/from\("credit_transactions"\)\.insert/);
  });

  it('reembolso usa execute_atomic_credit_topup, idempotente por job; nada a devolver quando não cobrou', async () => {
    const rpc = vi.fn(async (_fn: string, _args: Record<string, unknown>) => ({ data: { success: true } as unknown, error: null }));
    const ok = await refundAgentJob({ rpc }, { userId: 'u', agentSlug: 'image-editor', jobId: 'j1', charged: 3, error: 'x' });
    expect(ok).toEqual({ refunded: true, amount: 3 });
    expect(rpc).toHaveBeenCalledWith('execute_atomic_credit_topup', expect.objectContaining({
      _user_id: 'u', _amount: 3, _idempotency_key: agentRefundKey('j1'), _category: 'agent_refund',
    }));
    const rpc0 = vi.fn(async (_fn: string, _args: Record<string, unknown>) => ({ data: null as unknown, error: null }));
    expect(await refundAgentJob({ rpc: rpc0 }, { userId: 'u', agentSlug: 'a', jobId: 'j', charged: 0 })).toEqual({ refunded: true, amount: 0 });
    expect(rpc0).not.toHaveBeenCalled();
    const bad = await refundAgentJob({ rpc: async (_fn: string, _args: Record<string, unknown>) => ({ data: null as unknown, error: { message: 'boom' } }) }, { userId: 'u', agentSlug: 'a', jobId: 'j', charged: 2 });
    expect(bad).toEqual({ refunded: false, amount: 2, error: 'boom' });
  });

  it('admin (débito pulado) não conta como cobrado; usuário comum sim', () => {
    expect(chargedFromDebit({ success: true, charged: false }, 3)).toBe(0);
    expect(chargedFromDebit(null, 3)).toBe(0);
    expect(chargedFromDebit({ success: true, balance_after: 7 }, 3)).toBe(3);
  });
});

describe('agentes sem o gateway da Lovable', () => {
  it.each(['agent-image-editor', 'agent-opusclip', 'agent-short-video', 'agent-pdf-creator'])('%s não depende de LOVABLE_API_KEY', (fn) => {
    const src = read(`supabase/functions/${fn}/index.ts`);
    expect(src).not.toMatch(/ai\.gateway\.lovable\.dev/);
    expect(src).not.toMatch(/LOVABLE_API_KEY/);
  });

  it('creative-image (reexecução do histórico) e a capa dos Shorts também não', () => {
    expect(read('supabase/functions/creative-image/index.ts')).not.toMatch(/ai\.gateway\.lovable\.dev/);
    const video = read('supabase/functions/creative-video/index.ts');
    expect(video).toContain('generateCreativeImage(');
    expect(video).not.toMatch(/Thumbnail[\s\S]{0,400}ai\.gateway\.lovable\.dev/);
  });
});

describe('imagem criativa: FLUX próprio → OpenRouter', () => {
  it('formato pelo tamanho pedido', () => {
    expect(shapeFromSize('1024x1792')).toBe('portrait');
    expect(shapeFromSize('1792x1024')).toBe('landscape');
    expect(shapeFromSize('1024x1024')).toBe('square');
    expect(shapeFromSize(undefined)).toBe('square');
    expect(creativeOwnSize('square')).toEqual({ width: 1024, height: 1024 });
    expect(creativeOwnSize('portrait').height).toBeGreaterThan(creativeOwnSize('portrait').width);
  });

  it('usa a GPU própria primeiro, com o tamanho do painel', async () => {
    const f = vi.fn(async () => res(200, { image: JPG }));
    const out = await generateCreativeImage('gato', { VERTAL_GPU_CONFIG: gpuCfg, OPENROUTER_API_KEY: 'or' }, { fetchImpl: f as unknown as typeof fetch });
    expect(out.image?.provider).toBe('own');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${OWN}/generate`);
    expect(JSON.parse(String(init.body))).toMatchObject({ prompt: 'gato', width: 1024, height: 1024 });
  });

  it('cai para o OpenRouter quando a GPU própria falha', async () => {
    const f = vi.fn(async (url: string) =>
      String(url).startsWith(OWN) ? res(503, {}) : res(200, { choices: [{ message: { images: [{ image_url: { url: PNG } }] } }] }));
    const out = await generateCreativeImage('gato', { VERTAL_GPU_CONFIG: gpuCfg, OPENROUTER_API_KEY: 'or' }, { fetchImpl: f as unknown as typeof fetch });
    expect(out.image?.provider).toBe('openrouter');
    expect(f.mock.calls.map((c) => c[0])).toEqual([`${OWN}/generate`, CHAT_IMAGE_ENDPOINT]);
  });

  it('teto da GPU própria no painel = o do Vertal Imagem (70 s)', () => {
    expect(CREATIVE_OWN_MAX_MS).toBe(70_000);
  });

  it('guarda data URL em public-assets/<user>/<pasta>/ e devolve o link público', async () => {
    const upload = vi.fn(async (_p: string, _b: Uint8Array, _o: { contentType: string; upsert: boolean }) => ({ error: null }));
    const bucket = { upload, getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn/${p}` } }) };
    const url = await hostCreativeImage(bucket, PNG, { userId: 'u1', folder: 'design', id: 'x' });
    expect(url).toBe('https://cdn/u1/design/x.png');
    expect(upload.mock.calls[0][0]).toBe('u1/design/x.png');
    const failing = { upload: async (_p: string, _b: Uint8Array, _o: { contentType: string; upsert: boolean }) => ({ error: { message: 'no' } }), getPublicUrl: bucket.getPublicUrl };
    expect(await hostCreativeImage(failing, PNG, { userId: 'u1', folder: 'design' })).toBeNull();
  });

  it('o Painel Criativo marca source "creative_panel" e o creative-router desvia para o FLUX', () => {
    expect(TOOL_REQUESTS.nano_banana('gato', {}).body).toMatchObject({ tool: 'image', metadata: { source: 'creative_panel' } });
    const router = read('supabase/functions/creative-router/index.ts');
    expect(router).toMatch(/metadata\?\.source === "creative_panel"\) return await handlePanelImage/);
  });

  it('Estúdio de Design hospeda as variações em vez de devolver data URL', () => {
    const src = read('supabase/functions/creative-design/index.ts');
    expect(src).toContain('hostCreativeImage(');
    expect(src).toMatch(/folder: "design"/);
  });
});

describe('Shorts', () => {
  it('roteiro vazio ou curto demais = falha', () => {
    expect(shortsOutcome('')).toEqual({ ok: false, error: 'script_generation_failed' });
    expect(shortsOutcome('   ')).toMatchObject({ ok: false });
    expect(shortsOutcome(null)).toMatchObject({ ok: false });
    expect(shortsOutcome('x'.repeat(SHORTS_MIN_SCRIPT_CHARS))).toMatchObject({ ok: true });
  });

  it('creative-video responde 502 com roteiro vazio (reembolso automático) e nunca deixa Shorts em "processing"', () => {
    const src = read('supabase/functions/creative-video/index.ts');
    const shorts = src.slice(src.indexOf('const tool = "shorts"'), src.indexOf('function j('));
    expect(shorts).toMatch(/return j\(502, \{ error: outcome\.error \}\)/);
    expect(shorts).not.toMatch(/status: "processing"/);
    expect(src).toContain('withRefundOnFailure(');
  });
});

describe('creative_assets_tool_check', () => {
  const mig = read('supabase/migrations/20261207200500_creative_assets_tool_check_widen.sql');
  const allowed = [...mig.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);

  it('é aditiva: mantém todos os valores de antes', () => {
    for (const t of ['chat', 'nano_banana', 'downloader', 'clips', 'avatar', 'shorts', 'music', 'ebook', 'video_studio']) {
      expect(allowed).toContain(t);
    }
    expect(mig).not.toMatch(/\bdelete\b|\bupdate\b|drop\s+table/i);
  });

  it('aceita toda ferramenta que as edge functions gravam em creative_assets', () => {
    const fnDir = path.join(root, 'supabase/functions');
    const used = new Set<string>();
    for (const d of readdirSync(fnDir)) {
      let src = '';
      try { src = readFileSync(path.join(fnDir, d, 'index.ts'), 'utf8'); } catch { continue; }
      if (!/recordAsset\(|from\("creative_assets"\)/.test(src)) continue;
      for (const m of src.matchAll(/recordAsset\([^,]+,\s*\{\s*tool:\s*"([a-z_]+)"/g)) used.add(m[1]);
      for (const m of src.matchAll(/const TOOL = "([a-z_]+)"/g)) used.add(m[1]);
      for (const m of src.matchAll(/tool:\s*"([a-z_]+)",\s*\n\s*(?:status|prompt)/g)) used.add(m[1]);
    }
    for (const t of ['design', 'emo', 'groq_transcribe', 'groq_chat', 'transcribe_audio']) used.add(t);
    for (const t of used) expect(allowed, `tool "${t}" fora do CHECK`).toContain(t);
  });
});

describe('trigger de status de creative_assets', () => {
  it('nunca bloqueia o update (a tabela settings não existe em produção)', () => {
    const sql = read('supabase/migrations/20261207200600_creative_status_trigger_never_blocks.sql');
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.notify_creative_status_change\(\)/);
    expect(sql).toMatch(/to_regclass\('public\.settings'\) IS NULL/);
    expect(sql).toMatch(/EXCEPTION WHEN OTHERS/);
    expect(sql).toMatch(/SET search_path/);
    expect(sql).not.toMatch(/\bdrop\b|\bdelete\b|\bupdate\s+public\./i);
  });
});
