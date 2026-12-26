// Vertal Game Kit 3D · save data (engine file, do not edit). Falls back to memory when storage is blocked (sandboxed preview).
export interface Settings { master: number; music: number; sfx: number; sensitivity: number; invertY: boolean; quality: "low" | "medium" | "high" | "cinematic"; fov: number; textSpeed: number; showFps: boolean; textSize: "small" | "normal" | "large" | "xl"; boldText: boolean; /** v3.6: dubbed voice track ("" = original voices) */ dub?: string;
  /** v3.8 accessibility + comfort (missing in older saves → defaults) */
  easyFont?: boolean; markerStyle?: "gold" | "contrast"; reduceMotion?: boolean; touchLayout?: "two" | "left" | "right";
  /** seconds without progress before a gentle hint (0 = off) */ hints?: number;
  /** cloth + hair shine (undefined = the game's config.materialShine) */ shine?: boolean;
  /** v3.9: interface + story-text language ("" = follow the dub, else the story's language) */ uiLang?: string;
  /** v3.9: reading font (bundled OpenDyslexic offline); undefined = from easyFont */ font?: "standard" | "easy" | "dyslexic";
  /** v3.9: the player's key / gamepad-button bindings (missing = defaults) */ keys?: Partial<Record<string, string>>; pad?: Partial<Record<string, number>> }
export interface SaveData { chapter: string; step: number; flags: Record<string, boolean | number>; companions: string[]; player: string; playedSeconds: number; savedAt: number; /** v3.9: ids of the little things in the bag */ picked?: string[] }
export const DEFAULT_SETTINGS: Settings = { master: 0.8, music: 0.6, sfx: 0.8, sensitivity: 1, invertY: false, quality: "high", fov: 60, textSpeed: 1, showFps: false, textSize: "normal", boldText: false, easyFont: false, markerStyle: "gold", reduceMotion: false, touchLayout: "two", hints: 45 };
const mem = new Map<string, string>();
function store(): Storage | null { try { const k = "__vgk"; localStorage.setItem(k, "1"); localStorage.removeItem(k); return localStorage; } catch { return null; } }
const S = store();
const get = (k: string) => (S ? S.getItem(k) : mem.get(k) ?? null);
const set = (k: string, v: string) => { try { S ? S.setItem(k, v) : mem.set(k, v); } catch { mem.set(k, v); } };
export class Save {
  constructor(private ns: string) {}
  /** True once the player saved settings (the game then never overrides their graphics choice). */
  hasSettings(): boolean { return !!get(`${this.ns}:settings`); }
  loadSettings(): Settings { try { return { ...DEFAULT_SETTINGS, ...JSON.parse(get(`${this.ns}:settings`) || "{}") }; } catch { return { ...DEFAULT_SETTINGS }; } }
  saveSettings(s: Settings) { set(`${this.ns}:settings`, JSON.stringify(s)); }
  load(): SaveData | null { try { const v = get(`${this.ns}:save`); return v ? (JSON.parse(v) as SaveData) : null; } catch { return null; } }
  save(d: SaveData) { set(`${this.ns}:save`, JSON.stringify({ ...d, savedAt: Date.now() })); }
  clear() { set(`${this.ns}:save`, ""); }
}
