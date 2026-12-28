// Vertal Game Kit 3D · v3.6 AI Director / Auto-QA (engine file, do not edit).
//
// While the self-test plays the story by itself, the director looks at what the camera would show at the start of
// every chapter and on the first lines of every conversation, and flags frames a player would find broken:
//   camera-in-wall   the lens is inside a house, wall, stall or trunk
//   hidden           the person talking is behind a wall/prop (not visible from the lens)
//   face-cut         the speaker's face is outside the frame or cut by its edge
//   floating         someone standing is clearly above the ground
//   tiny             the speaker is so far away the face can't be read
//   empty            a conversation frame with nobody in it
//   offscreen        v3.6.1: the speaker talks from far away (> 14 m), so the frame can't show them (low: staging hint)
//   clipping         v3.8.1: someone stands or walks inside a tree, bush, house, wall, fence, stall or rock (measured
//                    against the colliders every self-test frame + a walk-into sweep per chapter; always high)
//   mouth-hidden     v3.9: in a close/two shot facing the speaker, their mouth is covered (beard, hand, hat, prop) so the
//                    lip-sync can't be seen (ray from the lens to the front of the mouth; high)
//   speaker-missing  v3.9: someone standing talks from > 30 m away and the engine found no way to bring them into the
//                    shot (no free ground / no path); a real staging bug, unlike a far voice from a seated/sleeping person
//   perf-budget      v3.9: a chapter's frame needs more draw calls / triangles than the device tier's budget (low/medium/
//                    high/cinematic); low when within 25 % over, high beyond
// Each problem becomes "[autoqa] …" with a data-level hint, sent to "Fix errors" in the Vertal Preview (the agent
// fixes spots/poses/props in src/game/*). It also keeps one small JPEG per chapter for the optional vision check.
// v3.6.1: frames are only judged once the camera has settled (no glide, no cut/fade in progress); a frame that never
// settles is skipped. Every issue carries a severity: "high" goes to "Fix errors", "low" is only listed (notes).
// The same problem on the same person in several chapters is reported once, with the chapters listed.
// v3.6.2: every kept frame carries scene facts from the engine (frameContext: who the player is and whether the camera
// sees them from behind, who speaks and how far, who is in the frame, where the objective light beam is) so the vision
// check knows what it is looking at. The player seen from behind is only "hidden" when their whole body is blocked, and
// a far speaker framed with a long lens (readable face) is judged like any other speaker instead of "offscreen".
import * as THREE from "three";

export type QaKind = "camera-in-wall" | "hidden" | "face-cut" | "floating" | "tiny" | "empty" | "offscreen" | "clipping" | "mouth-hidden" | "speaker-missing" | "perf-budget" | "frozen" | "friend-missing" | "overlap" | "play-silent" | "companion-lag" | "prop-clip" | "head-tilt" | "swing" | "hand-meet";
export type QaSeverity = "high" | "low";
export interface QaIssue { kind: QaKind; chapter: string; who?: string; at: string; hint: string; severity?: QaSeverity; chapters?: string[] }
export interface QaShot { chapter: string; label: string; image: string; context?: QaContext }
export interface QaActor { id: string; name: string; pos: THREE.Vector3; height: number; pose: string; visible: boolean; yaw?: number }
/** v3.6.2: what the engine knows about one frame, sent with the shot to the vision check (game_qa). */
export interface QaPersonCtx { name: string; role: "player" | "speaker" | "listener" | "bystander"; m: number; where: "left" | "center" | "right"; pose?: string; fromBehind?: boolean; /** v3.8.1: line of sight from the lens to face + chest, measured against the colliders (absent = clear) */ view?: "partly" | "blocked" }
export interface QaContext {
  player?: { name: string; inFrame: boolean; fromBehind: boolean; m: number } | null;
  speaker?: { name: string; m: number; inFrame: boolean } | null;
  narrator?: boolean;
  people: QaPersonCtx[];
  objective?: { inFrame: boolean; where?: "left" | "center" | "right"; on?: string | null } | null;
  time?: string;
  shot?: string;
  /** v3.8.1: people the engine measured inside a solid in this frame (empty = nobody clips; a tree in front is depth). */
  clipping?: { who: string; prop: string }[];
  /** v3.8.1: true when `view` was measured for every person listed (absent view = clear line of sight). */
  sight?: boolean;
}
export interface QaWorld { insideAny(p: THREE.Vector3, pad?: number): boolean; rayHit(o: THREE.Vector3, d: THREE.Vector3, max: number): number; height(x: number, z: number): number }

