// CHAT_MUSIC_FIX (18/12/2026, mesmo conserto do Picucho 1.14.14): a ferramenta music do Vertal Chat.
//   1. creative-music "generate" (motor de música do Vertal, 1 crédito; devolvido pelo servidor se falhar) → "status" até o MP3.
//   2. Com "voice": true ("cria uma música com a minha voz clonada"): canta essa música com a voz clonada (voice_clone sing,
//      preço do Clonador, devolvido se falhar). Se só o canto falhar, a música fica na conversa e o usuário pede de novo
//      só o canto ("canta essa música com a minha voz") — nada de compor outra.
//   3. Motor fora do ar (Modal desligado, provedor recusou): mensagem honesta "… está fora do ar agora. Nada foi cobrado."
// As mensagens de falha citam o crédito: assim o agente não ganha rodada de "autocorreção" que recompraria a música.
// Testado em src/test/chat-music-fix.test.ts. Desligar no cliente: VITE_VERTAL_CHAT_MUSIC_FIX=false.
import type { Artifact } from '@/lib/chatAgent/artifacts';
import type { ToolResult, PanelKey } from '@/lib/chatAgent/contract';

type MusicArtifact = Extract<Artifact, { kind: 'music' }>;
export type ChatMusicLang = 'pt' | 'en' | 'es';

export interface ChatMusicAction {
  tool: 'music';
  prompt: string;
  instrumental: boolean;
  voice?: boolean;
  voice_id?: string;
}

export interface ChatMusicOutcome {
  artifact?: Artifact;
  panel?: PanelKey;
  error?: string;
  result: ToolResult;
}

type Invoke = (fn: string, opts: { body: Record<string, unknown>; headers?: Record<string, string> }) => Promise<{ data: unknown; error: unknown }>;

export interface ChatMusicDeps {
  invoke: Invoke;
  /** Canta a música recém-criada com a voz clonada (voice_clone sing). */
  sing: (music: MusicArtifact, voiceId?: string) => Promise<{ artifact?: Artifact; panel?: PanelKey; error?: string; result: ToolResult }>;
  newId: () => string;
  lang?: ChatMusicLang;
  sleep?: (ms: number) => Promise<void>;
  /** Consultas de status (padrão 48 × 5 s = 4 min). */
  polls?: number;
  pollMs?: number;
  idemKey?: () => string;
}

const T = {
  pt: {
    engineDown: 'O motor de música está fora do ar agora. Nada foi cobrado: o crédito ficou na sua conta. Tente de novo mais tarde.',
    noCredits: 'Créditos insuficientes para criar a música (1 crédito; com a sua voz, mais o canto).',
    startFailed: 'Não consegui começar a música. Nenhum crédito foi cobrado.',
    failed: 'A música falhou no motor de música. O crédito foi devolvido.',
    slow: 'A música não ficou pronta a tempo. Ela aparece no histórico do Painel Criativo quando terminar; se falhar, o crédito volta.',
    singFailed: (why: string) => `A música ficou pronta, mas cantar com a sua voz não deu: ${why} Para tentar só o canto, peça "canta essa música com a minha voz".`,
    label: 'Compondo a música e cantando com a sua voz (3 a 7 min)',
  },
  en: {
    engineDown: 'The music engine is down right now. Nothing was charged: the credit stayed in your account. Try again later.',
    noCredits: 'Not enough credits to create the song (1 credit; with your voice, plus the singing).',
    startFailed: "I couldn't start the song. No credit was charged.",
    failed: 'The song failed in the music engine. The credit was refunded.',
    slow: "The song wasn't ready in time. It shows up in the Creative Panel history when done; if it fails, the credit comes back.",
    singFailed: (why: string) => `The song is ready, but singing it with your voice failed: ${why} To retry only the singing, ask "sing this song with my voice".`,
    label: 'Composing the song and singing it with your voice (3–7 min)',
  },
  es: {
    engineDown: 'El motor de música está caído ahora. No se cobró nada: el crédito sigue en tu cuenta. Inténtalo más tarde.',
    noCredits: 'Créditos insuficientes para crear la canción (1 crédito; con tu voz, más el canto).',
    startFailed: 'No pude empezar la canción. No se cobró ningún crédito.',
    failed: 'La canción falló en el motor de música. El crédito fue devuelto.',
    slow: 'La canción no estuvo lista a tiempo. Aparece en el historial del Panel Creativo cuando termine; si falla, el crédito vuelve.',
    singFailed: (why: string) => `La canción está lista, pero cantarla con tu voz falló: ${why} Para intentar solo el canto, pide "canta esta canción con mi voz".`,
    label: 'Componiendo la canción y cantándola con tu voz (3 a 7 min)',
  },
} as const;

export function chatMusicFixClientOn(env: Record<string, unknown> = (import.meta as { env?: Record<string, unknown> }).env ?? {}): boolean {
  const v = String(env.VITE_VERTAL_CHAT_MUSIC_FIX ?? '').trim().toLowerCase();
  return !(v === 'false' || v === '0' || v === 'off');
}

export function chatMusicActionLabel(lang: ChatMusicLang = 'pt'): string {
  return T[lang].label;
}

/** Corpo do erro de uma edge function (supabase.functions.invoke põe a Response em error.context). */
export async function readFunctionError(error: unknown): Promise<{ status: number; code: string; message: string }> {
  const ctx = (error as { context?: unknown } | null)?.context as Response | undefined;
  let status = 0;
  let code = '';
  let message = '';
  if (ctx && typeof ctx === 'object') {
    status = typeof ctx.status === 'number' ? ctx.status : 0;
    try {
      const body = typeof ctx.clone === 'function' ? await ctx.clone().json() : null;
      if (body && typeof body === 'object') {
        code = typeof body.code === 'string' ? body.code : '';
        message = typeof body.error === 'string' ? body.error : '';
      }
    } catch {
      /* sem corpo */
    }
  }
  return { status, code, message };
}

