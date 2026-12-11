// Vibe Code · app novo em conversa nova = projeto novo (correção, 2026-12-07).
//
// Bug reproduzido ao vivo (rodada 1, 07/12): uma conversa NOVA no Vibe Code pedindo um app NOVO ("crie um app
// de tarefas") abria o app velho do projeto ativo do navegador ("Lista de Compras", a9a60966). Duas causas:
//   1. vibe-code-agent: shouldSeedFromProjectApp (VERTAL_VIBE_PROJECT_BIND_ENABLED=all) semeava o pedido com
//      projects.generated_code do projeto mandado pelo cliente, viesse de onde viesse;
//   2. creative-router: attachChatProject/lastChatAppProjectId anexava o projeto do ÚLTIMO app da conversa do
//      chat a um vibe_code "start" de OUTRO app.
//
// Regra nova: pedido de app novo numa conversa nova → projeto novo, sem semente. A semente (o app salvo como
// ponto de partida) só vale quando o pedido continua aquele projeto/conversa (edição, "continue", cita o nome do app).
//
// É correção de bug, então vale para TODOS, atrás de um kill switch LIGADO por padrão:
//   VERTAL_VIBE_FRESH_PROJECT  (secret avulso ou chave dentro de VERTAL_GPU_CONFIG)
//   "false"/"off"/"0"/"no"/"não" = desliga e volta exatamente ao comportamento anterior.
// Módulo PURO (sem Deno, sem rede). Ver docs/VIBE-CODE-PROJETO-NOVO.md.

type Env = Record<string, string | undefined>;

const OFF = /^(0|false|off|no|n[ãa]o|disabled?)$/i;

/** Kill switch: ligado por padrão (correção de bug). O secret avulso vence a chave do VERTAL_GPU_CONFIG. */
export function vibeFreshProjectEnabled(env: Env | null | undefined): boolean {
  try {
    const e = env ?? {};
    const direct = (e.VERTAL_VIBE_FRESH_PROJECT ?? "").trim();
    if (direct) return !OFF.test(direct);
    const raw = (e.VERTAL_GPU_CONFIG ?? "").trim();
    if (!raw) return true;
    const cfg = JSON.parse(raw) as Record<string, unknown>;
    const v = cfg && typeof cfg === "object" ? cfg.VERTAL_VIBE_FRESH_PROJECT : undefined;
    if (v === false) return false;
    if (typeof v === "string" && OFF.test(v.trim())) return false;
    return true;
  } catch {
    return true;
  }
}

// ---------------------------------------------------------------------------
// Detecção (pt, en, es)
// ---------------------------------------------------------------------------

const CREATE_VERB =
  /\b(cri[ae]r?|cria|fa[çc]a|fazer|faz|mont[ae]r?|ger[ae]r?|constru[ai]r?|construa|desenvolv[ae]r?|programe|quero|preciso de|i want|i need|build|create|make|generate|develop|code|crea[r]?|haz|hacer|construye|genera|necesito|quiero)\b/i;
const APP_NOUN =
  /\b(apps?|aplicativos?|aplicaci[óo]n|aplicaciones|web ?apps?|webapp|sites?|websites?|p[áa]ginas?|landing(?: ?page)?|sistemas?|plataformas?|platforms?|jogos?|games?|juegos?|dashboards?|pain[ée]is|chat ?bots?|bots?|lojas?|stores?|shops?|tiendas?|ferramentas?|tools?|herramientas?|saas|mvp|portf[óo]lios?|blogs?|calculadoras?|calculators?)\b/i;
/** "um/uma/novo/outro app", "a new app", "an app", "un nuevo sitio". */
const NEW_MARK =
  /\b(?:um|uma|novo|nova|outro|outra|a|an|new|another|un|una|nuevo|nueva|otro|otra)\s+(?:\w+\s+){0,3}?(?:apps?|aplicativos?|aplicaci[óo]n|web ?apps?|webapp|sites?|websites?|p[áa]ginas?|landing|sistemas?|plataformas?|platforms?|jogos?|games?|juegos?|dashboards?|chat ?bots?|bots?|lojas?|stores?|shops?|tiendas?|ferramentas?|tools?|herramientas?|saas|mvp|portf[óo]lios?|blogs?|calculadoras?|calculators?)\b/i;

