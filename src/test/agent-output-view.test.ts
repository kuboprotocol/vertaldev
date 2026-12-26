// @vitest-environment node
// Regressão (07/12/2026): no hub /agents o job do Chat agent terminava "succeeded" mas a página do agente não mostrava o
// texto (output.text / output.reply), e o Image Editor não mostrava a prévia da imagem (output.image_url).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { agentOutputView, isImageUrl } from '../lib/agents/agentOutput';

const IMG = 'https://sccizjlpwezsgaxkclot.supabase.co/storage/v1/object/public/public-assets/agents/image-editor/abc.png';

describe('agentOutputView', () => {
  it('Chat agent: mostra output.text ou output.reply (resposta inteira do agent-route ou só o output do job)', () => {
    expect(agentOutputView({ ok: true, job_id: 'j', output: { text: 'Olá, Laércio!' } }).text).toBe('Olá, Laércio!');
    expect(agentOutputView({ ok: true, output: { reply: 'Resposta', provider: 'kimi' } }).text).toBe('Resposta');
    expect(agentOutputView({ reply: 'Só o output' }).text).toBe('Só o output');
  });
  it('Image Editor: prévia de output.image_url (e listas de imagens)', () => {
    const v = agentOutputView({ ok: true, output: { prompt: 'gato', image_url: IMG, engine: 'vertal' } });
    expect(v.images).toEqual([IMG]);
    expect(v.text).toBeNull();
    expect(agentOutputView({ output: { images: [IMG, { url: 'https://x.test/a.webp' }] } }).images).toEqual([IMG, 'https://x.test/a.webp']);
  });
  it('não trata qualquer link como imagem; nada para mostrar = vazio', () => {
    expect(isImageUrl('javascript:alert(1)')).toBe(false);
    expect(isImageUrl('https://example.com/page')).toBe(false);
    expect(isImageUrl('data:image/png;base64,AAAA')).toBe(true);
    expect(agentOutputView(null)).toEqual({ text: null, images: [] });
    expect(agentOutputView({ ok: true, output: { usage: { tokens: 3 } } })).toEqual({ text: null, images: [] });
  });
  it('AgentDetailPage usa a prévia no resultado e no histórico', () => {
    const page = readFileSync(path.resolve(__dirname, '../pages/AgentDetailPage.tsx'), 'utf8');
    expect(page).toMatch(/agentOutputView/);
    expect(page).toMatch(/<AgentOutput data=\{result\}/);
    expect(page).toMatch(/<AgentOutput data=\{j\.output\} compact/);
  });
});