/** v3.6.2: true when the lens looks at this person's back (the normal third-person view of the player). */
export function seenFromBehind(a: QaActor, lens: THREE.Vector3): boolean {
  if (typeof a.yaw !== "number") return false;
  const dx = a.pos.x - lens.x, dz = a.pos.z - lens.z, l = Math.hypot(dx, dz) || 1;
  return (Math.sin(a.yaw) * dx + Math.cos(a.yaw) * dz) / l > 0.25;
}
const where = (n: THREE.Vector3): "left" | "center" | "right" => (n.x < -0.33 ? "left" : n.x > 0.33 ? "right" : "center");
/** v3.6.2: scene facts for one frame (pure, no rendering). `marker` = the objective light beam's base, null when hidden. */
export function frameContext(o: { camera: THREE.PerspectiveCamera; player: QaActor | null; speaker: QaActor | null; listener?: QaActor | null; people: QaActor[]; marker?: THREE.Vector3 | null; narrator?: boolean; time?: string; shot?: string; clipping?: { who: string; prop: string }[]; sight?: (a: QaActor) => "clear" | "partly" | "blocked" }): QaContext {
  const cam = o.camera; cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const lens = cam.position.clone();
  const proj = (p: THREE.Vector3) => p.clone().project(cam);
  const inF = (n: THREE.Vector3) => n.z < 1 && Math.abs(n.x) <= 1 && Math.abs(n.y) <= 1;
  const body = (a: QaActor) => new THREE.Vector3(a.pos.x, a.pos.y + a.height * 0.55, a.pos.z);
  const visibleIn = (a: QaActor) => a.visible && (inF(proj(faceAt(a))) || inF(proj(body(a))));
  const m = (a: QaActor) => Math.round(faceAt(a).distanceTo(lens) * 10) / 10;
  const people: QaPersonCtx[] = []; const seen = new Set<string>();
  const role = (a: QaActor): QaPersonCtx["role"] => a.id === o.player?.id ? "player" : a.id === o.speaker?.id ? "speaker" : a.id === o.listener?.id ? "listener" : "bystander";
  const all = [o.player, o.speaker, o.listener, ...o.people].filter((a): a is QaActor => !!a);
  for (const a of all) {
    if (seen.has(a.id) || !visibleIn(a)) continue; seen.add(a.id);
    const r = role(a); const pc: QaPersonCtx = { name: a.name, role: r, m: m(a), where: where(proj(body(a))) };
    if (a.pose && a.pose !== "stand") pc.pose = a.pose;
    if (seenFromBehind(a, lens)) pc.fromBehind = true;
    if (o.sight) { const v = o.sight(a); if (v !== "clear") pc.view = v; }
    people.push(pc);
  }
  people.sort((a, b) => (a.role === "bystander" ? 1 : 0) - (b.role === "bystander" ? 1 : 0) || a.m - b.m);
  const ctx: QaContext = { people: people.slice(0, 8) };
  if (o.player) ctx.player = { name: o.player.name, inFrame: visibleIn(o.player), fromBehind: seenFromBehind(o.player, lens), m: m(o.player) };
  if (o.speaker) ctx.speaker = { name: o.speaker.name, m: m(o.speaker), inFrame: visibleIn(o.speaker) };
  if (o.narrator) ctx.narrator = true;
  if (o.marker) {
    const mid = o.marker.clone().add(new THREE.Vector3(0, 2.4, 0)), n = proj(mid), base = proj(o.marker);
    const inFrame = inF(n) || inF(base);
    let on: string | null = null;
    if (inFrame) for (const a of all) if (a.visible && Math.hypot(a.pos.x - o.marker.x, a.pos.z - o.marker.z) < 0.9) { on = a.name; break; }
    ctx.objective = inFrame ? { inFrame, where: where(inF(n) ? n : base), on } : { inFrame: false };
  }
  if (o.time) ctx.time = o.time;
  if (o.shot) ctx.shot = o.shot;
  if (o.clipping) ctx.clipping = o.clipping.slice(0, 6);
  if (o.sight) ctx.sight = true;
  return ctx;
}

