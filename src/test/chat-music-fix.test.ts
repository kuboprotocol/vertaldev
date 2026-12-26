// @vitest-environment node
// CHAT_MUSIC_FIX (18/12/2026): "cria uma música com a minha voz clonada" no Vertal Chat virava promessa em texto sem ferramenta.
import { describe, expect, it, vi } from 'vitest';
import {
  CHAT_MUSIC_RULE, chatMusicFixEnabled, chatMusicVoicePrompt, ensureChatMusicAction, mentionsMusic, refersToExistingSong,
  replyPromisesMusic, wantsChatMusic, wantsClonedVoiceSong,
} from '../../supabase/functions/_shared/chatMusic';
import { buildAgentSystemPrompt, parseAgentAction } from '../../supabase/functions/_shared/chatAgent';
import { musicStartErrorText, runChatMusic, type ChatMusicDeps } from '@/lib/chatMusic/runChatMusic';
import { checkEngine } from '../../scripts/vertal-code-ai/engine-guard.mjs';

type A = { tool: string } & Record<string, unknown>;
const run = (lastUserText: string, actions: A[] = [], reply = '', voiceOk = true) =>
  ensureChatMusicAction({ enabled: true, firstRound: true, lastUserText, reply, actions, voiceOk });

describe('pedido de música', () => {
  it.each([
    'cria uma música com a minha voz clonada',
    'Crie uma música sobre o mar',
    'faz um samba pra minha mãe',
    'compõe uma canção de ninar',
    'make a song about my dog',
    'haz una canción de cumpleaños',
    'cria uma música para o meu vídeo do casamento',
  ])('reconhece "%s"', (t) => expect(wantsChatMusic(t)).toBe(true));

  it.each([
    'qual é a melhor música do Djavan?',
    'toca uma música no Spotify',
    'cria um vídeo com música de fundo',
    'crie um desenho cantando uma música',
    'escreva só a letra de uma música sobre o mar',
    'crie um app de música',
    'oi, tudo bem?',
  ])('não confunde "%s"', (t) => expect(wantsChatMusic(t)).toBe(false));

  it('voz clonada e música existente', () => {
    expect(wantsClonedVoiceSong('cria uma música com a minha voz clonada')).toBe(true);
    expect(wantsClonedVoiceSong('with my voice')).toBe(true);
    expect(wantsClonedVoiceSong('cria uma música')).toBe(false);
    expect(refersToExistingSong('canta essa música com a minha voz')).toBe(true);
    expect(refersToExistingSong('cria uma versão com a minha voz')).toBe(true);
    expect(refersToExistingSong('cria uma música com a minha voz')).toBe(false);
  });

  it('promessa em texto', () => {
    expect(replyPromisesMusic('Claro! Vou criar sua música agora mesmo 🎶')).toBe(true);
    expect(replyPromisesMusic('Sua música está sendo criada com a sua voz.')).toBe(true);
    expect(replyPromisesMusic("I'll compose a song for you right away.")).toBe(true);
    expect(replyPromisesMusic('Voy a crear tu canción.')).toBe(true);
    expect(replyPromisesMusic('Aqui está a letra que você pediu.')).toBe(false);
  });
});

