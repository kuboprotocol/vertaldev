/**
 * Interpretação do pedido (UNIVERSAL_INPUT): transforma o texto do cliente (pt, en ou es) e os anexos em
 * necessidades (capacidade + quantidade + opções). Sem custo e sem chamar IA, para o plano aparecer na hora e ser
 * previsível; o que não for reconhecido vira texto (o Agente de Conteúdo responde).
 *
 * Fonte única: roda no navegador (src/lib/universalInput/interpret.ts re-exporta este arquivo) e no servidor, como
 * ferramenta do agente da Vertal AI no Vertal Chat e no Vibe Code (UNIVERSAL_INPUT_AGENT, ver agentTool.ts).
 */
import type { AttachmentKind, CapabilityId, Interpretation, Lang, Need } from './types.ts';
import { youtubeWatchRequest } from '../youtubeWatch/core.ts'; // YOUTUBE_WATCH: link do YouTube + "assista/resuma" = assistir o vídeo

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const NUMBER_WORDS: Record<string, number> = {
  um: 1, uma: 1, one: 1, a: 1, an: 1, un: 1, uno: 1,
  dois: 2, duas: 2, two: 2, dos: 2, par: 2, pair: 2,
  tres: 3, three: 3,
  quatro: 4, four: 4, cuatro: 4,
  cinco: 5, five: 5,
  seis: 6, six: 6,
  sete: 7, seven: 7, siete: 7,
  oito: 8, eight: 8, ocho: 8,
  nove: 9, nine: 9, nueve: 9,
  dez: 10, ten: 10, diez: 10,
};

/** Limite de peças por capacidade num único pedido (protege o crédito do cliente de um número digitado errado). */
const MAX_QUANTITY: Partial<Record<CapabilityId, number>> = { image: 10, design: 10, text: 5, music: 3, video_short: 3 };

interface Rule {
  capability: CapabilityId;
  /** Termos já normalizados (sem acento, minúsculos). Casam como palavra/expressão inteira. */
  terms: string[];
}