/** O pedido fala do app/projeto que já existe ("neste app", "this app", "o app que eu fiz"). */
const REFERS_EXISTING =
  /\b(?:est[ea]|ess[ea]|nest[ea]|ness[ea]|dest[ea]|dess[ea]|no|na|meu|minha)\s+(?:mesm[oa]\s+)?(?:app|aplicativo|projeto|site|sistema|c[óo]digo|jogo|p[áa]gina)\b(?!\s+(?:de|para|com|que)\b)|\b(?:app|aplicativo|projeto|site)\s+(?:atual|existente|que (?:j[áa] )?(?:fiz|criei|tenho|existe))\b|\b(?:this|that|my|our|current|existing)\s+(?:same\s+)?(?:app|project|site|website|code|game|page)\b(?!\s+(?:for|to|with|that)\b)|\b(?:the\s+)?(?:app|project|site)\s+(?:i|we)\s+(?:made|built|created|have)\b|\b(?:este|ese|mi)\s+(?:app|proyecto|sitio|c[óo]digo)\b/i;
/** Pedido que começa por um verbo de edição/continuação ("Adicione…", "Continue…", "Add…", "Fix…"). */
const EDIT_START =
  /^\s*(?:(?:por favor|please|agora|now|ok|beleza|vamos|let'?s)[,!\s]+)?(?:continu[ae]\w*|retom\w+|adicion[ae]\w*|acrescent\w+|inclu[ai]\w*|edit[ae]\w*|alter[ae]\w*|mud[ae]\w*|troqu\w+|corrij\w*|corrig\w+|consert\w+|arrum\w+|melhor[ae]\w*|ajust\w+|atualiz\w+|remov\w+|tir[ae]\b|coloqu\w+|ponha|bot[ae]\b|continue|resume|add|edit|change|fix|update|improve|tweak|remove|rename|refactor|extend|put|agreg\w*|añad\w+|anad\w+|cambi\w+|arregl\w+|mejor\w+|quit\w+)\b/i;

/** Pedido de app NOVO (criar um app/site/jogo…), sem falar do app que já existe. */
export function isNewAppRequest(prompt: string | null | undefined): boolean {
  const t = String(prompt ?? "").slice(0, 1200);
  if (!t.trim()) return false;
  // Só a primeira frase/linha manda (o resto costuma ser a especificação do app novo).
  const head = t.split(/\n|(?<=[.!?])\s/)[0] ?? t;
  if (EDIT_START.test(head) || REFERS_EXISTING.test(t.slice(0, 400))) return false;
  if (NEW_MARK.test(head) && (CREATE_VERB.test(head) || /^\s*(?:um|uma|a|an|un|una)\s/i.test(head))) return true;
  // "App web de lista de tarefas…" / "Todo app with…" (especificação direta de app, sem verbo).
  if (/^\s*(?:app|aplicativo|web ?app|site|website|landing(?: page)?|jogo|game|sistema|plataforma|chat ?bot|loja|dashboard)\b/i.test(head)) return true;
  return CREATE_VERB.test(head) && APP_NOUN.test(head);
}

const STOP = new Set([
  "para", "com", "uma", "que", "dos", "das", "pelo", "pela", "web", "app", "apps", "aplicativo", "site", "the", "and", "for",
  "with", "your", "from", "this", "that", "brasil", "português", "portugues", "responsivo", "responsiva", "simples", "premium",
  "build", "create", "make", "crie", "criar", "cria", "faça", "novo", "nova", "new",
]);

const words = (s: string) =>
  String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w));

