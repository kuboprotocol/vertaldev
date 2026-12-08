// Crescer na internet (VERTAL_WEB_GROWTH) · catálogo de canais. Puro: roda na edge (creative-router),
// no navegador (tela /crescer e chat) e no Vitest.
//
// Cada canal diz, com honestidade, COMO o radar lê, COMO publica e COMO mede — sempre por caminhos que já
// existem no Vertal Dev (regra do Laércio: nada de OAuth/conector novo):
//   - leitura: "navigator" = a sessão do PRÓPRIO usuário no Vertal Navigator (navd_growth.py, só leitura);
//              "api"       = API do X (opcional, atrás de config; a conta de API da Vertal está sem saldo);
//              "web"       = busca pública (DuckDuckGo + leitura pelo Jina, a mesma do chat) e RSS público.
//   - publicação: "social"  = ferramenta `social` (posts automáticos: API pelo Vertal Fluxos ou, com o PR #467,
//              via navegador em navd_social.py); "intent" = o usuário publica a resposta ele mesmo (link de
//              intenção/abrir o post + texto copiado); "draft" = rascunho/documento (site/blog do usuário).
//   - medição: "navigator" (perfil/analytics do usuário), "api" (opcional), "manual" (o usuário cola os números).
//
// Status por canal (o que é real hoje × simulado) fica em CHANNEL_STATUS e no doc docs/VERTAL-WEB-GROWTH.md.

export type GrowthChannel = "x" | "linkedin" | "threads" | "instagram" | "facebook" | "bluesky" | "communities" | "web";

export type ReadMode = "navigator" | "api" | "web";
export type PublishMode = "social" | "intent" | "draft";
export type MeasureMode = "navigator" | "api" | "manual";

/** real = testado de ponta a ponta com dados reais; simulated = só em página/dados simulados; planned = desenhado, depende de outro PR/flag. */
export type ChannelStatus = "real" | "simulated" | "planned";

export interface ChannelSpec {
  key: GrowthChannel;
  name: { pt: string; en: string; es: string };
  /** Ordem de preferência para ler sinais (o primeiro disponível vence). */
  read: ReadMode[];
  /** Post novo: como sai. Resposta: sempre "intent" (o humano publica; regra de automação do X). */
  publishPost: PublishMode;
  publishReply: PublishMode;
  measure: MeasureMode[];
  /** Rede da ferramenta `social` que publica este canal (null = não publica por lá). */
  socialNetwork: "x" | "linkedin" | "threads" | "instagram" | "facebook" | "bluesky" | null;
  /** Limite do texto da resposta (caracteres simples; o X usa xLength do socialPosts). */
  replyMax: number;
  /** Busca pública por canal (o radar usa quando não há leitura melhor). {q} = termo. */
  webQueries: string[];
  /** Link para o usuário publicar a RESPOSTA ele mesmo. {id} id do post, {text} texto, {url} link do post. null = abre o post e copia o texto. */
  replyIntent: string | null;
  status: { read: ChannelStatus; publish: ChannelStatus; measure: ChannelStatus };
  note: string;
}

