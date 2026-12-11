// Vertal Game Kit 3D · automatic playtest of the game data against the built world (engine file, do not edit).
// Runs on every boot. It walks every chapter (both sides of every `if`), and checks what a player would hit:
// spots outside the map or inside a house/wall/stall, objectives you cannot get close enough to, people standing
// inside walls. Each problem is logged as "[playtest] …" with a concrete fix, so the Vertal Preview sends it to
// "Fix errors" and the agent repairs the data before anyone plays it.
import type { GameData } from "./game";
import type { Step, Vec2 } from "./types";
import type { World } from "./world";

export function playtest(d: GameData, world: World): string[] {
  const out: string[] = [];
  const w = d.world, s = d.story;
  if (!w?.spots || !s?.chapters) return out;
  const S = w.size;
  const props = new Map(w.props.filter((p) => p.id).map((p) => [p.id!, p]));
  const where = (name: string): Vec2 | null => w.spots[name] ?? props.get(name)?.at ?? null;
  const fmt = (v: Vec2) => `[${v[0].toFixed(1)}, ${v[1].toFixed(1)}]`;
  const inside = (v: Vec2, r = 0.3) => world.blocked(v[0], v[1], r);
  /** Can the player stand somewhere within `reach` of v? */
  const reachable = (v: Vec2, reach: number) => {
    if (!inside(v)) return true;
    for (let k = 1; k <= 3; k++) for (let a = 0; a < 16; a++) { const r = (reach * k) / 3.2, t = (a / 16) * Math.PI * 2; const x = v[0] + Math.cos(t) * r, z = v[1] + Math.sin(t) * r; if (Math.abs(x) < S && Math.abs(z) < S && !inside([x, z])) return true; }
    return false;
  };
  const seen = new Set<string>();
  const report = (msg: string) => { if (!seen.has(msg)) { seen.add(msg); out.push(msg); } };
  const check = (ch: string, what: string, name: string, reach: number) => {
    const v = where(name); if (!v) return; // unknown ids are reported by validate()
    if (Math.abs(v[0]) > S || Math.abs(v[1]) > S) { report(`chapter "${ch}" ${what} "${name}" at ${fmt(v)} is outside the map (world.size ${S}). Move it inside ±${S}.`); return; }
    if (!reachable(v, reach)) {
      // v3.8.1: the engine moves a world.spots spot that sits inside a solid to the nearest free ground (door side), so it is
      // playable; still worth fixing in the data (a note, not an error)
      const f = w.spots[name] ? world.freeSpot(v[0], v[1], 0.35, 10) : null;
      if (f) report(`note: chapter "${ch}" ${what} "${name}" at ${fmt(v)} is inside a solid prop; the engine uses [${f[0].toFixed(1)}, ${f[1].toFixed(1)}] instead. Better: move the spot there in world.spots.`);
      else report(`chapter "${ch}" ${what} "${name}" at ${fmt(v)} is inside a house/wall/stall and the player cannot get within ${reach} m. Move that spot 2–3 m out, in front of the building.`);
    }
  };
  const placed = (v: Vec2, name: string) => !!w.spots[name] && !!world.freeSpot(v[0], v[1], 0.35, 10); // v3.8.1: the engine nudges it out
  const walk = (ch: string, steps: Step[]) => {
    for (const st of steps) {
      switch (st.type) {
        case "goto": check(ch, "goto", st.at, st.radius ?? 2.2); break;
        case "sneak": check(ch, "sneak target", st.to, 1.6); break;
        case "interact": check(ch, "interact", st.prop, 2.2); break;
        case "carry": check(ch, "carry prop", st.prop, 1.8); check(ch, "carry destination", st.to, 1.8); break;
        case "collect": for (const it of st.items) check(ch, `collectible "${it.id}" at`, it.at, 1.2); break;
        case "place": { const v = where(st.at); if (v && st.behavior?.type !== "sit" && st.behavior?.type !== "sleep" && inside(v, 0.25)) report(`${placed(v, st.at) ? "note: " : ""}chapter "${ch}" places "${st.who}" at "${st.at}" ${fmt(v)}, inside a solid prop. Move the spot out of it.`); break; }
        case "if": walk(ch, st.then ?? []); walk(ch, st.else ?? []); break;
      }
    }
  };
  // v3.9: an interact/show prop far (> 20 m) from where the chapter happens while a hidden prop with the same label sits
  // close by is almost always the wrong id (the player would walk across the map to look at a copy) — the staging then
  // breaks too (far speakers, empty shots)
  const words = (x: string) => x.toLowerCase().replace(/[^a-z0-9à-ú ]/g, " ").split(/\s+/).filter((q) => q.length > 2).slice(0, 3).join(" ");
  const lookalikes = (ch: string, steps: Step[], start: Vec2 | null) => {
    if (!start) return;
    for (const st of steps) {
      const ids = st.type === "interact" ? [st.prop] : st.type === "show" ? st.props ?? [] : [];
      for (const id of ids) {
        const pd = props.get(id); if (!pd?.label || pd.hidden) continue;
        if (Math.hypot(pd.at[0] - start[0], pd.at[1] - start[1]) <= 20) continue;
        const twin = w.props.find((q) => q.id && q.id !== id && q.hidden && q.label && words(q.label) === words(pd.label!) && Math.hypot(q.at[0] - start[0], q.at[1] - start[1]) < 10);
        if (twin) report(`chapter "${ch}" uses prop "${id}" ${fmt(pd.at)}, ${Math.round(Math.hypot(pd.at[0] - start[0], pd.at[1] - start[1]))} m from where the chapter starts, while the hidden "${twin.id}" (${twin.label}) is right there. Use "${twin.id}" in this chapter's steps.`);
      }
    }
  };
  for (const ch of s.chapters) {
    const p = where(ch.playerAt);
    if (p && inside(p, 0.3)) report(`note: chapter "${ch.id}" starts the player at "${ch.playerAt}" ${fmt(p)}, inside a house/wall/stall (the engine starts them on the nearest free ground). Move the spot into the open.`);
    for (const c of ch.cast ?? []) {
      const v = where(c.at); if (!v) continue;
      if (c.behavior?.type !== "sit" && c.behavior?.type !== "sleep" && inside(v, 0.25)) report(`note: chapter "${ch.id}" puts "${c.who}" at "${c.at}" ${fmt(v)}, inside a solid prop (the engine moves them to the nearest free ground). Move the spot 1–2 m out.`);
      if (Math.abs(v[0]) > S || Math.abs(v[1]) > S) report(`chapter "${ch.id}" puts "${c.who}" outside the map at ${fmt(v)}.`);
    }
    walk(ch.id, ch.steps ?? []);
    lookalikes(ch.id, ch.steps ?? [], p);
  }
  return out.slice(0, 12);
}