describe('rede de segurança no servidor', () => {
  it('caso do bug: sem ação nenhuma → music com voice', () => {
    const r = run('cria uma música com a minha voz clonada', [], 'Vou criar sua música com a sua voz!');
    expect(r.forced).toBe(true);
    expect(r.actions).toHaveLength(1);
    expect(r.actions[0]).toMatchObject({ tool: 'music', voice: true, instrumental: false });
    expect(String(r.actions[0].prompt)).toContain('música');
  });

  it('sem o Clonador liberado: music sem voice', () => {
    const r = run('cria uma música com a minha voz clonada', [], '', false);
    expect(r.actions[0]).toMatchObject({ tool: 'music' });
    expect(r.actions[0].voice).toBeUndefined();
  });

  it('conta sem o Clonador nunca recebe voice, mesmo com a rede desligada', () => {
    const r = ensureChatMusicAction({ enabled: false, firstRound: true, lastUserText: 'x', reply: '', actions: [{ tool: 'music', prompt: 'mar', instrumental: false, voice: true }], voiceOk: false });
    expect(r.actions[0].voice).toBeUndefined();
  });

  it('music + voice_clone sing no mesmo turno → uma music com voice (o sing solto cantaria outra música)', () => {
    const vid = '11111111-2222-3333-4444-555555555555';
    const r = run('cria uma música com a minha voz', [{ tool: 'music', prompt: 'samba', instrumental: true }, { tool: 'voice_clone', op: 'sing', voice_id: vid }]);
    expect(r.merged).toBe(true);
    expect(r.actions).toEqual([{ tool: 'music', prompt: 'samba', instrumental: false, voice: true, voice_id: vid }]);
  });

  it('só voice_clone sing para música nova → vira music com voice', () => {
    const r = run('faz uma música sobre o Brasil com a minha voz', [{ tool: 'voice_clone', op: 'sing' }]);
    expect(r.forced).toBe(true);
    expect(r.actions).toEqual([expect.objectContaining({ tool: 'music', voice: true })]);
  });

  it('"canta essa música com a minha voz" continua sendo voice_clone sing', () => {
    const acts = [{ tool: 'voice_clone', op: 'sing', source_artifact: 'a1' }];
    expect(run('canta essa música com a minha voz', acts).actions).toEqual(acts);
    expect(run('cria uma versão dessa música com a minha voz', acts).actions).toEqual(acts);
  });

  it('resposta prometendo música sem pedido explícito também vira a ação', () => {
    const r = run('pode fazer pra mim?', [], 'Claro, vou compor uma música animada para você!');
    expect(r.forced).toBe(true);
    expect(r.actions[0].tool).toBe('music');
  });

  it('não mexe em outros pedidos nem em rodadas seguintes', () => {
    expect(run('oi tudo bem').actions).toEqual([]);
    expect(run('crie um desenho cantando', [{ tool: 'sing', character: 'gato' }]).forced).toBe(false);
    expect(ensureChatMusicAction({ enabled: true, firstRound: false, lastUserText: 'cria uma música', reply: '', actions: [], voiceOk: true }).actions).toEqual([]);
    expect(ensureChatMusicAction({ enabled: false, firstRound: true, lastUserText: 'cria uma música', reply: '', actions: [], voiceOk: true }).actions).toEqual([]);
  });

  it('instrumental quando pedido (sem voz)', () => {
    expect(run('cria uma música instrumental de piano').actions[0]).toMatchObject({ instrumental: true });
  });

  it('kill switch', () => {
    expect(chatMusicFixEnabled({})).toBe(true);
    expect(chatMusicFixEnabled({ VERTAL_CHAT_MUSIC_FIX: 'false' })).toBe(false);
  });
});

describe('contrato e prompt', () => {
  it('lê music com voice', () => {
    const vid = '11111111-2222-3333-4444-555555555555';
    expect(parseAgentAction({ tool: 'music', prompt: 'samba do mar', voice: true, voice_id: vid, instrumental: true })).toEqual({ tool: 'music', prompt: 'samba do mar', instrumental: false, voice: true, voice_id: vid });
    expect(parseAgentAction({ tool: 'music', prompt: 'samba do mar' })).toEqual({ tool: 'music', prompt: 'samba do mar', instrumental: false });
  });

  it('a regra "nunca prometa música" entra quando a conversa fala de música; a música com voz entra com o Clonador', () => {
    const base = { localNow: 'agora', timezone: 'America/Sao_Paulo', today: '2026-12-18', secretNames: [], memories: '', summary: '' } as never;
    const off = buildAgentSystemPrompt(base);
    expect(off).not.toContain(CHAT_MUSIC_RULE);
    const on = buildAgentSystemPrompt({ ...(base as object), chatMusic: true, voiceClone: { create: 0, speak: 1, sing: 3 } } as never);
    expect(on).toContain(CHAT_MUSIC_RULE);
    expect(on).toContain(chatMusicVoicePrompt(3));
    expect(chatMusicVoicePrompt(3)).toContain('total 4 créditos');
    expect(mentionsMusic(['cria uma música'])).toBe(true);
    expect(mentionsMusic(['me ajuda com o e-mail'])).toBe(false);
  });
});