// Ordem importa só para a ordem das peças no plano.
const RULES: Rule[] = [
  { capability: 'brand_identity', terms: ['identidade visual', 'identidad visual', 'brand identity', 'visual identity', 'logotipo', 'logomarca', 'logo', 'logos', 'branding'] },
  { capability: 'marketing', terms: ['campanha', 'campanhas', 'campaign', 'campaigns', 'campana', 'campanas', 'publicidade', 'publicitaria', 'publicitario', 'propaganda', 'advertising', 'publicidad', 'marketing', 'divulgar', 'divulgacao', 'promover', 'promote', 'promocionar', 'lancamento', 'launch', 'lanzamiento'] },
  { capability: 'image_edit', terms: ['editar imagem', 'editar a imagem', 'editar essa imagem', 'editar esta imagem', 'editar foto', 'editar a foto', 'edite a imagem', 'edite a foto', 'edit image', 'edit the image', 'edit this image', 'edit photo', 'edit the photo', 'editar imagen', 'editar la imagen', 'editar esta imagen', 'remover fundo', 'tirar o fundo', 'remove background', 'quitar fondo', 'retocar', 'retouch'] },
  { capability: 'design', terms: ['post', 'posts', 'story', 'stories', 'banner', 'banners', 'cartaz', 'cartazes', 'poster', 'posters', 'flyer', 'flyers', 'panfleto', 'folheto', 'arte', 'artes', 'thumbnail', 'capa para', 'cartel', 'carteles', 'volante'] },
  { capability: 'image', terms: ['imagem', 'imagens', 'ilustracao', 'ilustracoes', 'image', 'images', 'picture', 'pictures', 'illustration', 'illustrations', 'imagen', 'imagenes', 'ilustracion', 'ilustraciones', 'foto', 'fotos', 'photo', 'photos'] },
  { capability: 'music', terms: ['musica', 'musicas', 'jingle', 'jingles', 'cancao', 'trilha sonora', 'trilha', 'song', 'songs', 'music', 'soundtrack', 'cancion', 'canciones', 'banda sonora'] },
  // "baixar o vídeo" antes de "vídeo": senão o termo curto cobre o pedido de download (UNIVERSAL_INPUT_AGENT).
  { capability: 'downloader', terms: ['baixar video', 'baixar o video', 'download video', 'download the video', 'descargar video', 'descargar el video'] },
  { capability: 'video_ai', terms: ['video com ia', 'video realista', 'ai video', 'realistic video', 'video con ia', 'video realista con ia'] },
  { capability: 'video_short', terms: ['video', 'videos', 'reels', 'reel', 'shorts', 'tiktok', 'tik tok', 'audiovisual'] },
  { capability: 'presentation', terms: ['apresentacao', 'apresentacoes', 'slides', 'slide', 'pitch deck', 'deck', 'presentation', 'presentations', 'presentacion', 'presentaciones', 'diapositivas'] },
  { capability: 'spreadsheet', terms: ['planilha', 'planilhas', 'spreadsheet', 'spreadsheets', 'hoja de calculo', 'hojas de calculo', 'excel'] },
  { capability: 'ebook', terms: ['ebook', 'e-book', 'ebooks', 'livro digital', 'libro digital', 'livro', 'book', 'libro'] },
  { capability: 'document', terms: ['documento', 'documentos', 'contrato', 'relatorio', 'curriculo', 'proposta comercial', 'document', 'documents', 'contract', 'report', 'resume', 'informe', 'propuesta'] },
  { capability: 'avatar', terms: ['avatar', 'avatares', 'apresentador virtual', 'virtual presenter', 'presentador virtual'] },
  { capability: 'clips', terms: ['cortes', 'clipes', 'melhores momentos', 'clips', 'highlights', 'mejores momentos'] },
  { capability: 'research', terms: ['pesquisar', 'pesquisa', 'resumir pdf', 'resuma o pdf', 'resumo do pdf', 'research', 'summarize the pdf', 'investigar', 'investigacion', 'resumir el pdf', 'notebook'] },
  { capability: 'alarm', terms: ['despertador', 'alarme', 'alarm', 'timer', 'cronometro', 'stopwatch', 'alarma', 'temporizador'] },
  { capability: 'site_app', terms: ['site', 'sites', 'website', 'landing page', 'pagina web', 'loja virtual', 'aplicativo', 'app', 'apps', 'sitio web', 'aplicacion', 'tienda online', 'online store'] },
  { capability: 'code', terms: ['codigo', 'code', 'script em python', 'funcao em', 'function in', 'funcion en'] },
  { capability: 'technical_drawing', terms: ['planta baixa', 'desenho tecnico', 'floor plan', 'technical drawing', 'plano de planta', 'dibujo tecnico', 'autocad', 'dxf'] },
  { capability: 'prototype', terms: ['prototipo', 'prototipos', 'wireframe', 'wireframes', 'mockup', 'mockups', 'prototype', 'prototypes'] },
  { capability: 'voice_transcription', terms: ['transcrever', 'transcricao', 'transcribe', 'transcription', 'transcribir', 'transcripcion'] },
  { capability: 'text', terms: ['texto', 'textos', 'artigo', 'artigos', 'legenda', 'legendas', 'roteiro', 'roteiros', 'slogan', 'descricao', 'copy', 'email', 'e-mail', 'conteudo', 'post para blog', 'text', 'article', 'articles', 'caption', 'captions', 'script', 'content', 'articulo', 'articulos', 'leyenda', 'leyendas', 'guion', 'contenido', 'traduzir', 'translate', 'traducir', 'redes sociais', 'social media', 'redes sociales'] },
];

const SOCIAL = ['redes sociais', 'social media', 'redes sociales', 'instagram', 'facebook', 'linkedin'];
const PREMIUM = ['premium', 'profissional', 'professional', 'profesional', 'alta qualidade', 'high quality', 'alta calidad'];
const INSTRUMENTAL = ['instrumental', 'sem letra', 'without lyrics', 'sin letra'];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Acha o termo como palavra inteira e devolve as posições (no texto normalizado). */
function findAll(text: string, term: string): number[] {
  const re = new RegExp(`(^|[^a-z0-9])${escapeRe(term)}(?=$|[^a-z0-9])`, 'g');
  const out: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push(m.index + m[1].length);
  return out;
}

