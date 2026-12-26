// Vertal Cantar (VERTAL_SING) no Vertal Chat: ferramenta "sing" ("crie um desenho cantando" → vídeo com voz cantada e
// boca sincronizada, em vez de imagem parada). Parte pura, testada em src/test/vertal-sing.test.ts.
// Liga por conta: VERTAL_SING_CHAT_ENABLED / VERTAL_SING_CHAT_USER_IDS (vazio = só a conta do Laércio; "*" = todos).
import { VERTAL_SING_LIMITS, cleanSingLyrics, cleanSingText, parseSingSeconds, singUsesPhoto, wantsVertalSing } from "./singCore.ts";

export interface VertalSingAction {
  tool: "sing";
  character: string;
  lyrics: string;
  style?: string;
  language?: string;
  seconds: number;
  use_photo?: boolean;
}

/** Texto do preço que o agente mostra (regra v2: custo real × 1,69, piso do vídeo → ~3 créditos; teto do pior caso). */
export const VERTAL_SING_PRICE_LABEL = "cerca de 3 créditos (custo real da GPU; no máximo 10), devolvidos se falhar";

export function parseVertalSingAction(a: Record<string, unknown>): VertalSingAction | null {
  const character = cleanSingText(a.character ?? a.prompt ?? a.description, VERTAL_SING_LIMITS.maxCharacterChars);
  const lyrics = cleanSingLyrics(a.lyrics);
  if (character.length < 2 && lyrics.length < 4 && a.use_photo !== true) return null;
  const style = cleanSingText(a.style, VERTAL_SING_LIMITS.maxStyleChars);
  const language = cleanSingText(a.language, 8).toLowerCase();
  return {
    tool: "sing",
    character,
    lyrics,
    ...(style ? { style } : {}),
    ...(/^[a-z]{2,3}(?:-[a-z]{2})?$/.test(language) ? { language } : {}),
    seconds: parseSingSeconds(a.seconds),
    ...(a.use_photo === true ? { use_photo: true } : {}),
  };
}

export function vertalSingToolPrompt(): string {
  return [
    `- {"tool":"sing","character":"personagem do desenho (aparência, estilo)","lyrics":"letra curta, 4 a 8 versos, com [verse]/[chorus], no idioma do usuário","style":"ritmo e voz em inglês (ex.: cheerful kids pop, female vocal)","seconds":15,"use_photo":false}`,
    `→ DESENHO/FOTO CANTANDO de verdade: vídeo MP4 com a música cantada e a boca sincronizada (${VERTAL_SING_PRICE_LABEL}; leva cerca de 2 a 3 min).`,
    `"desenho cantando", "personagem/boneco/avatar cantando", "faz esta foto cantar" é SEMPRE sing (nunca image, nunca open_panel avatar). "use_photo":true quando o usuário mandou ou cita uma foto para cantar.`,
    `Sem letra do usuário, você escreve uma letra curta sobre o tema. "seconds" de ${VERTAL_SING_LIMITS.minSeconds} a ${VERTAL_SING_LIMITS.maxSeconds}.`,
  ].join(" ");
}

type AnyAction = { tool: string } & Record<string, unknown>;

export function isAppRequest(text: string): boolean {
  return /\b(app|apps|aplicativo|aplicação|site|sistema|plataforma|ferramenta|gerador|saas|website|webapp|aplicaci[óo]n)\b/i.test(text ?? "");
}

/**
 * Rede de segurança: com a ferramenta ligada e o pedido sendo de cantar, a ação vira "sing" mesmo se o modelo
 * escolheu image / open_panel avatar / video_studio (o caso de 07/12: "crie um desenho cantando" virava imagem parada).
 */
export function ensureVertalSingAction<T extends AnyAction>(i: { enabled: boolean; firstRound: boolean; lastUserText: string; actions: T[] }): { actions: T[]; forced: boolean } {
  if (!i.enabled || !i.firstRound || !wantsVertalSing(i.lastUserText)) return { actions: i.actions, forced: false };
  if (i.actions.some((a) => a.tool === "sing")) return { actions: i.actions, forced: false };
  // Pedido de APP que canta ("crie um app de desenho cantando") é Vibe Code com o helper sing(), não um vídeo aqui.
  if (isAppRequest(i.lastUserText) || i.actions.some((a) => a.tool === "vibe_code" || a.tool === "app")) return { actions: i.actions, forced: false };
  const photo = singUsesPhoto(i.lastUserText);
  const idx = i.actions.findIndex((a) => a.tool === "image" || a.tool === "video_studio" || a.tool === "emo" || (a.tool === "open_panel" && a.panel === "avatar"));
  const from = idx >= 0 ? i.actions[idx] : null;
  const character = cleanSingText((from?.prompt as string) ?? (from?.description as string) ?? i.lastUserText, VERTAL_SING_LIMITS.maxCharacterChars);
  const sing = { tool: "sing", character, lyrics: "", seconds: VERTAL_SING_LIMITS.defaultSeconds, ...(photo ? { use_photo: true } : {}) } as unknown as T;
  const actions = idx >= 0 ? i.actions.map((a, n) => (n === idx ? sing : a)) : [sing, ...i.actions];
  return { actions, forced: true };
}

/** Assunto do pedido para a tela "Cantando…" do chat. */
export function vertalSingActionLabel(lang: "pt" | "en" | "es" = "pt"): string {
  return lang === "en" ? "Making the cartoon sing (about 2–3 min)" : lang === "es" ? "Haciendo cantar el dibujo (unos 2–3 min)" : "Fazendo o desenho cantar (cerca de 2 a 3 min)";
}
