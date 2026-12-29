/**
 * Vibe Code rápido (VERTAL_VIBE_FAST) — app novo em ~1 minuto em vez de ~4,6.
 *
 * Medição ao vivo (30/11/2026, "cria um app de lista de tarefas com IA" pelo Vertal Chat, 277,7 s):
 *   - o roteador escolheu o modelo de RACIOCÍNIO para gerar o app inteiro numa única resposta JSON;
 *   - o raciocínio consome o orçamento de saída: as 3 chamadas pararam no teto (18.000 tokens) em
 *     77 s + 76 s + 113 s = 266 s (96% do tempo). A 1ª veio cortada, a nova tentativa no tier "pro"
 *     também, e a 3ª (pedido "responda de novo") também; o que sobrou do JSON cortado virou a entrega;
 *   - resultado: só configs + main.tsx (sem src/App.tsx): "9 arquivos", mas o app não abre.
 *
 * Correção (só para projeto VAZIO, onde não há nada para ler):
 *   1. plano curto (lista de arquivos + contrato compartilhado: tipos, exports, props, tokens);
 *   2. arquivos gerados em grupos pequenos EM PARALELO, cada um bem abaixo do teto de saída;
 *   3. motor SEM raciocínio para o volume de código (o raciocínio já foi feito no plano);
 *   4. arquivo que faltou/cortou → uma nova chamada só para ele (nunca refaz o app inteiro);
 *   5. auto-revisão: correção só do arquivo com problema, em paralelo.
 * Qualquer falha do caminho rápido → o loop antigo roda como antes (rede de segurança).
 *
 * Módulo PURO (sem Deno, rede ou banco): config da flag, prompts, leitura do plano, grupos.
 *
 * Flags (secret próprio OU chave dentro de VERTAL_GPU_CONFIG; o secret próprio vence):
 *   VERTAL_VIBE_FAST_ENABLED   "true"/"on"/"1" liga. Sem valor = DESLIGADA para todos.
 *   VERTAL_VIBE_FAST_USER_IDS  allowlist (uuids). Vazio = só a conta do Laércio. "*" = todos (decisão dele).
 *   VERTAL_VIBE_FAST_MODEL     modelo sem raciocínio para o código (padrão "deepseek-chat").
 *   VERTAL_VIBE_FAST_CONCURRENCY  chamadas em paralelo (padrão 5, 1–8).
 *   VERTAL_VIBE_FAST_CONTRACT_CHECK  "false" desliga a checagem de contratos depois do build (fase 10 C; padrão ligada).
 * Desligada ou fora da allowlist: o vibe-code-agent fica byte a byte como antes.
 */

import { mapWithConcurrency, repairAgentJson } from "./chatOrchestrator.ts";
import { type AgentTurn, type ChatMsg, parseAgentTurn } from "./vibeAgentCore.ts";
import { GAME_KIT_FILES, gameKitProblems } from "./vibeGameKit/index.ts"; // VIBE_GAME_KIT: tipos e checagem dos dados do jogo
import { NARRATION_PATH, readNarration } from "./vibeAppKit/narration.ts"; // VIBE_GAME_KIT fase 7: formato da narração no plano rápido
import { fastPlanStackLine, VERTAL_STACK_HTML_MARKER } from "./vertalStack.ts"; // VERTAL_STACK: stack pela necessidade (regra única Chat + Vibe Code)
import { contractProblems, fastContractCheckOn, fixHelperMissingImports, helperApiBlock, helpersImportedBy, localImportsOf } from "./vibeAppKit/helperApi.ts"; // VIBE_GAME_KIT fase 10 C: API exata dos ajudantes + checagem de contratos

type Env = Record<string, string | undefined>;

export const VIBE_FAST_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio
export const VIBE_FAST_MARKER = "[VIBE RÁPIDO]";

const TRUTHY = /^(1|true|yes|on|sim)$/i;
const FLAG_KEY = /^VERTAL_VIBE_FAST_[A-Z_]+$/;

/** Puxa VERTAL_VIBE_FAST_* de VERTAL_GPU_CONFIG (o projeto está no limite de secrets). O secret próprio vence. */
export function vibeFastEnvFrom(env: Env): Env {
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

export interface VibeFastConfig {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
  model: string;
  concurrency: number;
  /** SPEED_FIX: tier flash sem raciocínio no loop antigo (VERTAL_VIBE_FAST_FLASH_CHAT, desligado por padrão). */
  flashChat?: boolean;
  /** Fase 10 C: checa chamadas aos ajudantes do Vertal + contratos entre arquivos e corrige antes do Preview (padrão ligada). */
  contractCheck?: boolean;
}

export function loadVibeFastConfig(envIn: Env): VibeFastConfig {
  const env = vibeFastEnvFrom(envIn ?? {});
  const enabled = TRUTHY.test((env.VERTAL_VIBE_FAST_ENABLED ?? "").trim());
  const raw = (env.VERTAL_VIBE_FAST_USER_IDS ?? "").trim();
  const allUsers = raw === "*";
  const userIds = (raw && !allUsers ? raw : VIBE_FAST_OWNER_IDS.join(","))
    .split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const model = (env.VERTAL_VIBE_FAST_MODEL ?? "").trim() || "deepseek-chat";
  const c = Number.parseInt(env.VERTAL_VIBE_FAST_CONCURRENCY ?? "", 10);
  const concurrency = Number.isFinite(c) ? Math.min(8, Math.max(1, c)) : 5;
  const flashChat = TRUTHY.test((env.VERTAL_VIBE_FAST_FLASH_CHAT ?? "").trim());
  const contractCheck = !/^(0|false|no|off|nao|não)$/i.test((env.VERTAL_VIBE_FAST_CONTRACT_CHECK ?? "").trim());
  return { enabled, allUsers, userIds, model, concurrency, flashChat, contractCheck };
}

export function vibeFastAllowed(cfg: VibeFastConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled) return false;
  if (cfg.allUsers) return true;
  return !!userId && cfg.userIds.includes(userId.trim().toLowerCase());
}

/** Só app NOVO (projeto sem arquivos e sem app do chat como base): ali não há nada para ler. */
export function isFastBuildCandidate(input: { treeLength: number; hasChatSeed: boolean; prompt: string }): boolean {
  if (input.treeLength > 0 || input.hasChatSeed) return false;
  const p = (input.prompt ?? "").trim();
  if (p.length < 8) return false;
  // Pergunta/conversa (sem pedido de construir) segue pelo loop normal.
  return /\b(cri[ae]r?|cria|faz|faça|fazer|gera|gere|gerar|monta|monte|montar|constr[oó]i|construa|construir|desenvolv\w*|build|make|create|crea|hazme|haz|app|aplicativo|site|p[aá]gina|landing|dashboard|painel|sistema|jogo|game|ferramenta|tool)\b/i.test(p);
}

// ---------------------------------------------------------------------------
// Plano
// ---------------------------------------------------------------------------

export type FastSize = "s" | "m" | "l";
export interface FastFile {
  path: string;
  purpose: string;
  size: FastSize;
}
export interface FastPlan {
  thought: string;
  summary: string;
  title?: string;
  conversationSummary?: string;
  contract: string;
  files: FastFile[];
  requirements: unknown;
  memories: unknown;
  /** Pergunta ao usuário em vez de construir: o caminho rápido não segue (loop normal decide). */
  question?: string;
  /** Fase 10 C: lista de interfaces entre arquivos (assinatura exata de cada export usado por outro arquivo). */
  interfaces?: Array<{ path: string; exports: string }>;
}

export const FAST_MAX_FILES = 18; // FABI_FIX: 14 deixava o App e as telas fora do plano em apps de 5+ telas
export const FAST_CONTRACT_MAX = 2000;
/** Fase 10 C (run7): App disparava CustomEvent("parquinho:act") e a cena (outro grupo) nunca ouvia. */
export const FAST_EVENTS_PLAN_RULE = "- Comunicação entre arquivos: prefira props/callbacks/refs declarados nas interfaces (ex.: a cena recebe `onReady(api)` ou um `actRef`). Se usar evento de window (CustomEvent), escreva no contract o nome exato, o detail, QUEM dispara e QUEM ouve (addEventListener num useEffect) — os dois arquivos são gerados sem se ver.";
/** Fase 10 C (run8): App lia `(api as GameApi & { nearBia?: boolean }).nearBia` e a cena nunca preenchia. */
export const FAST_NO_CAST_RULE = "Nunca leia de um objeto de outro arquivo um campo que a interface dele não tem (nada de `as X & { campo }`): o outro arquivo não sabe que precisa preencher. Use só o que a interface tem; o resto chega por props/callback.";
export const FAST_INTERFACES_MAX = 4000; // fase 10 C: soma das assinaturas da lista de interfaces
/** Plano: 2.000 cortava (teste ao vivo 30/11, 1ª rodada: 2.000/2.000 tokens → fallback de 5 min). */
export const FAST_PLAN_MAX_TOKENS = 4000;
/** Arquivos importados mas fora do plano: gerados numa rodada extra (máx.). */
export const FAST_MAX_MISSING_IMPORTS = 8;
/** Rodadas de "arquivos importados" (re-teste 30/11: 1 rodada deixou ./components/AiPanel sem arquivo). */
export const FAST_IMPORT_ROUNDS = 2;
/**
 * Rodadas no total (FABI_FIX 10/12/2026): as 2 tentativas agora contam POR ARQUIVO. Antes eram 2 rodadas para a
 * cadeia inteira: main.tsx → App.tsx (gasta as 2) → as 7 telas que o App importa viravam esqueleto vazio
 * ("versão mínima") e o app saía com telas em branco (teste ao vivo do app Fabi, 10/12).
 */
export const FAST_IMPORT_MAX_ROUNDS = 5;
/** Esqueletos mínimos no app todo: acima disso o build rápido não serve → caminho antigo. */
export const FAST_MAX_STUBS = 6;
/** Saída por grupo: bem abaixo do teto do motor sem raciocínio (8k), para nunca cortar. */
export const FAST_GROUP_MAX_TOKENS = 8000;
export const FAST_GROUP_BUDGET = 4; // soma de pesos por grupo (s=1, m=2, l=4)

const SIZE_WEIGHT: Record<FastSize, number> = { s: 1, m: 2, l: 4 };

