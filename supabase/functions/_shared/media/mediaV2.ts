// MEDIA_V2 (2026-12-09, pedido do Laércio: "Melhore o sistema de criação de fotos e vídeos também no Vertal AI para
// refletir nos nossos chats"). Módulo puro (sem Deno nem DOM): o creative-router, o creative-video, o vertal-code-ai e
// o front (Vertal Chat, LOUCA, Picucho/Vibe Code) usam este mesmo código, e o Vitest testa o que roda em produção.
//
// O que ele decide:
//  - flag VERTAL_MEDIA_V2_ENABLED / VERTAL_MEDIA_V2_USER_IDS (env ou VERTAL_GPU_CONFIG): vazio = só a conta do Laércio;
//    "false" = ninguém; "all" = todos. Desligada = tudo igual a antes.
//  - proporção pedida (1:1, 9:16, 16:9 e as outras que o Nano Banana aceita), por nome ("story", "vertical", "paisagem").
//  - foto de referência (editar/variar uma foto enviada): só data:image ou https, com teto de tamanho.
//  - melhoria automática do pedido no idioma do usuário (mantém o assunto; se a IA falhar, vai o pedido original).
//  - mensagens de erro claras (pt/en/es) e o prazo máximo de cada espera (o cartão nunca fica girando para sempre).
// Nenhum preço novo: a imagem continua custando o mesmo de antes; falha devolve o crédito (withRefundOnFailure).

export const MEDIA_V2_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"];

type Env = Record<string, string | undefined>;

function readFlag(env: Env, k: string): string {
  const own = String(env[k] ?? "").trim();
  if (own) return own;
  try {
    const v = (JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>)?.[k];
    return Array.isArray(v) ? v.map(String).join(",") : v == null ? "" : String(v);
  } catch {
    return "";
  }
}

/** A conta tem o MEDIA_V2? Padrão (sem nada configurado): só a conta do Laércio. */
export function mediaV2Allowed(env: Env, userId: string | null | undefined): boolean {
  if (!userId) return false;
  const en = readFlag(env, "VERTAL_MEDIA_V2_ENABLED");
  if (/^(0|false|no|off|nao|não)$/i.test(en)) return false;
  const ids = readFlag(env, "VERTAL_MEDIA_V2_USER_IDS").split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (/^(all|\*)$/i.test(en)) return true;
  return (ids.length ? ids : MEDIA_V2_OWNER_IDS).includes(String(userId).toLowerCase());
}

// ─── Proporção ───────────────────────────────────────────────────────────

export const MEDIA_ASPECTS = ["1:1", "9:16", "16:9", "4:5", "3:4", "4:3", "2:3", "3:2", "5:4", "21:9"] as const;
export type MediaAspect = (typeof MEDIA_ASPECTS)[number];
/** As 3 que aparecem como botões nos chats. */
export const MEDIA_ASPECT_CHOICES: ReadonlyArray<{ id: MediaAspect; label: string; hint: string }> = [
  { id: "1:1", label: "1:1", hint: "Quadrado · feed" },
  { id: "9:16", label: "9:16", hint: "Vertical · story, reels" },
  { id: "16:9", label: "16:9", hint: "Horizontal · YouTube, capa" },
];

const ASPECT_WORDS: Array<[RegExp, MediaAspect]> = [
  [/\b(story|stories|reels?|shorts?|tiktok|vertical|retrato|portrait|celular|wallpaper de celular)\b/i, "9:16"],
  [/\b(youtube|thumbnail|thumb|horizontal|paisagem|landscape|widescreen|banner|capa de v[ií]deo|wallpaper|desktop)\b/i, "16:9"],
  [/\b(quadrad[ao]|square|feed|perfil|avatar|logo|[ií]cone|icon)\b/i, "1:1"],
];

/** "9:16", "9x16", "vertical", "story" → MediaAspect; nada reconhecido → null. */
export function normalizeAspect(raw: unknown): MediaAspect | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;
  const m = s.match(/^(\d{1,2})[:x/×](\d{1,2})$/);
  if (m) {
    const id = `${Number(m[1])}:${Number(m[2])}` as MediaAspect;
    if ((MEDIA_ASPECTS as readonly string[]).includes(id)) return id;
    return null;
  }
  for (const [re, a] of ASPECT_WORDS) if (re.test(raw)) return a;
  return null;
}

/** Proporção dita no próprio pedido ("um story de…", "em 16:9"). */
export function aspectFromPrompt(prompt: string): MediaAspect | null {
  const m = prompt.match(/\b(\d{1,2})\s*[:x×]\s*(\d{1,2})\b/);
  if (m) {
    const a = normalizeAspect(`${m[1]}:${m[2]}`);
    if (a) return a;
  }
  for (const [re, a] of ASPECT_WORDS) if (re.test(prompt)) return a;
  return null;
}

