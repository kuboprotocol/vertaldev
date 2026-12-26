// CHAT_MUSIC_FIX (18/12/2026, pedido do Laércio após o Picucho 1.14.14): no Vertal Chat, "cria uma música com a minha voz
// clonada" fazia o modelo PROMETER a música em texto sem chamar ferramenta nenhuma — nada era entregue.
// Rede de segurança pura (testada em src/test/chat-music-fix.test.ts):
//   - pedido de criar música (pt/en/es) ou resposta que promete música → a ação "music" sai nesta mesma resposta;
//   - "com a minha voz"/"voz clonada" (conta com o Clonador liberado) → music com "voice": true (o chat compõe e, em seguida,
//     canta com a voz clonada; preços de sempre: 1 crédito música + preço do canto do Clonador, devolvidos se falhar);
//   - "essa música com a minha voz" (música já existente) continua indo para voice_clone sing, sem compor outra.
// Desligar: VERTAL_CHAT_MUSIC_FIX=false (volta ao comportamento anterior).

type AnyAction = { tool: string } & Record<string, unknown>;

/** Música NOVA cantada com a voz clonada: o chat compõe (creative-music generate) e em seguida canta (voice_sing). */
export interface ChatMusicVoiceAction {
  tool: "music";
  prompt: string;
  instrumental: false;
  voice: true;
  voice_id?: string;
}

const VOICE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseChatMusicVoiceAction(a: Record<string, unknown>, prompt: string): ChatMusicVoiceAction | null {
  if (prompt.length < 3) return null;
  const voiceId = typeof a.voice_id === "string" && VOICE_UUID_RE.test(a.voice_id) ? a.voice_id.toLowerCase() : undefined;
  return { tool: "music", prompt, instrumental: false, voice: true, ...(voiceId ? { voice_id: voiceId } : {}) };
}

const VERB = String.raw`(?:cri[ae]r?|cri[ae]|fa[zç]a?|fazer|faz|ger[ae]r?|comp[oõ]e|componha|compor|produz\w*|escrev[ae]r?|grav[ae]r?|monte|montar|make|create|compose|generate|produce|write|record|haz|hacer|crea|crear|genera|generar|comp[oó]n|componer)`;
const NOUN = String.raw`(?:m[uú]sica|musiquinha|can[cç][aã]o|can[cç][oõ]es|song|music|tune|jingle|canci[oó]n|hino|anthem)`;
const GENRE = String.raw`(?:samba|funk|rap|forr[oó]|pagode|sertanejo|trap|rock|reggae|mpb|bossa\s*nova|ax[eé]|piseiro|arrocha|gospel|lo-?fi|cumbia|reggaet[oó]n|bachata)`;

