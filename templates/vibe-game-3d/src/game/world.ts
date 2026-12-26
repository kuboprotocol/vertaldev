import type { WorldDef } from "../engine/types";

export const world: WorldDef = {
  size: 40,
  hilliness: 0.35,
  ground: "#5f7a3c",
  roads: [{ points: [[0, -36], [0, 0], [18, 14]], width: 6, surface: "dirt" }],
  zones: [{ id: "square", name: "The Little Square", at: [0, 0], radius: 9 }],
  props: [
    { kind: "house", at: [-9, -14], size: [7, 4, 6], color: "#e3c26b", rotation: 90 },
    { kind: "house", at: [9, -14], size: [7, 4.4, 6], color: "#6f9fc9", rotation: -90 },
    { kind: "house", at: [-9, 12], size: [6, 4, 6], color: "#7fb27a", rotation: 90 },
    { kind: "bigTree", at: [5, 3] },
    { kind: "swing", at: [-4, 3] },
    { kind: "goal", at: [0, -6], rotation: 0 },
    { kind: "lamp", at: [3, -8] },
    { kind: "lamp", at: [-3, 8] },
    { kind: "bush", at: [7, 6] },
    { kind: "bush", at: [-6, -3] },
    { kind: "bench", at: [6, -2], rotation: -90 },
    { id: "lantern", kind: "toy", at: [12, 10], color: "#f2c14e", label: "Old lantern" },
  ],
  characters: [
    { id: "ana", name: "Ana", playable: true, look: { height: 1.35, skin: "#c98e63", hair: "#3b2416", hairStyle: "long", shirt: "#c8553d", pants: "#34495e" } },
    { id: "leo", name: "Leo", playable: true, look: { height: 1.3, skin: "#f0c8a0", hair: "#7a4b2a", hairStyle: "short", shirt: "#4f8a5b", pants: "#3b3b46", glasses: true } },
    { id: "keeper", name: "Mr. Lume", look: { height: 1.8, skin: "#e0b48c", hair: "#d9d9d9", hairStyle: "bald", beard: true, shirt: "#6b4a2e", pants: "#3a2f28", hat: "felt", coat: "#5a4430", cane: true, hunch: 0.4 } },
  ],
  spots: { start: [0, -20], square: [0, 0], keeper: [6, -1], lantern: [12, 10] },
};
