// Vertal Dev · vertalInteract (absorvido do Vertal Game Kit 4.1 "brincar com os personagens") — arquivo do Vertal, não edite.
// Para qualquer app 3D (three.js / React Three Fiber / Babylon / canvas): o jogador brinca COM os personagens.
//   - ações de contexto perto de alguém (acenar, toca aqui, abraço, bola, corda, palmas, sentar junto, esconde-esconde):
//     chips na tela, tecla E (faz a primeira), 1–4 (escolhe), toque no chip
//   - quem recebe responde com rosto + gesto (use os personagens de vertalCharacters) e um balão curto (pt/en/es)
//   - vínculo família / amigo / outro (abraço só família e amigos; toca aqui com amigos crianças)
//   - amigos que seguem o jogador (atrás e ao lado, no passo de criança) desviando de sólidos (VertalColliders de vertalCollision)
//   - bola com física (gravidade, quicar, rolar, desviar de sólidos, pegar com a mão), corda de pular de verdade
//   - mini-jogos curtos: pega-pega de bola (catch), pular corda, jogo de palmas
// Seguro para crianças por construção: não existe ação de empurrar, agarrar, perseguir ou capturar ninguém.
// Sem dependências: funciona com objetos { x, y, z } (Vector3 do three serve). Tudo roda no aparelho: sem servidor, sem crédito.

export type InteractAct = "wave" | "highfive" | "hug" | "ball" | "pass" | "kick" | "rope" | "clap" | "sit" | "stand" | "hide";
export const INTERACT_ACTS: InteractAct[] = ["wave", "highfive", "hug", "ball", "pass", "kick", "rope", "clap", "sit", "stand", "hide"];
/** Never offered, never accepted (kid-safe): any request for one of these is turned into a wave. */
export const UNSAFE_ACTS = ["push", "shove", "grab", "pull", "hit", "punch", "slap", "kick_person", "chase", "catch_person", "tackle", "trip"] as const;
export type Bond = "family" | "friend" | "other";
export type Lang = "en" | "pt" | "es";
export interface P3 { x: number; y?: number; z: number }

/** The part of a vertalCharacters Character this file uses (or anything with the same methods). */
export interface CharacterLike { gesture(g: string): void; emotion(e: string): void }

/** Someone the player can play with. `pos` is read every frame (a three.js Vector3 works). */
export interface Mate {
  id: string; name?: string; role?: string; pos: P3; yaw?: number;
  bond?: Bond; kid?: boolean; pose?: "stand" | "sit" | "sleep";
  /** the group game they are in now ("ball", "jumprope", "clap"…) and whether the player already plays in it */
  game?: string; joined?: boolean;
  /** their vertalCharacters character (createCharacter) — gets the gesture + face of the reaction */
  character?: CharacterLike;
}
export interface PlayCtx { hasBall?: boolean; sitting?: boolean; calm?: boolean; sneaking?: boolean; playerKid?: boolean }

const FAMILY = /\b(mom|mum|mother|mama|dad|daddy|father|papa|grand(ma|pa|mother|father)|granny|aunt|uncle|sister|brother|m[ãa]e|pai|av[óô]|tia|tio|irm[ãa]o?|abuel[oa]|madre|padre|hermano|hermana)\b/i;
/** Who someone is to the player: family and friends may get a hug, everyone gets a wave. */
export function bondOf(m: Pick<Mate, "id" | "name" | "role" | "bond" | "kid">, playerKid = true, companion = false): Bond {
  if (m.bond) return m.bond;
  if (FAMILY.test(`${m.id} ${m.name ?? ""} ${m.role ?? ""}`)) return "family";
  if (companion || (m.kid && playerKid)) return "friend";
  return "other";
}

let ballsMade = 0;
/** Actions on offer next to someone, best first (the first is what E / a tap on the prompt does). */
export function actionsFor(m: Mate, c: PlayCtx = {}, companion = false): InteractAct[] {
  if (m.pose === "sleep" || c.sneaking) return [];
  if (c.sitting) return ["stand", "wave"];
  const bond = bondOf(m, c.playerKid ?? true, companion), kid = m.kid ?? false, out: InteractAct[] = [];
  // hasBall not given: if the app made a Ball, passing it is on offer (apps that call actionsFor(mate) with no context).
  if (c.hasBall ?? ballsMade > 0) out.push("pass", "kick");
  else if (ballsMade > 0 && kid && bond !== "other") out.push("pass"); // a ball is in the world: a friend can always start passing it (apps sent hasBall:false before the first pass)
  if (m.game === "ball" && !m.joined && !c.hasBall) out.push("ball");
  if (m.game === "jumprope" && !m.joined) out.push("rope");
  if (m.pose === "sit") out.push("sit");
  if (bond !== "other" && kid) out.push("highfive");
  if (bond !== "other") out.push("hug");
  out.push("wave");
  if ((c.calm ?? true) && kid && bond !== "other" && (m.pose ?? "stand") === "stand" && !m.game) out.push("clap", "hide");
  return [...new Set(out)];
}