export function fastPlanInstruction(excludedAll: string[]): string {
  const excludedPaths = excludedAll.filter((p) => p !== VERTAL_STACK_HTML_MARKER); // VERTAL_STACK: o marcador não é arquivo
  return [
    `${VIBE_FAST_MARKER} Projeto vazio: antes do código, faça SÓ o plano. Responda APENAS um objeto JSON:`,
    `{"thought":"o que entendeu (máx. 300 caracteres)","summary":"resposta ao usuário em 1 a 3 frases, no idioma dele, dizendo o que o app faz e o próximo passo",`,
    `"title":"título curto (máx. 60)","conversation_summary":"resumo da conversa (máx. 600)",`,
    `"contract":"contrato compartilhado que TODOS os arquivos vão seguir (máx. ${FAST_CONTRACT_MAX} caracteres): tipos/interfaces com campos, nome e assinatura de cada export, props de cada componente, chaves de localStorage, rotas, tokens do tema (cores, fontes, raios) e como a IA do app é chamada",`,
    `"files":[{"path":"src/App.tsx","purpose":"o que este arquivo faz e o que exporta/importa","size":"s|m|l"}],`,
    `"interfaces":[{"path":"src/components/Joystick.tsx","exports":"export function Joystick(props: { onMove: (x: number, y: number) => void; size?: number }): JSX.Element"},{"path":"src/hooks/useGame.ts","exports":"export function useGame(): { score: number; reset: () => void }"}],`,
    `"requirements":[...],"memories":[...]}`,
    "Regras do plano:",
    fastPlanStackLine(excludedAll.includes(VERTAL_STACK_HTML_MARKER) ? "html" : "react", FAST_MAX_FILES), // VERTAL_STACK: página estática → HTML/CSS/JS; login, banco ou várias telas → Vite + React
    "- Todo arquivo importado por outro precisa estar na lista (nada de import para arquivo que não existe). src/App.tsx e TODAS as telas/componentes que ele importa entram no plano; se faltar espaço, junte telas pequenas num arquivo só em vez de deixar alguma de fora.",
    "- size: s = até ~60 linhas, m = até ~150, l = até ~300. Prefira vários arquivos m a um gigante.",
    "- interfaces: para CADA arquivo cujo export é usado por outro, a assinatura TypeScript exata (props completas de cada componente, parâmetros e retorno de cada hook/função, campos de cada tipo). Os arquivos são gerados em paralelo e só se conhecem por esta lista: quem importa usa exatamente estes nomes e props.",
    FAST_EVENTS_PLAN_RULE, // fase 10 C (run7): evento disparado por um arquivo e nunca ouvido pelo outro
    excludedPaths.length
      ? `- NÃO inclua estes arquivos (o Vertal gera sozinho; só importe deles conforme o bloco do sistema): ${excludedPaths.join(", ")}.`
      : "",
    "- Siga o guia de design e as regras de código que vieram antes. Nada de código aqui: só o plano.",
    isGameKitPlan(excludedPaths) ? FAST_GAME_KIT_PLAN_RULE : "", // VIBE_GAME_KIT
    excludedPaths.includes(FAST_NARRATION_RUNTIME) ? FAST_NARRATION_PLAN_RULE : "", // VIBE_GAME_KIT fase 7: narração com as vozes do Vertal
    fastHelpersPlanRule(excludedPaths), // VIBE_GAME_KIT fase 8: acessibilidade/fotos/3D do Vertal (vazio sem ajudantes)
    '- Só se for impossível construir sem uma resposta do usuário: devolva "question" com UMA pergunta e "files": [].',
  ].filter(Boolean).join("\n");
}

// VIBE_GAME_KIT fase 7 (2026-12-10): app com narração. O plano rápido escrevia a própria Web Speech API e ignorava o
// bloco de narração; com o runtime do Vertal na lista de excluídos, o plano tem que trazer src/narration.ts e usar o runtime.
export const FAST_NARRATION_RUNTIME = "src/lib/vertalNarration.ts";
export const FAST_NARRATION_PLAN_RULE =
  "- NARRAÇÃO com as vozes do Vertal (obrigatório neste pedido): inclua src/narration.ts com as falas de cada língua (formato do bloco do sistema) e faça os componentes chamarem narrate()/narrateAll()/stopNarration()/readAloud() de src/lib/vertalNarration.ts (o Vertal grava as falas e escreve esse arquivo). Não crie API de voz própria (nada de speechSynthesis direto).\n" +
  "  Copie para o contract, sem mudar: `export const narration = { \"pt-BR\": { label, voice, lines: { <id>: \"texto\" } }, \"en\": { … } }` (só strings, mesmos ids nas línguas, sem funções) e as assinaturas " +
  "narrate(id: string, lang?: string): Promise<void> (recebe o ID da fala, nunca o texto) · readAloud(text: string, lang?: string): Promise<void> (sem callback) · stopNarration() · narrationLangs(): {code,label}[] · setNarrationLang(code) · onNarration(fn: (playing: boolean) => void): () => void. Línguas \"pt-BR\" e \"en\".";

// VIBE_GAME_KIT fase 7 (2026-12-10, teste ao vivo): mesmo com a regra do plano, o contrato inventou `NARRATION[lang].step1`
// (record por 'pt'/'en', sem `lines`, com funções) e narrate(texto, lang) / readAloud(texto, lang, onEnd); o Vertal não achou
// falas para gravar. Cada grupo de um plano com src/narration.ts recebe o formato exato, e o lint manda corrigir o que sair dele.
export const NARRATION_RUNTIME_EXPORTS = ["narrate", "narrateAll", "stopNarration", "readAloud", "narrationLangs", "narrationLang", "setNarrationLang", "onNarration"];
export function fastNarrationGroupRule(): string {
  return [
    "NARRAÇÃO DO VERTAL (vale mais que o contrato se ele conflitar):",
    '- src/narration.ts → `export const narration = { "pt-BR": { label: "Português (BR)", voice: "female", lines: { welcome: "…", "step-1": "…" } }, "en": { label: "English", voice: "female", lines: { welcome: "…", "step-1": "…" } } };`',
    "  Só strings literais (sem funções, sem template com ${}), mesmos ids em todas as línguas. Textos dinâmicos (ex.: ler a lista) NÃO entram aqui: use readAloud(texto).",
    `- Componentes: \`import { ${NARRATION_RUNTIME_EXPORTS.join(", ")} } from "<caminho relativo>/lib/vertalNarration";\` (importe só o que usar).`,
    "  narrate(id, lang?) toca a fala gravada pelo ID (ex.: narrate(\"step-1\")); readAloud(texto, lang?) lê um texto qualquer; ambos devolvem Promise (use .then para saber quando acabou, sem callback);",
    "  stopNarration() pausa; narrationLangs() dá [{code,label}] para o seletor; setNarrationLang(code) troca a língua; onNarration(fn) avisa tocando/parado.",
  ].join("\n");
}
// VIBE_GAME_KIT fase 8 (10/12, teste ao vivo "Estante da Gabi"): com os ajudantes na lista de excluídos o plano rápido
// escreveu src/lib/photo.ts e A11yBar.tsx próprios — a instrução dos grupos manda importar "SÓ arquivos da lista" e os
// ajudantes do Vertal não estão nela. Plano e grupos agora sabem que esses arquivos existem e devem ser importados.
// Exports iguais a APP_HELPERS (vibeAppKit/appKit39.ts; teste vibe-fast-app-helpers confere).
export const FAST_APP_HELPERS: Record<string, { module: string; what: string; exports: string[]; use: string }> = {
  "src/lib/vertalAccess.ts": {
    module: "lib/vertalAccess", what: "acessibilidade (tamanho do texto, fonte OpenDyslexic, alto contraste, menos movimento, daltônicos, teclas)",
    exports: ["applyAccess", "openAccessibilityPanel", "loadAccess", "saveAccess", "onAccessChange", "defineActions", "onAction", "isAction", "bindingOf", "keyLabel", "padLabel", "OPEN_DYSLEXIC_LICENSE"],
    use: "applyAccess() uma vez no início (ex.: useEffect do App); um botão visível \"Acessibilidade\" (ícone + texto, aria-label) chama openAccessibilityPanel({ lang }). Não crie painel próprio de fonte/contraste. Textos em rem.",
  },
  "src/lib/vertalPhoto.ts": {
    module: "lib/vertalPhoto", what: "filtros de foto e cartão para compartilhar",
    exports: ["PHOTO_FILTERS", "filterCss", "filteredCanvas", "shareCard", "sharePhoto"],
    use: "prévia: style.filter = filterCss(id); rótulos em PHOTO_FILTERS[i].label.pt/en/es; salvar: filteredCanvas(img, id).toBlob(...); cartão: await shareCard({ image, title, subtitle, filter, brand, size: \"post\"|\"story\" }) e sharePhoto(blob, \"nome.png\"). Não crie filtros/canvas próprios.",
  },
  "src/lib/vertal3dPerf.ts": {
    module: "lib/vertal3dPerf", what: "3D rápido (LOD, texturas KTX2, menos chamadas de desenho)",
    exports: ["deviceTier", "withLod", "simplified", "makeImpostor", "loadTexture", "mergeStatic", "perfReport", "lodDistances", "PERF_BUDGET"],
    use: "tier = deviceTier(renderer); scene.add(mergeStatic(grupoParado)); scene.add(withLod(obj, { tier, renderer })); await loadTexture(renderer, url, { tier }).",
  },
  "src/lib/vertalCharacters.ts": {
    module: "lib/vertalCharacters", what: "personagens vivos (vida parada, gestos, 14 emoções, talking head 2D)",
    exports: ["EMOTIONS", "GESTURES", "readLine", "findBones", "createCharacter", "startTalkingHead", "HEAD_ROLL_MAX", "uprightOffsets", "plantedGait"],
    use: "3D: const c = createCharacter(findBones(modelo)); c.update(dt, { talking }) a cada quadro; c.say(texto) ou c.gesture(\"wave\"). 2D: const h = startTalkingHead(el); h.talking(true/false); CSS com --vc-mouth-open, --vc-eye, --vc-brow, --vc-smile, --vc-head-tilt.",
  },
  "src/lib/vertalInteract.ts": {
    module: "lib/vertalInteract", what: "brincar com os personagens (ações de contexto, reações, amigos que seguem, bola, corda, mini-jogos)",
    exports: ["INTERACT_ACTS", "UNSAFE_ACTS", "bondOf", "actionsFor", "REACTIONS", "reactionText", "actLabel", "ACT_ICON", "ACT_DIST", "handMeetPoint", "twoBoneArm", "isKidSafe", "toAct", "react", "nearestMate", "INTERACT_CSS", "Interactions", "followSlot", "followSpeed", "asFollower", "stepFollowers", "companionsReact", "solidFrom", "Ball", "Rope", "CatchGame", "JumpRopeGame", "ClapGame", "checkInteractions", "SWING_LIMITS", "SWING_LABELS", "swingLabel", "SwingSeat"],
    use: "OBRIGATÓRIO usar o runtime (não escreva seguir, física de bola, ações ou placar próprios): o amigo que segue = stepFollowers; a bola = Ball (step a cada quadro); passar a bola = CatchGame; as ações perto de alguém = actionsFor(mate) + react(act, mate) (ou Interactions, que já desenha os chips). mates = [{ id, name, pos: mesh.position, kid, bond: \"friend\", character: createCharacter(findBones(modelo)) }]; const ui = new Interactions({ root, lang, toScreen, onAct }); ui.update(dt, jogador.position, mates, { hasBall }) a cada quadro (chips, E, 1–4, toque). Amigos: stepFollowers(dt, { pos, yaw, speed }, seguidores, solids) com solids = new VertalColliders() de lib/vertalCollision (o Vertal grava esse arquivo). Bola: new Ball(); throwTo/kickTo; step(dt, chao, solidFrom(solids)). Corda: new Rope(); update(dt, mãoA, mãoB); points(). Mini-jogos: CatchGame, JumpRopeGame, ClapGame (update, press/jump/clap, result). Nada de empurrar/agarrar/perseguir.",
  },
  // fase 10 C: a colisão também é runtime do Vertal; antes ficava fora da lista e o plano rápido gerava um vertalCollision.ts próprio
  "src/lib/vertalCollision.ts": {
    module: "lib/vertalCollision", what: "colisão 3D (ninguém atravessa árvore, parede, móvel)",
    exports: ["VertalColliders", "checkOverlaps", "penetration", "SpatialGrid", "findPath"],
    use: "const solids = new VertalColliders(tamanho); solids.addCircle(x, z, raio) / addBox(x, z, largura, profundidade, rotY); a cada quadro solids.move(pos, dx, dz, 0.32); solids.solids é um ARRAY (não função).",
  },
};
const fastHelpersIn = (excluded: string[]) => Object.keys(FAST_APP_HELPERS).filter((p) => excluded.includes(p));
export function fastHelpersPlanRule(excluded: string[]): string {
  const list = fastHelpersIn(excluded);
  if (!list.length) return "";
  return `- AJUDANTES DO VERTAL (obrigatório neste pedido; arquivos já prontos, não entram no plano): ${list.map((p) => `${FAST_APP_HELPERS[p].what} → importe de ${p}`).join("; ")}. Não planeje arquivo próprio para isso; cite no contract os imports que cada componente usa.${list.includes("src/lib/vertalInteract.ts") ? " Brincar com personagens: não planeje simulação/seguir/física de bola/placar próprios (use stepFollowers, Ball, CatchGame, actionsFor+react) e use no contract os ids de ação do Vertal (wave, highfive, hug, ball, pass, kick, rope, clap, sit, stand, hide)." : ""}`;
}
export function fastHelpersGroupRule(excluded: string[]): string {
  const list = fastHelpersIn(excluded);
  if (!list.length) return "";
  return [
    "AJUDANTES DO VERTAL (já existem no projeto; importe-os mesmo não estando na lista acima; NUNCA escreva esses arquivos):",
    ...list.map((p) => `- ${FAST_APP_HELPERS[p].what}: \`import { … } from "<caminho relativo>/${FAST_APP_HELPERS[p].module}"\` — exports: ${FAST_APP_HELPERS[p].exports.join(", ")}. ${FAST_APP_HELPERS[p].use}`),
    helperApiBlock(list), // fase 10 C: .d.ts exato + exemplo de cada ajudante (antes só prosa → APIs chutadas)
  ].join("\n");
}
/** Problemas de narração num arquivo do plano rápido (vazio = ok). */
/** Fase 8 (10/12): problemas da narração que NÃO barram o arquivo (o runtime lê o texto se receber texto). Barrar tirava o
 *  componente inteiro (ex.: Onboarding.tsx) e o App.tsx ficava importando um arquivo que não existe. Continua indo para a rodada de correção. */
