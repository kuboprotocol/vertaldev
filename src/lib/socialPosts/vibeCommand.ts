// Posts nas redes pelo chat do Vibe Code: comando "/postar" (mesma ferramenta "social" do Vertal Chat).
//   /postar                                  → ajuda
//   /postar entrar x                         → abre o Vertal Navigator na página de login (o usuário entra; nada é publicado)
//   /postar x <texto>                        → publica pela API (conexão em Conectores), com cartão de confirmação
//   /postar x navegador <texto>              → publica pelo navegador (sessão do próprio usuário), com cartão
//   /postar linkedin navegador sobre <tema>  → escreve um rascunho sobre o tema e mostra no cartão antes de publicar
// O servidor revalida tudo (flag, limites, 280 do X, ≤ 3 @, aprovação). Puro: testado em vibeCommand.test.ts.
import { normalizeNetwork, type SocialNetwork } from '../../../supabase/functions/_shared/socialPosts/core';

export const VIBE_POST_COMMAND = '/postar';

export type VibePostCommand =
  | { kind: 'help' }
  | { kind: 'login'; network: SocialNetwork }
  | { kind: 'check'; network: SocialNetwork }
  | { kind: 'publish'; network: SocialNetwork; via: 'api' | 'browser'; text?: string; topic?: string };

export const VIBE_POST_HELP = [
  'Posts nas suas redes pelo Vertal (você aprova cada post antes):',
  '• /postar x Lancei meu app: https://meuapp.vertal.app  → publica pela conexão do X em Conectores',
  '• /postar x navegador Lancei meu app…  → publica pelo navegador, com a sua própria sessão no X (sem API)',
  '• /postar linkedin navegador sobre o app que acabei de criar  → eu escrevo o rascunho e você aprova',
  '• /postar entrar instagram  → abre o navegador para você entrar na sua conta (senha e código só você digita)',
  'Redes: x, instagram (só com foto), facebook (Página), linkedin, threads (só pelo navegador).',
].join('\n');

export function isVibePostCommand(text: string): boolean {
  return /^\/postar(\s|$)/i.test(text.trim());
}

export function parseVibePostCommand(text: string): VibePostCommand | null {
  const m = /^\/postar(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (!m) return null;
  let rest = (m[1] ?? '').trim();
  if (!rest) return { kind: 'help' };
  const login = /^(entrar|login|conectar)\s+(?:no\s+|na\s+)?(\S+)\s*$/i.exec(rest);
  if (login) {
    const n = normalizeNetwork(login[2]);
    return n ? { kind: 'login', network: n } : { kind: 'help' };
  }
  const check = /^(conferir|checar|status)\s+(?:no\s+|na\s+)?(\S+)\s*$/i.exec(rest);
  if (check) {
    const n = normalizeNetwork(check[2]);
    return n ? { kind: 'check', network: n } : { kind: 'help' };
  }
  const first = /^(?:no\s+|na\s+)?(\S+)\s*/i.exec(rest);
  const network = first ? normalizeNetwork(first[1]) : null;
  if (!network || !first) return { kind: 'help' };
  rest = rest.slice(first[0].length);
  let via: 'api' | 'browser' = 'api';
  const v = /^(?:pelo\s+|via\s+)?(navegador|browser|navigator)\b[:\s]*/i.exec(rest);
  if (v) {
    via = 'browser';
    rest = rest.slice(v[0].length);
  }
  rest = rest.trim();
  if (!rest) return { kind: 'help' };
  const topic = /^sobre\s+([\s\S]+)$/i.exec(rest);
  if (topic) return { kind: 'publish', network, via, topic: topic[1].trim().slice(0, 500) };
  return { kind: 'publish', network, via, text: rest.slice(0, 5000) };
}
