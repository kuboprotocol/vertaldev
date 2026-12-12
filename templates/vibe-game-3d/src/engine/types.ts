// Vertal Game Kit 3D · data schema.
// The engine (src/engine/*) is provided by Vertal and must not be edited by the agent.
// A game is DATA: src/game/config.ts (title, credits, art), src/game/world.ts (the place
// and the people) and src/game/story.ts (chapters, dialogue, choices, minigames).

export type Vec2 = [number, number]; // [x, z] on the ground, in metres. Y comes from the terrain.

export type TimeOfDay = "morning" | "noon" | "dusk" | "night" | "moonless";
/** v3.5 weather for a chapter: rain streaks + wet ground + rain sound, or low mist. Default "clear". */
export type Weather = "clear" | "rain" | "mist";
export type Mood = "calm" | "curious" | "tense" | "warm" | "sad" | "joy";
/** v4.0: the face a line is said with (a Mood or one of these). Optional per line; read from the words when missing. */
export type Emotion = Mood | "surprised" | "cross" | "shy" | "laugh" | "proud" | "sulky" | "thinking" | "scared";
/** v4.0: body gestures (kid-safe: arguing is crossed arms, sulking, turning away, a palm held up — never hitting). */
export type Gesture = "nod" | "shake" | "tilt" | "point" | "shrug" | "hips" | "crossed" | "laugh" | "slump" | "surprised" | "think" | "clap" | "wave" | "hug" | "highfive" | "pushaway" | "turnaway" | "jump" | "cheer" | "scratch" | "lookaround" | "stretch" | "hoist" | "beat" | "cover" | "kick" | "throw" | "catch" | "jumprope" | "bow" | "turnrope" | "pat" | "push";

export interface GameConfig {
  title: string;
  subtitle?: string;
  author?: string;
  /** Shown on the title screen, e.g. "Based on the book by …". */
  tagline?: string;
  credits: Array<{ role: string; name: string }>;
  /** License notes shown in Credits (fonts, sounds, art). */
  licenses?: string[];
  /** https:// image URLs (cover art for the title screen, portraits, chapter art). */
  art?: { cover?: string; titleBackground?: string; chapters?: Record<string, string>; portraits?: Record<string, string>; music?: string; textures?: GameAssets["textures"]; voices?: Record<string, string>; dubs?: Record<string, GameDub> };
  /** Visual style for art Vertal generates for this game (portraits, cover), e.g. "hand-inked storybook illustration, warm night palette". */
  artStyle?: string;
  palette?: { ink?: string; paper?: string; accent?: string };
  startChapter?: string;
  /**
   * Realism tier. "stylized" (default): the storybook look, best for kids and story games.
   * "cinematic": realistic rigged and animated people from Vertal's CC0 library, real-sky HDRI lighting, colour grading,
   * depth of field in conversations, water and denser foliage. Falls back to the stylized rig on slow devices or offline.
   */
  realism?: "stylized" | "cinematic";
  /**
   * v3.7: graphics preset for every player. "auto" (default) = picked from the device (phones and weak GPUs start on
   * "low", computers on "high"; realistic games on fast computers "cinematic"); the player's choice in Settings always wins.
   */
  quality?: "auto" | "low" | "medium" | "high" | "cinematic";
  /**
   * v3.7: colour grading. "storybook" (default for stylized games: gentle, warm, light vignette), "film" (default for
   * cinematic games), "vivid" (stronger colour), "soft" (pastel, low contrast), "none" (off). Each chapter's mood nudges it.
   */
  grading?: "storybook" | "film" | "vivid" | "soft" | "none";
  /**
   * v3.7: opt-in cloth sheen (fabric/wool/burlap) and hair strand highlight on characters (medium and up). Off by default:
   * storybook characters keep their painted cloth and hair; skin warmth and the soft rim light stay on either way.
   */
  materialShine?: boolean;
  /**
   * v3.8 kids' comfort + accessibility. Every option is on by default and the player can change each one in Settings:
   * hints = seconds without progress before a gentle hint (0 = off; default 45) · lookAround = small "look at" moments on
   * props (default true; PropDef.look adds the game's own lines) · recap = chapter recap card (default true) ·
   * photoMode = free camera + save PNG from the pause menu (default true) · markerStyle = "gold" | "contrast" (blue/white,
   * colour-blind safe) default for new players.
   */
  hints?: number;
  lookAround?: boolean;
  recap?: boolean;
  photoMode?: boolean;
  /** v3.9: "Your bag" screen for picked-up things (pause menu, key I / gamepad X). Default true. */
  inventory?: boolean;
  markerStyle?: "gold" | "contrast";
  /** v3.8.1: draw every collider as a red outline on the ground (also `?colliders=1`). Debug only. */
  debugColliders?: boolean;
  /** v3.3: "library" (default) = rigged CC0 bodies (storybook proportions, soft painted skin) also in the stylized tier; "storybook" = the procedural rig. */
  characterModels?: "library" | "storybook";
  /** Genre, e.g. "story adventure", "mystery", "exploration", "cozy life sim" (used by Vertal for art and music). */
  genre?: string;
  /** v3.2: interface language — the language the story is written in ("en" | "pt" | "es"; default "en"). */
  lang?: "en" | "pt" | "es";
  /** v3.2: achievements, unlocked by story events; shown in the menu, mapped to Steam achievements in PC/Steam zips. */
  achievements?: AchievementDef[];
  /**
   * v3.2: Vertal online services for the published game (cloud save, achievements sync, leaderboard, anonymous
   * play stats after the player says yes). `project` = the Vertal project id (Vertal fills it).
   */
  online?: { project: string; leaderboard?: LeaderboardDef; analytics?: boolean };
}