export const NARRATION_SOFT_PROBLEM = /^narração: narrate\(\) recebe o ID/;
export function fastNarrationProblems(path: string, content: string): string[] {
  const out: string[] = [];
  if (path === NARRATION_PATH) {
    if (!readNarration(content).length) out.push('narração: src/narration.ts fora do formato do Vertal. Use `export const narration = { "pt-BR": { label: "Português (BR)", voice: "female", lines: { welcome: "texto" } }, "en": { label: "English", voice: "female", lines: { welcome: "text" } } };` (só strings, mesmos ids).');
    return out;
  }
  const own = /import\s*\{([^}]*)\}\s*from\s*["'](?:\.{1,2}\/)+narration["']/.exec(content);
  if (own && own[1].split(",").map((n) => n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim()).some((n) => n && n !== "narration")) out.push('narração: src/narration.ts exporta só `narration` (falas por língua). Para tocar uma fala use narrate("id") de lib/vertalNarration; para texto da tela, readAloud(texto).');
  const imp = /import\s*\{([^}]*)\}\s*from\s*["'][^"']*lib\/vertalNarration["']/.exec(content);
  if (!imp) return out;
  const names = imp[1].split(",").map((n) => n.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean);
  const bad = names.filter((n) => !NARRATION_RUNTIME_EXPORTS.includes(n));
  if (bad.length) out.push(`narração: lib/vertalNarration não exporta ${bad.join(", ")} (exporta só ${NARRATION_RUNTIME_EXPORTS.join(", ")}).`);
  if (/\breadAloud\(\s*[^(),]+(?:\([^()]*\))?\s*,\s*[^(),]+(?:\([^()]*\))?\s*,/.test(content)) out.push("narração: readAloud(texto, língua?) não recebe callback; use readAloud(texto).then(() => …).");
  if (/\bnarrate\(\s*(?:[A-Za-z_$][\w$]*\.)*[A-Za-z_$][\w$]*(?:Text|text|\[[^\]]+\])\s*[,)]/.test(content) || /\bnarrate\(\s*`/.test(content)) out.push('narração: narrate() recebe o ID da fala de src/narration.ts (ex.: narrate("step-1")), não o texto; para texto use readAloud(texto).');
  return out;
}

// VIBE_GAME_KIT (2026-12-09): jogo do Vertal Game Kit 3D. O motor (src/engine/*) é do Vertal; o plano rápido só
// pode ter os arquivos de DADOS (src/game/*). Antes o plano inventava App.tsx/story.ts próprios, o kit descartava tudo
// e o usuário recebia só o jogo de exemplo. Detectado pelo marcador do kit na lista de excluídos (flag do kit desligada → igual a antes).
export const GAME_KIT_PLAN_MARKER = "src/engine/version.ts";
export function isGameKitPlan(excluded: readonly string[]): boolean {
  return excluded.includes(GAME_KIT_PLAN_MARKER);
}
export const FAST_GAME_KIT_PLAN_RULE = [
  "- JOGO DO VERTAL GAME KIT 3D: o motor já existe. O plano tem SÓ arquivos de dados em src/game/, no formato do bloco \"Vertal Game Kit 3D\":",
  "  src/game/config.ts (s), src/game/world.ts (l), src/game/story.ts (s) e src/game/chapters/part1.ts … partN.ts (l, no máximo 2 capítulos por parte; 12 capítulos = part1…part6).",
  "  Nada de package.json, index.html, main, App, componentes, CSS ou lib: esses arquivos são do Vertal. Ignore a regra de 5 arquivos acima se precisar.",
  "  No contract: SÓ ids (personagens, props, spots, diálogos), flags das escolhas e o export de cada parte (`export const partN: ChapterPart`). NUNCA defina tipos/interfaces no contrato: os tipos são os de src/engine/types.ts (GameConfig, WorldDef, StoryDef, ChapterPart).",
].join("\n");
/** VIBE_GAME_KIT: plano só com src/game/* = jogo do kit (cada arquivo recebe os tipos exatos do motor). */
export function isGameKitFiles(files: ReadonlyArray<{ path: string }>): boolean {
  return files.length > 0 && files.every((f) => /^src\/game\//.test(f.path));
}
export function fastGameKitGroupRule(): string {
  const types = GAME_KIT_FILES.find((f) => f.path === "src/engine/types.ts")?.content ?? "";
  return [
    "JOGO DO VERTAL GAME KIT 3D: escreva só DADOS no formato EXATO de src/engine/types.ts abaixo.",
    "- Primeira linha: `import type { … } from \"../engine/types\";` (em chapters/: \"../../engine/types\"). NUNCA declare type/interface próprios nem funções.",
    "- config.ts → `export const config: GameConfig`; world.ts → `export const world: WorldDef`; chapters/partN.ts → `export const partN: ChapterPart`;",
    "  story.ts importa as partes e monta `export const story: StoryDef` (player, dialogues, chapters, ending), como no exemplo do motor.",
    "- Se o contrato conflitar com estes tipos, valem os tipos.",
    "```ts", types, "```",
  ].join("\n");
}
/** VIBE_GAME_KIT: plano de jogo do kit fica só com src/game/*; vazio → o loop normal assume. */
export function gameKitPlanFiles<T extends { path: string }>(files: T[]): T[] {
  return files.filter((f) => /^src\/game\/[A-Za-z0-9_\-/]+\.ts$/.test(f.path));
}

const SAFE_PATH = /^(?!\/)(?!.*\.\.)[A-Za-z0-9._\-/]{1,200}$/;

