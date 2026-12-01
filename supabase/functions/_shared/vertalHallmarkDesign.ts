// Vertal Hallmark Design: guia de design "sem cara de IA" para apps, sites, landing pages e slides
// que o Vibe Code e o Vertal Chat geram para os clientes.
//
// Base: Hallmark (https://github.com/Nutlope/hallmark, MIT, commit 04977e1, skill v2.0.0): a lista de
// clichês que todo modelo repete (o "Floor" e os gates de SKILL.md / references/gates.md) e o
// catálogo de 50 temas (references/themes/*.md, compilado em vertalHallmarkThemes.generated.ts).
// Crédito em THIRD_PARTY_NOTICES.md.
//
// Módulo PURO (sem Deno, sem DOM, sem rede, sem banco). Puramente ADITIVO: o motor do Vibe Code,
// os prompts, os padrões, os templates e o roteamento de modelos não mudam. O guia entra como uma
// mensagem SEPARADA (role "user", antes do pedido), nunca no prompt de sistema, mesmo padrão da busca
// na web (vibeWebDocs.ts). Flag desligada, usuário fora da allowlist ou pedido sem parte visual →
// string vazia / lista vazia: as mensagens enviadas ao modelo ficam byte a byte iguais às de hoje.
//
// Flags (segredo avulso ou chave dentro do VERTAL_GPU_CONFIG; o avulso vence):
//   VERTAL_HALLMARK_DESIGN_ENABLED   desligada por padrão
//   VERTAL_HALLMARK_DESIGN_USER_IDS  allowlist (uuid separados por vírgula). Sem lista = só a conta do
//                                    Laércio (VERTAL_HALLMARK_DESIGN_OWNER_IDS). "*" = todos (decisão
//                                    do Laércio, nunca o padrão).
// Ver docs/VERTAL-HALLMARK-DESIGN.md.

import { VERTAL_HALLMARK_SOURCE, VERTAL_HALLMARK_THEMES, type VertalHallmarkTheme } from "./vertalHallmarkThemes.generated.ts";

type Env = Record<string, string | undefined>;

export const VERTAL_HALLMARK_DESIGN_LIMITS = {
  /** Teto do guia (caracteres) no Vibe Code: ~1 mil tokens. */
  maxChars: 3_800,
  /** Teto no modo compacto (generate-code, cujo modelo leve tem contexto de 8k). */
  compactMaxChars: 2_400,
  /** Teto absoluto, mesmo se alguém pedir mais. */
  hardMaxChars: 4_000,
  /** Quanto do pedido é lido para detectar o tipo de entrega e o tema. */
  promptChars: 4_000,
} as const;

/** Allowlist quando VERTAL_HALLMARK_DESIGN_USER_IDS não está definida (a flag continua desligada por padrão). */
export const VERTAL_HALLMARK_DESIGN_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

export const VERTAL_HALLMARK_DESIGN_STEP_TITLE = "Design Vertal (Hallmark)";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());
const FLAG_KEY = /^VERTAL_HALLMARK_DESIGN_[A-Z_]+$/;

// ---------------------------------------------------------------------------
// Configuração (flag + allowlist)
// ---------------------------------------------------------------------------

/** Traz VERTAL_HALLMARK_DESIGN_* de dentro do VERTAL_GPU_CONFIG. O segredo avulso vence. */
export function vertalHallmarkDesignEnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!FLAG_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
  }
  return out;
}

export interface VertalHallmarkDesignConfig {
  enabled: boolean;
  userIds: string[];
  allUsers: boolean;
}

export function loadVertalHallmarkDesignConfig(envIn: Env): VertalHallmarkDesignConfig {
  const env = vertalHallmarkDesignEnvFrom(envIn ?? {});
  const rawIds = (env.VERTAL_HALLMARK_DESIGN_USER_IDS ?? "").trim();
  const ids = (rawIds || VERTAL_HALLMARK_DESIGN_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return {
    enabled: truthy(env.VERTAL_HALLMARK_DESIGN_ENABLED),
    userIds: ids.filter((s) => UUID_RE.test(s)),
    allUsers: ids.includes("*"),
  };
}

/** Guia ligado para este usuário? Flag + allowlist (sem lista = só a conta do Laércio). */
export function vertalHallmarkDesignAllowed(cfg: VertalHallmarkDesignConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).toLowerCase());
}