/** Where a person's face is (seated people sit lower). */
export function faceAt(a: QaActor): THREE.Vector3 { return new THREE.Vector3(a.pos.x, a.pos.y + a.height * (a.pose === "sit" ? 0.66 : 0.9), a.pos.z); }

const HINT: Record<QaKind, string> = {
  "camera-in-wall": "move the conversation spot (world.spots) at least 3 m away from houses/walls/stalls so the camera has room",
  hidden: "move the speaker or the spot so nothing (house, wall, stall, tree, sack) stands between them and the player",
  "face-cut": "give the speaker open ground around them (no wall right behind or beside), or make them stand instead of sit/lie",
  floating: "put this character on open ground (not on a prop top or slope edge), or give them pose \"sit\" on a real seat",
  tiny: "bring the speaker within ~5 m of the player for this conversation (talk step to the character, or a closer spot)",
  empty: "make sure the people in this conversation are placed in this chapter (npcs/at) and near the player",
  offscreen: "if they should be seen talking, place this character within ~5 m of the player for this conversation (npcs/at or a talk step); a voice from far away is fine otherwise",
  clipping: "move that spot (world.spots / npcs at) 1–2 m into the open, away from the prop; or give a prop people should walk through `solid: false`",
  "mouth-hidden": "keep the speaker's mouth clear: no prop/hat brim/hand in front of it; for a beard the engine parts it at the lips (reopen the game in Vibe Code to get engine 3.9)",
  "speaker-missing": "place this character near where the player is for this conversation (a `place` step to a spot within ~10 m, or a talk step), or give them free ground and a path to walk in",
  frozen: "this character stands like a statue on screen: give them a behaviour (play / chat / patrol / wander) or reopen the game in Vibe Code to get engine 4.0 (idle life)",
  "friend-missing": "this character talks in the chapter but never appears: add them to the chapter cast (or a `place` step) near where they speak",
  overlap: "two people stand inside each other: put their spots 1–2 m apart, or let the engine form a group (behaviour play / chat with `with`)",
  "play-silent": "the player did a context action (wave / high-five / hug / ball / rope) and the character did not answer: reopen the game in Vibe Code to get engine 4.1, or give the character free ground (not sleeping) where the player meets them",
  "companion-lag": "a friend following the player fell far behind or got stuck: give the chapter open paths between the spots (no fence/wall gap narrower than ~1 m), or fewer companions at once",
  "prop-clip": "a play prop (ball or jump rope) went inside a solid or under the ground: put the group's spot 2–3 m into the open, away from walls, trunks and stalls",
  "head-tilt": "a head stays rolled to one side (crooked): reopen the game in Vibe Code to get engine 4.2 (heads kept upright, roll ±4°); a gesture written by hand that adds head roll every frame needs a reset",
  swing: "a swing ride went wrong (rider off the seat, feet in the ground or the swing too high): keep the swing on flat open ground 2 m from walls and trees, with game \"swing\" kids next to it, or reopen the game in Vibe Code to get engine 4.2",
  "hand-meet": "a high-five where the palms did not touch: let the engine walk them up (behaviour argue with makeUp \"highfive\", or the player's High-five action) on open flat ground, or reopen the game in Vibe Code to get engine 4.3 (palms meet at one point)",
  "perf-budget": "fewer props in one place (merge decorative clutter, fewer lamps/flowers/fences in view), or turn on the engine's tree LOD (`world.lod: true`)",
};
/** v3.9: the speaker's mouth is covered in a frame facing them (lip-sync not visible). */
export function mouthIssue(chapter: string, who: string, at: string): QaIssue {
  return { kind: "mouth-hidden", chapter, who, at, hint: HINT["mouth-hidden"], severity: "high" };
}
/** v4.0: someone on screen did not move at all for `secs` seconds (no breathing, no gesture, no step). */
export function frozenIssue(chapter: string, who: string, secs: number): QaIssue {
  return { kind: "frozen", chapter, who, at: `on screen and still for ${Math.round(secs)} s`, hint: HINT.frozen, severity: "high" };
}
/** v4.0: a character who speaks in the chapter but was never seen (in the cast → high; a voice only → low note). */
export function friendMissingIssue(chapter: string, who: string, inCast: boolean): QaIssue {
  return { kind: "friend-missing", chapter, who, at: inCast ? "in the cast, never visible" : "speaks but is not in the chapter cast", hint: HINT["friend-missing"], severity: inCast ? "high" : "low" };
}
/** v4.0: two people standing inside each other (bodies overlapping). */
export function overlapIssue(chapter: string, a: string, b: string, at: string, m: number): QaIssue {
  return { kind: "overlap", chapter, who: `${a} + ${b}`, at: `${at}, ${m.toFixed(2)} m apart`, hint: HINT.overlap, severity: "high" };
}
/** v4.1: a context action with no answer (no gesture / face / bubble from the other person). */
export function playSilentIssue(chapter: string, who: string, act: string): QaIssue {
  return { kind: "play-silent", chapter, who, at: `player action "${act}" got no reaction`, hint: HINT["play-silent"], severity: "high" };
}
/** v4.1: a companion more than a few metres behind the walking player (or stuck). */
export function companionLagIssue(chapter: string, who: string, gap: number): QaIssue {
  return { kind: "companion-lag", chapter, who, at: `${gap.toFixed(1)} m behind the walking player`, hint: HINT["companion-lag"], severity: gap > 9 ? "high" : "low" };
}
/** v4.1: the ball or the rope inside a solid / under the ground. */
export function propClipIssue(chapter: string, what: string, at: string): QaIssue {
  return { kind: "prop-clip", chapter, who: what, at, hint: HINT["prop-clip"], severity: "high" };
}
/** v4.2: the most a character's head rolled in a chapter (degrees, after the upright clamp). Above `limit` = a crooked head. */
export const HEAD_TILT_LIMIT = 6;
export function headTiltIssue(chapter: string, who: string, deg: number): QaIssue {
  return { kind: "head-tilt", chapter, who, at: `head rolled ${deg.toFixed(1)}° to one side`, hint: HINT["head-tilt"], severity: deg > HEAD_TILT_LIMIT ? "high" : "low" };
}
/** v4.3: a high-five whose palms stayed apart (closest gap in metres). */
export const HAND_MEET_LIMIT = 0.08;
export function handMeetIssue(chapter: string, who: string, gap: number, apart?: number): QaIssue {
  return { kind: "hand-meet", chapter, who, at: `palms stayed ${(gap * 100).toFixed(0)} cm apart${apart !== undefined ? ` (standing ${apart.toFixed(2)} m apart)` : ""}`, hint: HINT["hand-meet"], severity: gap > 0.2 ? "high" : "low" };
}
/** v4.2: a swing ride check that failed (seat attachment, feet, height, clips). */
export function swingIssue(chapter: string, who: string, why: string): QaIssue {
  return { kind: "swing", chapter, who, at: why, hint: HINT.swing, severity: "high" };
}
/** v3.9: a standing speaker the engine could not bring into the shot. */
export function missingSpeakerIssue(chapter: string, who: string, at: string, m: number): QaIssue {
  return { kind: "speaker-missing", chapter, who, at: `${at}, ${Math.round(m)} m away`, hint: HINT["speaker-missing"], severity: "high" };
}
/**
 * v3.9 performance budget per device tier: draw calls and triangles of one frame. Calibrated on the kit's own games
 * (phase 8 measurements: a busy village square is ~250–350 calls / 200–280k triangles on low after tree LOD) with headroom
 * for what a phone of that tier keeps at ~30 fps — a budget flags a scene that is really heavy, not every busy street.
 */