export interface Reaction { gesture: string; emotion: string; player?: string; text: Record<Lang, string[]> }
/** What the other person does back: face, body, a short bubble (interjections only — nothing that changes a story). */
export const REACTIONS: Record<InteractAct, Reaction> = {
  wave: { gesture: "wave", player: "wave", emotion: "warm", text: { en: ["Hi!", "Hello!", "Hey there!"], pt: ["Oi!", "Olá!", "E aí!"], es: ["¡Hola!", "¡Ey!", "¡Qué tal!"] } },
  highfive: { gesture: "highfive", player: "highfive", emotion: "joy", text: { en: ["Up top!", "Yes!", "Nice one!"], pt: ["Toca aqui!", "Isso!", "Boa!"], es: ["¡Choca!", "¡Sí!", "¡Bien!"] } },
  hug: { gesture: "hug", player: "hug", emotion: "warm", text: { en: ["Aww.", "Good to see you.", "Hehe."], pt: ["Own.", "Que bom te ver.", "Hehe."], es: ["Aww.", "Qué bueno verte.", "Jeje."] } },
  ball: { gesture: "cheer", emotion: "joy", text: { en: ["Catch!", "Over here!", "Your turn!"], pt: ["Pega!", "Aqui!", "Sua vez!"], es: ["¡Atrapa!", "¡Aquí!", "¡Te toca!"] } },
  pass: { gesture: "cheer", player: "point", emotion: "joy", text: { en: ["Got it!", "Nice pass!", "Mine!"], pt: ["Peguei!", "Belo passe!", "Minha!"], es: ["¡La tengo!", "¡Buen pase!", "¡Mía!"] } },
  kick: { gesture: "cheer", player: "nod", emotion: "joy", text: { en: ["Good kick!", "Wow!", "Goal!"], pt: ["Belo chute!", "Uau!", "Gol!"], es: ["¡Buen tiro!", "¡Guau!", "¡Gol!"] } },
  rope: { gesture: "cheer", emotion: "laugh", text: { en: ["Jump in!", "One, two, three!", "Go go go!"], pt: ["Entra!", "Um, dois, três!", "Vai, vai!"], es: ["¡Entra!", "¡Uno, dos, tres!", "¡Vamos!"] } },
  clap: { gesture: "clap", player: "clap", emotion: "laugh", text: { en: ["Clap, clap!", "Faster!", "Hehe!"], pt: ["Bate, bate!", "Mais rápido!", "Hehe!"], es: ["¡Palmas!", "¡Más rápido!", "¡Jeje!"] } },
  sit: { gesture: "nod", emotion: "warm", text: { en: ["Sit with me.", "Nice spot, huh?", "Mm."], pt: ["Senta aqui.", "Lugar bom, né?", "Hum."], es: ["Siéntate.", "Buen sitio, ¿eh?", "Mm."] } },
  stand: { gesture: "wave", emotion: "warm", text: { en: ["See you!", "Bye!", "Later!"], pt: ["Até mais!", "Tchau!", "Até já!"], es: ["¡Hasta luego!", "¡Adiós!", "¡Nos vemos!"] } },
  hide: { gesture: "think", emotion: "joy", text: { en: ["I'll count to ten!", "Ready or not…", "Go hide!"], pt: ["Vou contar até dez!", "Lá vou eu…", "Vai esconder!"], es: ["¡Cuento hasta diez!", "Allá voy…", "¡Escóndete!"] } },
};
const langOf = (lang: string = "pt"): Lang => (lang.startsWith("pt") ? "pt" : lang.startsWith("es") ? "es" : "en");
export function reactionText(act: InteractAct | string, lang = "pt", seed = 0): string { const xs = REACTIONS[toAct(act)].text[langOf(String(lang ?? "pt"))]; return xs[Math.abs(Math.floor(seed)) % xs.length]; }
const LABELS: Record<InteractAct, [string, string, string]> = {
  wave: ["Wave to {n}", "Acenar para {n}", "Saludar a {n}"], highfive: ["High-five {n}", "Toca aqui com {n}", "Chocar los cinco con {n}"],
  hug: ["Hug {n}", "Abraçar {n}", "Abrazar a {n}"], ball: ["Play ball with {n}", "Jogar bola com {n}", "Jugar a la pelota con {n}"],
  pass: ["Pass the ball to {n}", "Passar a bola para {n}", "Pasar la pelota a {n}"], kick: ["Kick the ball to {n}", "Chutar a bola para {n}", "Patear la pelota a {n}"],
  rope: ["Join the jump rope", "Entrar na corda", "Saltar a la cuerda"], clap: ["Clapping game with {n}", "Jogo de palmas com {n}", "Juego de palmas con {n}"],
  sit: ["Sit with {n}", "Sentar com {n}", "Sentarse con {n}"], stand: ["Stand up", "Levantar", "Levantarse"],
  hide: ["Hide-and-seek with {n}", "Esconde-esconde com {n}", "Escondite con {n}"],
};
export function actLabel(act: InteractAct | string, name = "", lang = "pt"): string { const L = langOf(String(lang ?? "pt")); return LABELS[toAct(act)][L === "pt" ? 1 : L === "es" ? 2 : 0].replace("{n}", String(name ?? "")).replace(/\s+(com|para|a|con|to)\s*$/i, "").trim(); }
export const ACT_ICON: Record<InteractAct, string> = { wave: "👋", highfive: "✋", hug: "🤗", ball: "⚽", pass: "🏐", kick: "⚽", rope: "🪢", clap: "👏", sit: "🪑", stand: "🧍", hide: "🙈" };
/** How close the player stands for each action (m): the app walks the player there before both play their part. */
export const ACT_DIST: Record<InteractAct, number> = { wave: 2.2, highfive: 0.6 /* fase 12 (4.3): as palmas se encontram */, hug: 0.62, ball: 2.6, pass: 3.5, kick: 4, rope: 1.6, clap: 0.8, sit: 0.9, stand: 0, hide: 1.4 };
/**
 * Fase 12 (Game Kit 4.3): mãos que se encontram no "toca aqui". As duas palmas vão a UM ponto entre os dois ombros
 * levantados, na altura que os dois braços alcançam. `shoulder` em coordenadas do mundo, `reach` = ombro → centro da palma (m).
 */
export interface ArmSide { shoulder: Required<P3>; reach: number }
export function handMeetPoint(a: ArmSide, b: ArmSide): Required<P3> {
  const m = { x: (a.shoulder.x + b.shoulder.x) / 2, y: 0, z: (a.shoulder.z + b.shoulder.z) / 2 };
  const ra = a.reach * 0.94, rb = b.reach * 0.94, h = Math.hypot(a.shoulder.x - m.x, a.shoulder.z - m.z);
  const va = Math.sqrt(Math.max(0, ra * ra - h * h)), vb = Math.sqrt(Math.max(0, rb * rb - h * h));
  const ya = a.shoulder.y, yb = b.shoulder.y, top = Math.min(ya + ra * 0.8, yb + rb * 0.8), low = Math.max(ya, yb) + 0.05;
  const want = Math.max(low, Math.min(top, Math.max(ya, yb) + Math.min(ra, rb) * Math.sin(0.62)));
  const lo = Math.max(ya - va, yb - vb), hi = Math.min(ya + va, yb + vb);
  m.y = lo <= hi ? Math.max(lo, Math.min(hi, want)) : (lo + hi) / 2;
  return m;
}
/**
 * Braço de dois ossos até um alvo: o ângulo do cotovelo (`flex`, 0 = esticado) e quanto o braço inclina para trás da linha
 * ombro → alvo (`lean`), com `upper` (ombro → cotovelo) e `fore` (cotovelo → palma). `reached` = o alvo está ao alcance.
 */
