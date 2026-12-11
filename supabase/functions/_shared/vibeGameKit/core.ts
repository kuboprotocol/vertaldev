// Vertal Game Kit 3D (2026-12-09) · VIBE_GAME_KIT · núcleo leve (flag, detecção, regra do chat), sem o template
//
// Pedido de jogo 3D no Vibe Code (ou vindo do Vertal Chat): o Vertal entrega um MOTOR pronto
// (templates/vibe-game-3d: three.js, câmera livre 1ª/3ª pessoa, teclado+controle+toque, NPCs, diálogos com
// escolhas, capítulos, minijogos, áudio gerado, menus, salvar, modo de teste ?test=1) e o modelo escreve só os
// DADOS do jogo (src/game/*). Assim o jogo sai profissional sem o modelo reinventar motor a cada pedido.
//
// Flag (o primeiro com valor vence: segredo avulso → chave no VERTAL_GPU_CONFIG → padrão):
//   VERTAL_VIBE_GAME_KIT_ENABLED   vazio = só o Laércio (padrão) · "false" = ninguém · "all" = todos
//   VERTAL_VIBE_GAME_KIT_USER_IDS  uuids (vazio = só o Laércio; "*" = todos)
// Desligada = nada muda no agente.
export const GAME_KIT_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio
export const GAME_KIT_MARKER_PATH = "src/engine/version.ts";

type Env = Record<string, string | undefined>;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OFF = /^(0|false|no|off|nao|não|desligado)$/i;
const ALL = /^(all|todos|\*|everyone)$/i;

export interface GameKitConfig { enabled: boolean; allUsers: boolean; userIds: string[] }

function fromGpuConfig(env: Env, key: string): string {
  const own = String(env[key] ?? "").trim();
  if (own) return own;
  try {
    const cfg = JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>;
    const v = cfg?.[key];
    return Array.isArray(v) ? v.map(String).join(",") : v === undefined || v === null ? "" : String(v);
  } catch {
    return "";
  }
}

export function gameKitConfig(env: Env, prefix = "VERTAL_VIBE_GAME_KIT"): GameKitConfig {
  const en = fromGpuConfig(env, `${prefix}_ENABLED`);
  const ids = fromGpuConfig(env, `${prefix}_USER_IDS`).replace(/[[\]"]/g, "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => s === "*" || UUID_RE.test(s));
  if (OFF.test(en)) return { enabled: false, allUsers: false, userIds: [] };
  const own = ids.filter((s) => s !== "*");
  return { enabled: true, allUsers: ALL.test(en) || ids.includes("*"), userIds: own.length ? own : [...GAME_KIT_OWNER_IDS] };
}

/**
 * VIBE_GAME_ASSETS (2026-12-09): o Vertal gera retratos/capa que faltam com o Gerador de Imagens (créditos da conta).
 * Flag própria, mesmo formato: VERTAL_VIBE_GAME_ASSETS_ENABLED / VERTAL_VIBE_GAME_ASSETS_USER_IDS (padrão: só o Laércio).
 */
export function gameAssetsConfig(env: Env): GameKitConfig { return gameKitConfig(env, "VERTAL_VIBE_GAME_ASSETS"); }
/** VIBE_GAME_VOICES (2026-12-09): falas gravadas com as vozes prontas do Vertal (créditos da conta). Mesmo formato; padrão: só o Laércio. */
export function gameVoicesConfig(env: Env): GameKitConfig { return gameKitConfig(env, "VERTAL_VIBE_GAME_VOICES"); }

export function gameKitAllowed(cfg: GameKitConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).trim().toLowerCase());
}

const GAME_RE = /\b(jogo|jogos|game|games|videogame|v[ií]deo\s?game|juego)\b/i;
const THREE_D_RE = /\b(3d|three\.?js|babylon|terceira pessoa|primeira pessoa|third[- ]person|first[- ]person|mundo aberto|open world|explora\w*|explore|aventura|adventure|rpg|hist[oó]ria|story|livro|book|cap[ií]tulos?|chapters?|personagens?|characters?|npc)\b/i;
const TWO_D_RE = /\b(2d|phaser|plataforma 2d|pixel art|side[- ]scroller|canvas 2d|jogo da velha|tic[- ]tac|snake|tetris|quiz|trivia|cartas|memória|memory game)\b/i;