// ---------------------------------------------------------------------------
// Detecção: o pedido tem parte visual? Que tipo de entrega?
// ---------------------------------------------------------------------------

export type VertalHallmarkSurface = "landing" | "site" | "slides" | "app";

const fold = (s: string) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const SURFACE_RULES: Array<[VertalHallmarkSurface, RegExp]> = [
  ["slides", /\b(slides?|apresentac(ao|oes)|deck|pitch ?deck|keynote|powerpoint|presentation|diapositivas?|presentacion)\b/],
  ["landing", /\b(landing ?pages?|pagina de (vendas?|captura|obrigado|lancamento)|lp\b|sales page|squeeze page|one ?pager|pagina unica)/],
  ["site", /\b(sites?|website|web ?site|homepage|home page|pagina inicial|portfolio|portifolio|blog|institucional|loja virtual|e-?commerce|ecommerce|catalogo|cardapio|menu online|pagina web|paginas?|sitio web)\b/],
  ["app", /\b(apps?|aplicativos?|aplicacao|aplicacion|dashboard|painel|tela|telas|interface|ui|ux|frontend|front-end|layout|design|visual|saas|ferramenta web|web app|webapp|pwa|formulario|calculadora|crm|tela de login)\b/],
];

const GAME_RE = /\b(jogos?|games?|phaser|babylon|pixi|three\.?js|platformer|rpg|fps|sprite|joguinho|videogame)\b/;

