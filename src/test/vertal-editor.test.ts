// VERTAL_EDITOR — regras puras do Vertal AI Editor (o "Opus" da Vertal): receita, pedido, ids assinados, rotas, chat.
import { describe, expect, it } from 'vitest';
import {
  cleanRecipe, editJobPrefix, editorApiEnabledFor, enginePausedText, inputPathOk, mergeRecipe, parseEditRequest, parseEditorChatFields,
  proposedCredits, publicVariants, signEditJob, usesEditor, validRecipeName, variantCount, variantPath, verifyEditJob,
} from '../../supabase/functions/_shared/vertalEditor/editor';
import { parseVertalAutocutAction, vertalAutocutToolPrompt, wantsVertalAutocut } from '../../supabase/functions/_shared/vertalAutocut/autocutChat';

const OWNER = '5441b397-7be8-44fc-87e8-8057fdb79a0e';

describe('Vertal AI Editor · receita', () => {
  it('limpa valores e aceita campos soltos', () => {
    const r = cleanRecipe({ format: '1:1', captions: 'karaoke', hook: 'alerta', numbers: 'sim', broll: true, pace: 'rápido', zoom: 9, variants: 7, color: 'neon', junk: 1 });
    expect(r).toEqual({ format: '1:1', captions: { style: 'karaoke' }, hook: { enabled: true, template: 'alerta' }, numbers: true, broll: { enabled: true }, pace: 'rapido', zoom: 1.3, variants: 3 });
    expect(cleanRecipe({ captions: false }).captions?.style).toBe('none');
    expect(cleanRecipe({ hook: { text: 'oi {\\b1}\nmundo' } }).hook?.text).toBe('oi b1 mundo');
    expect(cleanRecipe(null)).toEqual({});
  });

  it('receita salva + pedido: o pedido vence, objetos se juntam', () => {
    const m = mergeRecipe({ format: '9:16', captions: { style: 'pop', position: 'middle' } }, { captions: { style: 'box' }, variants: 2 });
    expect(m).toEqual({ format: '9:16', captions: { style: 'box', position: 'middle' }, variants: 2 });
    expect(variantCount(m)).toBe(2);
    expect(variantCount({})).toBe(1);
  });

  it('nome de receita', () => {
    expect(validRecipeName('Meu estilo Opus')).toBe(true);
    expect(validRecipeName('Ação 2')).toBe(true);
    expect(validRecipeName('')).toBe(false);
    expect(validRecipeName('x'.repeat(41))).toBe(false);
    expect(validRecipeName('../x')).toBe(false);
  });
});

describe('Vertal AI Editor · pedido e liberação', () => {
  it('parseEditRequest junta recipe + soltos e filtra links', () => {
    const p = parseEditRequest({ recipe: { format: '16:9' }, captions: 'minimal', variants: 3, highlight: 'Pix, Vertal', end_user: 'u-1!@x',
      broll_urls: [{ url: 'http://x' }, { url: 'https://img/1.png', at_s: 4, keyword: 'loja' }], recipe_name: 'Estilo A', language: 'pt-BR' });
    expect(p.recipe).toEqual({ format: '16:9', captions: { style: 'minimal' }, variants: 3 });
    expect(p.highlight).toEqual(['Pix', 'Vertal']);
    expect(p.end_user).toBe('u-1@x');
    expect(p.broll_urls).toEqual([{ url: 'https://img/1.png', at_s: 4, keyword: 'loja' }]);
    expect(p.recipe_name).toBe('Estilo A');
    expect(p.language).toBe('pt');
  });

  it('liga por chave (features.video_edit) e desliga geral', () => {
    expect(editorApiEnabledFor({}, { id: 'k1', features: { video_edit: true } })).toBe(true);
    expect(editorApiEnabledFor({}, { id: 'k1', features: { video: true } })).toBe(false);
    expect(editorApiEnabledFor({ VERTAL_EDITOR_API_KEY_IDS: 'K1, k2' }, { id: 'k1' })).toBe(true);
    expect(editorApiEnabledFor({ VERTAL_EDITOR_API_ENABLED: 'false' }, { id: 'k1', features: { video_edit: true } })).toBe(false);
  });

  it('caminhos ficam na pasta do dono', () => {
    const p = editJobPrefix(OWNER, 'user@app', 'abc-123');
    expect(p).toBe(`${OWNER}/edits/u_user_app/abc-123`);
    expect(variantPath(p, 2)).toBe(`${p}/v2.mp4`);
    expect(inputPathOk(`${OWNER}/api-in/x.mp4`, OWNER)).toBe(true);
    expect(inputPathOk(`outro/api-in/x.mp4`, OWNER)).toBe(false);
    expect(inputPathOk(`${OWNER}/../x.mp4`, OWNER)).toBe(false);
  });
});

