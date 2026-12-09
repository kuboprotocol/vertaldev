// Vertal Game Kit 3D · checks the game data before boot (engine file, do not edit).
// Every problem is logged with console.error so the Vertal Preview sends it to "Fix errors".
import type { GameData } from "./game";
import type { Step } from "./types";

export function validate(d: GameData): string[] {
  const out: string[] = [];
  const w = d.world, s = d.story;
  if (!d.config?.title) out.push("config.title is missing");
  if (!w || !Array.isArray(w.props) || !Array.isArray(w.characters) || !w.spots) { out.push("world must have props[], characters[] and spots{}"); return out; }
  if (!s || !Array.isArray(s.chapters) || !s.dialogues) { out.push("story must have chapters[] and dialogues{}"); return out; }
  const chars = new Set(w.characters.map((c) => c.id));
  const props = new Set(w.props.filter((p) => p.id).map((p) => p.id!));
  const spot = (n: string) => n in w.spots || props.has(n) || chars.has(n);
  if (!chars.has(s.player)) out.push(`story.player "${s.player}" is not a character in world.characters`);
  for (const [id, dl] of Object.entries(s.dialogues)) {
    if (!Array.isArray(dl.lines)) out.push(`dialogue "${id}": lines must be an array`);
    for (const l of dl.lines ?? []) {
      if (typeof l?.text !== "string") out.push(`dialogue "${id}": a line has no text`);
      if (l.who !== "narrator" && l.who !== "player" && !chars.has(l.who)) out.push(`dialogue "${id}": unknown speaker "${l.who}"`);
    }
    for (const o of dl.choice?.options ?? []) {
      if (typeof o.then === "string") { if (!s.dialogues[o.then]) out.push(`dialogue "${id}": choice continues with missing dialogue "${o.then}"`); continue; }
      for (const l of o.then ?? []) if (l.who !== "narrator" && l.who !== "player" && !chars.has(l.who)) out.push(`dialogue "${id}": unknown speaker "${l.who}" in a choice`);
    }
  }
  const checkSteps = (ch: string, steps: Step[]) => {
    for (const st of steps) {
      const where = `chapter "${ch}" step ${st.type}`;
      if ((st.type === "talk" || st.type === "scene" || (st.type === "interact" && st.dialogue)) && !s.dialogues[(st as { dialogue: string }).dialogue]) out.push(`${where}: missing dialogue "${(st as { dialogue: string }).dialogue}"`);
      if (st.type === "talk" && !chars.has(st.to)) out.push(`${where}: unknown character "${st.to}"`);
      if (st.type === "goto" && !spot(st.at)) out.push(`${where}: unknown spot "${st.at}"`);
      if (st.type === "sneak" && (!spot(st.to) || !chars.has(st.sleeper))) out.push(`${where}: unknown spot "${st.to}" or sleeper "${st.sleeper}"`);
      if ((st.type === "interact" || st.type === "carry") && !props.has(st.prop)) out.push(`${where}: prop "${st.prop}" needs an id in world.props`);
      if (st.type === "carry" && !spot(st.to)) out.push(`${where}: unknown spot "${st.to}"`);
      if (st.type === "collect") for (const it of st.items) if (!spot(it.at)) out.push(`${where}: unknown spot "${it.at}"`);
      if (st.type === "place" && (!chars.has(st.who) || !spot(st.at))) out.push(`${where}: unknown character "${st.who}" or spot "${st.at}"`);
      if (st.type === "show") for (const p of [...(st.props ?? []), ...(st.hide ?? [])]) if (!props.has(p)) out.push(`${where}: unknown prop "${p}"`);
      if (st.type === "if") { checkSteps(ch, st.then); checkSteps(ch, st.else ?? []); }
    }
  };
  for (const ch of s.chapters) {
    if (!spot(ch.playerAt)) out.push(`chapter "${ch.id}": unknown playerAt spot "${ch.playerAt}"`);
    for (const c of ch.cast ?? []) if (!chars.has(c.who) || !spot(c.at)) out.push(`chapter "${ch.id}": cast "${c.who}" at "${c.at}" is unknown`);
    for (const c of ch.companions ?? []) if (!chars.has(c)) out.push(`chapter "${ch.id}": unknown companion "${c}"`);
    checkSteps(ch.id, ch.steps ?? []);
  }
  return out;
}
