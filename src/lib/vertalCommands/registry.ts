// Registro ÚNICO dos comandos "/" do Vertal Chat e do Vibe Code (pt / en / es).
//
// • Comandos novos (ação real por trás de cada um): /ajuda, /conectar [alvo], /chaves [VARIAVEL],
//   /memoria, /esquecer <texto|tudo>, /creditos, /busca-web <assunto> (só no Chat), /crm (só no Chat,
//   com o CRM liberado).
// • Comandos que já existiam no Vibe Code (/review, /fix, /plano, /navegar, /github …) entram na
//   paleta só para aparecer e filtrar: quem executa continua sendo o código de sempre.
// A lógica de chave/guia/configuração é compartilhada com as edge functions:
// supabase/functions/_shared/vertalCommands.ts.
export * from '../../../supabase/functions/_shared/vertalCommands';
import { SLASH_COMMANDS } from '@/lib/vibeReview/slashCommands';
import { PLAN_SLASH_COMMANDS } from '@/lib/vibePlan/planSlashCommands';
import { connectors } from '@/lib/connectorsConfig';
import { connectorSetupPath } from '@/lib/connectorSetupPath';
import { GUIDE_TARGETS, type CommandLang } from '../../../supabase/functions/_shared/vertalCommands';

export type CommandSurface = 'chat' | 'vibe';
export type VertalCommandId = 'ajuda' | 'conectar' | 'chaves' | 'memoria' | 'esquecer' | 'creditos' | 'busca-web' | 'crm';
export type CommandGate = 'crm';

type L = Record<CommandLang, string>;

export interface VertalCommandDef {
  id: VertalCommandId | `legacy:${string}`;
  names: L;
  aliases: string[];
  description: L;
  argHint?: L;
  argRequired?: boolean;
  surfaces: CommandSurface[];
  gate?: CommandGate;
  /** Já existia: só aparece na paleta; a execução é a de sempre. */
  legacy?: boolean;
}

const same = (s: string): L => ({ pt: s, en: s, es: s });

export const VERTAL_COMMANDS: VertalCommandDef[] = [
  {
    id: 'ajuda',
    names: { pt: '/ajuda', en: '/help', es: '/ayuda' },
    aliases: ['/ajuda', '/help', '/ayuda', '/comandos', '/commands'],
    description: { pt: 'Mostra os comandos e como usar cada um', en: 'Shows every command and how to use it', es: 'Muestra los comandos y cómo usarlos' },
    surfaces: ['chat', 'vibe'],
  },
  {
    id: 'conectar',
    names: { pt: '/conectar', en: '/connect', es: '/conectar' },
    aliases: ['/conectar', '/connect', '/conector', '/connector'],
    description: {
      pt: 'Liga um conector (vertal-ai, spotify, github…) ou abre a lista',
      en: 'Turns on a connector (vertal-ai, spotify, github…) or opens the list',
      es: 'Activa un conector (vertal-ai, spotify, github…) o abre la lista',
    },
    argHint: { pt: 'vertal-ai | spotify | github | …', en: 'vertal-ai | spotify | github | …', es: 'vertal-ai | spotify | github | …' },
    surfaces: ['chat', 'vibe'],
  },
  {
    id: 'chaves',
    names: { pt: '/chaves', en: '/keys', es: '/claves' },
    aliases: ['/chaves', '/chave', '/keys', '/key', '/claves', '/clave', '/cofre', '/vault'],
    description: {
      pt: 'Guarda uma chave de API no cofre (cartão mascarado) ou abre o cofre',
      en: 'Saves an API key in your vault (masked card) or opens the vault',
      es: 'Guarda una clave de API en tu bóveda (tarjeta enmascarada) o abre la bóveda',
    },
    argHint: { pt: 'NOME_DA_VARIAVEL (opcional)', en: 'VARIABLE_NAME (optional)', es: 'NOMBRE_DE_VARIABLE (opcional)' },
    surfaces: ['chat', 'vibe'],
  },
  {
    id: 'memoria',
    names: { pt: '/memoria', en: '/memory', es: '/memoria' },
    aliases: ['/memoria', '/memória', '/memory', '/lembrancas', '/licoes', '/lições', '/lessons'],
    description: {
      pt: 'Mostra o que a Vertal lembra de você, incluindo as lições de erros já corrigidos',
      en: 'Shows what Vertal remembers about you, including lessons from fixed errors',
      es: 'Muestra lo que Vertal recuerda de ti, incluidas las lecciones de errores corregidos',
    },
    surfaces: ['chat', 'vibe'],
  },
  {
    id: 'esquecer',
    names: { pt: '/esquecer', en: '/forget', es: '/olvidar' },
    aliases: ['/esquecer', '/forget', '/olvidar', '/apagar-memoria'],
    description: { pt: 'Apaga da memória o que combinar com o texto (ou "tudo")', en: 'Deletes memories matching the text (or "all")', es: 'Borra de la memoria lo que coincida con el texto (o "todo")' },
    argHint: { pt: 'texto ou "tudo"', en: 'text or "all"', es: 'texto o "todo"' },
    argRequired: true,
    surfaces: ['chat', 'vibe'],
  },
  {
    id: 'creditos',
    names: { pt: '/creditos', en: '/credits', es: '/creditos' },
    aliases: ['/creditos', '/créditos', '/credits', '/saldo', '/balance'],
    description: { pt: 'Mostra seu saldo de créditos', en: 'Shows your credit balance', es: 'Muestra tu saldo de créditos' },
    surfaces: ['chat', 'vibe'],
  },
  {
    id: 'busca-web',
    names: { pt: '/busca-web', en: '/web', es: '/buscar-web' },
    aliases: ['/busca-web', '/buscar', '/busca', '/web', '/search', '/buscar-web'],
    description: { pt: 'Pesquisa na web e responde com as fontes', en: 'Searches the web and answers with sources', es: 'Busca en la web y responde con las fuentes' },
    argHint: { pt: 'o que pesquisar', en: 'what to search', es: 'qué buscar' },
    argRequired: true,
    surfaces: ['chat'],
  },
  {
    id: 'crm',
    names: same('/crm'),
    aliases: ['/crm'],
    description: { pt: 'Abre o Vertal CRM', en: 'Opens Vertal CRM', es: 'Abre Vertal CRM' },
    surfaces: ['chat'],
    gate: 'crm',
    legacy: true,
  },
];