export const PERF_BUDGET: Record<string, { calls: number; tris: number }> = {
  low: { calls: 400, tris: 450_000 }, medium: { calls: 600, tris: 900_000 }, high: { calls: 900, tris: 1_800_000 }, cinematic: { calls: 1200, tris: 3_000_000 },
};
/** v3.9: a chapter is a regression when it draws > 15 % more than the same chapter on the same tier last time. */
export const PERF_REGRESSION = 1.15;
/**
 * v3.9: one frame's cost → an issue or null. Inside the budget → null. Over it: with a baseline (the same chapter measured
 * by an earlier self-test on this tier) it is only reported when it also got > 15 % heavier (high) — a scene that was already
 * that heavy is not news; without a baseline it is a low note, and high only beyond 1.5× the budget.
 */
export function perfIssue(chapter: string, at: string, tier: string, calls: number, tris: number, base?: { calls: number; tris: number } | null): QaIssue | null {
  const b = PERF_BUDGET[tier] ?? PERF_BUDGET.medium; const over = Math.max(calls / b.calls, tris / b.tris);
  if (over <= 1) return null;
  const grew = base ? calls > base.calls * PERF_REGRESSION || tris > base.tris * PERF_REGRESSION : null;
  if (grew === false) return null;
  const was = base ? ` (was ${base.calls} / ${Math.round(base.tris / 1000)}k)` : "";
  return { kind: "perf-budget", chapter, at: `${at}: ${calls} draw calls / ${Math.round(tris / 1000)}k triangles${was}, budget ${tier} ${b.calls} / ${Math.round(b.tris / 1000)}k`, hint: HINT["perf-budget"], severity: grew || over > 1.5 ? "high" : "low" };
}
/** v3.8.1: one clipping finding (someone inside a solid prop) as an issue. */
export function clipIssue(chapter: string, who: string, prop: string, at: string): QaIssue {
  return { kind: "clipping", chapter, who, at: `${at}: inside ${prop}`, hint: HINT.clipping, severity: "high" };
}