/** Mensagem honesta para a falha ao começar a música. */
export function musicStartErrorText(e: { status: number; code: string; message: string }, lang: ChatMusicLang = 'pt'): string {
  const t = T[lang];
  const code = e.code || e.message;
  if (/insufficient|deduction_failed/i.test(code)) return t.noCredits;
  if (e.code === 'provider_error' || e.code === 'music_unavailable' || e.status === 502 || e.status === 503 || /workspace .*disabled|unavailable/i.test(e.message)) return t.engineDown;
  if (/^rate_limit/i.test(code)) return lang === 'en' ? 'Too many requests in a short time. Wait a minute and try again.' : lang === 'es' ? 'Demasiadas solicitudes seguidas. Espera un minuto e inténtalo de nuevo.' : 'Muitos pedidos em pouco tempo. Aguarde um minuto e tente de novo.';
  return t.startFailed;
}

const fail = (message: string): ChatMusicOutcome => ({ error: message, result: { tool: 'music', ok: false, summary: message } });

const titleFrom = (text: string, max = 60) => {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

export async function runChatMusic(action: ChatMusicAction, deps: ChatMusicDeps): Promise<ChatMusicOutcome> {
  const lang = deps.lang ?? 'pt';
  const t = T[lang];
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const idem = deps.idemKey ?? (() => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);

  // 1. Começa a música (o servidor cobra 1 crédito e devolve se o motor recusar).
  let started: { task_id?: string; asset_id?: string } | null = null;
  try {
    const { data, error } = await deps.invoke('creative-music', {
      body: { action: 'generate', prompt: action.prompt, instrumental: action.voice ? false : action.instrumental },
      headers: { 'X-Idempotency-Key': idem() },
    });
    if (error) return fail(musicStartErrorText(await readFunctionError(error), lang));
    started = (data ?? null) as typeof started;
  } catch {
    return fail(t.engineDown);
  }
  if (!started?.task_id) return fail(t.startFailed);

  // 2. Acompanha até a primeira faixa (1 a 3 min).
  let tracks: MusicArtifact['tracks'] = [];
  const polls = deps.polls ?? 48;
  for (let i = 0; i < polls && tracks.length === 0; i++) {
    await sleep(deps.pollMs ?? 5000);
    let st: { status?: string; items?: Array<{ audioUrl?: string; title?: string; imageUrl?: string }> } | null = null;
    try {
      const { data } = await deps.invoke('creative-music', { body: { action: 'status', task_id: started.task_id, asset_id: started.asset_id } });
      st = (data ?? null) as typeof st;
    } catch {
      st = null; // uma consulta que falha não derruba a música: tenta de novo até o prazo
    }
    const ready = (st?.items ?? []).filter((x) => x.audioUrl);
    if (ready.length) {
      tracks = ready.map((x, n) => ({ title: x.title || `Faixa ${n + 1}`, audioUrl: x.audioUrl as string, ...(x.imageUrl ? { imageUrl: x.imageUrl } : {}) }));
      break;
    }
    if (typeof st?.status === 'string' && /FAIL|ERROR/i.test(st.status)) return fail(t.failed);
  }
  if (tracks.length === 0) return fail(t.slow);

  const music: MusicArtifact = { id: deps.newId(), kind: 'music', title: tracks[0].title, tracks, prompt: action.prompt };
  const musicSummary = `${tracks.length} faixa(s) pronta(s): ${tracks.map((x) => x.title).join(', ')}.`;
  if (!action.voice) return { artifact: music, result: { tool: 'music', ok: true, summary: musicSummary } };

  // 3. Canta com a voz clonada (crédito do canto devolvido pelo Clonador se falhar).
  let sung: Awaited<ReturnType<ChatMusicDeps['sing']>>;
  try {
    sung = await deps.sing(music, action.voice_id);
  } catch (e) {
    sung = { error: e instanceof Error && e.message ? e.message : '', result: { tool: 'voice_clone', ok: false, summary: '' } };
  }
  const voiced = sung.artifact && sung.artifact.kind === 'music' ? sung.artifact : null;
  if (!sung.error && sung.result.ok && voiced) {
    const artifact: MusicArtifact = { ...music, title: voiced.title, tracks: [...voiced.tracks, ...music.tracks] };
    return {
      artifact,
      result: { tool: 'music', ok: true, summary: `Música "${music.title}" composta e cantada com a voz clonada do usuário ("${voiced.title}"), pronta e mostrada; a versão original também ficou.` },
    };
  }
  const why = (sung.error || sung.result.summary || '').trim() || (lang === 'en' ? 'the voice engine did not answer. The singing credit was refunded.' : lang === 'es' ? 'el motor de voz no respondió. El crédito del canto fue devuelto.' : 'o motor de voz não respondeu. O crédito do canto foi devolvido.');
  return {
    artifact: music,
    ...(sung.panel ? { panel: sung.panel } : {}),
    error: t.singFailed(/[.!?]$/.test(why) ? why : `${why}.`),
    result: {
      tool: 'music',
      ok: true,
      summary: `Música "${titleFrom(music.title)}" pronta e mostrada (1 crédito). O canto com a voz clonada falhou: ${why} Crédito do canto devolvido. Não crie outra música: ofereça tentar só o canto (voice_clone op sing com esta música).`,
    },
  };
}