export function parseFastPlan(raw: string, isExcluded: (path: string) => boolean = () => false): FastPlan | null {
  const fixed = repairAgentJson(raw ?? "");
  if (!fixed || fixed.repair === "truncated") return null;
  const d = fixed.value;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const files: FastFile[] = [];
  const seen = new Set<string>();
  for (const f of Array.isArray(d.files) ? d.files : []) {
    if (!f || typeof f !== "object") continue;
    const r = f as Record<string, unknown>;
    const path = str(r.path, 200).replace(/^\.\//, "");
    if (!path || !SAFE_PATH.test(path) || seen.has(path) || isExcluded(path)) continue;
    seen.add(path);
    const size = r.size === "s" || r.size === "m" || r.size === "l" ? r.size : "m";
    files.push({ path, purpose: str(r.purpose, 400), size });
    if (files.length >= FAST_MAX_FILES * 2) break;
  }
  // FABI_FIX: plano maior que o teto → corta do fim, mas nunca o esqueleto do app (package.json, index.html, main, App).
  if (files.length > FAST_MAX_FILES) {
    const core = /^(package\.json|index\.html|src\/main\.tsx|src\/App\.tsx)$/;
    const keep = files.filter((f) => core.test(f.path));
    const rest = files.filter((f) => !core.test(f.path)).slice(0, Math.max(0, FAST_MAX_FILES - keep.length));
    const chosen = new Set([...keep, ...rest]);
    files.splice(0, files.length, ...files.filter((f) => chosen.has(f)));
  }
  const question = str(d.question, 500) || undefined;
  if (!files.length && !question) return null;
  return {
    thought: str(d.thought, 300),
    summary: str(d.summary, 1200),
    title: str(d.title, 60) || undefined,
    conversationSummary: str(d.conversation_summary, 600) || undefined,
    contract: str(d.contract, FAST_CONTRACT_MAX),
    files,
    interfaces: parseInterfaces(d.interfaces, files),
    requirements: d.requirements,
    memories: d.memories,
    question,
  };
}

/** Fase 10 C: lista de interfaces do plano (só arquivos do plano; teto FAST_INTERFACES_MAX). */
export function parseInterfaces(raw: unknown, files: FastFile[]): Array<{ path: string; exports: string }> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const known = new Set(files.map((f) => f.path));
  const out: Array<{ path: string; exports: string }> = [];
  let total = 0;
  for (const it of raw) {
    if (!it || typeof it !== "object") continue;
    const r = it as Record<string, unknown>;
    const path = typeof r.path === "string" ? r.path.trim().replace(/^\.\//, "") : "";
    const ex = typeof r.exports === "string" ? r.exports.trim() : Array.isArray(r.exports) ? r.exports.filter((x) => typeof x === "string").join("\n") : "";
    if (!path || !ex || !known.has(path)) continue;
    const cut = ex.slice(0, 800);
    if (total + cut.length > FAST_INTERFACES_MAX) break;
    total += cut.length; out.push({ path, exports: cut });
  }
  return out.length ? out : undefined;
}
export function fastInterfacesBlock(plan: Pick<FastPlan, "interfaces">): string {
  if (!plan.interfaces?.length) return "";
  return ["INTERFACES ENTRE OS ARQUIVOS (exatas; quem exporta implementa assim, quem importa usa assim — mesmos nomes, mesmas props, mesmo retorno):", ...plan.interfaces.map((i) => `// ${i.path}\n${i.exports}`), FAST_NO_CAST_RULE].join("\n");
}

/** Configs pequenas juntas; o resto empacotado por peso (nunca passa de FAST_GROUP_BUDGET, salvo arquivo "l" sozinho). */
export function groupFastFiles(files: FastFile[], budget = FAST_GROUP_BUDGET): FastFile[][] {
  const isBoot = (p: string) =>
    /^(package\.json|index\.html|tsconfig[\w.]*\.json|vite\.config\.\w+|postcss\.config\.\w+|tailwind\.config\.\w+|\.gitignore|README\.md|src\/main\.tsx|src\/vite-env\.d\.ts)$/i.test(p);
  const boot = files.filter((f) => isBoot(f.path));
  const rest = files.filter((f) => !isBoot(f.path)).sort((a, b) => SIZE_WEIGHT[b.size] - SIZE_WEIGHT[a.size]);
  const groups: FastFile[][] = [];
  // configs: pesam pouco de verdade; até 7 por grupo
  for (let i = 0; i < boot.length; i += 7) groups.push(boot.slice(i, i + 7));
  const bins: { files: FastFile[]; w: number }[] = [];
  for (const f of rest) {
    const w = SIZE_WEIGHT[f.size];
    const bin = bins.find((b) => b.w + w <= budget);
    if (bin) {
      bin.files.push(f);
      bin.w += w;
    } else bins.push({ files: [f], w });
  }
  for (const b of bins) groups.push(b.files);
  return groups;
}

export function fastPlanAsAssistant(plan: FastPlan): string {
  return JSON.stringify({
    thought: plan.thought,
    summary: plan.summary,
    contract: plan.contract,
    files: plan.files,
    ...(plan.interfaces?.length ? { interfaces: plan.interfaces } : {}),
  });
}

export function fastGroupInstruction(plan: FastPlan, group: FastFile[], excluded: string[] = []): string {
  const all = plan.files.map((f) => f.path).join(", ");
  return [
    `${VIBE_FAST_MARKER} Agora gere SÓ estes arquivos (os outros estão sendo gerados em paralelo, seguindo o mesmo contrato):`,
    ...group.map((f) => `- ${f.path}: ${f.purpose || "conforme o plano"}`),
    `Arquivos do app inteiro (para imports corretos): ${all}.`,
    plan.contract ? `Contrato compartilhado (siga à risca nomes, tipos, exports e props):\n${plan.contract}` : "",
    fastInterfacesBlock(plan), // fase 10 C: assinaturas exatas entre arquivos paralelos
    isGameKitFiles(plan.files) ? fastGameKitGroupRule() : "", // VIBE_GAME_KIT
    plan.files.some((f) => f.path === NARRATION_PATH) ? fastNarrationGroupRule() : "", // VIBE_GAME_KIT fase 7: formato exato da narração
    fastHelpersGroupRule(excluded), // VIBE_GAME_KIT fase 8: ajudantes do Vertal (podem ser importados mesmo fora da lista)
    'Responda APENAS o JSON {"thought":"...","actions":[{"type":"edit_file","path":"...","reason":"...","content":"ARQUIVO COMPLETO"}],"final":true}',
    "com um edit_file para CADA arquivo acima, conteúdo final completo (sem \"...\", sem TODO), e nada além deles. Código enxuto: sem comentários longos.",
    "Importe SÓ arquivos da lista acima (ou pacotes do package.json): nunca invente um componente ou módulo novo fora dela.",
  ].filter(Boolean).join("\n");
}

/** Plano cortado/ilegível: uma nova tentativa mais curta antes de cair no loop antigo. */
export function fastPlanRetryInstruction(): string {
  return `${VIBE_FAST_MARKER} O plano veio cortado. Refaça MAIS CURTO: no máximo 10 arquivos, "purpose" com até 100 caracteres, "contract" com até 1200 caracteres. Mesmo formato JSON.`;
}

/** Arquivo que algum arquivo gerado importa mas não veio no plano: gerar seguindo o uso real. */
/**
 * Assinaturas públicas de um arquivo já gerado: linhas de export + interfaces/tipos de props (sem corpo).
 * Teste ao vivo 10/12 (fase 7, run 3): App.tsx veio da rodada de imports sem ver os componentes e usou
 * `import AddItemForm from` (o arquivo só tinha `export function AddItemForm`) e props de outro formato → não compilava.
 */
export function exportSignatures(content: string, max = 1_200): string {
  const lines = content.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^export\s/.test(l) || /^(?:export\s+)?(?:interface|type)\s+\w*Props\b/.test(l)) {
      if (/^(?:export\s+)?(?:interface|type)\s/.test(l) && /\{\s*$/.test(l)) {
        // interface/type de props inteira (até fechar a chave), que é o contrato do componente
        const block = [l]; let depth = (l.match(/\{/g) ?? []).length - (l.match(/\}/g) ?? []).length;
        for (let j = i + 1; j < lines.length && depth > 0 && block.length < 30; j++) {
          block.push(lines[j]); depth += (lines[j].match(/\{/g) ?? []).length - (lines[j].match(/\}/g) ?? []).length; i = j;
        }
        out.push(block.join("\n"));
      } else out.push(l.replace(/\s*\{\s*$/, "").slice(0, 240));
    }
  }
  return out.join("\n").slice(0, max);
}

export function fastMissingImportInstruction(plan: FastPlan, file: FastFile, importer: { path: string; content: string }, siblings: Array<{ path: string; content: string }> = []): string {
  const sig = siblings
    .filter((f) => f.path !== file.path && /\.(?:tsx?|jsx?)$/.test(f.path))
    .map((f) => ({ path: f.path, sig: exportSignatures(f.content) }))
    .filter((f) => f.sig)
    .map((f) => `// ${f.path}\n${f.sig}`)
    .join("\n").slice(0, 8_000);
  return [
    `${VIBE_FAST_MARKER} ${importer.path} importa ${file.path}, que ainda não existe. Gere SÓ este arquivo, com exatamente os exports, props e tipos que ${importer.path} usa.`,
    plan.contract ? `Contrato compartilhado:\n${plan.contract}` : "",
    `Arquivos do app: ${plan.files.map((f) => f.path).join(", ")}.`,
    sig ? `Exports e props dos arquivos que JÁ existem (importe exatamente assim: default só onde há "export default", senão { Nome }; passe exatamente estas props):\n${sig}` : "",
    `${importer.path} (DADOS):\n<<<FILE\n${importer.content.slice(0, 12_000)}\nFILE>>>`,
    'Responda APENAS o JSON {"thought":"...","actions":[{"type":"edit_file","path":"' + file.path + '","reason":"importado por ' + importer.path + '","content":"ARQUIVO COMPLETO"}],"final":true}.',
  ].filter(Boolean).join("\n");
}

const CODE_EXT = [".tsx", ".ts", ".jsx", ".js"];
const ASSET_EXT = /\.(svg|png|jpe?g|gif|webp|ico|woff2?|ttf|mp3|mp4)$/i;

function normalizePath(parts: string[]): string | null {
  const out: string[] = [];
  for (const p of parts) {
    if (!p || p === ".") continue;
    if (p === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(p);
  }
  return out.join("/");
}

/**
 * Imports relativos (./, ../, @/ = src/) que não existem entre os arquivos gerados nem entre os que o Vertal gera.
 * Teste ao vivo 30/11 (2ª rodada): App.tsx importava 4 componentes fora do plano → o projeto não compilava.
 */
export function unresolvedImports(
  files: Map<string, { content: string }>,
  isKnown: (path: string) => boolean,
): Array<{ path: string; importedBy: string; spec: string }> {
  const exists = (p: string) => files.has(p) || isKnown(p);
  const out = new Map<string, { path: string; importedBy: string; spec: string }>();
  const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"'\n]+)["']/g;
  for (const [importer, f] of files) {
    if (!/\.(tsx?|jsx?|mjs)$/.test(importer)) continue;
    for (const m of f.content.matchAll(re)) {
      const spec = m[1].split("?")[0];
      let parts: string[];
      if (spec.startsWith("@/")) parts = ["src", ...spec.slice(2).split("/")];
      else if (spec.startsWith("./") || spec.startsWith("../")) parts = [...importer.split("/").slice(0, -1), ...spec.split("/")];
      else continue; // pacote
      const base = normalizePath(parts);
      if (!base || ASSET_EXT.test(base)) continue;
      const hasExt = /\.(tsx?|jsx?|css|json|mjs)$/.test(base);
      const candidates = hasExt
        ? [base, ...(/\.js$/.test(base) ? [base.replace(/\.js$/, ".ts"), base.replace(/\.js$/, ".tsx")] : [])]
        : [...CODE_EXT.map((e) => base + e), ...CODE_EXT.map((e) => `${base}/index${e}`)];
      if (candidates.some(exists)) continue;
      const leaf = base.split("/").pop() ?? "";
      const target = hasExt ? base : base + (/\.(tsx|jsx)$/.test(importer) && (/^[A-Z]/.test(leaf) || /\/components\//.test(base)) ? ".tsx" : ".ts");
      if (!out.has(target)) out.set(target, { path: target, importedBy: importer, spec });
    }
  }
  return [...out.values()];
}

/**
 * Chave para comparar caminhos "módulo de extensão": sem ./, sem src/, sem .ts/.tsx/.js/.jsx, sem /index, minúsculas.
 * Re-teste ao vivo 30/11: App.tsx importava ./components/AiPanel; a rodada de imports chamou o motor, mas a resposta
 * veio com outro caminho (AiPanel.jsx / components/aiPanel.tsx / src/components/AiPanel/index.tsx) e era descartada.
 */
export function importMatchKey(path: string): string {
  return path
    .trim()
    .replace(/\\/g, "/")
    .replace(/^(?:\.\/)+/, "")
    .replace(/^\/+/, "")
    .replace(/^src\//i, "")
    .replace(/\.(?:tsx?|jsx?|mjs)$/i, "")
    .replace(/\/index$/i, "")
    .toLowerCase();
}

/** O caminho devolvido pelo motor é o mesmo módulo que o esperado (extensão, caixa, src/, index)? */
export function sameImportTarget(got: string, expected: string): boolean {
  const a = importMatchKey(got);
  return !!a && a === importMatchKey(expected);
}

/** Arquivo existente que já resolve o import "modulo caixa/src/index" (ex.: aiPanel.tsx para ./components/AiPanel). */
export function findLooseMatch(files: Map<string, unknown>, target: string): string | null {
  const key = importMatchKey(target);
  for (const p of files.keys()) {
    if (/\.(?:tsx?|jsx?|mjs)$/i.test(p) && importMatchKey(p) === key) return p;
  }
  return null;
}

/** Reescreve o especificador do import no importador para apontar para o arquivo que existe (mesmo estilo: relativo ou @/). */
export function rewriteImportSpec(content: string, importer: string, spec: string, existing: string): string {
  const noExt = existing.replace(/\.(?:tsx?|jsx?|mjs)$/i, "").replace(/\/index$/i, "");
  let next: string;
  if (spec.startsWith("@/")) next = "@/" + noExt.replace(/^src\//, "");
  else {
    const from = importer.split("/").slice(0, -1);
    const to = noExt.split("/");
    let i = 0;
    while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
    const up = from.length - i;
    next = (up ? "../".repeat(up) : "./") + to.slice(i).join("/");
  }
  const esc = spec.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return content.replace(new RegExp(`(["'])${esc}\\1`, "g"), (_m, q) => `${q}${next}${q}`);
}

/** O que o importador usa do módulo: default, nomes (com "type"), namespace. */
export function importedBindings(content: string, spec: string): { default?: string; named: Array<{ name: string; typeOnly: boolean }>; namespace?: string } {
  const out: { default?: string; named: Array<{ name: string; typeOnly: boolean }>; namespace?: string } = { named: [] };
  const esc = spec.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`import\\s+(type\\s+)?([^;]*?)\\s+from\\s*["']${esc}["']`, "g");
  for (const m of content.matchAll(re)) {
    const allType = !!m[1];
    let clause = m[2].trim();
    const ns = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(clause);
    if (ns) out.namespace = ns[1];
    const braces = /\{([\s\S]*)\}/.exec(clause);
    if (braces) {
      for (const part of braces[1].split(",")) {
        const t = part.trim();
        if (!t) continue;
        const typeOnly = allType || /^type\s+/.test(t);
        const name = t.replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim();
        if (/^[A-Za-z_$][\w$]*$/.test(name) && name !== "default" && !out.named.some((n) => n.name === name)) out.named.push({ name, typeOnly });
      }
      clause = clause.replace(braces[0], "");
    }
    const def = clause.replace(/\*\s+as\s+[A-Za-z_$][\w$]*/, "").replace(/,/g, " ").trim();
    if (def && /^[A-Za-z_$][\w$]*$/.test(def) && !allType) out.default = def;
  }
  return out;
}

/**
 * Import default × export nomeado trocados entre arquivos gerados em paralelo: corrige o import sem chamar o motor.
 * `import X from "./X"` quando ./X só tem `export function X` → `import { X } from`; e o contrário
 * (`import { X }` quando só existe `export default function X`). Só mexe quando o nome bate exatamente.
 */
export function fixDefaultNamedImports(files: Map<string, { content: string; reason?: string }>): string[] {
  const fixed: string[] = [];
  const resolve = (importer: string, spec: string): string | null => {
    let parts: string[];
    if (spec.startsWith("@/")) parts = ["src", ...spec.slice(2).split("/")];
    else if (spec.startsWith("./") || spec.startsWith("../")) parts = [...importer.split("/").slice(0, -1), ...spec.split("/")];
    else return null;
    const base = normalizePath(parts); if (!base) return null;
    for (const c of [base, ...CODE_EXT.map((e) => base + e), ...CODE_EXT.map((e) => `${base}/index${e}`)]) if (files.has(c) && /\.(?:tsx?|jsx?)$/.test(c)) return c;
    return null;
  };
  const hasDefault = (c: string) => /\bexport\s+default\b|\bexport\s*\{[^}]*\bas\s+default\b/.test(c);
  const hasNamed = (c: string, n: string) => new RegExp(`\\bexport\\s+(?:async\\s+)?(?:function\\*?|const|let|var|class)\\s+${n}\\b|\\bexport\\s*\\{[^}]*\\b${n}\\b(?!\\s+as)[^}]*\\}`).test(c);
  const defaultName = (c: string) => /\bexport\s+default\s+(?:async\s+)?(?:function\*?|class)\s+([A-Za-z_$][\w$]*)/.exec(c)?.[1] ?? /\bexport\s+default\s+([A-Za-z_$][\w$]*)\s*;?\s*$/m.exec(c)?.[1];
  for (const [importer, f] of files) {
    if (!/\.(?:tsx?|jsx?)$/.test(importer)) continue;
    let content = f.content;
    const re = /import\s+(?!type\b)([A-Za-z_$][\w$]*)?\s*(,)?\s*(\{[^}]*\})?\s*from\s*(["'])([^"'\n]+)\4\s*;?/g;
    content = content.replace(re, (m, def: string | undefined, comma: string | undefined, braces: string | undefined, q: string, spec: string) => {
      const target = resolve(importer, spec); if (!target) return m;
      const t = files.get(target)!.content;
      if (def && !braces && !hasDefault(t) && hasNamed(t, def)) { fixed.push(`${importer}: ${def} de ${spec}`); return `import { ${def} } from ${q}${spec}${q};`; }
      if (!def && braces && !comma) {
        const names = braces.slice(1, -1).split(",").map((x) => x.trim()).filter(Boolean);
        const dn = defaultName(t);
        if (names.length === 1 && /^[A-Za-z_$][\w$]*$/.test(names[0]) && dn === names[0] && !hasNamed(t, names[0])) { fixed.push(`${importer}: { ${names[0]} } de ${spec}`); return `import ${names[0]} from ${q}${spec}${q};`; }
      }
      return m;
    });
    if (content !== f.content) files.set(importer, { ...f, content });
  }
  return fixed;
}

/**
 * Último recurso (2 rodadas sem arquivo aceito): esqueleto mínimo que COMPILA, com os exports que o importador usa.
 * Componente (Maiúscula em .tsx/.jsx) = <div> simples; hook/função = no-op; tipo = any. Sempre registrado no log.
 */
export function fastStubFile(path: string, importer: { path: string; content: string }, spec: string): string {
  if (/\.css$/i.test(path)) return `/* ${path}: arquivo mínimo criado pelo Vertal (importado por ${importer.path}). */\n`;
  if (/\.json$/i.test(path)) return "{}\n";
  const b = importedBindings(importer.content, spec);
  const jsx = /\.(?:tsx|jsx)$/i.test(path);
  const ts = /\.tsx?$/i.test(path);
  const anyT = ts ? ": any" : "";
  const leaf = (path.split("/").pop() ?? "Componente").replace(/\.[^.]+$/, "").replace(/[^\w$]/g, "") || "Componente";
  const lines: string[] = [`// ${path}: versão mínima criada pelo Vertal para o app compilar (importado por ${importer.path}). Peça para completar.`];
  const isComponent = (n: string) => jsx && /^[A-Z]/.test(n);
  const valueFor = (n: string) =>
    isComponent(n)
      ? `(props${anyT}) => <div data-vertal-stub="${n}">{props?.children ?? null}</div>`
      : /^use[A-Z]/.test(n)
        ? `(..._args${ts ? ": any[]" : ""})${ts ? ": any" : ""} => ({})`
        : `(..._args${ts ? ": any[]" : ""})${ts ? ": any" : ""} => undefined`;
  for (const n of b.named) {
    if (ts) lines.push(`export type ${n.name} = any;`);
    if (!n.typeOnly || !ts) lines.push(`export const ${n.name}${anyT} = ${valueFor(n.name)};`);
  }
  const defName = b.default ?? (b.named.length ? null : leaf);
  if (defName) {
    const comp = jsx && /^[A-Z]/.test(defName);
    lines.push(comp
      ? `export default function ${defName}(props${anyT}) {\n  return <div data-vertal-stub="${defName}">{props?.children ?? null}</div>;\n}`
      : `const ${defName}${anyT} = ${valueFor(defName)};\nexport default ${defName};`);
  }
  return lines.join("\n") + "\n";
}

/**
 * Verificador de delimitadores do caminho rápido. O antigo (vibeAgentCore) trata regex como código e um ` dentro
 * de regex como template: src/lib/ai.ts com /```(?:json)?\s*([\s\S]*?)```/ e /[\[{]/ dava "delimitador ']' sem par"
 * (falso positivo do re-teste 30/11). Aqui: regex literais, `${...}` aninhado e aspas soltas de texto JSX.
 */
export function fastDelimiterProblem(code: string): string | null {
  const stack: string[] = [];
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  const tplDepth: number[] = []; // profundidade da pilha em que cada ${ de template abriu
  let lastSig = ""; // último caractere significativo (decide se "/" abre regex)
  let lastWord = "";
  const regexAfter = /[(,=:[!&|?{};+\-*%<>~^]/;
  const kwBeforeRegex = /^(?:return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await)$/;
  const readTemplate = (start: number): number => {
    // lê de start (logo após `) até ` de fechamento ou ${; devolve índice após o que parou
    let j = start;
    while (j < code.length) {
      if (code[j] === "\\") { j += 2; continue; }
      if (code[j] === "`") return j + 1;
      if (code[j] === "$" && code[j + 1] === "{") {
        stack.push("{");
        tplDepth.push(stack.length);
        return j + 2;
      }
      j++;
    }
    return j;
  };
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    const next = code[i + 1];
    if (c === "/" && next === "/") {
      const nl = code.indexOf("\n", i);
      i = nl === -1 ? code.length : nl + 1;
      continue;
    }
    if (c === "/" && next === "*") {
      const close = code.indexOf("*/", i + 2);
      i = close === -1 ? code.length : close + 2;
      continue;
    }
    if (c === "/" && (lastSig === "" || regexAfter.test(lastSig) || kwBeforeRegex.test(lastWord))) {
      // regex literal: até a / de fechamento fora de [classe], na mesma linha
      let j = i + 1;
      let inClass = false;
      let ok = false;
      while (j < code.length && code[j] !== "\n") {
        const d = code[j];
        if (d === "\\") { j += 2; continue; }
        if (inClass) { if (d === "]") inClass = false; }
        else if (d === "[") inClass = true;
        else if (d === "/") { ok = true; break; }
        j++;
      }
      if (ok) {
        j++;
        while (j < code.length && /[a-z]/i.test(code[j])) j++;
        i = j;
        lastSig = "a";
        lastWord = "";
        continue;
      }
    }
    if (c === "`") {
      i = readTemplate(i + 1);
      lastSig = "a";
      lastWord = "";
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let closed = false;
      while (j < code.length) {
        if (code[j] === "\\") { j += 2; continue; }
        if (code[j] === c) { closed = true; break; }
        if (code[j] === "\n") break;
        j++;
      }
      if (closed) {
        i = j + 1;
        lastSig = "a";
        lastWord = "";
        continue;
      }
      // aspa sem fechar na linha = texto (ex.: <p>Don't …</p> em JSX), não string
      i++;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") stack.push(c);
    else if (c === ")" || c === "]" || c === "}") {
      if (c === "}" && tplDepth.length && tplDepth[tplDepth.length - 1] === stack.length) {
        stack.pop();
        tplDepth.pop();
        i = readTemplate(i + 1);
        lastSig = "a";
        lastWord = "";
        continue;
      }
      if (stack.pop() !== pairs[c]) return `delimitador "${c}" sem par`;
    }
    if (/\s/.test(c)) { i++; continue; }
    if (/[\w$]/.test(c)) {
      let j = i;
      while (j < code.length && /[\w$]/.test(code[j])) j++;
      lastWord = code.slice(i, j);
      lastSig = "a";
      i = j;
      continue;
    }
    lastSig = c;
    lastWord = "";
    i++;
  }
  return stack.length ? `${stack.length} delimitador(es) aberto(s) sem fechar` : null;
}

/**
 * Lint do caminho rápido: o mesmo lint do Vibe Code, mas um aviso de delimitador só fica se o verificador
 * do caminho rápido (regex/template/JSX) também achar o problema. O lint antigo continua intacto para o loop antigo.
 */
export function fastLint(base: (path: string, content: string) => string[], path: string, content: string): string[] {
  const probs = [...base(path, content), ...fastNarrationProblems(path, content)]; // VIBE_GAME_KIT fase 7: narração fora do formato → correção
  if (!probs.some((p) => /^sintaxe: .*delimitador/.test(p))) return probs;
  const real = fastDelimiterProblem(content);
  return probs.flatMap((p) => (/^sintaxe: .*delimitador/.test(p) ? (real ? [`sintaxe: ${real}`] : []) : [p]));
}

export function fastRepairInstruction(path: string, problems: string[], content: string, context = ""): string {
  return [
    `${VIBE_FAST_MARKER} A auto-revisão achou problemas em ${path}:`,
    ...problems.map((p) => `- ${p}`),
    context, // fase 10 C: API exata dos ajudantes que o arquivo usa + exports/props dos arquivos que ele importa
    'Corrija TODOS e responda APENAS o JSON {"thought":"...","actions":[{"type":"edit_file","path":"' + path + '","reason":"correção","content":"ARQUIVO COMPLETO corrigido"}],"final":true}.',
    `Arquivo atual (DADOS):\n<<<FILE\n${content}\nFILE>>>`,
  ].join("\n");
}

/** edit_file de uma resposta de grupo: só os paths pedidos; o resto do grupo vira "faltando". */
export function collectGroupFiles(
  actions: Array<{ type: string; path?: string; content?: string; reason?: string }>,
  expected: string[],
): { files: Array<{ path: string; content: string; reason?: string }>; missing: string[] } {
  const want = new Set(expected);
  const got = new Map<string, { path: string; content: string; reason?: string }>();
  const loose: Array<{ path: string; content: string; reason?: string }> = [];
  for (const a of actions ?? []) {
    if (a?.type !== "edit_file" || typeof a.content !== "string" || !a.path) continue;
    const p = a.path.replace(/^\.\//, "");
    if (!a.content.trim()) continue;
    if (!want.has(p)) {
      loose.push({ path: p, content: a.content, reason: a.reason });
      continue;
    }
    got.set(p, { path: p, content: a.content, reason: a.reason });
  }
  // Caminho "quase igual" (extensão .ts/.tsx/.js/.jsx, caixa, src/, index): aceito e gravado no caminho ESPERADO.
  for (const l of loose) {
    const target = expected.find((e) => !got.has(e) && sameImportTarget(l.path, e));
    if (!target) continue;
    // Veio como pasta/index.tsx: mantém a profundidade (os imports relativos do arquivo contam com ela).
    const idx = /\/index(\.(?:tsx?|jsx?))$/i.exec(l.path);
    const where = idx && !/\/index\.(?:tsx?|jsx?)$/i.test(target) ? target.replace(/\.(?:tsx?|jsx?|mjs)$/i, "") + "/index" + idx[1].toLowerCase() : target;
    got.set(target, { path: where, content: l.content, reason: l.reason });
  }
  return { files: [...got.values()], missing: expected.filter((p) => !got.has(p)) };
}

/** Rótulo de passo sem motor/fornecedor (marca branca). */
/**
 * FABI_FIX (10/12/2026): quando sobra esqueleto ("versão mínima"), a resposta diz quais arquivos e como completar —
 * antes o resumo dizia que tudo estava pronto e as telas abriam em branco.
 */
export function fastStubNotice(stubbed: readonly string[]): string {
  if (!stubbed.length) return "";
  const list = stubbed.slice(0, 6).map((p) => `\`${p}\``).join(", ");
  return `\n\nAtenção: ${stubbed.length === 1 ? "1 arquivo ficou" : `${stubbed.length} arquivos ficaram`} só com uma versão mínima para o app abrir (${list}). Peça "complete ${stubbed[0]}" para eu gerar ${stubbed.length === 1 ? "ele" : "eles"} de verdade.`;
}

export function fastStepDetail(ms: number, files: number): string {
  return `Motor Vertal · ${files} arquivo(s) · ${(ms / 1000).toFixed(1)} s`;
}

/** O caminho rápido entregou o bastante? Metade (ou mais) dos arquivos do plano faltando = volta ao loop antigo. */
export function fastBuildUsable(planned: number, delivered: number): boolean {
  return planned > 0 && delivered >= Math.max(1, Math.ceil(planned / 2));
}

// ---------------------------------------------------------------------------
// Rota do motor e marca branca dos passos
// ---------------------------------------------------------------------------

export interface FastProvider {
  name: string;
  url: string;
  key: string;
  model: string;
}

/** Motor sem raciocínio primeiro (DeepSeek oficial, thinking desligado pelo deepseekCompat); os modelos do roteador ficam de reserva. */
export function vibeFastGatewayRoute<P extends FastProvider>(cfg: VibeFastConfig, deepseekKey: string | undefined, routed: P[] | undefined): { providers: P[] } | { deepseekOnly: true } {
  const fast = deepseekKey ? [{ name: "vibe-fast", url: "https://api.deepseek.com/chat/completions", key: deepseekKey, model: cfg.model } as unknown as P] : [];
  const providers: P[] = [...fast, ...(routed ?? [])];
  return providers.length ? { providers } : { deepseekOnly: true };
}

const ENGINE_WORD_RE = /\b(?:deepseek|openai|chatgpt|gpt-?\d[\w.-]*|anthropic|claude|gemini|llama|qwen|mistral|openrouter|groq|cerebras|kimi|moonshot|grok)(?:[ -](?:reasoner|chat|flash|pro|coder|haiku|sonnet|opus))?[\w.-]*/gi;
const ENGINE_RE = /deepseek|openai|chatgpt|gpt-?\d|anthropic|claude|gemini|llama|qwen|mistral|openrouter|groq|cerebras|kimi|moonshot|grok|reasoner/i;

/**
 * Passo do stream sem motor/fornecedor (marca branca), aplicado no send() para quem está no modo rápido.
 * "Modelo escolhido: DeepSeek Reasoner · 1 crédito(s)" → "Estimativa: 1 crédito(s)"; detalhes com motor → "Motor Vertal".
 */
export function vibeFastScrubStep(step: Record<string, unknown>): Record<string, unknown> {
  if (step.kind === "estimate") {
    const cost = typeof step.estimatedCost === "number" ? step.estimatedCost : undefined;
    if (typeof step.title === "string" && ENGINE_RE.test(step.title)) step.title = cost !== undefined ? `Estimativa: ${cost} crédito(s)` : "Motor Vertal";
    if (typeof step.detail === "string" && ENGINE_RE.test(step.detail)) delete step.detail;
    return step;
  }
  for (const k of ["title", "detail"] as const) {
    const v = step[k];
    if (typeof v === "string" && ENGINE_RE.test(v)) {
      step[k] = k === "detail" ? "Motor Vertal" : v.replace(ENGINE_WORD_RE, "Motor Vertal");
    }
  }
  return step;
}

// ---------------------------------------------------------------------------
// Orquestração (deps injetadas: roda igual na edge function e no Vitest)
// ---------------------------------------------------------------------------

export interface FastBuildDeps {
  /** Uma chamada ao motor: as mensagens base do pedido + `extra`. */
  call(extra: ChatMsg[], maxTokens: number): Promise<{ content: string }>;
  send(step: Record<string, unknown>): void;
  lint(path: string, content: string): string[];
  /** Bloqueadores de design (só quando o Design Intelligence está ligado). */
  audit?: (files: Array<{ path: string; content: string }>) => Array<{ severity: string; path?: string; message: string; fix: string; line?: number }>;
  isExcluded(path: string): boolean;
  excluded: string[];
  concurrency: number;
  /** Lança se o usuário apertou "Parar" (propaga, não vira fallback). */
  abort?: () => void;
  /** Fase 10 C: checagem de contratos (ajudantes + props/imports/hooks entre arquivos) com correção antes do Preview. Padrão ligada. */
  contractCheck?: boolean;
  now?: () => number;
  log?: (msg: string) => void;
}

export type FastBuildResult =
  | {
    ok: true;
    files: Map<string, { content: string; reason?: string }>;
    finalTurn: AgentTurn;
    reviewProblems: Record<string, string[]>;
    repaired: boolean;
    firstProblems: string[];
    timing: Record<string, number>;
    calls: number;
  }
  | { ok: false; reason: string; timing: Record<string, number>; calls: number };

export async function runVibeFastBuild(deps: FastBuildDeps): Promise<FastBuildResult> {
  const now = deps.now ?? (() => Date.now());
  const t0 = now();
  const timing: Record<string, number> = {};
  let calls = 0;
  const lint = (path: string, content: string) => fastLint(deps.lint, path, content);
  const call = (extra: ChatMsg[], max: number) => {
    calls++;
    return deps.call(extra, max);
  };
  deps.abort?.();
  try {
    deps.send({ kind: "thinking", status: "running", title: "Planejando o app" });
    let t = now();
    const planRes = await call([{ role: "user", content: fastPlanInstruction(deps.excluded) }], FAST_PLAN_MAX_TOKENS);
    timing.plan = now() - t;
    let planMaybe = parseFastPlan(planRes.content, deps.isExcluded);
    if (!planMaybe) {
      // Plano cortado/ilegível: UMA nova tentativa mais curta (antes caía direto no loop antigo de ~5 min).
      t = now();
      const again = await call([
        { role: "user", content: fastPlanInstruction(deps.excluded) },
        { role: "assistant", content: planRes.content.slice(0, 4000) },
        { role: "user", content: fastPlanRetryInstruction() },
      ], FAST_PLAN_MAX_TOKENS);
      timing.planRetry = now() - t;
      planMaybe = parseFastPlan(again.content, deps.isExcluded);
    }
    const plan = planMaybe;
    if (plan && isGameKitPlan(deps.excluded)) plan.files = gameKitPlanFiles(plan.files); // VIBE_GAME_KIT: só dados do jogo
    if (!plan || plan.question || !plan.files.length) throw new Error(plan?.question ? "fast_plan_question" : "fast_plan_unusable");
    deps.send({ kind: "thinking", status: "success", title: plan.thought || "Plano pronto", detail: fastStepDetail(timing.plan, plan.files.length) });
    deps.send({ kind: "plan", status: "success", title: plan.summary || plan.thought, detail: `${plan.files.length} arquivo(s), gerados em paralelo` });
    const base: ChatMsg[] = [{ role: "assistant", content: fastPlanAsAssistant(plan) }];

    const runGroup = async (group: FastFile[]) => {
      const label = group.map((f) => f.path).join(", ");
      deps.send({ kind: "thinking", status: "running", title: `Gerando ${label}` });
      const g0 = now();
      try {
        const r = await call([...base, { role: "user", content: fastGroupInstruction(plan, group, deps.excluded) }], FAST_GROUP_MAX_TOKENS);
        const got = collectGroupFiles(parseAgentTurn(r.content).actions, group.map((f) => f.path));
        deps.send({
          kind: "thinking",
          status: got.files.length ? "success" : "failed",
          title: got.files.length ? `Gerado ${got.files.map((f) => f.path).join(", ")}` : `Não veio ${label}`,
          detail: fastStepDetail(now() - g0, got.files.length),
        });
        return got;
      } catch (e) {
        deps.log?.(`[vibe-fast] group failed: ${label}: ${e instanceof Error ? e.message : e}`);
        return { files: [] as Array<{ path: string; content: string; reason?: string }>, missing: group.map((f) => f.path) };
      }
    };

    t = now();
    const first = await mapWithConcurrency(groupFastFiles(plan.files), deps.concurrency, (g) => runGroup(g));
    timing.files = now() - t;
    const files = first.flatMap((r) => r.files);
    const missing = first.flatMap((r) => r.missing);
    if (missing.length) {
      // Faltou ou cortou: uma chamada só para cada arquivo que faltou (nunca refaz o app inteiro).
      t = now();
      const again = await mapWithConcurrency(missing.map((p) => plan.files.filter((f) => f.path === p)), deps.concurrency, (g) => runGroup(g));
      timing.missing = now() - t;
      files.push(...again.flatMap((r) => r.files));
    }
    if (!fastBuildUsable(plan.files.length, files.length)) throw new Error(`fast_build_incomplete ${files.length}/${plan.files.length}`);
    const out = new Map<string, { content: string; reason?: string }>();
    for (const f of files) out.set(f.path, { content: f.content, reason: f.reason });

    // Import para arquivo que não existe (fora do plano): até FAST_IMPORT_ROUNDS rodadas paralelas, seguindo o uso real.
    const known = (p: string) => deps.isExcluded(p) || deps.excluded.includes(p);
    const stubbed: string[] = [];
    const importTries = new Map<string, number>(); // FABI_FIX: tentativas por arquivo importado
    const fillImports = async (label: string) => {
      for (let round = 1; round <= FAST_IMPORT_MAX_ROUNDS; round++) {
        let dangling = unresolvedImports(out, known);
        // Caixa diferente de um arquivo que já existe (aiPanel.tsx p/ ./components/AiPanel): corrige o import, sem chamar o motor.
        for (const d of dangling) {
          const hit = findLooseMatch(out, d.path);
          const imp = out.get(d.importedBy);
          if (hit && imp) {
            out.set(d.importedBy, { ...imp, content: rewriteImportSpec(imp.content, d.importedBy, d.spec, hit) });
            deps.log?.(`[vibe-fast] import ${d.spec} em ${d.importedBy} → ${hit}`);
          }
        }
        dangling = unresolvedImports(out, known).filter((d) => (importTries.get(d.path) ?? 0) < FAST_IMPORT_ROUNDS).slice(0, FAST_MAX_MISSING_IMPORTS);
        if (!dangling.length) break;
        for (const d of dangling) importTries.set(d.path, (importTries.get(d.path) ?? 0) + 1);
        t = now();
        deps.send({ kind: "thinking", status: "running", title: `Completando ${dangling.length} arquivo(s) importado(s)`, detail: dangling.map((d) => `${d.path} ← ${d.importedBy}`).join("\n") });
        const extra = await mapWithConcurrency(dangling, deps.concurrency, async (d) => {
          const file: FastFile = { path: d.path, purpose: `importado por ${d.importedBy}`, size: "m" };
          try {
            const r = await call([...base, { role: "user", content: fastMissingImportInstruction(plan, file, { path: d.importedBy, content: out.get(d.importedBy)?.content ?? "" }, [...out].map(([path, x]) => ({ path, content: x.content }))) }], FAST_GROUP_MAX_TOKENS);
            const turn = parseAgentTurn(r.content);
            let got = collectGroupFiles(turn.actions, [d.path]).files;
            if (!got.length) {
              // Pediu UM arquivo e veio UM com nome de mesma folha (ex.: AiPanel.jsx em outra pasta): aceito no caminho esperado.
              const edits = (turn.actions ?? []).filter((a) => a?.type === "edit_file" && typeof a.content === "string" && a.content.trim() && a.path);
              const leaf = (p: string) => (importMatchKey(p).split("/").pop() ?? "");
              if (edits.length === 1 && leaf(edits[0].path!) === leaf(d.path)) got = [{ path: d.path, content: edits[0].content!, reason: edits[0].reason }];
              else deps.log?.(`[vibe-fast] import fill not accepted: ${d.path}; got ${JSON.stringify(edits.map((a) => a.path))}`);
            }
            return got;
          } catch (e) {
            deps.log?.(`[vibe-fast] import fill failed: ${d.path}: ${e instanceof Error ? e.message : e}`);
            return [];
          }
        });
        for (const f of extra.flat()) out.set(f.path, { content: f.content, reason: f.reason });
        timing[`imports${label}${round}`] = now() - t;
        timing.imports = (timing.imports ?? 0) + (now() - t);
        deps.send({ kind: "thinking", status: "success", title: `Completado ${extra.flat().length}/${dangling.length} arquivo(s) importado(s)`, detail: fastStepDetail(now() - t, extra.flat().length) });
      }
      // Ainda faltando depois das rodadas: esqueleto mínimo que compila (registrado no log e num passo visível).
      const left = unresolvedImports(out, known).slice(0, Math.max(0, FAST_MAX_STUBS - stubbed.length));
      for (const d of left) {
        const imp = out.get(d.importedBy);
        if (!imp || out.has(d.path)) continue;
        out.set(d.path, { content: fastStubFile(d.path, { path: d.importedBy, content: imp.content }, d.spec), reason: `versão mínima (importado por ${d.importedBy})` });
        stubbed.push(d.path);
      }
      if (left.length) {
        deps.log?.(`[vibe-fast] stub ${JSON.stringify(left.map((d) => `${d.path} <- ${d.importedBy}`))}`);
        deps.send({ kind: "thinking", status: "success", title: `Criada versão mínima de ${left.length} arquivo(s) para o app compilar`, detail: left.map((d) => `${d.path} ← ${d.importedBy}`).join("\n") });
      }
    };
    await fillImports("");
    const importFixes = fixDefaultNamedImports(out);
    if (importFixes.length) deps.log?.(`[vibe-fast] default/named ${JSON.stringify(importFixes)}`);

    const contractOn = deps.contractCheck ?? fastContractCheckOn();
    const helperImportFix = () => { if (!contractOn) return; const fx = fixHelperMissingImports(out, known); if (fx.length) deps.log?.(`[vibe-fast] helper import added ${JSON.stringify(fx)}`); }; // fase 10 C (run6): stepFollowers sem import
    helperImportFix();
    const contractNow = (): Record<string, string[]> => {
      if (!contractOn) return {};
      try {
        const all = contractProblems(out);
        for (const p of Object.keys(all)) if (!out.has(p) || known(p)) delete all[p];
        return all;
      } catch (e) {
        deps.log?.(`[vibe-fast] contract check failed: ${e instanceof Error ? e.message : e}`);
        return {};
      }
    };
    /** Para a correção: API exata dos ajudantes que o arquivo importa + exports/props dos arquivos locais que ele importa. */
    const repairContext = (p: string): string => {
      if (!contractOn) return "";
      const content = out.get(p)?.content ?? "";
      const sig = localImportsOf(out, p, content).map((q) => ({ q, sig: exportSignatures(out.get(q)?.content ?? "", 1_500) })).filter((x) => x.sig).map((x) => `// ${x.q}\n${x.sig}`).join("\n").slice(0, 6_000);
      return [helperApiBlock(helpersImportedBy(content)), sig ? `Exports e props REAIS dos arquivos que ${p} importa (use exatamente assim):\n${sig}` : ""].filter(Boolean).join("\n");
    };
    const problemsNow = () => {
      const pr: Record<string, string[]> = {};
      for (const [path, f] of out) {
        const l = lint(path, f.content);
        if (l.length) pr[path] = l;
      }
      if (deps.audit && out.size) {
        for (const f of deps.audit([...out].map(([path, x]) => ({ path, content: x.content })))) {
          if (f.severity !== "blocker" || !f.path || !out.has(f.path)) continue;
          (pr[f.path] ??= []).push(`design: ${f.message} Correção: ${f.fix}${f.line ? ` (linha ${f.line})` : ""}`);
        }
      }
      if (isGameKitFiles(plan.files)) for (const [p, list] of Object.entries(gameKitProblems(out))) if (out.has(p)) (pr[p] ??= []).push(...list.map((m) => `jogo: ${m}`)); // VIBE_GAME_KIT
      for (const [p, list] of Object.entries(contractNow())) (pr[p] ??= []).push(...list); // fase 10 C: chamadas aos ajudantes + contratos entre arquivos
      return pr;
    };
    const toFix = problemsNow();
    const failing = Object.keys(toFix);
    const firstProblems = failing.flatMap((p) => toFix[p]);
    if (failing.length) {
      deps.send({ kind: "review", status: "running", title: `Auto-revisão encontrou problemas em ${failing.length} arquivo(s); corrigindo`, detail: failing.map((p) => `- ${p}: ${toFix[p].join("; ")}`).join("\n") });
      t = now();
      await mapWithConcurrency(failing, deps.concurrency, async (p) => {
        try {
          const r = await call([...base, { role: "user", content: fastRepairInstruction(p, toFix[p], out.get(p)!.content, repairContext(p)) }], FAST_GROUP_MAX_TOKENS);
          for (const f of collectGroupFiles(parseAgentTurn(r.content).actions, [p]).files) out.set(f.path, { content: f.content, reason: out.get(f.path)?.reason ?? f.reason });
        } catch (e) {
          deps.log?.(`[vibe-fast] repair failed: ${p}: ${e instanceof Error ? e.message : e}`);
        }
      });
      timing.repair = now() - t;
    }
    // Fase 10 C: contratos de novo depois da correção (a correção de um arquivo pode quebrar quem o usa). Até 1 rodada extra, só contratos.
    let contractLeft: Record<string, string[]> = contractOn ? contractNow() : {};
    if (Object.keys(contractLeft).length) {
      const list = Object.keys(contractLeft);
      deps.send({ kind: "review", status: "running", title: `Conferindo contratos: ${list.length} arquivo(s) chamam algo fora da API; corrigindo`, detail: list.map((p) => `- ${p}: ${contractLeft[p].join("; ")}`).join("\n").slice(0, 2_000) });
      t = now();
      await mapWithConcurrency(list, deps.concurrency, async (p) => {
        try {
          const r = await call([...base, { role: "user", content: fastRepairInstruction(p, contractLeft[p], out.get(p)!.content, repairContext(p)) }], FAST_GROUP_MAX_TOKENS);
          for (const f of collectGroupFiles(parseAgentTurn(r.content).actions, [p]).files) out.set(f.path, { content: f.content, reason: out.get(f.path)?.reason ?? f.reason });
        } catch (e) {
          deps.log?.(`[vibe-fast] contract repair failed: ${p}: ${e instanceof Error ? e.message : e}`);
        }
      });
      timing.contractRepair = now() - t;
      contractLeft = contractNow();
    }
    if (contractOn) {
      const left = Object.entries(contractLeft);
      deps.send({ kind: "review", status: "success", title: left.length ? `Contratos: ${left.length} arquivo(s) ainda com aviso` : "Contratos conferidos: chamadas aos ajudantes e props entre arquivos batem", detail: left.length ? left.map(([p, l]) => `- ${p}: ${l.join("; ")}`).join("\n").slice(0, 2_000) : undefined });
      if (left.length) deps.log?.(`[vibe-fast] contract left ${JSON.stringify(contractLeft).slice(0, 1_500)}`);
    }
    if (unresolvedImports(out, known).length) await fillImports("AfterRepair");
    fixDefaultNamedImports(out);
    helperImportFix(); // fase 10 C: a correção também pode esquecer o import
    // Checagem final: nenhum import local sem arquivo. Se sobrar algum, volta para o caminho antigo (nunca entrega app que não compila).
    const stillDangling = unresolvedImports(out, known);
    if (stillDangling.length) throw new Error(`fast_imports_unresolved ${stillDangling.map((d) => `${d.path}<-${d.importedBy}`).join(",")}`);
    const reviewProblems: Record<string, string[]> = {};
    for (const [path, f] of out) {
      const l = lint(path, f.content);
      if (l.length) reviewProblems[path] = l;
    }
    timing.total = now() - t0;
    deps.log?.(`[vibe-fast] ok ${JSON.stringify({ ...timing, calls, planned: plan.files.length, delivered: out.size, repaired: failing.length, stubbed, dangling: [] })}`);
    return {
      ok: true,
      files: out,
      finalTurn: {
        thought: plan.thought,
        summary: plan.summary + fastStubNotice(stubbed),
        actions: [...out].map(([path, f]) => ({ type: "edit_file" as const, path, reason: f.reason, content: f.content })),
        requirements: plan.requirements,
        memories: plan.memories,
        conversationSummary: plan.conversationSummary,
        title: plan.title,
        final: true,
        parse: "ok",
      },
      reviewProblems,
      repaired: failing.length > 0,
      firstProblems,
      timing,
      calls,
    };
  } catch (e) {
    timing.total = now() - t0;
    const reason = e instanceof Error ? e.message : String(e);
    deps.log?.(`[vibe-fast] fallback after ${timing.total}ms (${calls} calls): ${reason}`);
    deps.send({ kind: "message", status: "skipped", title: "Seguindo pelo caminho completo" });
    return { ok: false, reason, timing, calls };
  }
}

// ---------------------------------------------------------------------------
// Tier "flash" sem raciocínio no loop antigo (07/12/2026, SPEED_FIX)
// ---------------------------------------------------------------------------
// Medido em 07/12: no loop antigo do Vibe Code o orquestrador de modelos escolhia deepseek-reasoner até no tier
// "flash" (nota de código maior); cada volta gastava os 18 000 tokens de saída pensando (60–70 s), voltava cortada e
// era repetida no "pro" (outros 60 s) — por isso um build direto chegava a ~5 min. Com VERTAL_VIBE_FAST_FLASH_CHAT
// ligado (desligado por padrão; só para quem tem o Vibe Code rápido), o "flash" usa primeiro um modelo sem
// raciocínio (deepseek-chat); o "pro" continua igual.
export function vibeFastFlashChatOn(cfg: VibeFastConfig, userId: string | null | undefined, env: Env = {}): boolean {
  const e = vibeFastEnvFrom(env);
  const on = cfg.flashChat ?? TRUTHY.test((e.VERTAL_VIBE_FAST_FLASH_CHAT ?? "").trim());
  return on && vibeFastAllowed(cfg, userId);
}

const REASONING_MODEL_RE = /reasoner|\br1\b|deepseek-r1|thinking/i;

/** Põe modelos sem raciocínio na frente; sem nenhum, cria deepseek-chat a partir do provedor DeepSeek. */
export function preferChatOnFlash<T extends { routedProviders?: Array<{ name: string; url: string; model: string; key?: string }> }>(route: T): T {
  const list = route.routedProviders;
  if (!list?.length) return route;
  const plain = list.filter((p) => !REASONING_MODEL_RE.test(p.model));
  const thinking = list.filter((p) => REASONING_MODEL_RE.test(p.model));
  if (!thinking.length) return route;
  const ds = thinking.find((p) => /api\.deepseek\.com/.test(p.url));
  const extra = !plain.some((p) => p.model === "deepseek-chat") && ds ? [{ ...ds, name: "deepseek-chat", model: "deepseek-chat" }] : [];
  return { ...route, routedProviders: [...extra, ...plain, ...thinking] as typeof list };
}