/** "chapter:<id>" (chapter finished) · "ending" · "flag:<name>" (a choice set this flag) · "minigame:<chapterId>" (well done). */
export interface AchievementDef { id: string; title: string; description: string; on: string; hidden?: boolean }
/** One leaderboard per game: "time" = minutes to finish (fewer is better) · "choices" = kind choices made (more is better). */
export interface LeaderboardDef { title: string; score: "time" | "choices" }

/** Art and music Vertal generated for the game (src/game/assets.ts, written by Vertal). config.art always wins. */
/** v3.6 one dubbed voice track (made by Vertal's Asset Studio). */
export interface GameDub { label?: string; voices: Record<string, string>; text?: Record<string, string>;
  /** v3.9: the story's other words in this language (chapter titles/intros, objectives, verbs, reflections, recaps, choices, prop labels/looks, ending, achievements), keyed by the original text. */
  strings?: Record<string, string> }

export interface GameAssets {
  cover?: string;
  music?: string;
  portraits?: Record<string, string>;
  chapters?: Record<string, string>;
  /** Generated surface photos (albedo, tileable) per surface kind; the engine derives normal + roughness maps from them. */
  textures?: Partial<Record<"grass" | "dirt" | "cobble" | "asphalt" | "plaster" | "roof" | "wood" | "bark" | "leaves", string>>;
  /** v3.1 voiced dialogue: recording per spoken line, keyed by lineKey(who, text) (engine/util.ts). Made by Vertal's Asset Studio. */
  voices?: Record<string, string>;
  /** v3.6 dubbed voice tracks: per language ("pt-BR"), the recording and the translated subtitle per lineKey of the original line. */
  dubs?: Record<string, GameDub>;
  /** Image licences / generator notes shown in Credits. */
  notes?: string[];
  /** v3.4: online services Vertal set up for this project (used when config.online is not written). */
  online?: GameConfig["online"];
}

export type HairStyle = "short" | "long" | "curly" | "bald" | "bun" | "spiky";
export type Hat = "none" | "cap" | "straw" | "felt" | "beanie";

export interface CharacterLook {
  height?: number; // metres; kids ~1.25–1.45, adults ~1.7–1.85
  build?: "slim" | "average" | "sturdy";
  skin: string; // hex colour
  hair: string;
  hairStyle?: HairStyle;
  shirt: string;
  pants: string;
  shoes?: string;
  hat?: Hat;
  hatColor?: string;
  glasses?: boolean;
  beard?: boolean;
  beardColor?: string;
  coat?: string; // long coat colour (adds a coat)
  dress?: boolean;
  cane?: boolean;
  sack?: boolean; // big cloth sack on the back
  sackColor?: string;
  hunch?: number; // 0..1
  bandage?: boolean; // e.g. a plaster on the knee
}

