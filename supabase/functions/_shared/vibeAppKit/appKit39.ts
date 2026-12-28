// Vertal Dev · Fase 8 (absorção do Game Kit v3.9) · três ajudantes do motor de jogo para QUALQUER app do Vibe Code e do Vertal Chat:
//   vertalAccess   acessibilidade: tamanho do texto, fonte de leitura (OpenDyslexic embutida, offline, OFL 1.1, sem
//                  modificação — a mesma do motor), alto contraste, menos movimento, cores para daltônicos e troca de teclas /
//                  botões do controle salva por usuário; painel pronto openAccessibilityPanel()
//   vertalPhoto    filtros de foto gentis (os mesmos 4 do modo foto do motor) + cartão para compartilhar (post/story) + share sheet
//   vertal3dPerf   apps three.js: LOD (malha simplificada + impostor), texturas KTX2/Basis com fallback e redução por aparelho,
//                  mergeStatic (menos chamadas de desenho), orçamento de desempenho por aparelho
//   vertalInteract (fase 10, motor 4.1) brincar com os personagens: ações de contexto (chips/E/toque), reações com rosto+gesto+balão,
//                  amigos que seguem (passo de criança, desviando de sólidos), bola com física, corda, mini-jogos (bola, corda, palmas)
// Arquivos do Vertal (o agente importa e nunca escreve): src/lib/vertalAccess.ts, src/lib/vertalPhoto.ts, src/lib/vertal3dPerf.ts.
// Nada roda no servidor (tudo no aparelho): sem crédito e sem cota. Interruptores do admin (sem deploy): VERTAL_VGK_KILL += access /
// photo / perf3d, ou VERTAL_VIBE_APP_ACCESS_ENABLED / _PHOTO_ / _PERF3D_ENABLED=false (vazio = todos).
import { APP_KIT_RUNTIMES } from "./runtimes.generated.ts";
import { GAME_KIT_FILES } from "../vibeGameKit/template.generated.ts";
import { vgkKilled } from "../vibeGameKit/quota.ts";

export type AppHelper = "access" | "photo" | "perf3d" | "characters" | "interact";
export const APP_HELPERS: Record<AppHelper, { path: string; runtime: string; module: string; flag: string; exports: string[] }> = {
  access: { path: "src/lib/vertalAccess.ts", runtime: "vertalAccess", module: "lib/vertalAccess", flag: "VERTAL_VIBE_APP_ACCESS_ENABLED", exports: ["applyAccess", "openAccessibilityPanel", "loadAccess", "saveAccess", "onAccessChange", "defineActions", "onAction", "isAction", "bindingOf", "keyLabel", "padLabel", "OPEN_DYSLEXIC_LICENSE"] },
  photo: { path: "src/lib/vertalPhoto.ts", runtime: "vertalPhoto", module: "lib/vertalPhoto", flag: "VERTAL_VIBE_APP_PHOTO_ENABLED", exports: ["PHOTO_FILTERS", "filterCss", "filteredCanvas", "shareCard", "sharePhoto"] },
  perf3d: { path: "src/lib/vertal3dPerf.ts", runtime: "vertal3dPerf", module: "lib/vertal3dPerf", flag: "VERTAL_VIBE_APP_PERF3D_ENABLED", exports: ["deviceTier", "withLod", "simplified", "makeImpostor", "loadTexture", "mergeStatic", "perfReport", "lodDistances", "PERF_BUDGET"] },
  // fase 9 (motor 4.0 "personagens vivos"): vida parada, gestos, 14 emoções e talking head 2D para qualquer app
  characters: { path: "src/lib/vertalCharacters.ts", runtime: "vertalCharacters", module: "lib/vertalCharacters", flag: "VERTAL_VIBE_APP_CHARACTERS_ENABLED", exports: ["EMOTIONS", "GESTURES", "readLine", "findBones", "createCharacter", "startTalkingHead", "HEAD_ROLL_MAX", "uprightOffsets", "plantedGait"] },
  // fase 10 (motor 4.1 "brincar com os personagens"): ações de contexto, reações, amigos que seguem, bola, corda e mini-jogos para qualquer app 3D
  interact: { path: "src/lib/vertalInteract.ts", runtime: "vertalInteract", module: "lib/vertalInteract", flag: "VERTAL_VIBE_APP_INTERACT_ENABLED", exports: ["INTERACT_ACTS", "UNSAFE_ACTS", "bondOf", "actionsFor", "REACTIONS", "reactionText", "actLabel", "ACT_ICON", "ACT_DIST", "handMeetPoint", "twoBoneArm", "isKidSafe", "toAct", "react", "nearestMate", "INTERACT_CSS", "Interactions", "followSlot", "followSpeed", "asFollower", "stepFollowers", "companionsReact", "solidFrom", "Ball", "Rope", "CatchGame", "JumpRopeGame", "ClapGame", "checkInteractions", "SWING_LIMITS", "SWING_LABELS", "swingLabel", "SwingSeat"] },
};
const FONT = /const WOFF2 = "([A-Za-z0-9+/=]+)"/.exec(GAME_KIT_FILES.find((f) => f.path === "src/engine/fonts.ts")?.content ?? "")?.[1] ?? "";
/** The runtime file written into the app (Vertal-owned). */
export function helperRuntime(h: AppHelper): string {
  const src = APP_KIT_RUNTIMES[APP_HELPERS[h].runtime] ?? "";
  return h === "access" ? src.replace("__VERTAL_OPEN_DYSLEXIC_WOFF2__", FONT) : src;
}

