// Vertal Game Kit 3D · v3.8 kids' comfort: look-around moments, gentle hints, photo helpers (engine file, do not edit).
// Generic for every kit game: no game names here. The game's own lines (PropDef.look) always win over these defaults.
import * as THREE from "three";
import type { PropDef, PropKind, Step } from "./types";
import { t as tr } from "./i18n";

/** Default "look at" thoughts per prop kind (kept neutral so they never contradict a story). */
const DEFAULT_LOOK: Partial<Record<PropKind, string>> = {
  swing: "The swing creaks softly in the breeze.",
  bench: "A worn old bench. Lots of people have rested here.",
  mailbox: "A mailbox. Maybe someone is waiting for a letter.",
  flowers: "Flowers! They smell sweet.",
  lamp: "A street lamp, humming quietly.",
  goal: "A football goal, ready for the next match.",
  pond: "Little ripples on the water. Was that a fish?",
  stall: "A market stall full of things to look at.",
};
export const LOOK_KEYS = [...Object.values(DEFAULT_LOOK), "An old painted sign.", 'The sign says: "{label}".'];

export interface Lookable { key: string; id?: string; at: THREE.Vector3; text: string; pickup: boolean; name: string }

/** Props the player can look at: the game's own `look` lines, plus (lookAround on) neutral defaults for a few kinds. */
export function lookables(props: PropDef[], storyProps: Set<string>, lookAround: boolean, height: (x: number, z: number) => number): Lookable[] {
  const out: Lookable[] = [];
  props.forEach((p, i) => {
    if (p.look === "") return;
    if (p.id && storyProps.has(p.id)) return; // a story step uses it: the story's own prompt wins
    let text = typeof p.look === "string" ? p.look : "";
    if (!text && lookAround) {
      if (p.kind === "sign") text = p.label ? tr('The sign says: "{label}".', { label: p.label }) : tr("An old painted sign.");
      else if (DEFAULT_LOOK[p.kind]) text = tr(DEFAULT_LOOK[p.kind]!);
    }
    if (!text) return;
    const [x, z] = p.at;
    out.push({ key: p.id ?? `p${i}`, id: p.id, at: new THREE.Vector3(x, height(x, z), z), text, pickup: !!p.pickup && !!p.id, name: p.label ?? p.kind });
  });
  return out;
}

/** Ids of props a story step targets (interact / carry / show), so look-around never steals their prompt. */
export function storyPropIds(steps: Step[], out = new Set<string>()): Set<string> {
  for (const s of steps) {
    if (s.type === "interact" || s.type === "carry") out.add(s.prop);
    if (s.type === "show") for (const p of [...(s.props ?? []), ...(s.hide ?? [])]) out.add(p);
    if (s.type === "if") { storyPropIds(s.then, out); storyPropIds(s.else ?? [], out); }
  }
  return out;
}

/** "Straight ahead" / "To your left" / "To your right" / "Behind you", from the camera's view. */
export function directionWord(camPos: THREE.Vector3, camTarget: THREE.Vector3, from: THREE.Vector3, to: THREE.Vector3): string {
  const f = new THREE.Vector2(camTarget.x - camPos.x, camTarget.z - camPos.z).normalize();
  const d = new THREE.Vector2(to.x - from.x, to.z - from.z).normalize();
  const dot = f.dot(d), cross = f.x * d.y - f.y * d.x;
  if (dot > 0.7) return tr("Straight ahead");
  if (dot < -0.5) return tr("Behind you");
  return cross > 0 ? tr("To your right") : tr("To your left");
}

/** The gentle hint for the current step (null = no hint for this kind of step). */
export function hintFor(s: Step | undefined, who: string | null, dir: string, metres: number, close: boolean, key: string): string | null {
  if (!s) return null;
  if (s.type === "minigame" || s.type === "scene" || s.type === "show" || s.type === "place" || s.type === "if") return null;
  if (s.type === "sneak") return tr("Hint: crouch and walk slowly. Stand still when the bar fills.");
  if (close) return tr("You're close! Press {k}.", { k: key });
  const m = Math.max(1, Math.round(metres));
  if (s.type === "talk" && who) return tr("Hint: look for {name}. {dir}, about {m} m.", { name: who, dir, m });
  return tr("Hint: follow the light. {dir}, about {m} m.", { dir, m });
}

/** Marker colours: the golden light, or the colour-blind-safe high-visibility one (sky blue + white, dark ring). */
export const MARKER_COLORS = { gold: { gem: "#ffd77a", beam: "#ffd77a", glow: "#ffd77a", ring: "#ffd77a", beamOpacity: 0.12 }, contrast: { gem: "#ffffff", beam: "#3fa7ff", glow: "#7cc4ff", ring: "#0b3d91", beamOpacity: 0.22 } } as const;

/** File name for a saved photo. */
export function photoName(title: string, n: number) { return `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "game"}-photo-${n}.png`; }
