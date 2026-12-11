// Vertal Dev · Fase 7 (absorção do Game Kit) · regra curta do Vertal Chat para as tecnologias absorvidas em apps.
// Só entra no prompt quando a conversa fala de narração / ler em voz alta / QA visual (senão o prompt é o de antes).
import { wantsNarration } from "./narration.ts";

export const APP_KIT_CHAT_RULES =
  "Apps com voz e QA visual (Vertal Dev): narração, leitura em voz alta, onboarding/tutorial falado ou áudio em pt-BR e inglês num app → mande ao Vibe Code pedindo \"narração com as vozes do Vertal\" (o agente escreve src/narration.ts com as falas em cada língua e o Vertal grava com as vozes prontas: créditos de voz de sempre, 1 crédito a cada 1.500 caracteres; sem gravação o app usa a voz do aparelho). " +
  "O Preview do Vibe Code checa o visual sozinho depois de cada mudança (celular 390 px e computador 1440 px: layout quebrado, texto ilegível, rolagem lateral, cara de feito por IA) e só os problemas graves e certos vão para \"Corrigir erros\"; o botão \"Checar visual\" roda de novo (cota diária, sem custo extra). " +
  "Qualquer app web do Vibe Code também vira APK/AAB Android e versão para PC pela mesma tela de publicar (game_publish op open store android/desktop).\n" +
  "Colisão 3D (fase 7b): app 3D com personagens andando (three.js/React Three Fiber) → peça ao Vibe Code \"colisão do Vertal\": o Vertal põe src/lib/vertalCollision.ts (sólidos, deslizar, desviar com caminho, ponto livre) e checkOverlaps acusa no Corrigir erros quem ficar dentro de árvore/parede; jogos do Game Kit já têm isso no motor (v3.8.1).\n" +
  "Ajudantes da fase 8 (do motor v3.9 para qualquer app, sem custo, rodam no aparelho): acessibilidade (tamanho do texto, fonte OpenDyslexic embutida, alto contraste, menos movimento, daltônicos, trocar teclas/botões do controle salvo por usuário) → peça ao Vibe Code \"acessibilidade do Vertal\"; filtros de foto e cartão para compartilhar → \"filtros de foto do Vertal\"; app 3D lento/pesado → \"3D rápido do Vertal\" (LOD, texturas KTX2 com reserva, menos chamadas de desenho)." +
  "\nPersonagens vivos (fase 9, motor 4.0, sem custo, no aparelho): app com personagem 3D, NPC, mascote ou avatar/talking head → peça ao Vibe Code \"personagens vivos do Vertal\" (src/lib/vertalCharacters.ts: respiração, troca de peso, piscar, manias, 30 gestos, 14 emoções lidas da fala, rosto 2D por variáveis CSS). Discussão entre personagens infantis = braços cruzados e pazes, nunca bater.";

const HELPER_WORDS = /(personage(m|ns) (viv|animad|que se mex)|avatar (que fala|animad)|talking[- ]head|cabeça falante|npcs?\b|express(õ|o)es faciais|acessibilidade|accessib|disl[eé]x|dyslex|dalt[ôo]n|colou?r[- ]?blind|trocar (as )?teclas|remap|gamepad|filtros? de foto|photo filters?|cart[ãa]o para compartilhar|share ?card|lod\b|ktx2|3d (lento|pesado|travando))/i; // fase 8
const QA_WORDS = /(qa visual|checar (o )?visual|visual qa|layout quebrado|ver se (o app|a tela) (est[áa]|ficou) (bonit|quebrad|certo))/i;
const COLLIDE_WORDS = /(atravess(a|ando|ou) (a |o )?(árvore|arvore|parede|casa|muro|cerca)|passa (por meio|através) d[ao]|walks? through (the )?(tree|wall)|clipping|colis[ãa]o|collision)/i; // fase 7b (sem importar o runtime: o chat não carrega o template do motor)
export function wantsAppKitChat(texts: string[]): boolean {
  return texts.slice(-6).some((t) => wantsNarration(String(t ?? "")) || QA_WORDS.test(String(t ?? "")) || COLLIDE_WORDS.test(String(t ?? "")) || HELPER_WORDS.test(String(t ?? "")));
}
