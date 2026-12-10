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
// Each problem becomes "[autoqa] …" with a data-level hint, sent to "Fix errors" in the Vertal Preview (the agent
// fixes spots/poses/props in src/game/*). It also keeps one small JPEG per chapter for the optional vision check.
import * as THREE from "three";

export type QaKind = "camera-in-wall" | "hidden" | "face-cut" | "floating" | "tiny" | "empty";
export interface QaIssue { kind: QaKind; chapter: string; who?: string; at: string; hint: string }
export interface QaShot { chapter: string; label: string; image: string }
export interface QaActor { id: string; name: string; pos: THREE.Vector3; height: number; pose: string; visible: boolean }
export interface QaWorld { insideAny(p: THREE.Vector3, pad?: number): boolean; rayHit(o: THREE.Vector3, d: THREE.Vector3, max: number): number; height(x: number, z: number): number }

/** Where a person's face is (seated people sit lower). */
export function faceAt(a: QaActor): THREE.Vector3 { return new THREE.Vector3(a.pos.x, a.pos.y + a.height * (a.pose === "sit" ? 0.66 : 0.9), a.pos.z); }

const HINT: Record<QaKind, string> = {
  "camera-in-wall": "move the conversation spot (world.spots) at least 3 m away from houses/walls/stalls so the camera has room",
  hidden: "move the speaker or the spot so nothing (house, wall, stall, tree, sack) stands between them and the player",
  "face-cut": "give the speaker open ground around them (no wall right behind or beside), or make them stand instead of sit/lie",
  floating: "put this character on open ground (not on a prop top or slope edge), or give them pose \"sit\" on a real seat",
  tiny: "bring the speaker within ~5 m of the player for this conversation (talk step to the character, or a closer spot)",
  empty: "make sure the people in this conversation are placed in this chapter (npcs/at) and near the player",
};

/**
 * Checks one frame. `speaker` is the person talking (null = narrator or exploring); `cast` = visible people near the
 * camera that the frame should show. Pure: no rendering, so it also runs in the hidden self-test frame.
 */
export function checkFrame(o: { camera: THREE.PerspectiveCamera; world: QaWorld; speaker: QaActor | null; cast: QaActor[]; dialogue: boolean; chapter: string; at: string }): QaIssue[] {
  const out: QaIssue[] = [];
  const cam = o.camera; cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const lens = cam.position.clone();
  const add = (kind: QaKind, who?: string) => out.push({ kind, chapter: o.chapter, who, at: o.at, hint: HINT[kind] });
  if (o.world.insideAny(lens, 0.02)) add("camera-in-wall");
  for (const a of o.cast) {
    if (!a.visible || a.pose === "sit" || a.pose === "sleep") continue;
    if (a.pos.y - o.world.height(a.pos.x, a.pos.z) > 0.35) add("floating", a.name);
  }
  if (!o.dialogue) return dedupe(out);
  const inFrame = (p: THREE.Vector3) => { const n = p.clone().project(cam); return n.z < 1 && Math.abs(n.x) <= 1 && Math.abs(n.y) <= 1; };
  const sp = o.speaker && o.speaker.visible ? o.speaker : null;
  if (sp) {
    const face = faceAt(sp), n = face.clone().project(cam), dist = face.distanceTo(lens);
    if (n.z >= 1 || Math.abs(n.x) > 0.94 || n.y > 0.9 || n.y < -0.96) add("face-cut", sp.name);
    else {
      const d = face.clone().sub(lens); const len = d.length(); d.normalize();
      if (o.world.rayHit(lens, d, len) < len - 0.25) add("hidden", sp.name);
      // the face must be at least ~2.5 % of the frame height to read
      const half = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * dist;
      if (0.22 / (2 * half) < 0.025) add("tiny", sp.name);
    }
  }
  if (!o.cast.some((a) => a.visible && (inFrame(faceAt(a)) || inFrame(a.pos)))) add("empty", sp?.name);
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
    empty: "the conversation frame shows nobody",
  };
  return `[autoqa] chapter "${i.chapter}" (${i.at}): ${what[i.kind]}. Fix: ${i.hint}.`;
}

/** Collects issues and shots across the self-test (max 40 issues, one shot per chapter). */
export class Director {
  issues: QaIssue[] = [];
  shots: QaShot[] = [];
  private keys = new Set<string>();
  private shotChapters = new Set<string>();
  add(list: QaIssue[]) {
    for (const i of list) { const k = `${i.chapter}|${i.kind}|${i.who ?? ""}`; if (this.keys.has(k) || this.issues.length >= 40) continue; this.keys.add(k); this.issues.push(i); }
  }
  wantsShot(chapter: string) { return !this.shotChapters.has(chapter) && this.shots.length < 16; }
  /** Draws the current view small (no post-processing) and keeps it as a JPEG data URL. */
  snap(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, chapter: string, label: string) {
    if (!this.wantsShot(chapter)) return;
    try {
      const size = renderer.getSize(new THREE.Vector2()), aspect = camera.aspect;
      renderer.setSize(480, 270, false); camera.aspect = 16 / 9; camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      const image = renderer.domElement.toDataURL("image/jpeg", 0.62);
      renderer.setSize(size.x, size.y, false); camera.aspect = aspect; camera.updateProjectionMatrix();
      if (image.startsWith("data:image/jpeg")) { this.shots.push({ chapter, label, image }); this.shotChapters.add(chapter); }
    } catch { /* no WebGL readback: checks still run */ }
  }
  report() { return { issues: this.issues.map((i) => ({ ...i, text: issueText(i) })), shots: this.shots }; }
}