const MUSIC_CREATE_RE = new RegExp(
  String.raw`\b${VERB}\b[^.?!\n]{0,40}?\b${NOUN}\b|\b${VERB}\s+(?:(?:um|uma|a|an|un|una|me|pra\s+mim|para\s+mim)\s+){0,2}${GENRE}\b`,
  "i",
);
/** Outra mídia no pedido (vídeo com música, desenho cantando, capa…): fica com a ferramenta certa, não vira só música. */
const OTHER_MEDIA_RE = /\b(imagem|image|foto|photo|v[ií]deo|video|clipe|clip|desenho|cartoon|boneco|avatar|personagem|playlist|logo|capa|cover\s+art|post|slides?|ebook|podcast|app|aplicativo|site|sistema|jogo|game)\b/i;
/** Só a letra (texto), não o áudio. */
const LYRICS_ONLY_RE = /\b(s[oó]\s+a\s+letra|apenas\s+a\s+letra|only\s+(?:the\s+)?lyrics|just\s+(?:the\s+)?lyrics|solo\s+la\s+letra|letra\s+(?:de|da|para)\s+(?:uma\s+)?m[uú]sica|lyrics\s+(?:for|of)\s+a\s+song)\b/i;
/** Música JÁ existente ("essa música com a minha voz", "uma versão com a minha voz"): é voice_clone sing. */
const EXISTING_SONG_RE = /\b(?:dess[ae]|dest[ae]|ess[ae]|est[ae]|aquel[ae]|n[ae]ss[ae]|that|this|the\s+same|esa|esta|aquella)\s+(?:m[uú]sica|can[cç][aã]o|faixa|song|track|canci[oó]n)\b|\bvers[aã]o\b|\bversion\b|\bversi[oó]n\b|\bmesma\s+m[uú]sica\b|\bm[uú]sica\s+(?:que\s+(?:voc[eê]|vc)\s+(?:fez|criou|gerou)|anterior|de\s+antes)\b/i;
const VOICE_RE = /\b(?:minha|mi|my)\s+(?:pr[oó]pria\s+)?(?:voz|voice)\b|\bvoz\s+clonad\w*|\bcloned\s+voice\b|\bvoz\s+clonada\b|\bcom\s+a\s+minha\s+voz\b|\bwith\s+my\s+voice\b|\bcon\s+mi\s+voz\b|\bmy\s+own\s+voice\b/i;
const INSTRUMENTAL_RE = /\b(instrumental|sem\s+letra|sem\s+voz|without\s+(?:lyrics|vocals)|sin\s+letra|sin\s+voz)\b/i;
/** O modelo escreveu que vai criar/está criando a música (e não chamou a ferramenta). */
const PROMISE_RE = new RegExp(
  [
    String.raw`\b(?:vou|irei|vamos|j[aá]\s+vou|estou|t[oô]|to|j[aá]\s+estou)\s+(?:\S+\s+){0,2}?(?:criar|compor|gerar|fazer|produzir|preparar|criando|compondo|gerando|fazendo|produzindo|preparando)\b[^.!?\n]{0,50}\b(?:m[uú]sica|can[cç][aã]o|faixa|samba|funk|rap)\b`,
    String.raw`\b(?:sua|a)\s+m[uú]sica\s+(?:j[aá]\s+)?(?:est[aá]|ficar[aá]|vai\s+ficar|ser[aá])\s+(?:sendo|pronta|em\s+produ[cç][aã]o|criada|gerada)`,
    String.raw`\b(?:I'?ll|I\s+will|I'?m|I\s+am|let\s+me)\s+(?:\S+\s+){0,2}?(?:create|compose|generate|make|produce|creating|composing|generating|making|producing)\b[^.!?\n]{0,50}\b(?:song|music|track|tune)\b`,
    String.raw`\b(?:voy\s+a|estoy|vamos\s+a)\s+(?:\S+\s+){0,2}?(?:crear|componer|generar|hacer|producir|creando|componiendo|generando|haciendo)\b[^.!?\n]{0,50}\b(?:canci[oó]n|m[uú]sica)\b`,
  ].join("|"),
  "i",
);

/** Ferramentas que já cuidam do pedido (ou que mostram que o pedido é outro): a rede não mexe. */
const OTHER_HANDLERS = new Set(["sing", "dance", "cinema", "vibe_code", "app", "video_studio", "podcast_studio", "notebook_to_podcast", "spotify", "video_autocut"]);

export function chatMusicFixEnabled(env: Record<string, string | undefined>): boolean {
  const v = String(env.VERTAL_CHAT_MUSIC_FIX ?? "").trim().toLowerCase();
  return !(v === "false" || v === "0" || v === "off" || v === "no");
}

/** Pedido de CRIAR uma música nova (não "toca", "recomenda", "qual é a música…"). */
export function wantsChatMusic(text: string): boolean {
  const s = (text ?? "").slice(0, 2000);
  const m = MUSIC_CREATE_RE.exec(s);
  if (!m || LYRICS_ONLY_RE.test(s)) return false;
  // "cria um vídeo com música" / "desenho cantando uma música" → outra mídia vem antes: não é só música.
  // "cria uma música para o meu vídeo" → a música vem antes: é música.
  const other = OTHER_MEDIA_RE.exec(s);
  return !(other && other.index < m.index + m[0].length);
}

/** "com a minha voz", "voz clonada"… */
export function wantsClonedVoiceSong(text: string): boolean {
  return VOICE_RE.test(text ?? "");
}

/** Fala de uma música que já existe na conversa ("essa música com a minha voz"). */
export function refersToExistingSong(text: string): boolean {
  return EXISTING_SONG_RE.test(text ?? "");
}

/** A resposta promete música em texto. */
export function replyPromisesMusic(reply: string): boolean {
  return PROMISE_RE.test((reply ?? "").slice(0, 3000));
}