/** Comandos que o Vibe Code já tinha (executados pelo código de sempre). */
export const VIBE_LEGACY_COMMANDS: VertalCommandDef[] = [
  ...PLAN_SLASH_COMMANDS.map((c) => ({ id: `legacy:${c.name}` as const, names: same(c.name), aliases: [c.name, ...c.aliases], description: same(c.description), argHint: c.argHint ? same(c.argHint) : undefined, argRequired: c.argRequired, surfaces: ['vibe' as const], legacy: true })),
  ...SLASH_COMMANDS.map((c) => ({ id: `legacy:${c.name}` as const, names: same(c.name), aliases: [c.name, ...c.aliases], description: same(c.description), argHint: c.argHint ? same(c.argHint) : undefined, argRequired: c.argRequired, surfaces: ['vibe' as const], legacy: true })),
  { id: 'legacy:/navegar', names: same('/navegar'), aliases: ['/navegar'], description: same('Vertal Navigator dentro do chat (ex.: /navegar abra example.com)'), argHint: same('tarefa'), argRequired: true, surfaces: ['vibe'], legacy: true },
  { id: 'legacy:/github', names: same('/github'), aliases: ['/github'], description: same('GitHub pela sua conexão (listar repositórios, ler, criar)'), argHint: same('o que fazer'), surfaces: ['vibe'], legacy: true },
];

export function commandsFor(surface: CommandSurface, gates: Partial<Record<CommandGate, boolean>> = {}): VertalCommandDef[] {
  const base = VERTAL_COMMANDS.filter((c) => c.surfaces.includes(surface) && (!c.gate || gates[c.gate]));
  return surface === 'vibe' ? [...base, ...VIBE_LEGACY_COMMANDS] : base;
}

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export interface PaletteItem {
  key: string;
  /** Texto que entra na caixa ao escolher. */
  insert: string;
  name: string;
  description: string;
  argHint?: string;
  legacy?: boolean;
}

/**
 * O que a paleta mostra para o texto atual. "/" lista tudo; "/con" filtra; "/conectar sp" lista os
 * conectores que combinam. Texto que não começa com "/" → nada.
 */
export function paletteItems(input: string, surface: CommandSurface, lang: CommandLang, gates: Partial<Record<CommandGate, boolean>> = {}): PaletteItem[] {
  if (!input.startsWith('/')) return [];
  const list = commandsFor(surface, gates);
  const sub = input.match(/^(\/\S+)\s+(\S*)$/);
  if (sub) {
    const def = findCommand(sub[1], surface, gates);
    if (def?.id !== 'conectar') return [];
    const typed = fold(sub[2]);
    return connectTargets()
      .filter((t) => !typed || fold(t.slug).includes(typed) || fold(t.label).includes(typed))
      .slice(0, 8)
      .map((t) => ({ key: `connect:${t.slug}`, insert: `${def.names[lang]} ${t.slug}`, name: `${def.names[lang]} ${t.slug}`, description: t.label }));
  }
  if (/\s/.test(input)) return [];
  const typed = fold(input);
  return list
    .filter((c) => [c.names[lang], c.names.pt, c.names.en, c.names.es, ...c.aliases].some((n) => fold(n).startsWith(typed)))
    .map((c) => ({
      key: c.id,
      insert: `${c.names[lang]}${c.argRequired || c.argHint ? ' ' : ''}`,
      name: c.names[lang],
      description: c.description[lang],
      argHint: c.argHint?.[lang],
      legacy: c.legacy,
    }));
}