/**
 * Checks one frame. `speaker` is the person talking (null = narrator or exploring); `cast` = visible people near the
 * camera that the frame should show. Pure: no rendering, so it also runs in the hidden self-test frame.
 */
export function checkFrame(o: { camera: THREE.PerspectiveCamera; world: QaWorld; speaker: QaActor | null; cast: QaActor[]; dialogue: boolean; chapter: string; at: string; settled?: boolean; playerId?: string }): QaIssue[] {
  const out: QaIssue[] = [];
  const cam = o.camera; cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const lens = cam.position.clone();
  // v3.6.1: a frame taken while the camera still glides is only a hint (low), never an automatic fix
  const sev = (kind: QaKind): QaSeverity => (o.settled === false ? "low" : kind === "tiny" || kind === "offscreen" ? "low" : "high");
  const add = (kind: QaKind, who?: string) => out.push({ kind, chapter: o.chapter, who, at: o.at, hint: HINT[kind], severity: sev(kind) });
  if (o.world.insideAny(lens, 0.02)) add("camera-in-wall");
  for (const a of o.cast) {
    if (!a.visible || a.pose === "sit" || a.pose === "sleep") continue;
    if (a.pos.y - o.world.height(a.pos.x, a.pos.z) > 0.35) add("floating", a.name);
  }
  if (!o.dialogue) return dedupe(out);
  const inFrame = (p: THREE.Vector3) => { const n = p.clone().project(cam); return n.z < 1 && Math.abs(n.x) <= 1 && Math.abs(n.y) <= 1; };
  let sp = o.speaker && o.speaker.visible ? o.speaker : null;
  // v3.6.2: a far speaker the camera frames with a long lens (face in frame and readable) is judged like any other
  const readable = (a: QaActor) => { const f = faceAt(a), half = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * f.distanceTo(lens); return inFrame(f) && 0.22 / (2 * half) >= 0.025; };
  // v3.6.1: someone talking from far away is a voice off screen, not a framing bug (one low note, no face/empty checks)
  if (sp && faceAt(sp).distanceTo(lens) > 14 && !readable(sp)) { add("offscreen", sp.name); sp = null; if (!o.cast.some((a) => a !== o.speaker && a.visible)) return dedupe(out); }
  if (sp) {
    const face = faceAt(sp), n = face.clone().project(cam), dist = face.distanceTo(lens);
    if (n.z >= 1 || Math.abs(n.x) > 0.94 || n.y > 0.9 || n.y < -0.96) add("face-cut", sp.name);
    else {
      const blocked = (p: THREE.Vector3) => { const d = p.clone().sub(lens); const len = d.length(); d.normalize(); return o.world.rayHit(lens, d, len) < len - 0.6; }; // v3.6.1: a wall right behind/at the face is not "hidden"
      if (o.playerId && sp.id === o.playerId) {
        // v3.6.2: the player (often seen from behind in third person) is hidden only when head, chest and hips are all blocked;
        // seen from behind it is a low note at most (the face is not meant to show)
        const pts = [face, new THREE.Vector3(sp.pos.x, sp.pos.y + sp.height * 0.6, sp.pos.z), new THREE.Vector3(sp.pos.x, sp.pos.y + sp.height * 0.35, sp.pos.z)];
        if (pts.every(blocked)) { const n0 = out.length; add("hidden", sp.name); if (seenFromBehind(sp, lens)) out[n0].severity = "low"; }
      } else if (blocked(face)) add("hidden", sp.name);
      // the face must be at least ~2.5 % of the frame height to read
      const half = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * dist;
      if (0.22 / (2 * half) < 0.025) add("tiny", sp.name);
    }
  }
  // v3.6.1: "empty" only when someone visible and near could have been framed (an off-screen voice is not a bug),
  // and not on top of a face-cut on the same frame (same cause, one fix)
  const near = o.cast.some((a) => a.visible && faceAt(a).distanceTo(lens) < 14);
  if (near && !out.some((i) => i.kind === "face-cut") && !o.cast.some((a) => a.visible && (inFrame(faceAt(a)) || inFrame(a.pos)))) add("empty", sp?.name);
  return dedupe(out);
}