/** Quantidade escrita logo antes do termo ("três imagens", "3 posts", "two songs"). */
function quantityBefore(text: string, pos: number): number | null {
  const before = text.slice(Math.max(0, pos - 40), pos).trim().split(' ').slice(-3);
  for (let i = before.length - 1; i >= 0; i--) {
    const w = before[i].replace(/[^a-z0-9]/g, '');
    if (/^\d{1,2}$/.test(w)) return Number(w);
    if (w in NUMBER_WORDS && w !== 'a' && w !== 'an') return NUMBER_WORDS[w];
  }
  return null;
}

export function detectLang(text: string): Lang {
  const t = ` ${normalize(text)} `;
  const score = (words: string[]) => words.reduce((n, w) => n + (t.includes(` ${w} `) ? 1 : 0), 0);
  const pt = score(['crie', 'criar', 'uma', 'para', 'minha', 'meu', 'com', 'voce', 'nao', 'imagem', 'musica', 'faca', 'quero', 'da', 'do']);
  const es = score(['crea', 'crear', 'una', 'para', 'mi', 'con', 'usted', 'no', 'imagen', 'cancion', 'haz', 'quiero', 'del', 'el', 'y']);
  const en = score(['create', 'make', 'a', 'for', 'my', 'with', 'you', 'the', 'image', 'song', 'and', 'please', 'i', 'want']);
  if (en > pt && en > es) return 'en';
  if (es > pt) return 'es';
  return 'pt';
}

function clampQty(cap: CapabilityId, q: number): number {
  const max = MAX_QUANTITY[cap] ?? 1;
  return Math.max(1, Math.min(max, Math.round(q)));
}

function extractSubject(original: string): string {
  const m = /(?:sobre|about|acerca de|para divulgar|para promover|to promote|para promocionar|da empresa|de la empresa|for my|para minha|para meu|para mi)\s+(.{3,120}?)(?:[,.;!?]|\s+(?:com|with|con|e|and|y)\s|$)/i.exec(original);
  return (m ? m[1] : original).trim().slice(0, 200);
}

