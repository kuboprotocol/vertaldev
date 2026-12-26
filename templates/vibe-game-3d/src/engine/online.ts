// Vertal Game Kit 3D · online services (engine file, do not edit). v3.2.
// Achievements (always local; synced when online), cloud save, one leaderboard and anonymous play stats, served by
// Vertal (get-games ?vgk=1) for the project in config.online.project. No accounts and no typed names: each device
// gets a random player key and a friendly generated name (kids 7–12 safe). Stats are sent only after the player says
// yes. Every call is best-effort: offline, blocked or in tests nothing breaks and nothing is sent.
import type { AchievementDef, GameConfig } from "./types";
import type { SaveData } from "./save";

export const VGK_API = "https://sccizjlpwezsgaxkclot.supabase.co/functions/v1/get-games?vgk=1";
const ADJ = ["Brave", "Kind", "Swift", "Clever", "Gentle", "Bright", "Lucky", "Quiet", "Happy", "Bold", "Calm", "Sunny"];
const ANIMAL = ["Fox", "Owl", "Otter", "Panda", "Robin", "Turtle", "Lynx", "Koala", "Heron", "Toucan", "Capybara", "Hedgehog"];

function kv(): Storage | null { try { localStorage.setItem("__vgk_o", "1"); localStorage.removeItem("__vgk_o"); return localStorage; } catch { return null; } }
const S = kv();
const get = (k: string) => { try { return S?.getItem(k) ?? null; } catch { return null; } };
const set = (k: string, v: string) => { try { S?.setItem(k, v); } catch { /* memory only */ } };

/** Steam API name for an achievement id ("helped-bento" → "ACH_HELPED_BENTO"); the same rule as the zip's steam/achievements.json. */
export function steamAchievementName(id: string): string { return `ACH_${id.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60)}`; }

/** Friendly, non-identifying name from the player key ("Kind Otter 42"). */
export function friendlyName(key: string): string {
  let h = 7; for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return `${ADJ[h % ADJ.length]} ${ANIMAL[(h >>> 8) % ANIMAL.length]} ${10 + ((h >>> 16) % 90)}`;
}

export interface BoardRow { name: string; score: number; you?: boolean }

export class Online {
  readonly player: string;
  readonly name: string;
  private unlockedSet: Set<string>;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** false in tests / the self-test / without config.online: nothing goes over the network. */
  readonly enabled: boolean;
  constructor(private cfg: GameConfig, private ns: string, quiet = false) {
    let p = get(`${ns}:player`);
    if (!p || !/^[0-9a-f-]{36}$/.test(p)) { p = crypto.randomUUID?.() ?? `${Date.now().toString(16).padStart(12, "0")}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, "0")}`.slice(0, 36); set(`${ns}:player`, p); }
    this.player = p; this.name = friendlyName(p);
    try { this.unlockedSet = new Set(JSON.parse(get(`${ns}:ach`) || "[]")); } catch { this.unlockedSet = new Set(); }
    this.enabled = !quiet && !!cfg.online?.project && /^[0-9a-f-]{36}$/i.test(cfg.online.project);
    // v3.5: anything that could not be sent (offline, server busy) waits in a small queue and goes out on reconnect
    if (this.enabled) {
      try { addEventListener("online", () => void this.flush()); } catch { /* no window */ }
      setTimeout(() => void this.flush(), 4000);
    }
  }
  // ---- v3.5 offline queue (unlocks, the latest save, stats), kept on the device, retried with back-off ----
  private get queue(): Array<Record<string, unknown>> { try { const q = JSON.parse(get(`${this.ns}:queue`) || "[]"); return Array.isArray(q) ? q : []; } catch { return []; } }
  private set queue(q: Array<Record<string, unknown>>) { set(`${this.ns}:queue`, JSON.stringify(q.slice(-60))); }
  private enqueue(body: Record<string, unknown>) {
    let q = this.queue;
    if (body.op === "save_put") q = q.filter((b) => b.op !== "save_put"); // only the newest save matters
    if (body.op === "unlock" && q.some((b) => b.op === "unlock" && b.achievement === body.achievement)) return;
    q.push(body); this.queue = q;
    this.retryIn = Math.min(120000, this.retryIn ? this.retryIn * 2 : 5000);
    if (!this.retryTimer) this.retryTimer = setTimeout(() => { this.retryTimer = null; void this.flush(); }, this.retryIn);
  }
  private retryIn = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private flushing = false;
  /** Sends what waited in the queue, oldest first; stops at the first failure (still offline). */
  async flush(): Promise<number> {
    if (!this.enabled || this.flushing) return 0;
    this.flushing = true; let sent = 0;
    try {
      for (let q = this.queue; q.length; q = this.queue) {
        const r = await this.send(q[0]);
        if (r === null) { this.enqueueRetry(); break; }
        this.queue = this.queue.slice(1); sent++;
      }
      if (!this.queue.length) this.retryIn = 0;
    } finally { this.flushing = false; }
    return sent;
  }
  private enqueueRetry() {
    this.retryIn = Math.min(120000, this.retryIn ? this.retryIn * 2 : 5000);
    if (!this.retryTimer) this.retryTimer = setTimeout(() => { this.retryTimer = null; void this.flush(); }, this.retryIn);
  }
  /** How many calls are waiting to be sent (test API / settings). */
  get pending() { return this.queue.length; }
  get achievements(): AchievementDef[] { return this.cfg.achievements ?? []; }
  unlocked(id: string) { return this.unlockedSet.has(id); }
  /** Story event ("chapter:ch3", "ending", "flag:helped", "minigame:ch6") → achievements it unlocks now. */
  check(event: string): AchievementDef[] {
    const fresh = this.achievements.filter((a) => a.on === event && !this.unlockedSet.has(a.id));
    for (const a of fresh) {
      this.unlockedSet.add(a.id); void this.post({ op: "unlock", achievement: a.id });
      // desktop/Steam wrappers listen for this and call SetAchievement(steam) (names in steam/achievements.json of the zip)
      try { window.dispatchEvent(new CustomEvent("vgk:achievement", { detail: { id: a.id, steam: steamAchievementName(a.id) } })); } catch { /* no window */ }
    }
    if (fresh.length) set(`${this.ns}:ach`, JSON.stringify([...this.unlockedSet]));
    return fresh;
  }