export const CHANNELS: Record<GrowthChannel, ChannelSpec> = {
  x: {
    key: "x",
    name: { pt: "X (Twitter)", en: "X (Twitter)", es: "X (Twitter)" },
    read: ["api", "navigator", "web"],
    publishPost: "social",
    publishReply: "intent",
    measure: ["api", "navigator", "manual"],
    socialNetwork: "x",
    replyMax: 280,
    webQueries: ["site:x.com {q}"],
    replyIntent: "https://x.com/intent/post?in_reply_to={id}&text={text}",
    status: { read: "simulated", publish: "planned", measure: "simulated" },
    note: "Canal mais completo. Leitura pela sessão do usuário no Navigator (busca 'Top'/'Latest', perfis vigiados, perfil próprio com views e salvamentos); API do X só se a conta de API tiver saldo e a config ligar. Post novo sai pela ferramenta social; resposta, sempre pelo próprio usuário (link de intenção).",
  },
  linkedin: {
    key: "linkedin",
    name: { pt: "LinkedIn", en: "LinkedIn", es: "LinkedIn" },
    read: ["web"],
    publishPost: "social",
    publishReply: "intent",
    measure: ["manual"],
    socialNetwork: "linkedin",
    replyMax: 1250,
    webQueries: ["site:linkedin.com/posts {q}", "site:linkedin.com/pulse {q}"],
    replyIntent: null,
    status: { read: "real", publish: "planned", measure: "planned" },
    note: "Radar por busca pública (posts indexados). Post novo pela ferramenta social (via navegador com o PR #467). Comentário: o usuário abre o post e cola o texto aprovado. Métricas: o usuário cola os números.",
  },
  threads: {
    key: "threads",
    name: { pt: "Threads", en: "Threads", es: "Threads" },
    read: ["web"],
    publishPost: "social",
    publishReply: "intent",
    measure: ["manual"],
    socialNetwork: "threads",
    replyMax: 500,
    webQueries: ["site:threads.net {q}", "site:threads.com {q}"],
    replyIntent: null,
    status: { read: "real", publish: "planned", measure: "planned" },
    note: "Radar por busca pública. Post novo só via navegador (navd_social.py, PR #467). Resposta: o usuário abre o post e cola o texto.",
  },
  instagram: {
    key: "instagram",
    name: { pt: "Instagram", en: "Instagram", es: "Instagram" },
    read: ["web"],
    publishPost: "social",
    publishReply: "intent",
    measure: ["manual"],
    socialNetwork: "instagram",
    replyMax: 2200,
    webQueries: ["site:instagram.com/p {q}", "site:instagram.com/reel {q}"],
    replyIntent: null,
    status: { read: "real", publish: "planned", measure: "planned" },
    note: "Radar por busca pública (o Instagram pede login para quase tudo). Post só com foto, pela ferramenta social. Comentário: o usuário cola o texto aprovado.",
  },
  facebook: {
    key: "facebook",
    name: { pt: "Página do Facebook", en: "Facebook Page", es: "Página de Facebook" },
    read: ["web"],
    publishPost: "social",
    publishReply: "intent",
    measure: ["manual"],
    socialNetwork: "facebook",
    replyMax: 2000,
    webQueries: ["site:facebook.com/groups {q}"],
    replyIntent: null,
    status: { read: "real", publish: "planned", measure: "planned" },
    note: "Radar por busca pública (grupos abertos indexados). Post na Página pela ferramenta social. Comentário: o usuário cola o texto aprovado.",
  },
  bluesky: {
    key: "bluesky",
    name: { pt: "Bluesky", en: "Bluesky", es: "Bluesky" },
    read: ["web"],
    publishPost: "social",
    publishReply: "intent",
    measure: ["manual"],
    socialNetwork: "bluesky",
    replyMax: 300,
    webQueries: ["site:bsky.app {q}"],
    replyIntent: null,
    status: { read: "real", publish: "planned", measure: "planned" },
    note: "Já está no catálogo da ferramenta social como 'precisa do app no motor'. Radar por busca pública; post só quando o app bluesky do motor existir.",
  },
  communities: {
    key: "communities",
    name: { pt: "Comunidades e fóruns", en: "Communities & forums", es: "Comunidades y foros" },
    read: ["web"],
    publishPost: "draft",
    publishReply: "intent",
    measure: ["manual"],
    socialNetwork: null,
    replyMax: 3000,
    webQueries: [
      "site:reddit.com {q}",
      "site:news.ycombinator.com {q}",
      "site:dev.to {q}",
      "site:stackoverflow.com {q}",
      "site:indiehackers.com {q}",
      "site:tabnews.com.br {q}",
    ],
    replyIntent: null,
    status: { read: "real", publish: "real", measure: "planned" },
    note: "Discussões abertas onde uma resposta útil ajuda (Reddit, Hacker News, dev.to, Stack Overflow, Indie Hackers, TabNews). Resposta sempre pelo próprio usuário, com teto diário; nunca link sem contexto (regra das comunidades).",
  },
  web: {
    key: "web",
    name: { pt: "Site e blog (SEO)", en: "Website & blog (SEO)", es: "Sitio y blog (SEO)" },
    read: ["web"],
    publishPost: "draft",
    publishReply: "draft",
    measure: ["manual"],
    socialNetwork: null,
    replyMax: 0,
    webQueries: ["{q}", "{q} como fazer", "{q} vs"],
    replyIntent: null,
    status: { read: "real", publish: "simulated", measure: "planned" },
    note: "Ideias de artigo a partir de tendências públicas (Google Trends RSS + busca) para o site do usuário: palavra-chave, título, roteiro e fontes. O artigo sai como rascunho; o aviso ao IndexNow só roda para o site do usuário depois de conferir a chave publicada nele.",
  },
};

export const CHANNEL_KEYS = Object.keys(CHANNELS) as GrowthChannel[];

/** Apelidos → canal. */
export function normalizeChannel(v: unknown): GrowthChannel | null {
  const s = String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/g, "");
  const map: Record<string, GrowthChannel> = {
    x: "x", twitter: "x", tweet: "x", xcom: "x",
    linkedin: "linkedin", li: "linkedin",
    threads: "threads",
    instagram: "instagram", insta: "instagram", ig: "instagram",
    facebook: "facebook", fb: "facebook", face: "facebook",
    bluesky: "bluesky", bsky: "bluesky",
    communities: "communities", comunidades: "communities", forums: "communities", foruns: "communities", forum: "communities", reddit: "communities", hackernews: "communities", hn: "communities", devto: "communities",
    web: "web", site: "web", blog: "web", seo: "web", google: "web",
  };
  return map[s] ?? null;
}

export function channelName(c: GrowthChannel, lang: string): string {
  const l = lang.startsWith("en") ? "en" : lang.startsWith("es") ? "es" : "pt";
  return CHANNELS[c].name[l];
}