export function twoBoneArm(dist: number, upper: number, fore: number): { flex: number; lean: number; reached: boolean } {
  const d = Math.max(Math.abs(upper - fore) + 0.01, Math.min(dist, (upper + fore) * 0.999)), cl = (v: number) => Math.max(-1, Math.min(1, v));
  return { flex: Math.PI - Math.acos(cl((upper * upper + fore * fore - d * d) / (2 * upper * fore))), lean: Math.acos(cl((upper * upper + d * d - fore * fore) / (2 * upper * d))), reached: dist <= upper + fore };
}
export function isKidSafe(act: string): act is InteractAct { return (INTERACT_ACTS as string[]).includes(act); }
/** Ids apps write in their own words (pt/es/en) → the action. Unknown or unsafe → "wave" (never throws). */
const ALIASES: Array<[RegExp, InteractAct]> = [
  [/^(wave|acen|ola|olá|oi|hola|salud|cumpriment|tchau)/, "wave"], [/^(high.?five|highfive|toca|bate|choca|five)/, "highfive"],
  [/^(hug|abra[cç]|abraz)/, "hug"], [/^(pass|passa|pasa|lan[cç]|throw|jog(a|ar)( a)? bola|catch|pega)/, "pass"], [/^(kick|chut|pate)/, "kick"],
  [/^(ball|bola|pelota)/, "ball"], [/^(rope|jump.?rope|corda|cuerda|pular)/, "rope"], [/^(clap|palma)/, "clap"],
  [/^(sit|senta|sient)/, "sit"], [/^(stand|levanta|de p[eé])/, "stand"], [/^(hide|escond|seek)/, "hide"],
];
export function toAct(id: unknown): InteractAct {
  if (id && typeof id === "object") { const o = id as Record<string, unknown>; id = o.id ?? o.act ?? o.type ?? o.value ?? o.key ?? ""; } // { id, label } from an app → its id
  const s = String(id ?? "").trim().toLowerCase().replace(/[_-]+/g, " ");
  if (isKidSafe(s)) return s;
  if (/(push|shove|grab|pull|hit|punch|slap|chase|tackle|trip|person|empurr|agarr|puxa|bater|soco|tapa|persegu|captur|rasteira)/.test(s)) return "wave";
  for (const [re, a] of ALIASES) if (re.test(s)) return a;
  return "wave";
}

/**
 * Play an action: the mate turns face + gesture (their vertalCharacters character), the player's character answers, and
 * the bubble text comes back. An unknown / unsafe act becomes a wave.
 */
export function react(act: string, m: Mate, opts: { lang?: string; seed?: number; player?: CharacterLike } = {}): { act: InteractAct; text: string; gesture: string; emotion: string } {
  const a: InteractAct = (UNSAFE_ACTS as readonly string[]).includes(String(act).toLowerCase()) ? "wave" : toAct(act); const r = REACTIONS[a];
  m.character?.emotion(r.emotion); m.character?.gesture(r.gesture);
  if (r.player) opts.player?.gesture(r.player);
  return { act: a, text: reactionText(a, opts.lang ?? "pt", opts.seed ?? Math.random() * 3), gesture: r.gesture, emotion: r.emotion };
}

const flat = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.z - b.z);
/** The closest mate within `maxDist` metres (and not asleep). */
export function nearestMate(player: P3, mates: Mate[], maxDist = 2.3): Mate | null {
  let best: Mate | null = null, d = maxDist;
  for (const m of mates) { if (m.pose === "sleep") continue; const k = flat(player, m.pos); if (k <= d) { d = k; best = m; } }
  return best;
}

// ---------------------------------------------------------------- chips + bubble (DOM)
export const INTERACT_CSS = `
.vi-acts{position:absolute;left:50%;bottom:96px;transform:translateX(-50%);display:none;gap:6px;z-index:20;flex-wrap:wrap;justify-content:center;max-width:92vw}
.vi-acts.on{display:flex}
.vi-acts button{all:unset;cursor:pointer;min-height:40px;display:inline-flex;align-items:center;padding:6px 12px;border-radius:999px;background:rgba(20,16,12,.66);color:#fff7e8;font:600 15px/1.2 inherit;backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,.18)}
.vi-acts button.sel,.vi-acts button:focus-visible{background:rgba(255,236,200,.96);color:#2b2118;outline:2px solid #fff3d6}
.vi-acts button b{opacity:.65;margin-right:6px;font-weight:700}
.vi-bubble{position:absolute;left:0;top:0;pointer-events:none;z-index:21;max-width:220px;padding:6px 12px;border-radius:14px;background:rgba(255,252,244,.97);color:#2b2118;font:600 15px/1.25 inherit;box-shadow:0 4px 14px rgba(0,0,0,.22);opacity:0;transition:opacity .18s;white-space:nowrap}
.vi-bubble.on{opacity:1}
.vi-bubble::after{content:"";position:absolute;left:50%;bottom:-6px;margin-left:-6px;border:6px solid transparent;border-top-color:rgba(255,252,244,.97);border-bottom:0}
`;
/** World → screen (px inside `root`); return null when behind the camera. three.js: v.clone().project(camera) → ((x+1)/2·w, (1−y)/2·h). */
export type ToScreen = (p: P3) => { x: number; y: number } | null;

export interface InteractOptions {
  root: HTMLElement; lang?: string; maxDist?: number; keys?: boolean;
  /** called after a chip / key picks an action (walk the player to ACT_DIST, start a mini-game, …) */
  onAct?: (act: InteractAct, mate: Mate, reaction: ReturnType<typeof react>) => void;
  player?: CharacterLike; toScreen?: ToScreen;
}
/**
 * The context-action layer: call update() every frame with the player position and the mates. Shows chips for the
 * nearest one (E / Enter = first action, 1–4 = pick, tap = pick), plays the reaction and shows the bubble above the head.
 */