export type NpcBehavior =
  | { type: "idle" }
  | { type: "wander"; radius: number }
  | { type: "patrol"; path: Vec2[]; speed?: number; pauseAt?: number }
  | { type: "follow"; target: string; distance?: number }
  | { type: "sleep" }
  | { type: "sit" }
  /** v4.0: kids playing together (ball passing, running in a ring, jump rope, hide-and-seek, clapping game) with the others in `with`. v4.2: game "swing" = taking turns on the nearest swing (one rides, one pushes the seat gently, the others wait and cheer). */
  | { type: "play"; game?: "ball" | "tag" | "jumprope" | "hideseek" | "clap" | "swing"; with?: string[] }
  /** v4.0: an ambient chat with the others in `with` (turn-taking, gestures, laughs; no audio). */
  | { type: "chat"; with?: string[] }
  /** v4.0: a friendly argument with `with` that ends making up (kid-safe: words, crossed arms, sulking, a palm held up — never hitting). Then they chat. */
  | { type: "argue"; with: string; makeUp?: "highfive" | "hug" };

export interface CharacterDef {
  id: string;
  name: string;
  role?: string; // one line, shown on first meeting
  look: CharacterLook;
  /** Can the player switch to this character (companion)? */
  playable?: boolean;
  /** Voice for spoken lines Vertal records ("female" | "male"); guessed from role/name when missing. */
  voice?: "female" | "male";
  /**
   * v3.5 casting: a Vertal voice preset id for this character (e.g. "en-girl", "en-boy", "en-boy-bright", "en-elder-male",
   * "en-elder-female", "en-narrator"; see Asset Studio). Different characters should get different presets.
   */
  voicePreset?: string;
  /** v3.5: playback pitch/speed of this character's recordings (0.85–1.2; 1 = as recorded). Kids default a touch brighter. */
  voicePitch?: number;
  /** v3.5: body for this character — "library" (rigged CC0 body) or "storybook" (procedural rig). Overrides config.characterModels. */
  model?: "library" | "storybook";
  /** v4.1: who this character is to the player ("family" | "friend"): family and friends may get a hug, kid friends a high-five. Guessed from id/name/role when missing. */
  bond?: "family" | "friend" | "other";
}

export type PropKind =
  | "house" | "tree" | "bigTree" | "bush" | "lamp" | "swing" | "goal" | "bench" | "wall" | "awning"
  | "stall" | "table" | "bin" | "crate" | "fence" | "sack" | "cardboard" | "sign" | "mailbox"
  | "rock" | "flowers" | "toy" | "letters" | "workbench" | "stool" | "window" | "bed" | "door" | "pond";

export interface PropDef {
  id?: string; // needed when a story step targets it
  kind: PropKind;
  at: Vec2;
  rotation?: number; // degrees
  size?: [number, number, number]; // w, h, d (house/wall/stall/awning…)
  color?: string;
  roof?: string;
  label?: string; // for signs / interaction prompt
  litWindows?: boolean;
  /** Hidden until a story step shows it. */
  hidden?: boolean;
  /** v3.8: a short line the player "thinks" when they look at it (a gentle prompt nearby). "" = nothing to look at here. */
  look?: string;
  /** v3.8: a small thing the player can pick up and keep (shown in the chapter recap). Needs `look` or `label`. */
  pickup?: boolean;
  /** v3.8.1: is it solid to walk into? Default by kind (trees, bushes, houses, walls, fences, stalls, rocks, posts…
   * are solid; flowers, toys, letters, cardboard are not). false = people walk through it; a number = round solid of
   * that radius (m). */
  solid?: boolean | number;
}

export interface Road {
  points: Vec2[];
  width?: number;
  surface?: "dirt" | "cobble" | "asphalt";
}

export interface Zone {
  id: string;
  name: string; // shown on arrival, e.g. "Mango Street"
  at: Vec2;
  radius: number;
  /** v3.5: an indoor place (kitchen, workshop): voices and steps get a small-room echo. */
  indoor?: boolean;
  /** v3.5: ambience bed here ("street" | "park" | "market" | "quiet"); default from the time of day. */
  ambience?: "street" | "park" | "market" | "quiet";
}

export interface WorldDef {
  /** Half-size of the playable square (metres). 40–80 is a good neighbourhood. */
  size: number;
  /** Rolling hills: 0 flat … 1 steep street. */
  hilliness?: number;
  ground?: string;
  roads?: Road[];
  zones?: Zone[];
  /** Ponds, lakes, a river bend: water surfaces (size = [width, depth] in metres). Players walk around them. */
  water?: Array<{ at: Vec2; size: [number, number]; rotation?: number }>;
  props: PropDef[];
  /** v3.5: street dressing (kerbs, pebbles, wildflowers, flower pots, window boxes, laundry lines). Default on; false = off. */
  dressing?: boolean;
  /** v3.6: soft map edge (hedge line + haze into the fog) and light shafts. false = the old hard edge. */
  edge?: boolean;
  /** v3.9: tree LOD (light trees past ~35–80 m by quality). Off by default (the light trees read flatter and paler than
   * the full ones at 1080p); true turns it on for a game that needs the draw-call savings. */
  lod?: boolean;
  characters: CharacterDef[];
  /** Named spawn points: player start per chapter / NPC positions. */
  spots: Record<string, Vec2>;
}

