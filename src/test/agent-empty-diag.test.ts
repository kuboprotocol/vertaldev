// Diagnóstico da saída vazia do Vertal Chat (07/12/2026): nunca vaza texto, só forma da resposta.
import { describe, expect, it } from 'vitest';
import { agentEmptyDiag } from '../../supabase/functions/_shared/agentEmptyDiag';

describe('agentEmptyDiag', () => {
  it('conteúdo vazio', () => {
    expect(agentEmptyDiag({ provider: 'deepseek_official', model: 'deepseek-chat', content: '', finishReason: 'stop' }))
      .toContain('chars=0 finish=stop');
  });
  it('JSON sem reply e com ferramenta desconhecida: mostra chaves e nomes, não o texto', () => {
    const d = agentEmptyDiag({ provider: 'p', model: 'm', content: '{"reply":"","actions":[{"tool":"segredo_x","query":"cpf 123"}]}' });
    expect(d).toContain('keys=reply|actions');
    expect(d).toContain('reply=blank');
    expect(d).toContain('tools=segredo_x');
    expect(d).not.toContain('cpf');
  });
  it('texto que não é JSON', () => {
    expect(agentEmptyDiag({ provider: 'p', model: 'm', content: 'olá mundo' })).toContain('keys=-');
  });
});