/** Nome próprio no título do projeto ("SunkAI", "MūskAI", "\"Pizzaria Bella\"") — se o pedido cita, é o mesmo app. */
function titleNames(title: string): string[] {
  const out = new Set<string>();
  for (const m of String(title ?? "").matchAll(/["“']([^"”']{3,40})["”']/g)) out.add(m[1].trim().toLowerCase());
  for (const m of String(title ?? "").matchAll(/\b([A-Za-zÀ-ÿ]*[a-zà-ÿ][A-ZÀ-Ý][A-Za-zÀ-ÿ0-9]*|[A-ZÀ-Ý]{2,}[a-zà-ÿ]+[A-Za-zÀ-ÿ0-9]*)\b/g)) out.add(m[1].toLowerCase());
  return [...out].filter((n) => n.length >= 3);
}

/** O pedido cita o app do projeto (nome próprio do título, ou quase todas as palavras do título). */
export function refersToProject(prompt: string | null | undefined, projectTitle: string | null | undefined): boolean {
  const p = String(prompt ?? "").toLowerCase();
  const title = String(projectTitle ?? "");
  if (!p.trim() || !title.trim()) return false;
  if (titleNames(title).some((n) => p.includes(n))) return true;
  // Título cortado ("…responsi…"): a última palavra está pela metade e não conta.
  const cut = /(?:…|\.\.\.)\s*$/.test(title);
  const base = cut ? title.replace(/(?:…|\.\.\.)\s*$/, "").replace(/\S+$/, "") : title;
  const tw = [...new Set(words(base))];
  if (tw.length < 2) return false;
  const pw = new Set(words(p));
  const hit = tw.filter((w) => pw.has(w)).length;
  return hit / tw.length >= 0.75;
}

export interface FreshProjectInput {
  enabled: boolean;
  /** true quando este pedido abre a conversa (não veio conversationId válido do usuário). */
  isNewConversation: boolean;
  prompt: string;
  /** Projeto que veio no pedido (o "ativo" do navegador ou o do último app do chat). */
  projectId: string | null;
  projectTitle?: string | null;
  /** O projeto já tem um app (generated_code) ou arquivos no cofre. */
  projectHasApp: boolean;
  /**
   * VIBE_EMPTY_PROJECT_CLAIMED (11/12/2026, MABUX): o projeto (mesmo vazio) já pertence a OUTRA conversa do Vibe Code.
   * Caso real: conversa nova pedindo a landing do MABUX caiu no projeto vazio "Fabi Diário" (f9262562), que era o
   * "ativo" do navegador e já tinha a conversa dele; a landing foi gravada lá, publicada como vertal-fabi-diario-… e
   * listada como "Fabi Diário". Projeto vazio só é reaproveitado quando ninguém o usa ainda (recém-criado).
   */
  projectHasOtherConversation?: boolean;
}

/**
 * Conversa nova + pedido de app novo + o projeto do pedido já tem OUTRO app → projeto novo (sem semente).
 * Qualquer outro caso → nada muda (continua o projeto, com a semente de antes).
 */
export function shouldStartFreshProject(input: FreshProjectInput): boolean {
  if (!input?.enabled || !input.isNewConversation || !input.projectId) return false;
  // Projeto vazio e livre (recém-criado, sem conversa): usa ele mesmo. Vazio mas de outra conversa: segue a regra abaixo.
  if (!input.projectHasApp && !input.projectHasOtherConversation) return false;
  if (!isNewAppRequest(input.prompt)) return false;
  return !refersToProject(input.prompt, input.projectTitle);
}

/**
 * Chat → Vibe Code: anexa o projeto do último app do chat SÓ quando o pedido continua esse app.
 * "start" de app novo (que não cita o app do chat) segue sem projeto (o Vibe Code abre um projeto novo).
 */
export function shouldAttachChatProject(input: {
  enabled: boolean;
  op: string | undefined;
  prompt: string;
  chatAppTitle?: string | null;
}): boolean {
  if (!input?.enabled) return true;
  if (input.op !== "start") return true;
  if (!isNewAppRequest(input.prompt)) return true;
  return refersToProject(input.prompt, input.chatAppTitle);
}

