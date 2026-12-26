import type { ChapterPart } from "../../engine/types";

export const part1: ChapterPart = {
  dialogues: {
    meet: { lines: [
      { who: "keeper", text: "Good evening. The lamps of this lane were mine to light, long ago." },
      { who: "ana", text: "Can we help you light them again?" },
    ], choice: { prompt: "What do you say next?", options: [
      { text: "We'd love to learn how.", set: { kind: true }, then: [{ who: "keeper", text: "Then find my old lantern by the green house." }] },
      { text: "Is it hard?", then: [{ who: "keeper", text: "Only patience is hard. Find my old lantern by the green house." }] },
    ] } },
    found: { lines: [{ who: "narrator", text: "The lantern is dusty, but nothing is broken that patience can't fix." }] },
    end: { lines: [{ who: "keeper", text: "Look at that. Your hands remembered what mine forgot." }] },
    "idle:leo": { lines: [{ who: "leo", text: "I'm right behind you. Mostly." }] },
  },
  chapters: [
    { id: "c1", number: 1, title: "The Old Keeper", time: "dusk", mood: "curious", playerAt: "start", companions: ["leo"],
      cast: [{ who: "keeper", at: "keeper", behavior: { type: "sit" } }],
      intro: "The lamps of Lantern Lane have been dark for years.",
      steps: [
        { type: "goto", at: "square", objective: "Walk to the little square" },
        { type: "talk", to: "keeper", dialogue: "meet", objective: "Say hello to the old man on the bench" },
        { type: "interact", prop: "lantern", dialogue: "found", objective: "Find the old lantern", verb: "Pick up the lantern" },
      ],
      reflection: ["Why did Ana offer to help?", "What is something you could fix with patience?"] },
    { id: "c2", number: 2, title: "Light", time: "night", mood: "warm", playerAt: "square", companions: ["leo"],
      cast: [{ who: "keeper", at: "keeper", behavior: { type: "sit" } }],
      steps: [
        { type: "minigame", game: { type: "rhythm", title: "Polish the glass", hint: "Press when the cloth is over the smudge.", hits: 4 }, objective: "Polish the lantern" },
        { type: "minigame", game: { type: "patience", title: "Let the wick dry", hint: "Wait without touching anything.", seconds: 3 }, objective: "Wait for the wick" },
        { type: "talk", to: "keeper", dialogue: "end", objective: "Show Mr. Lume the lantern" },
      ] },
  ],
};