export function findCommand(word: string, surface: CommandSurface, gates: Partial<Record<CommandGate, boolean>> = {}): VertalCommandDef | undefined {
  const w = fold(word);
  return commandsFor(surface, gates).find((c) => [c.names.pt, c.names.en, c.names.es, ...c.aliases].some((n) => fold(n) === w));
}

export interface ParsedVertalCommand {
  id: VertalCommandId;
  arg: string;
  def: VertalCommandDef;
}

/** Só comandos NOVOS (os antigos seguem pelo caminho de sempre). null = não é comando novo. */
export function parseVertalCommand(input: string, surface: CommandSurface, gates: Partial<Record<CommandGate, boolean>> = {}): ParsedVertalCommand | null {
  const m = input.trim().match(/^(\/[^\s]+)(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  const def = findCommand(m[1], surface, gates);
  if (!def || def.legacy || def.id.startsWith('legacy:')) return null;
  return { id: def.id as VertalCommandId, arg: (m[2] ?? '').trim(), def };
}

// ---------------------------------------------------------------------------
// Alvos do /conectar
// ---------------------------------------------------------------------------

export interface ConnectTarget {
  slug: string;
  label: string;
  /** one_click = Vertal AI; oauth/page = abre a página do conector; api_key = cartão mascarado do cofre. */
  how: 'one_click' | 'page' | 'api_key';
  route?: string;
  envKey?: string;
}

const VERTAL_AI_TARGET: ConnectTarget = { slug: 'vertal-ai', label: 'Vertal AI (IA no seu app, um clique)', how: 'one_click' };

export function envKeyFor(slug: string): string {
  const base = slug.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'API';
  return `${/^[A-Z]/.test(base) ? base : `X_${base}`}_API_KEY`.slice(0, 64);
}

export function connectTargets(): ConnectTarget[] {
  const out: ConnectTarget[] = [VERTAL_AI_TARGET];
  for (const c of connectors) {
    if (c.status !== 'available' || out.some((t) => t.slug === c.slug)) continue;
    const vaultEnv = c.internalRoute?.startsWith('/secrets') ? new URLSearchParams(c.internalRoute.split('?')[1] ?? '').get('env_key') ?? undefined : undefined;
    if (c.authType === 'api_key' && !c.internalRoute?.startsWith('/connectors')) {
      out.push({ slug: c.slug, label: c.name, how: 'api_key', envKey: vaultEnv ?? GUIDE_TARGETS.find((g) => g.slug === c.slug)?.envKey ?? envKeyFor(c.slug), route: connectorSetupPath(c) });
    } else {
      out.push({ slug: c.slug, label: c.name, how: 'page', route: c.internalRoute && !c.internalRoute.startsWith('/secrets') ? c.internalRoute : connectorSetupPath(c) });
    }
  }
  return out;
}

const TARGET_ALIASES: Record<string, string> = { vertal: 'vertal-ai', 'vertal-ia': 'vertal-ai', vertalai: 'vertal-ai', ia: 'vertal-ai', ai: 'vertal-ai', llm: 'vertal-ai' };

/** "/conectar Spotify" → alvo spotify. Desconhecido → null. */
export function resolveConnectTarget(arg: string): ConnectTarget | null {
  const a = fold(arg.trim()).replace(/\s+/g, '-');
  if (!a) return null;
  const slug = TARGET_ALIASES[a] ?? a;
  const all = connectTargets();
  return all.find((t) => t.slug === slug) ?? all.find((t) => fold(t.label).replace(/\s+/g, '-') === slug) ?? null;
}

/** Nome de variável aceito pelo cofre (mesma regra do kubo-secrets). */
export function normalizeEnvKey(raw: string): string | null {
  const k = raw.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  return /^[A-Z][A-Z0-9_]{1,63}$/.test(k) ? k : null;
}

export function isForgetAll(arg: string): boolean {
  return /^(tudo|all|todo|everything|toda a mem[óo]ria)$/i.test(arg.trim());
}

/** Idioma da interface (html lang → navegador → pt). */
export function uiLang(): CommandLang {
  if (typeof document !== 'undefined' && document.documentElement.lang) {
    const l = document.documentElement.lang.toLowerCase();
    if (l.startsWith('pt')) return 'pt';
    if (l.startsWith('es')) return 'es';
    if (l.startsWith('en') && typeof navigator !== 'undefined' && !navigator.language?.toLowerCase().startsWith('en')) {
      // Site em inglês por padrão; o idioma do navegador decide quando não é inglês.
      const n = navigator.language.toLowerCase();
      return n.startsWith('pt') ? 'pt' : n.startsWith('es') ? 'es' : 'en';
    }
    if (l.startsWith('en')) return 'en';
  }
  const n = typeof navigator !== 'undefined' ? navigator.language?.toLowerCase() ?? '' : '';
  return n.startsWith('es') ? 'es' : n.startsWith('en') ? 'en' : 'pt';
}