/** Pedido de jogo 3D de exploração/história, ou projeto que já usa o kit. */
export function wantsGameKit(prompt: string, tree: string[]): boolean {
  if (tree.some((p) => p.replace(/^\.?\//, "") === GAME_KIT_MARKER_PATH)) return true;
  const p = String(prompt ?? "");
  if (!GAME_RE.test(p) || TWO_D_RE.test(p)) return false;
  return THREE_D_RE.test(p);
}


/** Vertal Chat (flag VIBE_GAME_KIT): a conversa pede um jogo 3D → entrevista curta (brief) → ficha do jogo → Vibe Code. */
export const GAME_KIT_CHAT_RULES =
  "Jogo 3D (história, livro, exploração, aventura, personagens) — v2 (2026-12-09):\n" +
  "   v3.8.1: colisão real em todo jogo do kit — ninguém atravessa árvore, arbusto, casa, muro ou cerca (as pessoas contornam; o self-test confere e acusa). Se o usuário reclamar de personagem atravessando algo, diga que o motor já impede e reabra o jogo no Vibe Code (ele recebe o motor novo).\n" +
  "1) BRIEF: antes de criar, confira a ficha abaixo (\"Brief do jogo\"). Se faltarem 2 ou mais itens essenciais e o usuário não disse \"pode fazer\"/\"just do it\", " +
  "pergunte UMA vez, numa mensagem curta, no máximo 3 perguntas, cada uma já com a sugestão padrão (o usuário responde \"sim\"). Nunca pergunte o que já está na conversa ou no arquivo/livro enviado.\n" +
  "   Na mesma mensagem (v3.4), se a conversa não disser, confirme numa linha os extras com o padrão já marcado: conquistas (sim, 5–10 gentis), falas dubladas (sim) e versão para celular Android (sim, APK + AAB; controles de toque). Isso não conta como pergunta extra.\n" +
  "   v3.5: na mesma linha de extras, confirme também ambiente e elenco de vozes com o padrão marcado: hora do dia e clima por capítulo (padrão: segue a história; chuva/neblina só quando ela pede) e vozes diferentes por personagem (padrão: sim — crianças, idosos e narrador com vozes próprias).\n" +
  "   v3.6: na mesma linha de extras, ofereça também dublagem em português (pt-BR) quando o jogo for em outra língua (padrão: não; sim se o usuário for brasileiro e quiser) — mesmo preço de vozes, cota diária.\n" +
  "   v3.7: na mesma linha de extras, confirme também o visual com o padrão marcado: gráficos (padrão: automático pelo aparelho — celular fraco começa leve e fluido, computador em alto) e cor por clima do capítulo (padrão: storybook suave; opções vivid, soft, film). Isso não conta como pergunta extra.\n" +
  "   v3.8: na mesma linha de extras, diga que o jogo já vem com acessibilidade para crianças (padrão: tudo ligado — legenda grande/extra grande, fonte fácil de ler, marcador do objetivo para daltônicos, menos movimento, controle com uma mão no celular, dica gentil depois de 45 s parado), objetos para olhar/pegar, resumo do capítulo e modo foto. Não pergunte nada sobre isso; só mude se o usuário pedir.\n" +
  "   v4.1 (fase 10): se a conversa não disser como o jogador brinca com os personagens, inclua na entrevista a pergunta \"Como o jogador deve interagir com os personagens?\" já com o padrão marcado: acenar para todos, toca aqui com amigos, abraço com família e amigos, jogar bola, pular corda, jogo de palmas, sentar junto e esconde-esconde (o motor 4.1 oferece perto de cada um; a pessoa responde com rosto, gesto e balão) e amigos que seguem o jogador. Nunca empurrar, agarrar ou perseguir. Conta como uma das 3 perguntas só quando faltar; a resposta vai na ficha (Play).\n" +
  "2) FICHA (story-to-game): transforme a história em uma ficha e mande no prompt do vibe_code start, neste formato exato:\n" +
  "GAME SPEC\nTitle / Language / Audience (age) / Genre / Realism (stylized = livro/infantil, cinematic = pessoas reais e luz de cinema) / Tone / Art style (para as imagens geradas) / Voiced dialogue (yes/no) / Dub (none | pt-BR) / Achievements (yes/no) / Mobile Android (yes/no) / Graphics (auto | low | medium | high | cinematic) / Color grading (storybook | film | vivid | soft | none) / Hints (45 s | 30 s | 90 s | off) / Marker (gold | contrast) / Photo mode (yes/no) / Recap (yes/no) / Play (ações com os personagens: wave, highfive, hug, ball, rope, clap, sit, hide; companions que seguem; padrão: todas)\n" +
  "Cast: id · name · role · age (criança/adulto/idoso) · look (altura, pele, cabelo, roupa, chapéu felt/straw/cap, barba, casaco, bengala, saco…) · voice (menino, menina, idoso, idosa, narrador, mulher, homem — sem repetir entre amigos)\n" +
  "Places: id · name · what is there (casas, praça, feira, oficina…) · ambience (rua, praça/parque, feira, silêncio) · indoor (sim/não) · things to look at (2–4 objetos com um pensamento curto da criança)\n" +
  "Chapters: N · title · time of day · weather (limpo/chuva/neblina) · mood (calm/curious/tense/warm/sad/joy: também dá a cor do capítulo) · goal of the player (2–5 passos: ir a, falar com, pegar, esgueirar, carregar, minijogo) · choice (se houver) · recap (1 frase do que aconteceu) · reflection\n" +
  "Ending + moral. Art URLs (capa, ilustrações, retratos) que o usuário enviou.\n" +
  "Fiel ao texto: nomes, lugares, falas marcantes e ordem dos acontecimentos. Se o usuário mandou um livro/arquivo, use os capítulos dele.\n" +
  "Gênero e realismo: se o usuário pedir realismo/cinema/gráfico real, ponha Realism: cinematic; jogo infantil ou de livro fica stylized (pergunte só se não der para saber e fizer diferença).\n" +
  "3) O Vibe Code usa o Vertal Game Kit 3D v3 (motor three.js com visual realista: texturas PBR, sombras suaves, céu com nuvens, pós-processamento, " +
  "personagens articulados com rosto e animação; câmera que não atravessa paredes) e a IA escreve só a história e o mundo. " +
  "O Vertal gera sozinho os retratos que faltarem (e a capa, se não houver) com o Gerador de Imagens do Vertal no estilo da ficha, e testa o jogo jogando sozinho (playtest + self-test); " +
  "erros voltam para \"Corrigir erros\" automaticamente.\n" +
  "Nunca faça jogo 3D como app de um arquivo só. Depois de pronto, ofereça abrir o Preview, testar e publicar (game_publish: web, itch.io, Steam, versão para PC e Android — store android). " +
  "Jogos do kit já saem com save na nuvem, conquistas e placar (nomes gerados, seguro para crianças); depois de publicar, ofereça o game_publish online_check para testar ao vivo.";

/** v4.1 (fase 10): a pergunta da entrevista sobre como o jogador brinca com os personagens. */
export const INTERACTION_QUESTION = "Como o jogador deve interagir com os personagens?";
export interface GameBrief { have: Record<string, string>; missing: string[] }
const BRIEF_ITEMS: Array<[key: string, label: string, re: RegExp, essential: boolean]> = [
  ["story", "história/enredo (texto, livro ou resumo dos capítulos)", /(cap[ií]tulo|chapter|hist[oó]ria|story|livro|book|enredo|plot|era uma vez|once upon)/i, true],
  ["language", "idioma do jogo", /\b(ingl[eê]s|english|portugu[eê]s|portuguese|espanhol|spanish|espa[nñ]ol|franc[eê]s|french|em ingl[eê]s|in english|pt-br|en-us)\b/i, true],
  ["audience", "público (idade)", /(\d{1,2}\s*(a|-|–|to)\s*\d{1,2}\s*(anos|years)|crian[çc]a|kids?|children|infantil|adulto|adult|teen|adolescente|fam[ií]lia|family)/i, true],
  ["characters", "personagens (nomes e aparência)", /(personage|character|protagonista|hero|her[oó]i|chamad[oa]|named)/i, false],
  ["art", "estilo visual / imagens (capa, ilustrações)", /(estilo|style|ilustra|illustration|capa|cover|https?:\/\/\S+\.(png|jpe?g|webp))/i, false],
  ["length", "tamanho (quantos capítulos ou minutos)", /(\d+\s*(cap[ií]tulos|chapters|fases|levels|minutos|minutes))/i, false],
  ["genre", "gênero (aventura, mistério, exploração, vida tranquila…)", /(aventura|adventure|mist[eé]rio|mystery|terror|horror|suspense|explora|exploration|corrida|racing|puzzle|quebra-cabe|rpg|cozy|fazenda|farm)/i, false],
  ["realism", "nível de realismo (estilizado de livro ou cinematográfico realista)", /(realis|cinemat|estiliz|styli|cartoon|desenho|aaa|gr[aá]fico)/i, false],
  ["achievements", "conquistas (padrão: sim, 5–10 gentis)", /(conquista|achievement|trof[eé]u|trophy|logro)/i, false],
  ["voices", "falas dubladas (padrão: sim)", /(dublad|voz|vozes|voice|voiced|narra[çc][aã]o|narration)/i, false],
  ["environment", "ambiente (hora do dia e clima: chuva/neblina; padrão: segue a história)", /(chuva|rain|neblina|nevoeiro|fog|mist|noite|night|manh[ãa]|morning|entardecer|dusk|p[ôo]r do sol|sunset|clima|weather|tempo nublado)/i, false],
  ["graphics", "gráficos e cor (padrão: automático pelo aparelho; cor storybook suave)", /(gr[aá]fico|graphics|qualidade|quality|fps|fluido|smooth|lightweight|cores |colou?r grading|grada[çc][aã]o|paleta|vivid|vibrante|past[eé]l)/i, false],
  ["accessibility", "acessibilidade e conforto (padrão: tudo ligado — legenda grande, fonte fácil, marcador para daltônicos, menos movimento, uma mão no celular, dicas após 45 s, modo foto)", /(acessib|accessib|dislex|dyslex|dalt[oô]n|colou?r[- ]?blind|legenda|subtitle|uma m[aã]o|one[- ]hand|reduzir movimento|reduce motion|dica|hint|modo foto|photo mode)/i, false],
  ["interaction", "como o jogador interage com os personagens (padrão: acenar, toca aqui, abraço com família/amigos, bola, corda, palmas, sentar junto, esconde-esconde; amigos seguem)", /(interag|intera[çc][ãa]o|interact|brincar com|play with|toca aqui|high[- ]?five|abra[çc]|\bhug|acenar|wave|jogar bola|pular corda|jump ?rope|palmas|clapping|esconde[- ]esconde|hide[- ]and[- ]seek|companions?|amigos? que seguem|Play\s*:)/i, false],
  ["mobile", "versão para celular Android (padrão: sim)", /(android|celular|mobile|apk|aab|play store|google play|smartphone|tablet)/i, false],
];
/** O que a conversa já diz sobre o jogo e o que falta (só heurística de texto; quem decide é o modelo). */
export function gameBrief(userTexts: string[]): GameBrief {
  const t = userTexts.join("\n");
  const have: Record<string, string> = {}; const missing: string[] = [];
  for (const [k, label, re, essential] of BRIEF_ITEMS) { const m = t.match(re); if (m) have[k] = m[0].slice(0, 40); else if (essential) missing.push(label); }
  return { have, missing };
}
export function gameBriefBlock(userTexts: string[]): string {
  const b = gameBrief(userTexts);
  const ok = Object.keys(b.have);
  return `Brief do jogo (lido da conversa): já tem ${ok.length ? ok.join(", ") : "nada"}; falta ${b.missing.length ? b.missing.join("; ") : "nada essencial"}.` +
    (b.missing.length >= 2 ? " Faça a entrevista curta (passo 1) antes de criar." : " Pode montar a ficha (passo 2) e criar.") +
    (b.have.interaction ? "" : ` Interação com os personagens ainda não dita: na entrevista pergunte "${INTERACTION_QUESTION}" com o padrão marcado; se for criar direto, use o padrão (Play: todas).`); // v4.1 (fase 10)
}

export function wantsGameKitChat(userTexts: string[]): boolean {
  return wantsGameKit(userTexts.slice(-6).join("\n"), []);
}

/** v3 (2026-12-09): o pedido pede realismo? → "cinematic". Pedido infantil/livro sem pedir realismo → "stylized". Senão null (o modelo decide). */
const REALISM_RE = /\b(realista|realistas|realismo|realistic|realism|photo-?real|fotorrealista|cinematogr[aá]fico|cinematic|cinema|gr[aá]ficos? (reais|realistas|de verdade)|aaa|unreal|next[- ]gen|cinemático|cinematica)\b/i;
const STYLIZED_RE = /\b(estilizado|stylized|cartoon|desenho animado|low[- ]poly|infantil|crian[çc]as?|kids?|children|livro infantil|storybook)\b/i;
/** v3.7: graphics preset and colour grading from a GAME SPEC line or plain words; null = engine defaults (auto / storybook or film). */
export function gameLook(prompt: string): { quality: "auto" | "low" | "medium" | "high" | "cinematic" | null; grading: "storybook" | "film" | "vivid" | "soft" | "none" | null } {
  const p = String(prompt ?? "");
  const q = p.match(/Graphics\s*:\s*(auto|low|medium|high|cinematic)/i)?.[1]?.toLowerCase() ?? (/\b(jogo leve|lightweight|celular fraco|low[- ]end|bem fluido|super fluido|60 ?fps em celular)\b/i.test(p) ? "low" : null);
  const g = p.match(/Colou?r grading\s*:\s*(storybook|film|vivid|soft|none)/i)?.[1]?.toLowerCase()
    ?? (/\b(cores vivas|vibrante|vibrant|vivid|saturad)/i.test(p) ? "vivid" : /\b(past[eé]l|pastel|suave e claro|soft colou?rs)\b/i.test(p) ? "soft" : null);
  return { quality: q as ReturnType<typeof gameLook>["quality"], grading: g as ReturnType<typeof gameLook>["grading"] };
}
/** v3.8: comfort options from a GAME SPEC line or plain words; null fields = engine defaults (hints 45 s, gold marker, photo + recap on). */
export function gameComfort(prompt: string): { hints: number | null; marker: "gold" | "contrast" | null; photoMode: boolean | null; recap: boolean | null } {
  const p = String(prompt ?? "");
  const h = p.match(/Hints\s*:\s*(off|no|none|\d{1,3})/i)?.[1]?.toLowerCase();
  const hints = h === undefined ? (/\b(sem dicas|no hints|without hints)\b/i.test(p) ? 0 : null) : /^\d+$/.test(h) ? Math.min(600, Number(h)) : 0;
  const m = p.match(/Marker\s*:\s*(gold|contrast)/i)?.[1]?.toLowerCase() ?? (/\b(dalt[oô]nic|colou?r[- ]?blind)/i.test(p) ? "contrast" : null);
  const ph = p.match(/Photo mode\s*:\s*(yes|no|sim|n[aã]o)/i)?.[1]?.toLowerCase();
  const rc = p.match(/Recap\s*:\s*(yes|no|sim|n[aã]o)/i)?.[1]?.toLowerCase();
  const yn = (v?: string) => (v === undefined ? null : v === "yes" || v === "sim");
  return { hints, marker: m as "gold" | "contrast" | null, photoMode: yn(ph), recap: yn(rc) };
}
export function gameRealism(prompt: string): "cinematic" | "stylized" | null {
  const p = String(prompt ?? "");
  const spec = p.match(/Realism\s*:\s*(cinematic|stylized)/i);
  if (spec) return spec[1].toLowerCase() as "cinematic" | "stylized";
  if (REALISM_RE.test(p)) return "cinematic";
  if (STYLIZED_RE.test(p)) return "stylized";
  return null;
}