const WORDS: Record<AppHelper, RegExp> = {
  access: /(acessibilidad|acessibilidade|accessib|a11y|disl[eé]x|dyslex|daltô?n|dalton|colou?r[- ]?blind|fonte maior|letra maior|tamanho d[ao] (texto|letra|fonte)|text size|alto contraste|high contrast|menos movimento|reduce[d]? motion|remape|remap|trocar (as )?teclas|mudar (as )?teclas|configurar (os )?controles|key ?bindings?|rebind|gamepad|joystick|controle de (video ?game|xbox|ps\d))/i,
  photo: /(filtro[s]? (de|para|na) foto|photo filters?|filtros? (bonit|suave|vintage|preto e branco)|preto e branco|black and white|sépia|sepia|cart[ãa]o (para|de) compartilhar|share ?card|compartilhar (a |uma )?(foto|imagem)|share (the |a )?(photo|picture)|story do instagram|instagram story|modo foto|photo mode|selfie)/i,
  perf3d: /\b(3d|three\.?js|r3f|react[- ]three|@react-three|webgl|cena 3d|mundo 3d)\b/i,
  characters: /(personage(m|ns) (viv|que se mex|animad|com emo|com gest)|npcs?\b|avatar (que fala|falante|animad|3d)|talking[- ]head|cabeça falante|mascote (animad|3d|que fala)|character animation|anima(r|ção) (de |do |dos )?personage|emo(ç|c)(õ|o)es no rosto|express(õ|o)es faciais|facial expressions?|gestos? (do|dos|de) personage|idle animation)/i,
  interact: /(brinca(r|m)? com (o |a |os |as )?(personage|amig|npc|crian|bicho|mascote|boneco)|interag(ir|e|em|indo) com (o |a |os |as )?(personage|npc|amig|gente|crian|boneco)|intera[çc][ãa]o com (o |a |os |as )?(personage|npc)|play with (the )?(characters?|npcs?|friends?)|interact with (the )?(characters?|npcs?|people)|a[çc][õo]es de contexto|context actions?|amigos? que (segue|acompanha|vai junto|v[ãa]o junto)|companions? (that |who )?follow|seguir o jogador|follow the player)/i,
};
// fase 10: palavras de brincadeira só contam num app com personagens / mundo 3D ("botão acenar" num formulário não liga nada)
const PLAY_WEAK = /(toca aqui|high[- ]?five|acen(ar|a para)|wave to|abra[çc](ar|o)|\bhugs?\b|jogar bola|play (ball|catch)|passar a bola|pass the ball|chutar a bola|kick the ball|pular corda|jump ?rope|jogo de palmas|clapping game|esconde[- ]esconde|hide[- ]and[- ]seek|brinc(ar|a|am|adeira))/i;
const PLAY_WORLD = /(\b3d\b|three\.?js|r3f|react[- ]three|babylon|personage|npc|characters?\b|avatar|boneco|mascote|parque|park|playground|parquinho|mundo|world)/i;
const SLOW = /(lento|travando|trava|lag|fps|desempenho|performance|otimiz|optimi|celular fraco|low[- ]end|lod\b|textura|texture|ktx2|basis|muitos objetos|many objects|draw calls?)/i;
type Env = Record<string, string | undefined>;
const OFF = /^(0|false|no|off|nao|não|desligado)$/i;
function flag(env: Env, key: string): string {
  const own = String(env[key] ?? "").trim(); if (own) return own;
  try { const v = (JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>)?.[key]; return v === undefined || v === null ? "" : String(v); } catch { return ""; }
}
export function helperEnabled(env: Env, h: AppHelper): boolean {
  return !OFF.test(flag(env, APP_HELPERS[h].flag)) && !vgkKilled(env, h as Parameters<typeof vgkKilled>[1]);
}
const has = (tree: string[], p: string) => tree.some((t) => t.replace(/^\.?\//, "") === p);
/** Which helpers this request wants (words in the conversation, or the app already has the runtime). perf3d: any 3D app that talks about speed/textures/LOD, or already imports it. */
export function wantedHelpers(text: string, tree: string[] = [], env: Env = {}): AppHelper[] {
  const out: AppHelper[] = [];
  for (const h of Object.keys(APP_HELPERS) as AppHelper[]) {
    if (!helperEnabled(env, h)) continue;
    const already = has(tree, APP_HELPERS[h].path);
    const asked = h === "perf3d" ? WORDS.perf3d.test(text) && SLOW.test(text) : h === "interact" ? WORDS.interact.test(text) || (PLAY_WEAK.test(text) && PLAY_WORLD.test(text)) : WORDS[h].test(text);
    if (already || asked) out.push(h);
  }
  // fase 10: brincar com personagens usa os personagens vivos (rosto + gesto da reação)
  if (out.includes("interact") && !out.includes("characters") && helperEnabled(env, "characters")) out.splice(out.indexOf("interact"), 0, "characters");
  return out;
}

export function helpersPromptBlock(list: AppHelper[]): string {
  if (!list.length) return "";
  const L: string[] = ["", "AJUDANTES DO VERTAL (VIBE_GAME_KIT fase 8 — arquivos do Vertal, NÃO escreva; só importe pelo caminho relativo):"];
  if (list.includes("access")) L.push(
    `- Acessibilidade: \`import { applyAccess, openAccessibilityPanel, defineActions, onAction } from "<rel>/lib/vertalAccess"\`. Chame applyAccess() uma vez no início;`,
    "  um botão visível \"Acessibilidade\" (ícone + texto, aria-label) chama openAccessibilityPanel({ lang }) — tamanho do texto, fonte OpenDyslexic (embutida, offline),",
    "  alto contraste, menos movimento, cores para daltônicos. App com teclado/controle (jogo, editor, player): defineActions({ pular: { label: \"Pular\", key: \"Space\", pad: 0 } })",
    "  e onAction(\"pular\", fn) — o jogador troca a tecla/botão no painel e fica salvo. Use rem/em nos textos (o tamanho escala com --vertal-text-scale).");
  if (list.includes("photo")) L.push(
    `- Fotos: \`import { PHOTO_FILTERS, filterCss, filteredCanvas, shareCard, sharePhoto } from "<rel>/lib/vertalPhoto"\`. Prévia: style.filter = filterCss(id);`,
    "  salvar: filteredCanvas(img|video|canvas, id).toBlob(...); cartão: await shareCard({ image, title, subtitle, filter, brand, size: \"post\"|\"story\" }) e sharePhoto(blob, \"nome.png\").",
    "  Rótulos dos filtros em PHOTO_FILTERS[i].label.pt/en/es. Imagem de outro site precisa de crossOrigin=\"anonymous\".");
  if (list.includes("characters")) L.push(
    `- Personagens vivos: \`import { createCharacter, findBones, readLine, startTalkingHead } from "<rel>/lib/vertalCharacters"\`. 3D (three.js/R3F): const c = createCharacter(findBones(modelo), { reduceMotion });`,
    "  a cada quadro c.update(dt, { talking }) (depois do AnimationMixer, se houver); fala: c.say(texto) (emoção + gesto lidos da frase) ou c.gesture(\"wave\") / c.emotion(\"joy\");",
    "  rosto com blend shapes: use c.face() (brow, smile, open, eye, blink). Avatar 2D / talking head (DOM/SVG): const h = startTalkingHead(el); h.talking(true) enquanto o áudio toca, h.say(texto);",
    "  no CSS use as variáveis --vc-brow, --vc-brow-tilt, --vc-eye, --vc-mouth-open, --vc-mouth-wide, --vc-smile, --vc-head-tilt, --vc-head-nod. Nada de gesto agressivo.");
  if (list.includes("interact")) L.push(
    `- Brincar com os personagens (motor 4.1): \`import { Interactions, stepFollowers, companionsReact, Ball, Rope, CatchGame, JumpRopeGame, ClapGame, solidFrom, checkInteractions } from "<rel>/lib/vertalInteract"\`.`,
    "  Cada personagem vira um Mate { id, name, pos (Vector3 serve), kid, bond: \"family\"|\"friend\", pose, game, character } — character = createCharacter(findBones(modelo)) de vertalCharacters (dá rosto + gesto na resposta).",
    "  const ui = new Interactions({ root: elementoDoCanvas, lang, player: personagemDoJogador, toScreen: (p) => { const v = new THREE.Vector3(p.x, p.y, p.z).project(camera); return v.z > 1 ? null : { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h }; }, onAct });",
    "  a cada quadro ui.update(dt, jogador.position, mates, { hasBall, sitting, calm }, idsDosAmigos): chips perto de alguém (E faz a primeira, 1–4 escolhe, toque no chip), a pessoa responde com rosto + gesto + balão.",
    "  Amigos que seguem: stepFollowers(dt, { pos, yaw, speed }, seguidores, solids) — solids = new VertalColliders() de \"<rel>/lib/vertalCollision\" (desliza nos sólidos, ninguém atravessa árvore/parede). companionsReact(seguidores, \"goal\"|\"done\"|\"worry\").",
    "  Bola: const b = new Ball(); b.throwTo(mão, alvo) / b.kickTo(pé, alvo); b.step(dt, chao, solidFrom(solids)); mesh.position.set(b.pos.x, b.pos.y, b.pos.z). Corda: rope.update(dt, mãoA, mãoB) → rope.points() numa TubeGeometry; rope.hop().",
    "  Mini-jogos curtos (sem tela de derrota): new CatchGame(amigo, { assist }), new JumpRopeGame({ assist }), new ClapGame(amigo) → update(dt…), press()/jump()/clap(), result(). Em dev: checkInteractions({ followers, leader, ball, solid, interactions: ui }).",
    "  OBRIGATÓRIO: não escreva seguir, desvio de árvores, física de bola, ações ou placar próprios — use stepFollowers, VertalColliders, Ball, CatchGame/JumpRopeGame/ClapGame e actionsFor+react (ou Interactions).",
    "  Seguro para crianças: só acenar, toca aqui, abraço (família/amigos), bola, corda, palmas, sentar junto, esconde-esconde — nunca empurrar, agarrar, perseguir ou capturar alguém.");
  if (list.includes("perf3d")) L.push(
    `- 3D rápido: \`import { deviceTier, withLod, loadTexture, mergeStatic, perfReport } from "<rel>/lib/vertal3dPerf"\`. tier = deviceTier(renderer);`,
    "  cenário parado (casas, cercas, pedras): scene.add(mergeStatic(grupo)); árvores/objetos repetidos longe: scene.add(withLod(obj, { tier, renderer }));",
    "  texturas: await loadTexture(renderer, url, { tier }) (.ktx2 quando houver, senão a imagem reduzida para o aparelho); em dev chame perfReport(renderer, tier) depois do render.");
  L.push("");
  return L.join("\n");
}

/** After the agent's files: each helper the app imports (or the agent tried to write) gets the Vertal runtime. */
export function applyHelpers(proposed: Map<string, { content: string; reason?: string }>, tree: string[], env: Env = {}): AppHelper[] {
  const added: AppHelper[] = [];
  for (const h of Object.keys(APP_HELPERS) as AppHelper[]) {
    const { path, module } = APP_HELPERS[h];
    const replaced = proposed.has(path);
    const imports = [...proposed.entries()].some(([p, f]) => p !== path && new RegExp(`${module.replace("/", "\\/")}["']`).test(f.content));
    if (!replaced && !(imports && !has(tree, path))) continue;
    if (!helperEnabled(env, h) && !replaced && !has(tree, path)) continue; // off: never adds a new one (an app that imports it keeps compiling with its copy)
    proposed.set(path, { content: helperRuntime(h), reason: `Vertal: ${h === "access" ? "acessibilidade (fonte, contraste, controles)" : h === "photo" ? "filtros de foto e cartão para compartilhar" : h === "characters" ? "personagens vivos (gestos, emoções, talking head)" : h === "interact" ? "brincar com os personagens (ações de contexto, reações, amigos que seguem, bola, corda, mini-jogos)" : "3D rápido (LOD, texturas, menos chamadas de desenho)"}` });
    added.push(h);
  }
  return added;
}
