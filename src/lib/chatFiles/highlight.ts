// Vertal Chat · Arquivos — destaque de sintaxe leve (sem biblioteca nova): comentários, textos, números e
// palavras-chave. Devolve pedaços tipados; a tela monta <span>s (nunca innerHTML), então nada é executado.

export type TokenKind = 'comment' | 'string' | 'number' | 'keyword' | 'tag' | 'plain';
export interface Token {
  kind: TokenKind;
  text: string;
}

const KW: Record<string, string> = {
  javascript: 'async await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield',
  python: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self',
  java: 'abstract boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new null package private protected public return short static super switch synchronized this throw throws true false try void volatile while val var fun object when',
  c: 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while include define',
  go: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var nil true false',
  rust: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while',
  sql: 'select from where and or not insert into values update set delete create table alter drop index join left right inner outer on group by order having limit offset as distinct null is in like between case when then else end primary key references',
  shell: 'if then else elif fi for while do done case esac function in return export local echo exit',
  php: 'abstract and array as break case catch class const continue declare default do echo else elseif empty extends final for foreach function global if implements include interface isset namespace new null private protected public require return static switch throw trait try use var while true false',
  ruby: 'alias and begin break case class def defined do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield',
  swift: 'class deinit enum extension func import init let protocol struct subscript typealias var break case continue default do else fallthrough for if in return switch where while as false is nil self super throw throws true try guard',
  dart: 'abstract as async await break case catch class const continue default do else enum extends false final finally for if import in is new null return super switch this throw true try var void while with',
  csharp: 'abstract as base bool break byte case catch char class const continue decimal default delegate do double else enum event false finally float for foreach if in int interface internal is lock long namespace new null object out override private protected public readonly ref return sealed short static string struct switch this throw true try typeof uint using var virtual void while',
  css: 'important media import from to',
  yaml: 'true false null yes no',
  json: 'true false null',
  graphql: 'query mutation subscription type input enum interface union scalar schema fragment on extend implements',
};
KW.typescript = `${KW.javascript} interface type enum implements private public protected readonly declare namespace abstract as keyof never unknown any string number boolean`;
KW.cpp = `${KW.c} class namespace template typename public private protected virtual override new delete this nullptr true false using`;

const LINE_COMMENT: Record<string, string> = { python: '#', shell: '#', ruby: '#', yaml: '#', ini: ';', sql: '--', generic: '#' };

export function tokenize(code: string, lang = 'generic', maxChars = 200_000): Token[] {
  const src = code.length > maxChars ? code.slice(0, maxChars) : code;
  const kw = new Set((KW[lang] ?? '').split(' ').filter(Boolean));
  const lc = LINE_COMMENT[lang] ?? '//';
  const html = lang === 'html' || lang === 'xml';
  const out: Token[] = [];
  let i = 0;
  let plain = '';
  const flush = () => {
    if (plain) out.push({ kind: 'plain', text: plain });
    plain = '';
  };
  const push = (kind: TokenKind, text: string) => {
    flush();
    out.push({ kind, text });
  };
  while (i < src.length) {
    const ch = src[i];
    const rest = src.startsWith.bind(src);
    if (html && rest('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      const j = end < 0 ? src.length : end + 3;
      push('comment', src.slice(i, j));
      i = j;
      continue;
    }
    if (html && ch === '<' && /[\w/!?]/.test(src[i + 1] ?? '')) {
      const m = /^<\/?[\w:.-]+/.exec(src.slice(i, i + 80));
      if (m) {
        push('tag', m[0]);
        i += m[0].length;
        continue;
      }
    }
    if (!html && (rest(lc, i) || (lc === '//' && lang !== 'json' && rest('#', i) && lang === 'generic'))) {
      const end = src.indexOf('\n', i);
      const j = end < 0 ? src.length : end;
      push('comment', src.slice(i, j));
      i = j;
      continue;
    }
    if (!html && lc === '//' && rest('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      const j = end < 0 ? src.length : end + 2;
      push('comment', src.slice(i, j));
      i = j;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== ch) {
        if (src[j] === '\\') j++;
        if (src[j] === '\n' && ch !== '`') break;
        j++;
      }
      push('string', src.slice(i, Math.min(src.length, j + 1)));
      i = Math.min(src.length, j + 1);
      continue;
    }
    if (/[0-9]/.test(ch) && !/[\w$]/.test(src[i - 1] ?? '')) {
      const m = /^(0x[0-9a-f]+|\d[\d_]*(\.\d+)?(e[+-]?\d+)?)/i.exec(src.slice(i, i + 40));
      if (m) {
        push('number', m[0]);
        i += m[0].length;
        continue;
      }
    }
    if (/[A-Za-z_$]/.test(ch) && !/[\w$]/.test(src[i - 1] ?? '')) {
      const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i, i + 80))!;
      const w = m[0];
      if (kw.has(lang === 'sql' ? w.toLowerCase() : w)) push('keyword', w);
      else plain += w;
      i += w.length;
      continue;
    }
    plain += ch;
    i++;
  }
  flush();
  return out;
}