/** Largura×altura para a GPU própria (máx. 1024, múltiplos de 16). */
export function aspectPixels(a: MediaAspect): { width: number; height: number } {
  const [w, h] = a.split(":").map(Number);
  const r16 = (n: number) => Math.max(256, Math.round(n / 16) * 16);
  return w >= h ? { width: 1024, height: r16((1024 * h) / w) } : { width: r16((1024 * w) / h), height: 1024 };
}

// ─── Foto de referência ─────────────────────────────────────────────────

export const MEDIA_REF_MAX_CHARS = 6_000_000;

/** Aceita só data:image (png/jpeg/webp) ou https sem credenciais; o resto vira null. */
export function sanitizeReferenceImage(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const u = raw.trim();
  if (!u || u.length > MEDIA_REF_MAX_CHARS) return null;
  if (/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(u)) return u;
  try {
    const url = new URL(u);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

// ─── Idioma + melhoria do pedido ────────────────────────────────────────

export type MediaLang = "pt" | "en" | "es";

/** Idioma do pedido (pt/en/es); o idioma da tela desempata. */
export function detectMediaLang(text: string, uiLang?: string | null): MediaLang {
  const t = ` ${text.toLowerCase()} `;
  const score = (words: string[]) => words.reduce((n, w) => n + (t.includes(` ${w} `) ? 1 : 0), 0);
  const pt = score(["um", "uma", "de", "com", "no", "na", "do", "da", "que", "não", "foto", "imagem", "desenho", "fazer", "crie", "faça", "gato", "cachorro", "meu", "minha"]) + (/[ãõç]/.test(t) ? 2 : 0);
  const es = score(["un", "una", "el", "los", "las", "con", "del", "por", "hazme", "crea", "foto", "imagen", "dibujo", "perro", "gato", "mi"]) + (/[ñ¿¡]/.test(t) ? 2 : 0);
  const en = score(["a", "an", "the", "of", "with", "in", "on", "make", "create", "draw", "picture", "image", "photo", "dog", "cat", "my"]);
  const ui = String(uiLang ?? "").slice(0, 2).toLowerCase();
  const best = Math.max(pt, es, en);
  if (best === 0) return ui === "en" || ui === "es" ? ui : "pt";
  if (pt === best && (pt > es || ui !== "es")) return "pt";
  if (es === best && es > en) return "es";
  if (en === best) return "en";
  return "pt";
}

export type MediaKind = "image" | "edit" | "video";

/** Mensagens para a IA de texto reescrever o pedido como um prompt de imagem/vídeo mais rico, no MESMO idioma. */
export function buildEnhanceMessages(prompt: string, kind: MediaKind, lang: MediaLang): Array<{ role: "system" | "user"; content: string }> {
  const langName = lang === "en" ? "English" : lang === "es" ? "español" : "português do Brasil";
  const goal = kind === "edit"
    ? "uma instrução de EDIÇÃO de uma foto enviada: diga o que mudar e o que manter (rosto, pose, enquadramento)"
    : kind === "video"
      ? "uma cena curta de vídeo (5 s): assunto, ação, movimento de câmera, luz e clima"
      : "uma descrição de imagem: assunto, estilo, composição, luz, cores, detalhes";
  return [
    {
      role: "system",
      content: [
        `Você melhora pedidos de criação de mídia. Reescreva o pedido do usuário como ${goal}.`,
        `Escreva em ${langName} (o mesmo idioma do usuário).`,
        "Regras: mantenha o assunto principal e TODOS os elementos pedidos (cores, quantidades, posições, textos entre aspas).",
        "Não invente marcas, pessoas reais ou texto na imagem que o usuário não pediu. Sem nudez, sem violência gráfica.",
        "Máximo 70 palavras, uma linha só, sem aspas, sem explicações, sem prefixo.",
      ].join("\n"),
    },
    { role: "user", content: prompt.trim().slice(0, 1_500) },
  ];
}

const STOP = new Set(["de", "do", "da", "dos", "das", "um", "uma", "com", "the", "a", "an", "of", "with", "and", "e", "y", "el", "la", "los", "las", "en", "no", "na", "in", "on", "para", "por", "que", "crie", "faça", "faz", "gere", "desenhe", "make", "create", "draw", "generate", "imagem", "image", "foto", "photo", "desenho"]);

/** Palavras do assunto (sem conectivos), para conferir que a versão melhorada não trocou de assunto. */
export function subjectWords(text: string): string[] {
  return (text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]{3,}/g) ?? []).filter((w) => !STOP.has(w));
}