describe('Vertal AI Editor · id assinado e respostas', () => {
  it('assina e confere; adulterado ou outro segredo = null', async () => {
    const c = { f: 'fc-01ABCDEF1234', o: OWNER, k: 'key1', t: 'edit' as const, n: 3, p: `${OWNER}/edits/x`, c: 1 };
    const id = await signEditJob(c, 's3cr3t');
    expect(id.startsWith('ved_')).toBe(true);
    expect(await verifyEditJob(id, 's3cr3t')).toEqual(c);
    expect(await verifyEditJob(id, 'outro')).toBeNull();
    expect(await verifyEditJob(id.replace('ved_e', 'ved_f'), 's3cr3t')).toBeNull();
    expect(await verifyEditJob('ved_x', 's3cr3t')).toBeNull();
  });

  it('motor pausado, variantes públicas e preço proposto', () => {
    expect(enginePausedText(500, 'workspace is disabled: spend limit reached')).toBe(true);
    expect(enginePausedText(503, '')).toBe(true);
    expect(enginePausedText(400, 'bad')).toBe(false);
    expect(enginePausedText(404, 'modal-http: workspace ac-0RsMXWIOO0ffwKqRwTvm5i is disabled')).toBe(true);
    expect(enginePausedText(402, 'Workspace exceeded its spend limit')).toBe(true);
    expect(enginePausedText(404, 'job not found')).toBe(false);
    expect(enginePausedText(200, 'workspace is disabled')).toBe(false);
    expect(publicVariants({ variants: [{ label: 'A', duration: 35, uploaded: true, secret_path: '/out/x' }] })).toEqual([{ label: 'A', duration: 35, uploaded: true }]);
    expect(proposedCredits(0.0046)).toBe(1);
    expect(proposedCredits(0.03)).toBe(2);
  });
});

describe('Vertal AI Editor · Vertal Chat', () => {
  it('campos do editor na ação video_autocut', () => {
    const a = parseVertalAutocutAction({ tool: 'video_autocut', variants: 3, format: '1:1', caption_style: 'karaoke', hook_template: 'segredo', broll: true, recipe_name: 'Meu estilo', reference_file_id: '0b1c2d3e-aaaa' });
    expect(a.editor).toEqual({ variants: 3, format: '1:1', caption_style: 'karaoke', hook: true, hook_template: 'segredo', broll: true, recipe_name: 'Meu estilo', reference_file_id: '0b1c2d3e-aaaa' });
    expect(parseVertalAutocutAction({ tool: 'video_autocut' }).editor).toBeUndefined();
    expect(usesEditor(parseEditorChatFields({}))).toBe(false);
  });

  it('prompt e detecção', () => {
    expect(vertalAutocutToolPrompt()).toContain('VERTAL AI EDITOR');
    expect(vertalAutocutToolPrompt()).toContain('"tool":"video_autocut"');
    expect(wantsVertalAutocut('faz 3 versões desse vídeo com gancho')).toBe(true);
    expect(wantsVertalAutocut('copia o estilo deste vídeo')).toBe(true);
    expect(wantsVertalAutocut('qual a previsão do tempo')).toBe(false);
  });
});