function musicPrompt(text: string): string {
  return (text ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
}

export interface ChatMusicFixInput<T extends AnyAction> {
  enabled: boolean;
  firstRound: boolean;
  lastUserText: string;
  reply: string;
  actions: T[];
  /** A conta tem o Clonador de voz liberado (senão "voice" nunca sai). */
  voiceOk: boolean;
}

export interface ChatMusicFixOutput<T extends AnyAction> {
  actions: T[];
  /** A rede criou a ação music (o modelo não tinha chamado). */
  forced: boolean;
  /** voice_clone sing do mesmo turno virou "voice": true na music (compor + cantar numa ação só). */
  merged: boolean;
}

export function ensureChatMusicAction<T extends AnyAction>(i: ChatMusicFixInput<T>): ChatMusicFixOutput<T> {
  const same = { actions: i.actions, forced: false, merged: false };
  // Conta sem o Clonador: "voice" nunca chega ao cliente (o creative-music também recusaria).
  const actions = i.voiceOk ? i.actions : (i.actions.map((a) => (a.tool === "music" && a.voice ? stripVoice(a) : a)) as T[]);
  const base = { actions, forced: false, merged: false };
  if (!i.enabled || !i.firstRound) return actions === i.actions ? same : base;
  if (actions.some((a) => OTHER_HANDLERS.has(a.tool))) return base;

  const user = i.lastUserText ?? "";
  const asked = wantsChatMusic(user) && !refersToExistingSong(user);
  const promised = !asked && replyPromisesMusic(i.reply) && !OTHER_MEDIA_RE.test(user) && !refersToExistingSong(user) && !LYRICS_ONLY_RE.test(user);
  if (!asked && !promised) return base;

  const voice = i.voiceOk && wantsClonedVoiceSong(user);
  const singIdx = actions.findIndex((a) => a.tool === "voice_clone" && a.op === "sing");
  const sing = singIdx >= 0 ? actions[singIdx] : null;
  const voiceId = typeof sing?.voice_id === "string" ? sing.voice_id : undefined;
  const musicIdx = actions.findIndex((a) => a.tool === "music");

  if (musicIdx >= 0) {
    // O modelo chamou music: garante o canto com a voz clonada numa ação só (o sing solto rodaria sobre outra música).
    if (!voice) return base;
    const music = actions[musicIdx];
    const next = { ...music, instrumental: false, voice: true, ...(voiceId && !music.voice_id ? { voice_id: voiceId } : {}) } as T;
    const out = actions.map((a, n) => (n === musicIdx ? next : a)).filter((a) => !(a.tool === "voice_clone" && a.op === "sing"));
    return { actions: out, forced: false, merged: sing !== null || !music.voice };
  }

  const prompt = musicPrompt(asked ? user : user.length >= 3 ? user : i.reply);
  if (prompt.length < 3) return base;
  const music = {
    tool: "music",
    prompt,
    instrumental: !voice && INSTRUMENTAL_RE.test(user),
    ...(voice ? { voice: true } : {}),
    ...(voice && voiceId ? { voice_id: voiceId } : {}),
  } as unknown as T;
  // Painel de música aberto no lugar da criação ou sing sem música: vira a criação.
  const replaceIdx = actions.findIndex((a) => (a.tool === "open_panel" && a.panel === "music") || (a.tool === "voice_clone" && a.op === "sing"));
  const rest = actions.filter((a, n) => n !== replaceIdx && !(a.tool === "voice_clone" && a.op === "sing"));
  return { actions: [music, ...rest], forced: true, merged: sing !== null };
}

function stripVoice<T extends AnyAction>(a: T): T {
  const { voice: _v, voice_id: _id, ...rest } = a;
  return rest as T;
}

/** Fim da linha da ferramenta music no prompt (curto: o prompt tem orçamento). */
export const CHAT_MUSIC_RULE = "Pedido de criar música (\"cria uma música\", \"faz um samba sobre…\") = esta ação NA MESMA resposta, com o preço em 1 frase. Nunca prometa música em texto (\"vou criar\", \"já te mando\") sem a ação: sem ela nada é entregue.";

/** A conversa fala de música (liga a regra acima no prompt). */
export function mentionsMusic(texts: string[]): boolean {
  return texts.some((t) => /\b(m[uú]sicas?|musiquinha|can[cç][aã]o|can[cç][oõ]es|songs?|music|canci[oó]n|jingle|samba|funk|rap|forr[oó]|pagode|sertanejo|cantar|canta|cante|sing)\b/i.test(t ?? ""));
}

/** Linha extra da ferramenta music quando o Clonador está liberado para a conta. */
export function chatMusicVoicePrompt(singCost: number): string {
  const total = 1 + Math.max(0, singCost);
  return `- {"tool":"music","prompt":"estilo e tema","instrumental":false,"voice":true} → música NOVA cantada com a voz clonada do usuário: compõe (1 crédito) e em seguida canta com a voz dele (${singCost} crédito${singCost === 1 ? "" : "s"}), total ${total} créditos, devolvidos se falhar; leva de 3 a 7 min. Use para "cria uma música com a minha voz (clonada)". Para uma música que JÁ existe na conversa, use voice_clone op sing.`;
}