function dedupe(list: QaIssue[]): QaIssue[] {
  const seen = new Set<string>();
  return list.filter((i) => { const k = `${i.kind}|${i.who ?? ""}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** One line for "Fix errors": what is wrong, where, and the data-level fix. */
export function issueText(i: QaIssue): string {
  const what: Record<QaKind, string> = {
    "camera-in-wall": "the camera ends up inside a wall/house",
    hidden: `${i.who ?? "the speaker"} is hidden behind something`,
    "face-cut": `${i.who ?? "the speaker"}'s face is cut off / out of the frame`,
    floating: `${i.who ?? "a character"} is floating above the ground`,
    tiny: `${i.who ?? "the speaker"} is too far away to read`,
    frozen: `${i.who ?? "a character"} stands frozen on screen (no idle life)`,
    "play-silent": `${i.who ?? "a character"} did not answer the player's action`,
    "companion-lag": `${i.who ?? "a friend"} fell behind the player`,
    "prop-clip": `the ${i.who ?? "play prop"} went inside something solid`,
    "head-tilt": `${i.who ?? "a character"}'s head is crooked (${i.at})`,
    swing: `${i.who ?? "a child"}'s swing ride is wrong (${i.at})`,
    "hand-meet": `${i.who ?? "two friends"}'s high-five missed (${i.at})`,
    "friend-missing": `${i.who ?? "a character"} speaks in this chapter but never appears`,
    overlap: `${i.who ?? "two people"} stand inside each other`,
    empty: "the conversation frame shows nobody",
    offscreen: `${i.who ?? "the speaker"} talks from far away, off screen`,
    clipping: `${i.who ?? "someone"} passes through a solid prop (${i.at})`,
    "mouth-hidden": `${i.who ?? "the speaker"}'s mouth is covered, so the lip-sync can't be seen`,
    "speaker-missing": `${i.who ?? "the speaker"} talks but never appears in the shot`,
    "perf-budget": `this place is too heavy for the device tier`,
  };
  const more = i.chapters && i.chapters.length > 1 ? `chapters ${i.chapters.map((c) => `"${c}"`).join(", ")}` : `chapter "${i.chapter}" (${i.at})`;
  return `[autoqa] ${more}: ${what[i.kind]}. Fix: ${i.hint}.`;
}

/** Collects issues and shots across the self-test (max 40 issues, one shot per chapter). */
export class Director {
  issues: QaIssue[] = [];
  shots: QaShot[] = [];
  /** v3.6.1: frames skipped because the camera never settled (counted, not judged). */
  skipped = 0;
  private keys = new Map<string, QaIssue>();
  private shotChapters = new Set<string>();
  add(list: QaIssue[]) {
    for (const i of list) {
      // v3.6.1: one entry per problem + person; a repeat in another chapter is folded in (chapters listed), and a
      // high-severity sighting upgrades an earlier low one
      const k = `${i.kind}|${i.who ?? ""}`; const had = this.keys.get(k);
      if (had) {
        const chs = had.chapters ?? [had.chapter]; if (!chs.includes(i.chapter)) chs.push(i.chapter); had.chapters = chs;
        if (i.severity === "high" && had.severity === "low") { had.severity = "high"; had.chapter = i.chapter; had.at = i.at; }
        continue;
      }
      if (this.issues.length >= 40) continue;
      const copy = { ...i, chapters: [i.chapter] }; this.keys.set(k, copy); this.issues.push(copy);
    }
  }
  wantsShot(chapter: string) { return !this.shotChapters.has(chapter) && this.shots.length < 16; }
  /** Draws the current view small (no post-processing) and keeps it as a JPEG data URL. */
  snap(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, chapter: string, label: string, context?: QaContext, force = false) {
    // v3.9: a frame with a high engine finding (hidden mouth, cut face) is always kept (within the 16-shot cap) so the vision check and a person can see it
    if (force ? this.shots.length >= 16 : !this.wantsShot(chapter)) return;
    try {
      const size = renderer.getSize(new THREE.Vector2()), aspect = camera.aspect;
      renderer.setSize(480, 270, false); camera.aspect = 16 / 9; camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      const image = renderer.domElement.toDataURL("image/jpeg", 0.62);
      renderer.setSize(size.x, size.y, false); camera.aspect = aspect; camera.updateProjectionMatrix();
      if (image.startsWith("data:image/jpeg")) { this.shots.push(context ? { chapter, label, image, context } : { chapter, label, image }); this.shotChapters.add(chapter); }
    } catch { /* no WebGL readback: checks still run */ }
  }
  /** issues = high severity (→ "Fix errors"); notes = low (listed only); skipped = frames that never settled. */
  report() {
    const all = this.issues.map((i) => ({ ...i, severity: i.severity ?? "high", text: issueText(i) }));
    return { issues: all.filter((i) => i.severity === "high"), notes: all.filter((i) => i.severity === "low"), shots: this.shots, skipped: this.skipped };
  }
}
