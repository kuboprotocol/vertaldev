// Re-teste ao vivo 30/11/2026: a conversa criada pelo Vertal Chat ("cria um app…") não tem projeto e não
// aparecia em CONVERSAS do Vibe Code com um projeto aberto (só o link direto abria; não dava para apagar).
import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { vibeConversationScope } from '../lib/vibeConversationScope';

describe('lista de conversas do Vibe Code mostra a conversa vinda do Vertal Chat', () => {
  const PROJECT = '0f8fad5b-d9cb-469f-a165-70867728950e';

  it('com projeto aberto, inclui as conversas sem projeto', () => {
    expect(vibeConversationScope(PROJECT)).toBe(`project_id.eq.${PROJECT},project_id.is.null`);
  });

  it('sem projeto, não filtra (como antes)', () => {
    expect(vibeConversationScope(undefined)).toBeNull();
    expect(vibeConversationScope('')).toBeNull();
  });

  it('nunca monta filtro com texto que não é id (evita injeção no or())', () => {
    expect(vibeConversationScope('x,user_id.neq.0')).toBeNull();
  });

  it('o hook usa o filtro (e não só project_id = projeto)', () => {
    const src = readFileSync(path.resolve(__dirname, '../hooks/useVibeConversations.ts'), 'utf8');
    expect(src).toContain('query.or(scope)');
  });
});
