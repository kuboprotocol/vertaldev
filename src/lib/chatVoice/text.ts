// Vertal Chat · Voz — transforma a resposta (markdown) em texto falável e divide em trechos.
// O primeiro trecho é curto (começa a tocar mais cedo); os seguintes vão até ~1.200 caracteres,
// sempre cortando em fim de frase (ou de vírgula/palavra quando a frase é enorme).
import {
  CHAT_VOICE_FIRST_CHUNK_CHARS, CHAT_VOICE_MAX_CHUNK_CHARS, CHAT_VOICE_MAX_REPLY_CHARS,
} from '../../../supabase/functions/_shared/chatVoice';

/** Markdown → texto para ler em voz alta (sem código, links, tabelas, emojis nem símbolos de formatação). */
export function speakableText(markdown: string): string {
  let t = String(markdown ?? '');
  t = t.replace(/```[\s\S]*?```/g, ' ');            // blocos de código não se leem
  t = t.replace(/`([^`]*)`/g, '$1');                  // código em linha: lê o conteúdo
  t = t.replace(/!\[[^\]]*]\([^)]*\)/g, ' ');         // imagens
  t = t.replace(/\[([^\]]+)]\([^)]*\)/g, '$1');       // links: lê o texto
  t = t.replace(/https?:\/\/\S+/g, ' ');               // endereços soltos
  t = t.replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, ' ');   // separador de tabela
  t = t.replace(/\|/g, ', ');                          // células de tabela
  t = t.replace(/^\s{0,3}#{1,6}\s+(.*)$/gm, '$1.');    // títulos viram frases
  t = t.replace(/^\s*>\s?/gm, '');                     // citações
  t = t.replace(/^\s*(?:[-*+•]|\d+[.)])\s+(.*)$/gm, (_m, item: string) => (/[.!?:;]$/.test(item.trim()) ? item : `${item}.`)); // listas
  t = t.replace(/(\*\*|__|~~|\*|_)(?=\S)([\s\S]*?\S)\1/g, '$2'); // negrito/itálico/riscado
  t = t.replace(/[*_#~^]+/g, ' ');
  t = t.replace(/\p{Extended_Pictographic}(\uFE0F|\u200D\p{Extended_Pictographic})*/gu, ' ');
  t = t.replace(/\.{2,}\./g, '.').replace(/([.!?])\s*\.(?=\s|$)/g, '$1');
  t = t.replace(/\s+([,.;:!?])/g, '$1');
  t = t.replace(/\s+/g, ' ').trim();
  return t;
}

/** Corta em fim de frase dentro do limite; senão em vírgula/; ou espaço. */
function cutAt(text: string, limit: number): number {
  if (text.length <= limit) return text.length;
  const window = text.slice(0, limit + 1);
  const sentence = Math.max(...['. ', '! ', '? ', '… ', '.\n', '!\n', '?\n'].map((s) => window.lastIndexOf(s)));
  if (sentence >= limit * 0.4) return sentence + 1;
  const soft = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '));
  if (soft >= limit * 0.4) return soft + 1;
  const space = window.lastIndexOf(' ');
  return space > 0 ? space : limit;
}

export interface SpeechPlan {
  /** Texto inteiro que será lido (já cortado no máximo). */
  text: string;
  chunks: string[];
  /** A resposta passou do máximo e foi cortada. */
  truncated: boolean;
}

export function planSpeech(markdown: string, opts: { first?: number; max?: number; limit?: number } = {}): SpeechPlan {
  const first = opts.first ?? CHAT_VOICE_FIRST_CHUNK_CHARS;
  const max = opts.max ?? CHAT_VOICE_MAX_CHUNK_CHARS;
  const limit = opts.limit ?? CHAT_VOICE_MAX_REPLY_CHARS;
  let text = speakableText(markdown);
  let truncated = false;
  if (text.length > limit) {
    text = text.slice(0, cutAt(text, limit)).trim();
    truncated = true;
  }
  const chunks: string[] = [];
  let rest = text;
  while (rest.length) {
    const size = chunks.length === 0 ? first : max;
    const at = cutAt(rest, size);
    const piece = rest.slice(0, at).trim();
    if (piece) chunks.push(piece);
    rest = rest.slice(at).trim();
  }
  // Um último trecho minúsculo vai junto com o anterior (se couber).
  if (chunks.length > 1 && chunks[chunks.length - 1].length < 40 && chunks[chunks.length - 2].length + chunks[chunks.length - 1].length < max) {
    const tail = chunks.pop() as string;
    chunks[chunks.length - 1] += ` ${tail}`;
  }
  return { text: chunks.join(' '), chunks, truncated };
}