/**
 * Título do projeto novo. VIBE_SMART_TITLE (10/12/2026, teste do app Fabi): antes era o pedido cru ("Crie o app \"Fabi – Psic
 * Chat IA\" (português do Brasil), slogan…"). Agora: nome entre aspas depois de app/site/jogo…, ou linha "Nome:", ou o começo
 * do pedido sem o verbo ("crie um app de tarefas" → "App de tarefas"). Desligar: VERTAL_VIBE_SMART_TITLE=false (volta ao cru).
 */
const NAMED_RE = /\b(?:app|aplicativo|site|website|jogo|game|sistema|projeto|plataforma|p[áa]gina|landing(?:\s+page)?|loja|application|aplicaci[óo]n|juego|tienda)\s+(?:chamad[oa]\s+|com o nome\s+|named\s+|called\s+|llamad[oa]\s+)?["“'«]([^"”'»\n]{2,60})["”'»]/i;
/** VIBE_TITLE_CALLED (11/12/2026): "app de contador simples chamado \"X\"" — palavras entre o tipo e "chamado". */
const CALLED_RE = /\b(?:chamad[oa]|com o nome(?: de)?|de nome|named|called|llamad[oa])\s+["“'«]([^"”'»\n]{2,60})["”'»]/i;
const NAME_LINE_RE = /^\s*(?:[-*]\s*)?(?:Nome(?: do app)?|Name|Nombre)\s*:\s*(.{2,60}?)\s*$/im;
const LEAD_RE = /^(?:(?:por favor|please|pfv|oi|ol[áa]|hey)[,!]?\s+)?(?:(?:me\s+)?(?:crie|cria|criar|fa[çc]a|faz|fazer|monte|monta|montar|construa|construir|gere|gerar|desenvolva|desenvolver|programe|quero|queria|preciso(?:\s+de)?|build|create|make|generate|develop|i\s+want|i\s+need|crea|haz|construye|genera|quiero|necesito)\s+)(?:pra mim\s+|para mim\s+|me\s+)?(?:(?:umas|uns|uma|um|an|a|o|the|una|un|el|la)\s+)?/i;
function smartTitleOff(): boolean {
  try {
    const v = (globalThis as { Deno?: { env?: { get?: (k: string) => string | undefined } } }).Deno?.env?.get?.("VERTAL_VIBE_SMART_TITLE");
    return /^(0|false|off|no|n[ãa]o)$/i.test(String(v ?? "").trim());
  } catch {
    return false;
  }
}
const cut60 = (t: string) => (t.length > 60 ? `${t.slice(0, 59).trimEnd()}…` : t);
export function freshProjectTitle(prompt: string): string {
  const raw = String(prompt ?? "");
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return "Novo app";
  if (smartTitleOff()) return cut60(clean);
  const named = NAMED_RE.exec(raw)?.[1]?.trim() || CALLED_RE.exec(raw.split(/\n/)[0] ?? "")?.[1]?.trim() || NAME_LINE_RE.exec(raw)?.[1]?.trim();
  if (named) return cut60(named);
  const first = (raw.split(/\n/).find((l) => l.trim()) ?? clean).replace(/\s+/g, " ").trim();
  let t = first.replace(LEAD_RE, "").split(/(?<=[.!?])\s|[:;]\s/)[0].replace(/[.!?:;,\s]+$/, "").trim();
  if (t.length < 3) t = clean;
  return cut60(t.charAt(0).toUpperCase() + t.slice(1));
}

/** Passo curto do chat quando o Vibe Code abre um projeto novo. */
export function freshProjectStepDetail(lang: "pt" | "en" | "es" = "pt"): string {
  if (lang === "en") return "New app in a new conversation: I opened a fresh project instead of reusing the previous app.";
  if (lang === "es") return "App nueva en una conversación nueva: abrí un proyecto nuevo en vez de reutilizar la app anterior.";
  return "App novo numa conversa nova: abri um projeto novo em vez de reaproveitar o app anterior.";
}