  // ---- stats consent (the player's choice; asked once, changeable in Settings) ----
  get consent(): boolean | null { const v = get(`${this.ns}:stats`); return v === "1" ? true : v === "0" ? false : null; }
  setConsent(v: boolean) { set(`${this.ns}:stats`, v ? "1" : "0"); }
  get wantsConsent() { return this.enabled && !!this.cfg.online?.analytics && this.consent === null; }
  track(name: string, props: Record<string, string | number | boolean> = {}) {
    if (!this.cfg.online?.analytics || this.consent !== true) return;
    void this.post({ op: "event", name, props });
  }

  // ---- cloud save ----
  pushSave(d: SaveData | null) {
    if (!this.enabled) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { void this.post({ op: "save_put", data: d ?? null }); }, 1500);
  }
  async pullSave(): Promise<SaveData | null> {
    const r = await this.post({ op: "save_get" }, 4000) as { data?: SaveData | null } | null;
    return r?.data && typeof r.data === "object" && typeof r.data.chapter === "string" ? r.data : null;
  }

  // ---- leaderboard ----
  async submitAndTop(score: number, kind: "time" | "choices"): Promise<BoardRow[] | null> {
    const r = await this.post({ op: "score", score, kind, name: this.name }, 6000) as { top?: BoardRow[] } | null;
    return r?.top ? r.top.map((x) => ({ ...x, you: x.name === this.name })) : null;
  }

  /**
   * v3.4 live check (test API / Vertal Chat "online_check"): unlock → save_put → save_get (round trip) → score, each awaited.
   * Uses this device's player key; returns what each call answered.
   */
  async selfCheck(achievement?: string): Promise<{ enabled: boolean; unlock: boolean; save: boolean; load: boolean; score: boolean; top: number }> {
    const out = { enabled: this.enabled, unlock: false, save: false, load: false, score: false, top: 0 };
    if (!this.enabled) return out;
    const ach = achievement ?? this.achievements[0]?.id ?? "vgk-check";
    out.unlock = !!(await this.post({ op: "unlock", achievement: ach }) as { ok?: boolean } | null)?.ok;
    const probe = { chapter: "__vgk_check__", step: 0, flags: { check: Date.now() % 100000 }, played: 0 } as unknown as SaveData;
    out.save = !!(await this.post({ op: "save_put", data: probe }) as { ok?: boolean } | null)?.ok;
    const back = await this.post({ op: "save_get" }) as { data?: { flags?: Record<string, number> } } | null;
    out.load = back?.data?.flags?.check === (probe as unknown as { flags: { check: number } }).flags.check;
    const r = await this.post({ op: "score", score: 1, kind: this.cfg.online?.leaderboard?.score ?? "time", name: this.name }) as { top?: BoardRow[] } | null;
    out.score = Array.isArray(r?.top); out.top = r?.top?.length ?? 0;
    return out;
  }

  private async post(body: Record<string, unknown>, timeout = 8000): Promise<unknown> {
    if (!this.enabled) return null;
    const r = await this.send(body, timeout);
    if (r === null && (body.op === "unlock" || body.op === "save_put" || body.op === "event")) this.enqueue(body);
    else if (r !== null && this.queue.length) void this.flush();
    return r;
  }
  private async send(body: Record<string, unknown>, timeout = 8000): Promise<unknown> {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
    try {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), timeout);
      const r = await fetch(VGK_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ project: this.cfg.online!.project, player: this.player, ...body }), signal: ctl.signal, keepalive: body.op !== "score" });
      clearTimeout(tm);
      return r.ok ? await r.json() : null;
    } catch { return null; }
  }
}