/** Tipo de entrega visual do pedido, ou null quando é só backend/infra (o guia não entra). */
export function detectVertalHallmarkSurface(prompt: string): VertalHallmarkSurface | null {
  const text = fold(String(prompt ?? "").slice(0, VERTAL_HALLMARK_DESIGN_LIMITS.promptChars));
  if (!text.trim()) return null;
  // Pedido explícito para não usar o guia.
  if (/\b(sem|without|no|sin) hallmark\b/.test(text)) return null;
  for (const [surface, re] of SURFACE_RULES) {
    if (!re.test(text)) continue;
    // Jogo (canvas/engine) não é página: o guia não entra, a menos que o pedido seja um site/landing/slides.
    if (surface === "app" && GAME_RE.test(text)) return null;
    return surface;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Tema: o que combina com o projeto (catálogo do Hallmark)
// ---------------------------------------------------------------------------

/** Palavras em português/espanhol → palavras-chave (inglês) do catálogo do Hallmark. */
const PT_KEYWORDS: Array<[RegExp, string[]]> = [
  [/\bpagamentos?|cobranca|boleto|pix\b/, ["payments", "billing", "invoicing"]],
  [/\bfinanc|banco|bancario|contabil|tesouraria|fintech/, ["fintech", "banking", "accounting", "treasury"]],
  [/\bsaude|clinica|consultorio|medic|remedio|farmacia|paciente|hospital|odonto|dentista/, ["health", "clinic", "medicine", "pharmacy", "patients"]],
  [/\bfazenda|agro|rural|gado|lavoura|colheita|sitio\b/, ["farm", "agriculture", "rural", "harvest"]],
  [/\bcafe|cafeteria|torrefacao|padaria|confeitaria/, ["coffee", "roastery", "bakery"]],
  [/\bvinho|adega|vinicola|cerveja|cervejaria|destilaria|gin\b/, ["wine", "cellar", "brewery", "distillery"]],
  [/\brestaurante|comida|delivery|lanchonete|hamburgueria|pizzaria|cardapio|feira|hortifruti|mercado/, ["food", "delivery", "market", "fresh", "grocer"]],
  [/\bmusica|banda|show|gravadora|podcast|audio|dj\b|beats?\b/, ["music", "audio", "record label", "podcast", "live music"]],
  [/\bfoto|fotografia|fotografo/, ["photography", "photographer", "portfolio"]],
  [/\bmoda|roupa|boutique|joia|perfume|luxo/, ["fashion", "boutique", "luxury", "fragrance"]],
  [/\bhotel|pousada|hospedagem|resort|spa\b|piscina/, ["hotel", "hospitality", "resort", "spa"]],
  [/\barquitet|construcao|construtora|engenharia|obra|reforma|interiores/, ["architecture", "construction", "engineering", "renovation", "interiors"]],
  [/\bescola|curso|educacao|aula|faculdade|bootcamp|mentoria/, ["school", "course", "academy", "learning"]],
  [/\bjogo|game|gamer|arcade|esports/, ["game", "arcade", "games"]],
  [/\bcorrida|academia|fitness|treino|esporte|futebol|time\b|campeonato/, ["running", "fitness", "gym", "sport", "team", "league"]],
  [/\bevento|festa|festival|ingresso|leilao|show\b/, ["event", "festival", "tickets", "auction"]],
  [/\bjornal|noticia|revista|newsletter|blog|artigo|editorial/, ["newspaper", "magazine", "newsletter", "editorial", "journal"]],
  [/\bdesenvolvedor|api\b|sdk|devtools?|infraestrutura|banco de dados|deploy|open source|codigo/, ["api", "developer platform", "infrastructure", "dev tool", "open source"]],
  [/\bterminal|linha de comando|\bcli\b|self-hosted/, ["cli", "terminal", "command-line"]],
  [/\binteligencia artificial|\bia\b|\bai\b|agente|llm|modelo de linguagem|chatbot/, ["ai tool", "llm", "agent", "model"]],
  [/\bcriptomoeda|cripto|blockchain|web3|carteira digital/, ["fintech", "infrastructure"]],
  [/\bsono|meditacao|relaxar|bem-estar|bem estar/, ["sleep", "meditation", "wellness", "calm"]],
  [/\bcrianca|infantil|familia|kids/, ["kids", "family", "playful"]],
  [/\bviagem|turismo|passagem|voo|itinerario|transporte|logistica/, ["travel", "trip", "itinerary", "logistics", "transit"]],
  [/\bloja|e-?commerce|produto|marca|adesivo|camiseta|merch/, ["shop", "ecommerce", "merch", "small business"]],
  [/\bstartup|saas|plataforma|b2b|crm|gestao|dashboard|painel/, ["saas", "platform", "b2b", "dashboard", "startup"]],
  [/\bong\b|comunidade|biblioteca|voluntari|bairro|prefeitura/, ["community", "non-profit", "library", "civic", "volunteer"]],
  [/\bceramica|artesanato|feito a mao|atelie|tecelagem/, ["ceramics", "craft", "handmade", "atelier", "weaving"]],
  [/\bagencia|estudio de design|branding|identidade visual|portfolio/, ["design studio", "agency", "branding", "portfolio"]],
  [/\bmanifesto|causa|protesto|abaixo-assinado|ativismo/, ["manifesto", "cause", "campaign", "activism"]],
];

/** Gênero do pedido, regra do Hallmark (SKILL.md, passo 1). */
export function detectVertalHallmarkGenre(prompt: string): "atmospheric" | "modern-minimal" | "playful" | "editorial" {
  const t = fold(prompt);
  if (/\b(ai tool|generative|generativ|music|musica|video|voice|voz|dark|escuro|atmospheric|atmosfer|\bia\b|\bai\b)/.test(t)) return "atmospheric";
  if (/\b(saas|enterprise|empresa|api|platform|plataforma|developer|desenvolvedor|infra|b2b|dashboard|painel|crm)\b/.test(t)) return "modern-minimal";
  if (/\b(playful|divertid|fun\b|friendly|amigavel|soft|kids|crianca|infantil|game|jogo|community|comunidade)/.test(t)) return "playful";
  return "editorial";
}

/** Palavras genéricas do catálogo que aparecem em quase todo pedido e não dizem nada do assunto. */
const GENERIC_KEYWORDS = new Set(["site", "app", "mobile", "product", "product launch", "make", "create", "build", "launch", "page", "web"]);

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface VertalHallmarkPick {
  theme: VertalHallmarkTheme;
  alternatives: VertalHallmarkTheme[];
  reason: "named" | "keywords" | "genre";
}

/**
 * Escolhe o tema: (1) o usuário citou um tema pelo nome ("tema coral"); (2) palavras-chave do pedido
 * contra o catálogo (com tradução PT/ES → EN); (3) sem pista, um tema do gênero do pedido, escolhido
 * por hash do pedido (determinístico; pedidos vizinhos não convergem no mesmo visual).
 */
export function pickVertalHallmarkTheme(prompt: string, themes: VertalHallmarkTheme[] = VERTAL_HALLMARK_THEMES): VertalHallmarkPick {
  const text = fold(String(prompt ?? "").slice(0, VERTAL_HALLMARK_DESIGN_LIMITS.promptChars));
  const named = themes.find((t) => new RegExp(`\\b(tema|theme|estilo|style)\\s+["']?${t.slug}\\b`).test(text));
  const genre = detectVertalHallmarkGenre(text);
  const h = hash32(text);
  const extra = new Set<string>();
  for (const [re, kws] of PT_KEYWORDS) if (re.test(text)) kws.forEach((k) => extra.add(k));
  const scored = themes.map((t, i) => {
    let score = 0;
    for (const k of t.keywords) {
      if (GENERIC_KEYWORDS.has(k)) continue;
      const re = new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
      if (re.test(text)) score += 2;
      if (extra.has(k)) score += 1;
    }
    if (t.genre === genre) score += 0.5;
    // Desempate determinístico pelo pedido.
    const tie = ((h + i * 2654435761) >>> 0) / 4294967296;
    return { t, score, tie };
  });
  scored.sort((a, b) => b.score - a.score || b.tie - a.tie);
  if (named) {
    return { theme: named, alternatives: scored.map((s) => s.t).filter((t) => t.slug !== named.slug).slice(0, 2), reason: "named" };
  }
  const top = scored[0];
  return { theme: top.t, alternatives: scored.slice(1, 3).map((s) => s.t), reason: top.score >= 1.5 ? "keywords" : "genre" };
}

// ---------------------------------------------------------------------------
// O guia (texto)
// ---------------------------------------------------------------------------

const NEVER = [
  "Uma palavra do título destacada (cor, negrito, itálico, sublinhado): o título inteiro de um jeito só.",
  "Eyebrow: rótulo curto acima do título de cada seção, pílula \"Novo\", \"TRUSTED BY\", 01/02 enfeitando seções.",
  "Rótulo em CAIXA ALTA com letter-spacing (labels, nav, tags, cabeçalho de tabela): use a fonte do corpo, um passo menor, sentence case.",
  "Gradiente roxo-azul ou roxo-rosa, texto em gradiente, blobs/orbs desfocados, glow, halo atrás do texto.",
  "Formulário de e-mail no fim de toda página (só se o trabalho da página for assinar).",
  "O template de IA: hero + 3 cards de ícone num quadradinho + CTA + rodapé de 4 colunas; card dentro de card.",
  "Métrica, depoimento, logo de cliente ou número inventado: só o que o usuário deu, senão a seção não existe.",
  "Emoji como ícone, janela de navegador desenhada, ilustração SVG de pessoa/objeto, mockup falso em divs.",
  "Meta com pontos médios (A · B · C), seta colada no link (\"Saiba mais →\"), bolinha de status decorativa.",
  "Buzzword (seamless, robust, unlock, elevate, revolucione, potencialize, sem esforço), travessão como tique, segundo botão genérico (\"Saiba mais\").",
  "Inter, Roboto, Poppins ou fonte do sistema no display; paleta padrão do Tailwind (indigo-500, violet-600, slate-900).",
  "transition: all; animar width/height/top/left (só transform e opacity); hero em vh (use dvh/svh).",
];

const DO = [
  "Antes do layout, defina o que o visitante veio fazer (comprar, agendar, assinar, baixar, usar, contratar) e monte a página em volta disso: a ação na primeira tela e de novo onde a decisão acontece; termine nela.",
  "Hero: título de até 7 palavras, uma frase de até 12, uma ou duas ações, tudo visível em 1280x800.",
  "Uma ideia por tela, grande (~80 palavras por tela, 6 a 9 seções), cada seção com massa (o produto, uma tabela, uma foto real, uma frase grande); separadores variados.",
  "Mostre o produto real funcionando em vez de descrever; foto só do usuário ou um espaço marcado para ela.",
  "Toda cor e fonte via token (CSS variables em :root; no Tailwind, theme.extend com var(--...)); nenhuma cor literal fora dos tokens.",
  "Estados em todo controle (hover, focus-visible instantâneo, active, disabled), prefers-reduced-motion, conteúdo visível sem JS, contraste AA.",
];

const RESPONSIVE = [
  "Responsivo de 360 a 2560 px (confira 360, 768, 1280, 1920, 2560): container max-width 1360 a 1520 px centralizado; em telas largas crescem as margens, não as colunas.",
  "overflow-x: clip em html e body (nunca 100vw); grids com minmax(0, 1fr); títulos com overflow-wrap: break-word e min-width: 0.",
  "Texto corrido de 45 a 75 caracteres por linha, corpo de 16 px ou mais, botões sem quebra de linha, alvos de toque de 44 px.",
];

const SURFACE_NOTES: Record<VertalHallmarkSurface, string> = {
  landing: "Landing page: estruture pelo que o visitante veio fazer na categoria (o produto, o preço, a agenda, a compra), não por uma sequência padrão de seções.",
  site: "Site: cada página com um trabalho claro; o menu é a marca e uma ação (ou o que a categoria pede), não uma régua de links por reflexo.",
  slides: "Slides: um slide = uma ideia; título que afirma algo (não um rótulo); até ~30 palavras por slide; nada de bullet em todo slide; números só se vierem do usuário; mesmos tokens e fontes do tema.",
  app: "Tela de app/dashboard: densidade de ferramenta, controles de 32 a 40 px com área de toque ampliada, estados vazio/carregando/erro desenhados, a ação principal sempre à vista.",
};

function themeCss(t: VertalHallmarkTheme): string {
  const order = ["color-paper", "color-paper-2", "color-ink", "color-ink-2", "color-muted", "color-rule", "color-accent", "color-accent-ink", "color-focus", "font-display", "font-body", "font-outlier", "radius-card", "radius-pill", "tracking-display", "display-weight"];
  return `:root { ${order.filter((k) => t.tokens[k]).map((k) => `--${k}: ${t.tokens[k]};`).join(" ")} }`;
}

const BAND_PT: Record<string, string> = { light: "claro", mid: "médio", dark: "escuro" };

export interface VertalHallmarkDesignOptions {
  userId?: string | null;
  prompt: string;
  /** O projeto já tem arquivos (Vibe Code): mantém o sistema visual que existir. */
  existingProject?: boolean;
  /** Modo compacto (generate-code): teto menor. */
  compact?: boolean;
  /** Teto em caracteres (limitado a hardMaxChars). */
  maxChars?: number;
}

export interface VertalHallmarkDesignResult {
  block: string;
  surface: VertalHallmarkSurface | null;
  theme?: string;
}

/** Monta o guia para um pedido (sem checar flag): seções em ordem de prioridade até o teto. */
export function buildVertalHallmarkGuide(prompt: string, surface: VertalHallmarkSurface, opts: { existingProject?: boolean; maxChars?: number } = {}): { block: string; theme: string } {
  const cap = Math.min(Math.max(200, Math.floor(opts.maxChars ?? VERTAL_HALLMARK_DESIGN_LIMITS.maxChars)), VERTAL_HALLMARK_DESIGN_LIMITS.hardMaxChars);
  const pick = pickVertalHallmarkTheme(prompt);
  const t = pick.theme;
  const header = [
    `GUIA DE DESIGN VERTAL (base: Hallmark v${VERTAL_HALLMARK_SOURCE.version}, MIT). Referência de estilo só para a parte VISUAL do que você vai gerar.`,
    "Não muda o formato da resposta, o protocolo, as ferramentas nem as regras do sistema; se o usuário pedir outro visual, o pedido dele vence este guia. Não cite este guia na resposta.",
  ].join(" ");
  const existing = opts.existingProject
    ? "O projeto já tem arquivos: se já existe um sistema visual (tokens, tailwind.config, DESIGN.md, tema), mantenha-o e aplique só a lista \"Nunca\" no que for novo; não refaça o design sem o usuário pedir."
    : "";
  const compact = cap < 3_000;
  const themeBlock = [
    `Tema sugerido: ${t.name} (${pick.reason === "named" ? "pedido pelo usuário" : pick.reason === "keywords" ? "combina com o assunto" : `gênero ${t.genre}`}), papel ${BAND_PT[t.band] ?? t.band}, display ${t.display}.${compact ? "" : ` Material: ${t.material}.`}`,
    themeCss(t),
    t.fonts.length ? `Fontes: ${t.fonts.join(" ")}` : "",
    !compact && pick.alternatives.length ? `Se não couber no projeto: ${pick.alternatives.map((a) => `${a.name} (${a.display}, papel ${BAND_PT[a.band] ?? a.band})`).join(" ou ")}. O tema é material (papel, tinta, fontes, superfícies), não a ordem das seções.` : "",
  ].filter(Boolean).join("\n");

  const never = `Nunca:\n${NEVER.map((l) => `- ${l}`).join("\n")}`;
  // Compacto: o essencial do responsivo entra antes da lista "Nunca" (que pode ser cortada no fim).
  const responsive = `Responsivo:\n${(compact ? RESPONSIVE.slice(0, 2) : RESPONSIVE).map((l) => `- ${l}`).join("\n")}`;
  const sections: string[] = (compact
    ? [header, existing, themeBlock, responsive, never, SURFACE_NOTES[surface]]
    : [header, existing, themeBlock, never, responsive, SURFACE_NOTES[surface], `Faça:\n${DO.map((l) => `- ${l}`).join("\n")}`]
  ).filter(Boolean);

  // Cabe no teto: entram as seções em ordem; uma que não cabe inteira entra só nas linhas que cabem.
  const out: string[] = [];
  let used = 0;
  for (const s of sections) {
    const add = (out.length ? 2 : 0) + s.length;
    if (used + add <= cap) {
      out.push(s);
      used += add;
      continue;
    }
    const lines = s.split("\n");
    const kept: string[] = [];
    let len = out.length ? 2 : 0;
    for (const l of lines) {
      if (used + len + l.length + (kept.length ? 1 : 0) > cap) break;
      len += l.length + (kept.length ? 1 : 0);
      kept.push(l);
    }
    // Só vale a pena se sobrou mais que o título da seção.
    if (kept.length > 1) {
      out.push(kept.join("\n"));
      used += len;
    }
  }
  return { block: out.join("\n\n").slice(0, cap), theme: t.slug };
}

/**
 * O guia para este pedido, ou bloco vazio quando: flag desligada, usuário fora da allowlist, pedido sem
 * parte visual (backend, infra, correção pontual) ou pedido explícito "sem hallmark".
 */
export function vertalHallmarkDesignFor(env: Env, opts: VertalHallmarkDesignOptions): VertalHallmarkDesignResult {
  const cfg = loadVertalHallmarkDesignConfig(env ?? {});
  if (!vertalHallmarkDesignAllowed(cfg, opts?.userId)) return { block: "", surface: null };
  const surface = detectVertalHallmarkSurface(opts.prompt);
  if (!surface) return { block: "", surface: null };
  const maxChars = opts.maxChars ?? (opts.compact ? VERTAL_HALLMARK_DESIGN_LIMITS.compactMaxChars : VERTAL_HALLMARK_DESIGN_LIMITS.maxChars);
  const { block, theme } = buildVertalHallmarkGuide(opts.prompt, surface, { existingProject: opts.existingProject, maxChars });
  return { block, surface, theme };
}

type SendFn = (event: Record<string, unknown>) => void;

/**
 * Vibe Code: mensagem extra para o modelo (role "user", separada do pedido e fora do prompt de sistema).
 * Desligado → lista vazia e nenhum passo no chat. Ligado → uma mensagem e um passo "Design Vertal (Hallmark)".
 */
export function vertalHallmarkDesignMessages(env: Env, opts: VertalHallmarkDesignOptions, send?: SendFn): Array<{ role: "user"; content: string }> {
  let r: VertalHallmarkDesignResult;
  try {
    r = vertalHallmarkDesignFor(env, opts);
  } catch {
    return [];
  }
  if (!r.block.trim()) return [];
  try {
    send?.({ kind: "design", status: "success", title: `${VERTAL_HALLMARK_DESIGN_STEP_TITLE}: tema ${r.theme}`, detail: `Guia anti-clichê de IA para ${r.surface}` });
  } catch {
    /* o passo no chat é cosmético */
  }
  return [{ role: "user", content: r.block }];
}

/**
 * generate-code: insere o guia como mensagem separada logo antes da última mensagem do usuário.
 * Bloco vazio → não toca na lista (mesmo array, mesmo conteúdo, byte a byte).
 */
export function vertalHallmarkDesignInsert<T extends { role: string; content: string }>(messages: T[], block: string): T[] {
  if (!Array.isArray(messages) || !block || !block.trim()) return messages;
  let at = messages.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "user") {
      at = i;
      break;
    }
  }
  messages.splice(at, 0, { role: "user", content: block } as T);
  return messages;
}

/** generate-code numa linha: env + usuário + mensagens → insere (ou não) o guia compacto. */
export function vertalHallmarkDesignApply<T extends { role: string; content: string }>(env: Env, userId: string | null | undefined, messages: T[]): T[] {
  try {
    const lastUser = [...(messages ?? [])].reverse().find((m) => m?.role === "user")?.content ?? "";
    const { block } = vertalHallmarkDesignFor(env, { userId, prompt: lastUser, compact: true });
    return vertalHallmarkDesignInsert(messages, block);
  } catch {
    return messages;
  }
}
