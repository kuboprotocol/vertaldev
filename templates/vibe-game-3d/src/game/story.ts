import type { StoryDef } from "../engine/types";
import { part1 } from "./chapters/part1";

const parts = [part1];

export const story: StoryDef = {
  player: "ana",
  dialogues: Object.assign({}, ...parts.map((p) => p.dialogues)),
  chapters: parts.flatMap((p) => p.chapters),
  ending: { title: "Lantern Lane", lines: ["That night, one lamp shone again."], moral: "Small hands, patient hearts." },
};