export class Interactions {
  readonly el: HTMLDivElement; readonly bubble: HTMLDivElement;
  current: Mate | null = null; acts: InteractAct[] = []; bubbleT = 0; bubbleWho: Mate | null = null;
  facts = { tried: 0, answered: 0, last: "" as string };
  private sig = ""; private off: () => void = () => {};
  constructor(private o: InteractOptions) {
    if (!o || !o.root) this.o = o = { ...(o ?? {}), root: document.body }; // root missing → page body (never crash on start)
    const doc = o.root.ownerDocument;
    if (!doc.getElementById("vi-style")) { const s = doc.createElement("style"); s.id = "vi-style"; s.textContent = INTERACT_CSS; doc.head.appendChild(s); }
    if (getComputedStyle(o.root).position === "static") o.root.style.position = "relative";
    this.el = doc.createElement("div"); this.el.className = "vi-acts"; this.el.setAttribute("role", "toolbar"); this.el.setAttribute("aria-label", langOf(o.lang ?? "pt") === "pt" ? "Brincar" : "Play");
    this.bubble = doc.createElement("div"); this.bubble.className = "vi-bubble"; this.bubble.setAttribute("aria-live", "polite");
    o.root.append(this.el, this.bubble);
    if (o.keys !== false) {
      const onKey = (e: KeyboardEvent) => {
        if (!this.current || !this.acts.length || (e.target as HTMLElement | null)?.closest?.("input,textarea,[contenteditable]")) return;
        if (e.code === "KeyE" || e.code === "Enter") { e.preventDefault(); this.do(this.acts[0]); }
        const n = /^Digit([1-4])$/.exec(e.code); if (n && this.acts[+n[1] - 1]) { e.preventDefault(); this.do(this.acts[+n[1] - 1]); }
      };
      doc.addEventListener("keydown", onKey); this.off = () => doc.removeEventListener("keydown", onKey);
    }
  }
  /** Run an action on the current mate (also what a chip tap does). */
  do(act: InteractAct, mate: Mate | null = this.current): ReturnType<typeof react> | null {
    if (!mate) return null; this.facts.tried++;
    const r = react(act, mate, { lang: this.o.lang, player: this.o.player });
    this.say(mate, r.text); if (r.text && mate.character) this.facts.answered++; this.facts.last = r.act;
    this.o.onAct?.(r.act, mate, r); return r;
  }
  say(m: Mate, text: string, secs = 2.2) { this.bubbleWho = m; this.bubbleT = secs; this.bubble.textContent = text; this.bubble.classList.add("on"); }
  /** Every frame. `headY` = how high above `pos` the bubble sits (m). */
  update(dt: number, player: P3, mates: Mate[], ctx: PlayCtx = {}, companions: string[] = [], headY = 1.9) {
    const m = nearestMate(player, mates, this.o.maxDist ?? 2.3);
    const acts = m ? actionsFor(m, ctx, companions.includes(m.id)).slice(0, 4) : [];
    const sig = m ? `${m.id}|${acts.join(",")}` : "";
    this.current = m; this.acts = acts;
    if (sig !== this.sig) {
      this.sig = sig; this.el.textContent = ""; this.el.classList.toggle("on", acts.length > 0);
      acts.forEach((a, i) => {
        const b = this.el.ownerDocument.createElement("button"); b.type = "button"; if (i === 0) b.className = "sel";
        const k = this.el.ownerDocument.createElement("b"); k.textContent = i === 0 ? "E" : String(i + 1);
        b.append(k, `${ACT_ICON[a]} ${actLabel(a, m!.name ?? m!.id, this.o.lang ?? "pt")}`);
        b.setAttribute("aria-label", actLabel(a, m!.name ?? m!.id, this.o.lang ?? "pt"));
        b.addEventListener("click", (e) => { e.stopPropagation(); this.do(a); }); this.el.appendChild(b);
      });
    }
    if (this.bubbleT > 0) {
      this.bubbleT -= dt; const w = this.bubbleWho;
      const s = w && this.o.toScreen ? this.o.toScreen({ x: w.pos.x, y: (w.pos.y ?? 0) + headY, z: w.pos.z }) : null;
      if (this.bubbleT <= 0) this.bubble.classList.remove("on");
      else if (s) { this.bubble.style.opacity = ""; this.bubble.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -100%)`; }
      else if (this.o.toScreen) this.bubble.style.opacity = "0";
      else { const rr = this.o.root.getBoundingClientRect(); this.bubble.style.transform = `translate(${rr.width / 2}px, ${rr.height * 0.3}px) translate(-50%, -100%)`; }
    }
  }
  dispose() { this.off(); this.el.remove(); this.bubble.remove(); }
}

// ---------------------------------------------------------------- companions (follow + point + cheer)
/** Moves a point and slides along solids — a vertalCollision VertalColliders fits (move(p, dx, dz, r)). */
export interface MoverLike { move(p: { x: number; z: number }, dx: number, dz: number, r?: number): void; free?(x: number, z: number, r?: number): boolean }
/** Where companion k walks: behind the leader and a little to one side (two friends never in one line). */
export function followSlot(leader: P3, yaw: number, k: number, dist = 1.6): { x: number; z: number } {
  const side = k % 2 === 0 ? 1 : -1, row = Math.floor(k / 2), back = dist + row * 0.8, lat = 0.75 * side;
  return { x: leader.x - Math.sin(yaw) * back + Math.cos(yaw) * lat, z: leader.z - Math.cos(yaw) * back - Math.sin(yaw) * lat };
}
/** A child's pace: the leader's speed plus a catch-up that grows with the gap, capped by age. */
export function followSpeed(gap: number, want: number, kid = true, elder = false, leader = 0): number {
  const over = gap - want; if (over <= 0) return 0;
  const run = elder ? 2.6 : kid ? 5.4 : 4.8, walk = elder ? 1.1 : 1.6;
  return Math.min(run, Math.max(walk, leader + 1.4 * over));
}
export interface Follower { mate: Mate; speed: number; yaw: number; stuck: number }
/**
 * Steps every companion toward their slot (simple seek + arrive, separation from each other, sliding along solids).
 * Returns the gap of each one (m). Turns them to face the leader when they stop.
 */
const followState = new WeakMap<object, Follower>();
/** A Follower for a Mate (kept between frames), so stepFollowers also takes plain mates. */
export function asFollower(x: Follower | Mate): Follower {
  if ((x as Follower).mate) return x as Follower;
  let f = followState.get(x); if (!f) { f = { mate: x as Mate, speed: 0, yaw: (x as Mate).yaw ?? 0, stuck: 0 }; followState.set(x, f); } return f;
}
/** Anything with move(p, dx, dz, r) (VertalColliders); a solid(x, z, r) function or anything else is used as a wall check. */
function asMover(s: unknown): MoverLike | undefined {
  if (s && typeof (s as MoverLike).move === "function") return s as MoverLike;
  if (typeof s === "function") { const solid = s as Solid; return { move: (p, dx, dz, r = 0.3) => { // steer round the solid: straight, then turned ±30°…±120°
    for (const a of [0, 0.52, -0.52, 1.05, -1.05, 1.57, -1.57, 2.09, -2.09]) { const c = Math.cos(a), s = Math.sin(a), x = dx * c - dz * s, z = dx * s + dz * c; if (!solid(p.x + x, p.z + z, r)) { p.x += x; p.z += z; return; } }
  } }; }
  return undefined;
}
export function stepFollowers(dt: number, leader: { pos?: P3; position?: P3; yaw?: number; speed?: number } | P3, items: Array<Follower | Mate> | Follower | Mate, solidsIn?: MoverLike | Solid | unknown, want = 1.6): number[] {
  const L = leader as { pos?: P3; position?: P3; yaw?: number; speed?: number }, lp = L.pos ?? L.position ?? (leader as P3);
  if (!lp || typeof lp.x !== "number") return [];
  const lead = { pos: lp, yaw: L.yaw ?? 0, speed: L.speed ?? 0 };
  const list = (Array.isArray(items) ? items : [items]).filter((x) => x && ((x as Follower).mate?.pos || (x as Mate).pos)).map(asFollower);
  const solids = asMover(solidsIn); dt = Math.min(Math.max(Number(dt) || 0, 0), 0.1);
  return list.map((f, k) => {
    const leader = lead;
    const slot = followSlot(leader.pos, leader.yaw, k, want), p = f.mate.pos;
    const gap = flat(p, leader.pos), toSlot = Math.hypot(slot.x - p.x, slot.z - p.z);
    const v = Math.max(followSpeed(gap, want, f.mate.kid ?? true, false, leader.speed ?? 0), toSlot > 0.25 ? Math.min(1.6, toSlot * 1.5) : 0);
    f.speed += (v - f.speed) * Math.min(1, dt * 6);
    let dx = 0, dz = 0;
    if (toSlot > 0.05 && f.speed > 0.01) { dx = ((slot.x - p.x) / toSlot) * f.speed * dt; dz = ((slot.z - p.z) / toSlot) * f.speed * dt; }
    for (const o of list) { if (o === f) continue; const d = flat(p, o.mate.pos); if (d < 0.7 && d > 1e-4) { dx += ((p.x - o.mate.pos.x) / d) * (0.7 - d) * dt * 3; dz += ((p.z - o.mate.pos.z) / d) * (0.7 - d) * dt * 3; } }
    const bx = p.x, bz = p.z;
    if (solids) solids.move(p, dx, dz, 0.3); else { p.x += dx; p.z += dz; }
    const moved = Math.hypot(p.x - bx, p.z - bz);
    f.stuck = f.speed > 0.4 && moved < f.speed * dt * 0.2 ? f.stuck + dt : 0;
    if (moved > 1e-3) f.yaw = Math.atan2(p.x - bx, p.z - bz); else f.yaw = Math.atan2(leader.pos.x - p.x, leader.pos.z - p.z);
    f.mate.yaw = f.yaw; return gap;
  });
}
/** Companions react together: point at a new goal, cheer when a step is done, worry (eyes covered) when it gets loud. */
export function companionsReact(items: Array<Follower | Mate>, kind: "goal" | "done" | "worry", lang = "pt"): string {
  const list = (items ?? []).filter(Boolean).map(asFollower);
  const g = kind === "goal" ? "point" : kind === "done" ? "cheer" : "think", e = kind === "worry" ? "scared" : "joy";
  for (const f of list) { f.mate.character?.emotion(e); f.mate.character?.gesture(g); }
  const L = langOf(lang);
  return kind === "goal" ? { en: "That way!", pt: "Por ali!", es: "¡Por allí!" }[L] : kind === "done" ? { en: "We did it!", pt: "Conseguimos!", es: "¡Lo logramos!" }[L] : { en: "Shh…", pt: "Psiu…", es: "Shh…" }[L];
}

// ---------------------------------------------------------------- ball (physics)
type Ground = (x: number, z: number) => number;
type Solid = (x: number, z: number, r: number) => boolean;
/** solid(x, z, r) from a VertalColliders (free(x, z, r) = not solid); a function is returned as is. */
export const solidFrom = (c?: MoverLike | Solid | unknown): Solid => (typeof c === "function" ? (c as Solid) : (x, z, r) => !!(c as MoverLike)?.free && !(c as MoverLike).free!(x, z, r));
/** ground(x, z): a function, a number, or { y } (the ball radius is added by the ball). */
const asGround = (g: unknown): Ground => (typeof g === "function" ? (g as Ground) : typeof g === "number" ? () => g : g && typeof (g as { y?: number }).y === "number" ? () => 0 : () => 0);
const asSolid = (s: unknown): Solid => (s ? solidFrom(s) : () => false);
export interface BallFacts { bounces: number; catches: number; misses: number; clips: number; maxSpeed: number }
/** A real ball: gravity, bounces that lose energy, rolling friction, slides off solids, caught by a near hand. */
export class Ball {
  pos = { x: 0, y: 0, z: 0 }; vel = { x: 0, y: 0, z: 0 }; held = true; airT = 0; rest = 0; spin = 0;
  facts: BallFacts = { bounces: 0, catches: 0, misses: 0, clips: 0, maxSpeed: 0 };
  constructor(public r = 0.11) { ballsMade++; }
  /** Same as pos (three.js style). */
  get position() { return this.pos; }
  /** Soft throw that lands on `to` after T seconds. throwTo(to) / throwTo(to, T) throw from where the ball is. */
  throwTo(from: P3, to?: P3 | number, T = 0.9, g = 9.8) {
    if (typeof to !== "object" || !to) { if (typeof to === "number") T = to; to = from; from = { ...this.pos }; }
    T = Math.max(0.2, Number(T) || 0.9);
    const fy = from.y ?? 1, ty = to.y ?? 1; this.pos = { x: from.x, y: fy, z: from.z }; this.held = false; this.airT = 0; this.rest = 0;
    this.vel = { x: (to.x - from.x) / T, y: (ty - fy + 0.5 * g * T * T) / T, z: (to.z - from.z) / T };
  }
  /** Kick along the ground toward `to` (one hop, then it rolls). */
  kickTo(from: P3, to?: P3 | number, speed = 5.2) {
    if (typeof to !== "object" || !to) { if (typeof to === "number") speed = to; to = from; from = { ...this.pos, y: 0 }; }
    this.pos = { x: from.x, y: (from.y ?? 0) + this.r, z: from.z }; this.held = false; this.airT = 0; this.rest = 0;
    const dx = to.x - from.x, dz = to.z - from.z, L = Math.max(0.01, Math.hypot(dx, dz)), v = Math.min(speed, Math.sqrt(2 * 1.1 * L + 1.2));
    this.vel = { x: (dx / L) * v, y: 1.6, z: (dz / L) * v };
  }
  /** One step; returns true while the ball still moves. */
  step(dt: number, groundIn?: Ground | number | { y?: number }, solidIn?: Solid | MoverLike | unknown): boolean {
    if (this.held) return false;
    const ground = asGround(groundIn), solid = asSolid(solidIn); dt = Math.min(Math.max(Number(dt) || 0, 0), 0.1);
    const sub = Math.max(1, Math.ceil(dt / 0.016)), h = dt / sub, p = this.pos, v = this.vel;
    for (let i = 0; i < sub; i++) {
      this.airT += h; v.y -= 9.8 * h;
      const nx = p.x + v.x * h, nz = p.z + v.z * h;
      if (solid(nx, nz, this.r)) { if (solid(nx, p.z, this.r)) v.x *= -0.5; else p.x = nx; if (solid(p.x, nz, this.r)) v.z *= -0.5; else p.z = nz; }
      else { p.x = nx; p.z = nz; }
      p.y += v.y * h;
      const gy = ground(p.x, p.z) + this.r;
      if (p.y < gy) {
        p.y = gy;
        if (v.y < -1.2) { v.y = -v.y * 0.55; v.x *= 0.86; v.z *= 0.86; this.facts.bounces++; }
        else { v.y = 0; const hs = Math.hypot(v.x, v.z), k = Math.max(0, 1 - (1.1 * h) / Math.max(0.05, hs)); v.x *= k; v.z *= k; }
      }
    }
    if (solid(p.x, p.z, this.r * 0.5)) this.facts.clips++;
    const sp = Math.hypot(v.x, v.y, v.z); this.facts.maxSpeed = Math.max(this.facts.maxSpeed, sp);
    this.spin += (Math.hypot(v.x, v.z) / this.r) * dt; // rolling angle (rad) for the mesh
    this.rest = sp < 0.08 && p.y <= ground(p.x, p.z) + this.r + 0.01 ? this.rest + dt : 0;
    return this.rest < 0.4;
  }
  /** Caught when it comes within reach of a hand (or the feet, for a rolling ball). */
  catchable(hand: P3, feet: P3): boolean {
    if (this.held) return false; const p = this.pos;
    return Math.hypot(p.x - hand.x, p.y - (hand.y ?? 1), p.z - hand.z) < 0.42 || (p.y < (feet.y ?? 0) + 0.35 && Math.hypot(p.x - feet.x, p.z - feet.z) < 0.5 && this.airT > 0.25);
  }
  hold(at: P3) { this.held = true; this.vel = { x: 0, y: 0, z: 0 }; this.pos = { x: at.x, y: at.y ?? 1, z: at.z }; }
}

// ---------------------------------------------------------------- jump rope
/**
 * A real rope between two hands turning round the line between them: the middle travels a circle (up → front → down →
 * back), the ends stay in the hands, it never goes under the ground. `points()` gives 21 points for a three.js
 * TubeGeometry / Line (CatmullRomCurve3); hop(h) is how high the jumper is for the rope's phase.
 */
export class Rope {
  angle = 0; speed = 5.2; low = 1; sweeps = 0; pts: { x: number; y: number; z: number }[] = []; private wasDown = false;
  constructor(public segs = 20) { for (let i = 0; i <= segs; i++) this.pts.push({ x: 0, y: 0, z: 0 }); }
  update(dt: number, A: P3, B: P3, reach = 0.9, ground = 0) {
    this.angle = (this.angle + dt * this.speed) % (Math.PI * 2);
    const ay = A.y ?? 1, by = B.y ?? 1, ax = B.x - A.x, az = B.z - A.z, L = Math.max(0.05, Math.hypot(ax, az));
    const sx = -az / L, sz = ax / L; let low = 1e9; // side = axis × up, on the ground plane
    for (let i = 0; i <= this.segs; i++) {
      const s = i / this.segs, bulge = Math.sin(Math.PI * s), p = this.pts[i];
      p.x = A.x + ax * s; p.y = ay + (by - ay) * s; p.z = A.z + az * s;
      const dy = Math.cos(this.angle) * reach * bulge, ds = Math.sin(this.angle) * reach * bulge;
      p.y += dy; p.x += sx * ds; p.z += sz * ds;
      if (p.y < ground + 0.015) p.y = ground + 0.015;
      if (p.y < low) low = p.y;
    }
    this.low = low - ground;
    const down = Math.cos(this.angle) < -0.85; if (down && !this.wasDown) this.sweeps++; this.wasDown = down;
    return this.angle / (Math.PI * 2);
  }
  points() { return this.pts; }
  /** Jumper height (m) for this phase: up while the rope passes under the feet. */
  hop(height = 0.32): number { const c = Math.cos(this.angle); return c < -0.2 ? ((-c - 0.2) / 0.8) * height : 0; }
}

// ---------------------------------------------------------------- mini-games (short, kind, no losing screen)
/** { hand, feet } from { hand, feet } or a plain position (hand 1 m up). */
function handsOf(x: unknown): { hand: P3; feet: P3 } | null {
  const o = x as { hand?: P3; feet?: P3; x?: number; z?: number } | null | undefined;
  if (!o) return null;
  if (o.hand && typeof o.hand.x === "number") return { hand: o.hand, feet: o.feet ?? { x: o.hand.x, y: 0, z: o.hand.z } };
  if (typeof o.x === "number" && typeof o.z === "number") { const y = (o as P3).y ?? 0; return { hand: { x: o.x, y: y + 1, z: o.z }, feet: { x: o.x, y, z: o.z } }; }
  return null;
}
export interface MiniResult { score: number; best: number; misses: number; done: boolean }
/**
 * Catch: player and a friend throw a ball back and forth. The friend catches by themselves; the player catches with
 * E / tap (press()) while the ball is close (or automatically with `assist`). A miss is fetched — no penalty, the streak restarts.
 */
/** What CatchGame.update() returns this frame (compare with exactly these): the ball was thrown, the player caught it, the friend caught it (the pass counts), or it was dropped. */
export type CatchEvent = "throw" | "caught" | "friend_caught" | "miss";
/** JumpRopeGame.update(): a clean jump or a miss. */
export type RopeEvent = "jump" | "miss";
/** ClapGame.update(): a beat or a missed beat. */
export type ClapEvent = "beat" | "miss";
export class CatchGame {
  ball = new Ball(); score = 0; best = 0; misses = 0; turn: "player" | "friend" = "player"; wait = 0.6; private armed = false;
  friend: Mate; opts: { assist?: boolean; rounds?: number };
  /** new CatchGame(friend, { assist }) — friend and options are optional (new CatchGame() / new CatchGame({ assist: true }) work too). */
  constructor(friend?: Mate | { assist?: boolean; rounds?: number }, opts: { assist?: boolean; rounds?: number } = {}) {
    const isMate = !!friend && typeof (friend as Mate).pos === "object";
    this.friend = isMate ? (friend as Mate) : { id: "friend", pos: { x: 0, y: 0, z: 0 } };
    this.opts = isMate ? (opts ?? {}) : { ...((friend as { assist?: boolean; rounds?: number }) ?? {}), ...(opts ?? {}) };
  }
  /** Passes in a row (same as score). */
  get passes() { return this.score; }
  /** Always defined: { score, passes, best, misses, turn, held } (read it for a scoreboard). */
  get state() { return { score: this.score, passes: this.score, best: Math.max(this.best, this.score), misses: this.misses, turn: this.turn, held: this.ball.held }; }
  /** hands/feet of both, every frame. Returns events: "throw" | "caught" | "friend_caught" | "miss" | null.
   *  player / friend: { hand, feet } — a plain position { x, y, z } (or a three.js Vector3) also works (hand = 1 m above it). */
  update(dt: number, playerIn?: { hand: P3; feet: P3 } | P3, friendIn?: { hand: P3; feet: P3 } | P3, groundIn: Ground | number = 0, solidIn?: Solid | MoverLike | unknown): CatchEvent | null {
    const player = handsOf(playerIn), friend = handsOf(friendIn ?? this.friend.pos);
    if (!player || !friend) return null;
    const ground = asGround(groundIn), solid = asSolid(solidIn); dt = Math.min(Math.max(Number(dt) || 0, 0), 0.1);
    if (this.ball.held) {
      this.wait -= dt; if (this.wait > 0) return null;
      const from = this.turn === "player" ? player.hand : friend.hand, to = this.turn === "player" ? friend.hand : player.hand;
      this.ball.throwTo(from, to, 0.95); this.armed = this.turn === "friend"; this.turn = this.turn === "player" ? "friend" : "player"; return "throw";
    }
    this.ball.step(dt, ground, solid);
    if (this.turn === "friend" && this.ball.catchable(friend.hand, friend.feet)) { this.ball.hold(friend.hand); this.ball.facts.catches++; this.score++; this.wait = 0.8; this.friend?.character?.gesture("cheer"); this.friend?.character?.emotion("joy"); return "friend_caught"; }
    if (this.turn === "player" && this.armed && this.opts.assist && this.ball.catchable(player.hand, player.feet)) return this.press(player.hand) ? "caught" : null;
    if (this.ball.rest > 0.3) { this.misses++; this.best = Math.max(this.best, this.score); this.score = 0; this.ball.hold(friend.hand); this.turn = "friend"; this.wait = 1; this.friend?.character?.gesture("nod"); return "miss"; }
    return null;
  }
  /** Player's catch (E / tap). True when the ball was in reach. */
  press(handIn?: P3 | { hand: P3 }): boolean {
    const hand = (handIn as { hand?: P3 })?.hand ?? (handIn as P3 | undefined);
    if (!hand || typeof hand.x !== "number" || this.turn !== "player" || this.ball.held) return false;
    const p = this.ball.pos; if (Math.hypot(p.x - hand.x, p.y - (hand.y ?? 1), p.z - hand.z) > 0.9) return false;
    this.ball.hold(hand); this.ball.facts.catches++; this.score++; this.best = Math.max(this.best, this.score); this.wait = 0.5; return true;
  }
  result(): MiniResult { return { score: this.score, best: Math.max(this.best, this.score), misses: this.misses, done: !!this.opts.rounds && this.score >= this.opts.rounds }; }
}
/** Jump rope: two holders turn a Rope; the player jumps with E / tap (or auto with `assist`). Counts clean jumps. */
export class JumpRopeGame {
  rope = new Rope(); count = 0; best = 0; misses = 0; jumpT = 0; private lastSweeps = 0;
  constructor(public opts: { assist?: boolean; speed?: number } = {}) { if (opts.speed) this.rope.speed = opts.speed; }
  jump() { if (this.jumpT <= 0) this.jumpT = 0.42; }
  /** Player height above the ground (m) this frame. */
  height() { return this.jumpT > 0 ? Math.sin((1 - this.jumpT / 0.42) * Math.PI) * 0.34 : 0; }
  update(dt: number, holderA: P3, holderB: P3, ground = 0): RopeEvent | null {
    this.rope.update(dt, holderA, holderB, 0.9, ground);
    if (this.opts.assist && Math.cos(this.rope.angle) < -0.3 && Math.cos(this.rope.angle) > -0.5) this.jump();
    if (this.jumpT > 0) this.jumpT = Math.max(0, this.jumpT - dt);
    if (this.rope.sweeps !== this.lastSweeps) {
      this.lastSweeps = this.rope.sweeps;
      if (this.height() > 0.08 || this.opts.assist) { this.count++; this.best = Math.max(this.best, this.count); return "jump"; }
      this.misses++; this.count = 0; return "miss";
    }
    return null;
  }
  result(): MiniResult { return { score: this.count, best: this.best, misses: this.misses, done: false }; }
}
/** Clapping game: a beat every `beat` s; clap() inside the window scores, the friend claps along. */
export class ClapGame {
  t = 0; score = 0; best = 0; misses = 0; private hit = false; private n = 0;
  constructor(public friend?: Mate, public beat = 0.6, public window = 0.16) {}
  update(dt: number): ClapEvent | null {
    this.t += dt; const n = Math.floor(this.t / this.beat);
    if (n !== this.n) { const missed = this.n > 0 && !this.hit; this.n = n; this.hit = false; this.friend?.character?.gesture("clap"); if (missed) { this.misses++; this.best = Math.max(this.best, this.score); this.score = 0; return "miss"; } return "beat"; }
    return null;
  }
  /** How far (s) from the nearest beat. */
  offBeat() { const k = this.t % this.beat; return Math.min(k, this.beat - k); }
  clap(): boolean { if (this.hit || this.offBeat() > this.window) return false; this.hit = true; this.score++; this.best = Math.max(this.best, this.score); this.friend?.character?.emotion("laugh"); return true; }
  result(): MiniResult { return { score: this.score, best: this.best, misses: this.misses, done: false }; }
}

// ---------------------------------------------------------------- self-check
/**
 * Dev / test check: friends left far behind, a ball inside a solid, an action without an answer. Each problem goes to
 * console.error("[interact] …") so the Vertal Preview's "Fix errors" sees it. Returns the list.
 */
export function checkInteractions(o: { followers?: Array<Follower | Mate>; leader?: P3; ball?: Ball; solid?: Solid; interactions?: Interactions }): string[] {
  const out: string[] = [];
  if (o.leader) for (const f of (o.followers ?? []).filter(Boolean).map(asFollower)) { const g = flat(f.mate.pos, o.leader); if (g > 9) out.push(`companion "${f.mate.id}" is ${g.toFixed(1)} m behind the player`); }
  if (o.ball && o.solid && !o.ball.held && o.solid(o.ball.pos.x, o.ball.pos.z, o.ball.r * 0.5)) out.push("the ball is inside a solid");
  const i = o.interactions; if (i && i.facts.tried > i.facts.answered) out.push(`${i.facts.tried - i.facts.answered} action(s) got no answer (give the mate a character)`);
  for (const m of out) console.error(`[interact] ${m}`);
  return out;
}

// ---------------------------------------------------------------- fase 11 (Game Kit 4.2): balanço de verdade
/**
 * Um balanço de parquinho como pêndulo de verdade (θ'' = −g/L·sen θ − amortecimento·θ'): quem senta bombeia com as pernas
 * (esticadas indo para a frente, dobradas voltando), um amigo atrás dá um empurrão LEVE no ASSENTO quando ele volta (nunca na
 * criança, nunca forte: a altura tem teto), e descer sempre freia antes. Use `angle` para girar o pivô (assento + correntes)
 * em volta da barra de cima: pivot.rotation.x = −angle. Sem dependências, roda no aparelho.
 */
export const SWING_LIMITS = { maxAngle: 0.6, pumpTo: 0.38, pushTo: 0.5, push: 0.32 };
export type SwingAct = "swing" | "pushswing" | "getoff";
export const SWING_LABELS: Record<SwingAct, [string, string, string]> = { swing: ["Ride the swing", "Balançar", "Columpiarse"], pushswing: ["Push {n}'s swing", "Empurrar o balanço de {n}", "Empujar el columpio de {n}"], getoff: ["Get off the swing", "Descer do balanço", "Bajar del columpio"] };
export function swingLabel(act: SwingAct, name = "", lang = "pt"): string { const L = langOf(String(lang ?? "pt")); return SWING_LABELS[act][L === "pt" ? 1 : L === "es" ? 2 : 0].replace("{n}", String(name ?? "")); }
export class SwingSeat {
  angle = 0; vel = 0; rider: string | null = null; pusher: string | null = null; brake = false; pushes = 0; maxAngle = 0;
  private lastVel = 0;
  /** L = corrente (m), top = altura da barra */
  constructor(public L = 1.95, public top = 2.45) {}
  amplitude(g = 9.8): number { const c = Math.cos(this.angle) - (this.vel * this.vel * this.L) / (2 * g); return Math.acos(Math.max(-1, Math.min(1, c))); }
  /** Um passo. Retorna true quando o assento virou lá atrás (hora do empurrão). */
  step(dt: number, g = 9.8): boolean {
    const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n; let back = false;
    for (let i = 0; i < n; i++) {
      let a = -(g / this.L) * Math.sin(this.angle) - (this.brake ? 2.2 : 0.09) * this.vel;
      if (this.rider && !this.brake && this.amplitude(g) < (this.pusher ? SWING_LIMITS.pushTo : SWING_LIMITS.pumpTo)) a += Math.sign(this.vel || 1) * 0.55 * Math.cos(this.angle);
      this.vel += a * h; this.angle += this.vel * h;
      if (Math.abs(this.angle) > SWING_LIMITS.maxAngle) { this.angle = Math.sign(this.angle) * SWING_LIMITS.maxAngle; this.vel = 0; }
      if (this.lastVel < 0 && this.vel >= 0 && this.angle < 0) back = true; this.lastVel = this.vel;
    }
    if (this.brake && Math.abs(this.angle) < 0.02 && Math.abs(this.vel) < 0.05) { this.angle = 0; this.vel = 0; }
    this.maxAngle = Math.max(this.maxAngle, Math.abs(this.angle));
    return back;
  }
  /** Empurrão leve: só atrás, só enquanto está baixo. */
  push(strength = SWING_LIMITS.push): boolean { if (this.angle > -0.05 || this.vel < -0.05 || this.amplitude() >= SWING_LIMITS.pushTo) return false; this.vel += strength; this.pushes++; return true; }
  still(): boolean { return Math.abs(this.angle) < 0.06 && Math.abs(this.vel) < 0.25; }
  /** Assento no espaço do balanço (x de lado, y para cima, z para a frente). */
  seat(): { x: number; y: number; z: number } { return { x: 0, y: this.top - this.L * Math.cos(this.angle), z: this.L * Math.sin(this.angle) }; }
  /** Pernas: −1 dobradas … 1 esticadas (para animar quem está sentado). */
  pump(): number { const w = Math.sqrt(9.8 / this.L); return Math.max(-1, Math.min(1, this.vel / (w * 0.45))); }
}
