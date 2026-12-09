// Sample game data. The Vertal agent replaces src/game/* with the user's game.
import type { GameConfig } from "../engine/types";

export const config: GameConfig = {
  title: "The Lantern Lane",
  subtitle: "A short story about kindness",
  tagline: "A cosy evening adventure",
  author: "Vertal Dev",
  credits: [{ role: "Story", name: "Vertal Dev sample" }, { role: "Made with", name: "Vertal Game Kit 3D" }],
  licenses: ["three.js — MIT License"],
  palette: { accent: "#c8553d" },
};