/**
 * Aceita o texto melhorado só se for uma linha útil que ainda contém o assunto do pedido; senão devolve o original.
 * Pedido já longo (≥ 400 caracteres) não é reescrito.
 */
export function acceptEnhanced(original: string, enhanced: unknown): string {
  const base = original.trim();
  if (base.length >= 400 || typeof enhanced !== "string") return base;
  let e = enhanced.replace(/<think>[\s\S]*?<\/think>/gi, "").trim().replace(/^["'`“”]+|["'`“”]+$/g, "").replace(/^(prompt|descri[cç][aã]o|description)\s*:\s*/i, "").trim();
  e = e.split(/\n+/).map((l) => l.trim()).filter(Boolean).join(" ");
  if (e.length < base.length || e.length < 12 || e.length > 900) return base;
  const want = subjectWords(base);
  if (want.length) {
    const have = new Set(subjectWords(e));
    const kept = want.filter((w) => have.has(w) || [...have].some((h) => h.startsWith(w.slice(0, 5)))).length;
    if (kept / want.length < 0.5) return base;
  }
  return e;
}

// ─── Esperas e mensagens ─────────────────────────────────────────────────

/** Prazo máximo de cada espera no cliente. Passou disso: mensagem clara; o servidor devolve o que cobrou. */
export const MEDIA_WAIT_LIMITS = {
  imageMs: 150_000,
  videoMs: 15 * 60_000,
  avatarMs: 22 * 60_000,
  pollEveryMs: 5_000,
  maxConsecutiveErrors: 12,
} as const;

/** Avatar próprio: depois disso sem resposta da GPU o servidor marca "timeout" e devolve tudo (antes 20 min). */
export const MEDIA_V2_AVATAR_TIMEOUT_MINUTES = 15;

const ERR: Record<string, Record<MediaLang, string>> = {
  insufficient_credits: {
    pt: "Créditos insuficientes para esta criação.",
    en: "Not enough credits for this creation.",
    es: "Créditos insuficientes para esta creación.",
  },
  timeout: {
    pt: "Demorou demais e eu parei de esperar. Se algo foi cobrado sem entrega, o crédito volta sozinho.",
    en: "It took too long, so I stopped waiting. If anything was charged without a result, the credit comes back on its own.",
    es: "Tardó demasiado y dejé de esperar. Si se cobró algo sin entrega, el crédito vuelve solo.",
  },
  image_provider_unavailable: {
    pt: "O gerador de imagens está fora do ar agora. Nada foi cobrado.",
    en: "The image generator is down right now. Nothing was charged.",
    es: "El generador de imágenes no está disponible ahora. No se cobró nada.",
  },
  image_generation_failed: {
    pt: "Não consegui gerar a imagem desta vez. O crédito foi devolvido. Tente descrever de outro jeito.",
    en: "I couldn't make the image this time. The credit was refunded. Try describing it another way.",
    es: "No pude generar la imagen esta vez. Se devolvió el crédito. Prueba a describirla de otra forma.",
  },
  invalid_reference: {
    pt: "Não consegui abrir a foto enviada. Mande de novo (JPG, PNG ou WEBP).",
    en: "I couldn't open the photo you sent. Send it again (JPG, PNG or WEBP).",
    es: "No pude abrir la foto enviada. Envíala de nuevo (JPG, PNG o WEBP).",
  },
  rate_limited: {
    pt: "Muitos pedidos seguidos. Espere alguns segundos e peça de novo.",
    en: "Too many requests in a row. Wait a few seconds and ask again.",
    es: "Demasiadas solicitudes seguidas. Espera unos segundos y vuelve a pedir.",
  },
  generic: {
    pt: "Não foi possível criar agora. Se algo foi cobrado sem entrega, o crédito volta sozinho.",
    en: "Couldn't create it right now. If anything was charged without a result, the credit comes back on its own.",
    es: "No se pudo crear ahora. Si se cobró algo sin entrega, el crédito vuelve solo.",
  },
};

/** Código de erro do servidor → frase para o usuário (pt/en/es). */
export function mediaErrorText(code: unknown, lang: MediaLang = "pt"): string {
  const c = String(code ?? "").toLowerCase();
  const key = /insufficient|402|saldo|credits?/.test(c) && !/refund/.test(c)
    ? "insufficient_credits"
    : /timeout|timed?_?out|expired/.test(c)
      ? "timeout"
      : /provider_unavailable|503|not_configured/.test(c)
        ? "image_provider_unavailable"
        : /invalid_reference|invalid_image/.test(c)
          ? "invalid_reference"
          : /rate|429|too_many/.test(c)
            ? "rate_limited"
            : /image_generation_failed|vca_media_failed|generation_failed|502/.test(c)
              ? "image_generation_failed"
              : "generic";
  return ERR[key][lang] ?? ERR[key].pt;
}