export function interpret(request: string, attachments: ReadonlyArray<{ kind: AttachmentKind }> = []): Interpretation {
  const original = request.trim();
  const text = normalize(original);
  const lang = detectLang(original);
  const links = Array.from(original.matchAll(/https?:\/\/[^\s)]+/g)).map((m) => m[0]);
  const hasAttachment = (k: string) => attachments.some((a) => a.kind === k);

  const found = new Map<CapabilityId, Need>();
  const covered: Array<[number, number]> = [];
  const isCovered = (start: number, end: number) => covered.some(([s, e]) => start < e && end > s);

  for (const rule of RULES) {
    // Termos mais longos primeiro: "editar imagem" vence "imagem", "video com ia" vence "video".
    const terms = [...rule.terms].sort((a, b) => b.length - a.length);
    for (const term of terms) {
      for (const pos of findAll(text, term)) {
        const end = pos + term.length;
        if (isCovered(pos, end)) continue;
        covered.push([pos, end]);
        const q = quantityBefore(text, pos);
        const prev = found.get(rule.capability);
        found.set(rule.capability, {
          capability: rule.capability,
          quantity: clampQty(rule.capability, Math.max(prev?.quantity ?? 1, q ?? 1)),
          evidence: prev?.evidence ?? term,
        });
      }
    }
  }

  // Fotos anexadas + vídeo = vídeo a partir das fotos (Video Studio), não roteiro.
  if (found.has('video_short') && hasAttachment('image')) {
    const v = found.get('video_short')!;
    found.delete('video_short');
    found.set('video_photos', { ...v, capability: 'video_photos' });
  }
  // "foto"/"imagem" com imagem anexada e verbo de edição já virou image_edit; imagem anexada sem pedido de criação = edição.
  if (hasAttachment('image') && found.size === 0) {
    found.set('image_edit', { capability: 'image_edit', quantity: 1, evidence: 'anexo' });
  }
  if (found.has('image_edit')) found.delete('image');
  // Áudio anexado sem pedido claro = transcrição (capacidade pendente: aparece como pendente, não executa).
  if (hasAttachment('audio') && found.size === 0) {
    found.set('voice_transcription', { capability: 'voice_transcription', quantity: 1, evidence: 'anexo' });
  }
  // Documento anexado sem pedido claro = pesquisa no Notebook.
  if (hasAttachment('document') && found.size === 0) {
    found.set('research', { capability: 'research', quantity: 1, evidence: 'anexo' });
  }
  // Link de rede social com "baixar" já cai no downloader; link sozinho com "resumir" cai na pesquisa.
  if (links.length && found.has('downloader')) found.delete('research');
  // Link do YouTube + "assista/resuma/explique/o que fala" = assistir o vídeo (YOUTUBE_WATCH), não criar vídeo curto nem
  // pesquisa no Notebook. "Baixar o vídeo" continua no downloader. Outras peças pedidas junto (ex.: um post) ficam.
  if (!found.has('downloader') && youtubeWatchRequest(original)) {
    found.delete('video_short');
    found.delete('research');
    found.delete('voice_transcription');
    found.set('video_watch', { capability: 'video_watch', quantity: 1, evidence: 'link do YouTube' });
  }
  // "Livro" sozinho dentro de "livro de receitas em PDF"... ebook vence documento.
  if (found.has('ebook')) found.delete('document');
  // "app" dentro de pedido de "post para o app" não é construir app quando há peças visuais/campanha.
  if (found.has('site_app') && (found.has('marketing') || found.has('design')) && !/\b(criar|crie|construir|build|create|crear|desenvolver|develop)\b.{0,30}\b(site|app|aplicativo|website|landing)/.test(text)) {
    found.delete('site_app');
  }

  // Projeto audiovisual: vídeo, trilha e roteiro.
  if (findAll(text, 'audiovisual').length) {
    if (!found.has('music')) found.set('music', { capability: 'music', quantity: 1, evidence: 'audiovisual' });
    if (!found.has('text')) found.set('text', { capability: 'text', quantity: 1, evidence: 'audiovisual' });
  }
  // Redes sociais sem peça visual pedida: legenda + arte.
  if (SOCIAL.some((s) => findAll(text, s).length) && !found.has('design') && !found.has('image') && !found.has('video_short')) {
    found.set('design', { capability: 'design', quantity: 1, evidence: 'redes sociais' });
  }

  const tier = PREMIUM.some((p) => findAll(text, p).length) ? 'premium' : 'simple';
  const design = found.get('design');
  if (design) {
    const format = /\bstor(y|ies)\b/.test(text) ? 'story' : /\bbanners?\b/.test(text) ? 'banner' : /\b(cartaz|cartazes|poster|posters|flyer|flyers|panfleto|folheto|cartel|volante)\b/.test(text) ? 'poster' : 'post';
    design.options = { format, tier };
  }
  const music = found.get('music');
  if (music) music.options = { instrumental: INSTRUMENTAL.some((w) => findAll(text, w).length > 0) };
  const ebook = found.get('ebook');
  if (ebook) {
    const m = /(\d{1,2})\s*(capitulos|chapters|capitulos)/.exec(text);
    ebook.options = { chapters: m ? Math.max(3, Math.min(20, Number(m[1]))) : 5 };
  }

  const visualOrMedia = (['design', 'image', 'brand_identity', 'music', 'video_short', 'video_photos', 'video_ai', 'text'] as CapabilityId[]).filter((c) => found.has(c)).length;
  const isCampaign = found.has('marketing') || visualOrMedia >= 3;
  if (isCampaign && !found.has('marketing')) {
    found.set('marketing', { capability: 'marketing', quantity: 1, evidence: 'campanha' });
  }
  // Campanha sem peças: uma arte e um texto de divulgação.
  if (found.has('marketing') && visualOrMedia === 0) {
    found.set('design', { capability: 'design', quantity: 1, evidence: 'campanha', options: { format: 'post', tier } });
    found.set('text', { capability: 'text', quantity: 1, evidence: 'campanha' });
  }
  if (found.size === 0 && original) found.set('text', { capability: 'text', quantity: 1, evidence: 'pedido' });

  const order = (['video_watch'] as CapabilityId[]).concat(RULES.map((r) => r.capability), ['video_photos']);
  const needs = Array.from(found.values()).sort((a, b) => order.indexOf(a.capability) - order.indexOf(b.capability));
  return { lang, request: original, needs, subject: extractSubject(original), isCampaign, links };
}