describe('fluxo no chat (cliente)', () => {
  const vid = '11111111-2222-3333-4444-555555555555';
  function mk(over: Partial<ChatMusicDeps> & { statuses?: unknown[] } = {}) {
    let n = 0;
    const statuses = over.statuses ?? [{ status: 'processing', items: [] }, { status: 'completed', items: [{ audioUrl: 'https://x/m.mp3', title: 'Mar Azul' }] }];
    const invoke = vi.fn(async (_fn: string, opts: { body: Record<string, unknown> }) => {
      if (opts.body.action === 'generate') return { data: { task_id: 't1', asset_id: 'as1' }, error: null };
      return { data: statuses[Math.min(n++, statuses.length - 1)], error: null };
    });
    let id = 0;
    const deps: ChatMusicDeps = {
      invoke, newId: () => `a${++id}`, sleep: async () => undefined, polls: 5, idemKey: () => 'k',
      sing: vi.fn(async (music) => ({ artifact: { id: 'a9', kind: 'music', title: `${music.title} · voz Laércio`, tracks: [{ title: 'voz', audioUrl: 'https://x/v.mp3' }], prompt: music.prompt }, result: { tool: 'voice_clone', ok: true, summary: 'ok' } })) as never,
      ...over,
    };
    return { deps, invoke };
  }

  it('compõe e canta com a voz clonada: a versão cantada vem primeiro e a original fica', async () => {
    const { deps } = mk();
    const out = await runChatMusic({ tool: 'music', prompt: 'mar', instrumental: false, voice: true, voice_id: vid }, deps);
    expect(out.error).toBeUndefined();
    expect(out.result.ok).toBe(true);
    expect(out.artifact).toMatchObject({ kind: 'music', id: 'a1' });
    expect((out.artifact as { tracks: Array<{ audioUrl: string }> }).tracks.map((t) => t.audioUrl)).toEqual(['https://x/v.mp3', 'https://x/m.mp3']);
    expect(deps.sing).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }), vid);
  });

  it('motor de música fora do ar (Modal desligado → 502): mensagem honesta, nada cobrado, sem nova rodada', async () => {
    const res = new Response(JSON.stringify({ error: 'O motor de música não respondeu. O crédito foi devolvido.', code: 'provider_error' }), { status: 502 });
    const { deps } = mk({ invoke: vi.fn(async () => ({ data: null, error: { context: res } })) as never });
    const out = await runChatMusic({ tool: 'music', prompt: 'mar', instrumental: false, voice: true }, deps);
    expect(out.result.ok).toBe(false);
    expect(out.error).toMatch(/fora do ar agora\. Nada foi cobrado/);
    expect(out.result.summary).toMatch(/crédito/); // não é "falha corrigível": o agente não recompra a música
    expect(deps.sing).not.toHaveBeenCalled();
  });

  it('música falhou no motor: crédito devolvido (não "não ficou pronta a tempo")', async () => {
    const { deps } = mk({ statuses: [{ status: 'failed', items: [] }] });
    const out = await runChatMusic({ tool: 'music', prompt: 'mar', instrumental: false }, deps);
    expect(out.error).toMatch(/falhou.*crédito foi devolvido/);
  });

  it('só o canto falhou: a música fica, o crédito do canto volta e a dica é tentar só o canto', async () => {
    const { deps } = mk({ sing: vi.fn(async () => ({ error: 'O Clonador de voz está indisponível agora.', result: { tool: 'voice_clone', ok: false, summary: 'x' } })) as never });
    const out = await runChatMusic({ tool: 'music', prompt: 'mar', instrumental: false, voice: true }, deps);
    expect(out.artifact).toMatchObject({ kind: 'music', tracks: [{ audioUrl: 'https://x/m.mp3' }] });
    expect(out.error).toMatch(/A música ficou pronta, mas cantar com a sua voz não deu/);
    expect(out.error).toMatch(/canta essa música com a minha voz/);
    expect(out.result.ok).toBe(true);
    expect(out.result.summary).toMatch(/Não crie outra música/);
  });

  it('sem voz salva: abre o Clonador e a música fica', async () => {
    const { deps } = mk({ sing: vi.fn(async () => ({ panel: 'voice_clone', error: 'Você ainda não tem voz salva.', result: { tool: 'voice_clone', ok: false, summary: 'x' } })) as never });
    const out = await runChatMusic({ tool: 'music', prompt: 'mar', instrumental: false, voice: true }, deps);
    expect(out.panel).toBe('voice_clone');
    expect(out.artifact?.kind).toBe('music');
  });

  it('mensagens de erro ao começar', () => {
    expect(musicStartErrorText({ status: 402, code: '', message: 'insufficient_credits' })).toMatch(/Créditos insuficientes/);
    expect(musicStartErrorText({ status: 503, code: 'music_unavailable', message: '' })).toMatch(/fora do ar/);
    expect(musicStartErrorText({ status: 400, code: 'prompt_required', message: 'Descreva a música' })).toMatch(/Nenhum crédito/);
    expect(musicStartErrorText({ status: 502, code: 'provider_error', message: '' }, 'en')).toMatch(/Nothing was charged/);
  });
});

describe('CHAT_MUSIC_FIX · engine guard', () => {
  it('motor intacto: só linhas novas com o marcador', () => {
    let res: { violations: string[] } | null = null;
    try {
      res = checkEngine();
    } catch {
      return; // sem origin/main (checkout raso): o CI roda com a base
    }
    expect(res.violations).toEqual([]);
  });
});