// ---------------- Story ----------------

export interface Line {
  who: string; // character id, or "narrator"
  text: string;
  mood?: Mood;
  /** v4.0: face for this line (default: read from the words + mood). */
  emotion?: Emotion;
  /** v4.0: body gesture for this line (default: read from the words + mood). */
  gesture?: Gesture;
}

export interface Choice {
  text: string;
  /** Flags set when picked. */
  set?: Record<string, boolean | number>;
  /** Lines said right after picking, or the id of another dialogue to continue with (branching). */
  then?: Line[] | string;
  /** Short note shown as a gentle consequence ("Pedrinho frowns, but Lia smiles."). */
  note?: string;
}

export interface DialogueDef {
  lines: Line[];
  /** Optional choice at the end of the lines. */
  choice?: { prompt: string; options: Choice[] };
}

export type MinigameDef =
  | { type: "rhythm"; title: string; hint: string; hits: number; speed?: number } // sanding: press when the marker is in the zone
  | { type: "patience"; title: string; hint: string; seconds: number } // waiting for glue: don't press
  | { type: "stitch"; title: string; hint: string; stitches: number } // invisible stitch: small precise zones
  | { type: "split"; title: string; hint: string; coins: number; jars: [string, string, string] }; // share earnings in 3 jars

export type Step =
  | { type: "talk"; to: string; dialogue: string; objective: string }
  | { type: "goto"; at: string; radius?: number; objective: string }
  | { type: "interact"; prop: string; dialogue?: string; objective: string; verb?: string }
  | { type: "collect"; items: Array<{ id: string; name: string; at: string }>; objective: string }
  | { type: "sneak"; to: string; sleeper: string; objective: string; noiseLimit?: number }
  | { type: "carry"; prop: string; to: string; objective: string }
  | { type: "minigame"; game: MinigameDef; objective: string; with?: string }
  | { type: "scene"; dialogue: string } // dialogue that plays immediately
  | { type: "show"; props?: string[]; hide?: string[] }
  | { type: "place"; who: string; at: string; behavior?: NpcBehavior }
  /** v4.1: friends join the player (they follow at a kid's pace, point at the goal, react) or go their own way again. */
  | { type: "team"; join?: string[]; leave?: string[] }
  | { type: "if"; flag: string; then: Step[]; else?: Step[] };

export interface ChapterDef {
  id: string;
  number: number;
  title: string;
  time: TimeOfDay;
  /** v3.5: "rain" | "mist" | "clear" (default). */
  weather?: Weather;
  mood?: Mood;
  /** v3.7: colour-grading mood for this chapter when it should differ from `mood` (e.g. a calm chapter that looks sad). */
  grade?: Mood;
  /** v3.6: music intensity for this chapter, 0 (quiet) .. 1 (chase); default from the mood. Sneaking and minigames raise it. */
  intensity?: number;
  /** Where the player starts and who is where when the chapter begins. */
  playerAt: string;
  cast: Array<{ who: string; at: string; behavior?: NpcBehavior }>;
  /** Companions that follow the player during this chapter (v4.1: at a kid's pace, beside/behind the player, pointing at the goal and reacting). */
  companions?: string[];
  intro?: string; // one or two sentences on the chapter card
  steps: Step[];
  /** "Let's talk?" questions shown at the end of the chapter. */
  reflection?: string[];
  /** v3.8: one or two sentences for the chapter recap card ("You told Mom and Dad the truth."); default = the objectives done. */
  recap?: string;
}

export interface StoryDef {
  player: string; // character id the player controls
  dialogues: Record<string, DialogueDef>;
  chapters: ChapterDef[];
  ending: { title: string; lines: string[]; moral?: string };
}

/** A group of chapters and the dialogues they use (one file per part keeps files small). */
export interface ChapterPart {
  chapters: ChapterDef[];
  dialogues: Record<string, DialogueDef>;
}
