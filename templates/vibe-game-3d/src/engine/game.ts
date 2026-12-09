// Vertal Game Kit 3D · game loop, camera, player, NPCs and the story runner (engine file, do not edit).
import * as THREE from "three";
import { Audio } from "./audio";
import { animate, buildCharacter, mat, type Rig } from "./characters";
import { Input } from "./input";
import { Minigame } from "./minigames";
import { DEFAULT_SETTINGS, Save, type SaveData, type Settings } from "./save";
import { CSS } from "./styles";
import type { ChapterDef, CharacterDef, DialogueDef, GameConfig, Line, NpcBehavior, Step, StoryDef, Vec2, WorldDef } from "./types";
import { UI } from "./ui";
import { angleLerp, clamp, damp, el } from "./util";
import { glowTex, World } from "./world";
import { validate } from "./validate";
export { VGK_VERSION } from "./version";

type State = "title" | "card" | "play" | "dialogue" | "mini" | "modal" | "ending";

interface Actor { def: CharacterDef; rig: Rig; pos: THREE.Vector3; yaw: number; speed: number; behavior: NpcBehavior; pose: "stand" | "sit" | "sleep" | "crouch" | "carry" | "wave"; t: number; patrolI: number; target?: THREE.Vector3 }

export interface GameData { config: GameConfig; world: WorldDef; story: StoryDef }

export class Game {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private clock = new THREE.Clock();
  private input: Input;
  private audio = new Audio();
  private ui: UI;
  private world: World;
  private save: Save;
  settings: Settings;
  private actors = new Map<string, Actor>();
  private playerId: string;
  private state: State = "title";
  private cam = { yaw: Math.PI, pitch: 0.32, dist: 6, first: false, focus: null as THREE.Vector3 | null };
  private camPos = new THREE.Vector3();
  private camTarget = new THREE.Vector3();
  // story
  private chapterI = 0;
  private stepI = 0;
  private steps: Step[] = [];
  private flags: Record<string, boolean | number> = {};
  private companions: string[] = [];
  private stepState: Record<string, unknown> = {};
  private lineQueue: Line[] = [];
  private afterDialogue: (() => void) | null = null;
  private pendingChoice: DialogueDef["choice"] | null = null;
  private mini: Minigame | null = null;
  private marker: THREE.Group;
  private items = new Map<string, THREE.Object3D>();
  private carried: string | null = null;
  private noise = 0;
  private stirT = 0;
  private played = 0;
  private fpsAvg = 60;
  private zonesSeen = new Set<string>();
  private lastZone = "";
  private stepT = 0;
  private dlgSpeaker: string | null = null;

  constructor(private app: HTMLElement, private data: GameData) {
    const style = document.createElement("style"); style.textContent = CSS; document.head.appendChild(style);
    if (!document.querySelector("link[data-vgk-fonts]")) {
      const f = document.createElement("link"); f.rel = "stylesheet"; f.dataset.vgkFonts = "1";
      f.href = "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,800;1,9..144,500;1,9..144,600&family=Nunito:wght@500;600;700;800&display=swap";
      document.head.appendChild(f);
    }
    this.save = new Save(`vgk:${slug(data.config.title)}`);
    this.settings = this.save.loadSettings();
    const qp = new URLSearchParams(location.search).get("q"); if (qp === "low" || qp === "medium" || qp === "high") this.settings.quality = qp;
    this.renderer = new THREE.WebGLRenderer({ antialias: this.settings.quality !== "low", powerPreference: "high-performance", preserveDrawingBuffer: /[?&]test=1/.test(location.search) });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = this.settings.quality !== "low";
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.className = "vgk-canvas"; this.renderer.domElement.tabIndex = 0;
    app.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, 1, 0.1, 900);
    this.input = new Input(this.renderer.domElement, app);
    this.ui = new UI(app, data.config, this.audio, this.input);
    this.ui.textSpeed = this.settings.textSpeed;
    this.world = new World(this.scene, data.world, this.settings.quality);
    this.playerId = data.story.player;
    for (const c of data.world.characters) this.spawn(c);
    this.marker = this.buildMarker(); this.scene.add(this.marker);
    this.applyQuality();
    addEventListener("resize", () => this.resize()); this.resize();
    const unlock = () => this.audio.unlock();
    addEventListener("pointerdown", unlock, { once: false }); addEventListener("keydown", unlock, { once: false });
    this.world.setTime("dusk", this.renderer);
    const p = this.actors.get(this.playerId);
    if (p) { const s = data.world.spots[data.story.chapters[0]?.playerAt]; if (s) this.place(p, s); }
    this.showTitle();
    this.installTestApi();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ---------------- setup ----------------
  private spawn(def: CharacterDef) {
    const rig = buildCharacter(def);
    this.scene.add(rig.root);
    const a: Actor = { def, rig, pos: new THREE.Vector3(), yaw: 0, speed: 0, behavior: { type: "idle" }, pose: "stand", t: Math.random() * 10, patrolI: 0 };
    rig.root.visible = false;
    this.actors.set(def.id, a);
  }
  private place(a: Actor, at: Vec2) { a.pos.set(at[0], this.world.height(at[0], at[1]), at[1]); a.rig.root.position.copy(a.pos); a.rig.root.visible = true; }
  private spot(name: string): Vec2 {
    const s = this.data.world.spots[name];
    if (s) return s;
    const pd = this.world.propDefs.get(name); if (pd) return pd.at;
    const a = this.actors.get(name); if (a) return [a.pos.x, a.pos.z];
    console.warn(`[game] unknown spot "${name}"`); return [0, 0];
  }
  private resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  private applyQuality() {
    const q = this.settings.quality;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, q === "high" ? 2 : q === "medium" ? 1.25 : 1));
    this.renderer.shadowMap.enabled = q !== "low";
    this.camera.fov = this.settings.fov; this.camera.updateProjectionMatrix();
    this.audio.setVolumes(this.settings);
    this.ui.textSpeed = this.settings.textSpeed;
  }
  private buildMarker() {
    const g = new THREE.Group();
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: "#ffd77a" }));
    gem.position.y = 2.4; g.add(gem);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.4, 6, 12, 1, true), new THREE.MeshBasicMaterial({ color: "#ffd77a", transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 3; g.add(beam);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: "#ffd77a", transparent: true, opacity: 0.7, depthWrite: false }));
    glow.scale.set(1.4, 1.4, 1); glow.position.y = 2.4; g.add(glow);
    g.visible = false; return g;
  }

  // ---------------- menus ----------------
  private showTitle() {
    this.state = "title";
    this.ui.showHud(false); this.ui.hideDialog(); this.ui.hideCard(); this.ui.closeModal();
    this.input.setTouchVisible(false);
    const has = !!this.save.load()?.chapter;
    this.ui.title(this.data.config.art?.cover, [
      { label: has ? "Continue" : "Begin the story", action: () => (has ? this.continueGame() : this.newGame()) },
      ...(has ? [{ label: "New game", action: () => this.newGame() }] : []),
      { label: "Chapters", action: () => this.chapterSelect() },
      { label: "Settings", action: () => this.openSettings(() => this.showTitle()) },
      { label: "Credits", action: () => this.ui.credits(() => this.showTitle()) },
    ]);
  }
  private chapterSelect() {
    const sv = this.save.load();
    const reached = sv ? Math.max(0, this.data.story.chapters.findIndex((c) => c.id === sv.chapter)) : 0;
    this.ui.openModal(`<h2>Chapters</h2><p class="vgk-small">Replay any chapter you have reached.</p>`,
      [...this.data.story.chapters.map((c, i) => ({ label: `${c.number}. ${c.title}`, disabled: i > reached && !/[?&]test=1/.test(location.search), action: () => { this.ui.closeModal(); this.ui.clearScreens(); this.startChapter(i); } })),
        { label: "Back", action: () => { this.ui.closeModal(); this.showTitle(); } }], () => { this.ui.closeModal(); this.showTitle(); });
  }
  private openSettings(back: () => void) {
    this.ui.settings({ ...this.settings }, (s) => { const qChanged = s.quality !== this.settings.quality; this.settings = s; this.save.saveSettings(s); this.applyQuality(); if (qChanged) this.ui.toast("Graphics updated."); }, back);
  }
  private newGame() {
    this.save.clear(); this.flags = {}; this.played = 0; this.ui.clearScreens();
    const start = this.data.config.startChapter ? Math.max(0, this.data.story.chapters.findIndex((c) => c.id === this.data.config.startChapter)) : 0;
    this.startChapter(start);
  }
  private continueGame() {
    const s = this.save.load(); if (!s) return this.newGame();
    this.flags = s.flags ?? {}; this.played = s.playedSeconds ?? 0; this.ui.clearScreens();
    const i = Math.max(0, this.data.story.chapters.findIndex((c) => c.id === s.chapter));
    this.startChapter(i, s.step, s.player);
  }
  private pause() {
    if (this.state !== "play") return;
    this.state = "modal"; this.input.setTouchVisible(false);
    const ch = this.chapter;
    const resume = () => { this.ui.closeModal(); this.state = "play"; this.input.setTouchVisible(true); };
    this.ui.openModal(`<h2>Paused</h2><p class="vgk-small">Chapter ${ch.number} · ${ch.title}</p>`, [
      { label: "Resume", action: resume },
      { label: "Settings", action: () => this.openSettings(() => { this.state = "play"; this.pause(); }) },
      { label: "Restart chapter", action: () => { this.ui.closeModal(); this.startChapter(this.chapterI); } },
      { label: "Save and quit to title", action: () => { this.persist(); this.ui.closeModal(); this.showTitle(); } },
    ], resume);
  }

  // ---------------- story ----------------
  private get chapter(): ChapterDef { return this.data.story.chapters[this.chapterI]; }
  private startChapter(i: number, step = 0, player?: string) {
    const ch = this.data.story.chapters[i]; if (!ch) return this.finishGame();
    this.chapterI = i; this.stepI = 0; this.steps = [...ch.steps]; this.stepState = {};
    for (const a of this.actors.values()) { a.rig.root.visible = false; a.pose = "stand"; a.behavior = { type: "idle" }; }
    for (const [id, o] of this.items) { this.scene.remove(o); this.items.delete(id); }
    this.carried = null;
    for (const p of this.data.world.props) if (p.id) this.world.setVisible(p.id, !p.hidden);
    if (player && this.actors.get(player)?.def.playable) this.playerId = player; else this.playerId = this.data.story.player;
    const pl = this.actors.get(this.playerId)!;
    this.place(pl, this.spot(ch.playerAt));
    for (const c of ch.cast) { const a = this.actors.get(c.who); if (!a || c.who === this.playerId) continue; this.place(a, this.spot(c.at)); this.setBehavior(a, c.behavior ?? { type: "idle" }); }
    this.companions = (ch.companions ?? []).filter((c) => this.actors.has(c) && c !== this.playerId);
    for (const [k, c] of this.companions.entries()) { const a = this.actors.get(c)!; if (!a.rig.root.visible) this.place(a, [pl.pos.x - 1.2 - k, pl.pos.z - 1.2]); this.setBehavior(a, { type: "follow", target: this.playerId, distance: 1.6 + k * 0.9 }); }
    this.world.setTime(ch.time, this.renderer);
    this.audio.setAmbience(ch.time); this.audio.setMood(ch.mood ?? "calm");
    this.cam.yaw = pl.yaw + Math.PI; this.cam.focus = null;
    // fast-forward steps when continuing a save (applies show/place side effects)
    while (this.stepI < step && this.stepI < this.steps.length) { this.applyInstant(this.steps[this.stepI], true); this.stepI++; }
    this.state = "card"; this.ui.showHud(false); this.input.setTouchVisible(false);
    this.ui.chapterCard(ch.number, ch.title, ch.intro, this.data.config.art?.chapters?.[ch.id]);
    this.persist();
  }
  private beginPlay() {
    this.ui.hideCard(); this.state = "play"; this.ui.showHud(true); this.ui.setHelp(this.input.device); this.input.setTouchVisible(true);
    this.activateStep();
  }
  private setBehavior(a: Actor, b: NpcBehavior) {
    a.behavior = b; a.patrolI = 0;
    a.pose = b.type === "sleep" ? "sleep" : b.type === "sit" ? "sit" : "stand";
  }
  /** Steps that complete instantly. Returns true when handled. */
  private applyInstant(s: Step, silent = false): boolean {
    if (s.type === "show") { for (const p of s.props ?? []) this.world.setVisible(p, true); for (const p of s.hide ?? []) this.world.setVisible(p, false); return true; }
    if (s.type === "place") { const a = this.actors.get(s.who); if (a) { this.place(a, this.spot(s.at)); if (s.behavior) this.setBehavior(a, s.behavior); } return true; }
    if (s.type === "if") {
      const branch = this.flags[s.flag] ? s.then : s.else ?? [];
      this.steps.splice(this.stepI, 1, ...branch); this.stepI--; return true;
    }
    if (silent && (s.type === "scene" || s.type === "talk" || s.type === "interact" || s.type === "minigame" || s.type === "goto" || s.type === "sneak" || s.type === "collect")) return true;
    if (silent && s.type === "carry") { const pd = this.world.propDefs.get(s.prop); if (pd) { const o = this.world.props.get(s.prop)!; const t = this.spot(s.to); o.position.set(t[0], this.world.height(t[0], t[1]), t[1]); } return true; }
    return false;
  }
  private activateStep() {
    this.stepT = 0;
    while (this.stepI < this.steps.length && this.applyInstant(this.steps[this.stepI])) this.stepI++;
    const s = this.steps[this.stepI];
    this.stepState = {};
    if (!s) return this.endChapter();
    this.persist();
    const ch = this.chapter;
    const label = `Chapter ${ch.number} · ${ch.title}`;
    this.ui.setMeter(null); this.marker.visible = false;
    if (s.type === "scene") { this.ui.setObjective(label, ""); this.playDialogue(s.dialogue, () => this.completeStep()); return; }
    this.ui.setObjective(label, "objective" in s ? s.objective : "");
    if (s.type === "collect") for (const it of s.items) {
      const o = new THREE.Group();
      const toy = new THREE.Mesh(new THREE.IcosahedronGeometry(0.18, 0), mat("#f2c14e", { emissive: "#7a5410" })); toy.position.y = 0.5; o.add(toy);
      const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: "#ffe2a0", transparent: true, opacity: 0.75, depthWrite: false })); gl.scale.set(1.1, 1.1, 1); gl.position.y = 0.5; o.add(gl);
      const at = this.spot(it.at); o.position.set(at[0], this.world.height(at[0], at[1]), at[1]); this.scene.add(o); this.items.set(it.id, o);
    }
    if (s.type === "minigame") { this.state = "mini"; this.input.setTouchVisible(false); this.ui.showHud(false); this.mini = new Minigame(s.game, this.ui.root, this.input, this.audio); }
    if (s.type === "sneak") { this.noise = 0; this.ui.setMeter(0, "Noise"); this.audio.setMood("tense"); }
    this.audio.blip();
  }
  private completeStep() {
    const s = this.steps[this.stepI];
    if (s?.type === "minigame") { this.mini = null; this.state = "play"; this.ui.showHud(true); this.input.setTouchVisible(true); }
    if (s?.type === "sneak") { this.ui.setMeter(null); this.audio.setMood(this.chapter.mood ?? "calm"); }
    if (s?.type === "carry" && this.carried) {
      const o = this.world.props.get(this.carried)!; const t = this.spot(s.to);
      this.scene.attach(o); o.position.set(t[0], this.world.height(t[0], t[1]), t[1]); o.rotation.set(0, 0, 0); o.scale.setScalar(1); this.carried = null;
    }
    this.stepI++;
    this.audio.chime();
    this.activateStep();
  }
  private endChapter() {
    const ch = this.chapter;
    this.marker.visible = false;
    const next = () => { if (this.chapterI + 1 < this.data.story.chapters.length) this.startChapter(this.chapterI + 1); else this.finishGame(); };
    if (ch.reflection?.length) { this.state = "modal"; this.input.setTouchVisible(false); this.ui.reflection(`${ch.title}`, ch.reflection, null, next); }
    else next();
  }
  private finishGame() {
    this.state = "ending"; this.ui.showHud(false); this.input.setTouchVisible(false);
    const e = this.data.story.ending;
    const mins = Math.max(1, Math.round(this.played / 60));
    const kind = Object.entries(this.flags).filter(([, v]) => v === true).length;
    this.save.clear();
    this.ui.ending(e.title, e.lines, e.moral, `Played for ${mins} min · ${kind} choice${kind === 1 ? "" : "s"} that shaped your story.`, () => this.showTitle());
    this.audio.setMood("joy");
  }
  private persist() {
    if (this.state === "title") return;
    const d: SaveData = { chapter: this.chapter?.id, step: this.stepI, flags: this.flags, companions: this.companions, player: this.playerId, playedSeconds: this.played, savedAt: Date.now() };
    this.save.save(d);
  }

  // ---------------- dialogue ----------------
  private playDialogue(id: string, after: () => void) {
    const d = this.data.story.dialogues[id];
    if (!d) { console.warn(`[game] missing dialogue "${id}"`); after(); return; }
    this.state = "dialogue"; this.input.setTouchVisible(false); this.ui.setPrompt(null);
    this.lineQueue = [...(d.lines ?? [])]; this.pendingChoice = d.choice ?? null; this.afterDialogue = after;
    this.nextLine();
  }
  private nextLine() {
    let line = this.lineQueue.shift();
    while (line && typeof line.text !== "string") { console.error(`[game data] dialogue line without text: ${JSON.stringify(line).slice(0, 80)}`); line = this.lineQueue.shift(); }
    if (line) {
      const who = line.who === "narrator" ? null : this.actors.get(line.who === "player" ? this.playerId : line.who)?.def ?? null;
      this.ui.showLine(line, who);
      if (line.mood) this.audio.setMood(line.mood);
      this.dlgSpeaker = who ? who.id : null;
      return;
    }
    if (this.pendingChoice) {
      const c = this.pendingChoice; this.pendingChoice = null;
      this.ui.showChoices(c.prompt, c.options, (i) => {
        const o = c.options[i];
        Object.assign(this.flags, o.set ?? {});
        if (o.note) this.ui.toast(o.note, 4200);
        const next = typeof o.then === "string" ? this.data.story.dialogues[o.then] : null; // then = id of another dialogue (branch)
        this.lineQueue = next ? [...(next.lines ?? [])] : Array.isArray(o.then) ? [...o.then] : [];
        if (next?.choice) this.pendingChoice = next.choice;
        this.persist();
        this.nextLine();
      });
      return;
    }
    this.ui.hideDialog(); this.dlgSpeaker = null;
    this.state = "play"; this.input.setTouchVisible(true);
    this.audio.setMood(this.chapter.mood ?? "calm");
    const f = this.afterDialogue; this.afterDialogue = null; f?.();
  }

  // ---------------- frame ----------------
  private frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    this.fpsAvg = this.fpsAvg * 0.95 + (dt > 0 ? 1 / dt : 60) * 0.05;
    this.input.update();
    this.audio.tick();
    if (this.input.device !== this.lastDevice) { this.lastDevice = this.input.device; this.ui.setHelp(this.input.device); }
    switch (this.state) {
      case "card": if (this.input.hit("confirm") || this.input.hit("interact") || this.cardClick) this.beginPlay(); break;
      case "play": this.updatePlay(dt); break;
      case "dialogue":
        if (this.ui.pickByKey?.()) break;
        if (!this.ui.choosing && (this.input.hit("confirm") || this.input.hit("interact") || this.dlgClick)) { if (!this.ui.typing.done) this.ui.finishTyping(); else this.nextLine(); }
        break;
      case "mini": if (this.mini) { this.mini.update(dt); if (this.mini.done) this.completeStep(); } break;
    }
    this.cardClick = false; this.dlgClick = false;
    if (this.state === "play" || this.state === "dialogue" || this.state === "mini") this.played += dt;
    this.updateActors(dt);
    this.updateCamera(dt);
    this.world.tick(t);
    this.world.follow(this.actors.get(this.playerId)!.pos);
    this.marker.rotation.y += dt * 1.5;
    (this.marker.children[0] as THREE.Mesh).position.y = 2.4 + Math.sin(t * 2.4) * 0.12;
    this.ui.tick(dt);
    this.ui.setFps(this.settings.showFps ? this.fpsAvg : null);
    this.renderer.render(this.scene, this.camera);
    this.input.endFrame();
  }
  private lastDevice = "";
  private cardClick = false;
  private dlgClick = false;

  private updatePlay(dt: number) {
    if (this.input.hit("pause")) { this.pause(); return; }
    if (this.input.hit("camera")) { this.cam.first = !this.cam.first; this.ui.toast(this.cam.first ? "First-person view" : "Third-person view", 1400); }
    if (this.input.hit("switch")) this.switchCharacter();
    const p = this.actors.get(this.playerId)!;
    // movement relative to camera
    const sneak = this.input.sneak, sprint = this.input.sprint && !sneak;
    const speed = sneak ? 1.5 : sprint ? 5.2 : 3.1;
    const mx = this.input.move.x, my = this.input.move.y;
    const fwd = new THREE.Vector3(-Math.sin(this.cam.yaw), 0, -Math.cos(this.cam.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const dir = fwd.multiplyScalar(my).add(right.multiplyScalar(mx));
    const moving = dir.lengthSq() > 0.01;
    const target = moving ? speed * Math.min(1, dir.length()) : 0;
    p.speed = damp(p.speed, target, 10, dt);
    if (moving) { dir.normalize(); p.yaw = angleLerp(p.yaw, Math.atan2(dir.x, dir.z), 1 - Math.exp(-12 * dt)); }
    if (p.speed > 0.05) {
      const v = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw)).multiplyScalar(p.speed * dt);
      p.pos.add(v);
      this.world.resolve(p.pos, 0.32);
      for (const a of this.actors.values()) if (a !== p && a.rig.root.visible && a.pose !== "sleep") { const d = p.pos.distanceTo(a.pos); if (d < 0.6 && d > 0) p.pos.sub(a.pos).setLength(0.6).add(a.pos); }
      p.pos.y = this.world.height(p.pos.x, p.pos.z);
      this.stepT += dt * p.speed;
      if (this.stepT > 1.1) { this.stepT = 0; this.audio.step_(sneak); }
    }
    p.pose = this.carried ? "carry" : sneak ? "crouch" : "stand";
    this.updateZone(p);
    this.updateStep(dt, p, moving, sprint, sneak);
  }

  private updateZone(p: Actor) {
    for (const z of this.data.world.zones ?? []) {
      if (Math.hypot(p.pos.x - z.at[0], p.pos.z - z.at[1]) < z.radius) {
        if (this.lastZone !== z.id) { this.lastZone = z.id; if (!this.zonesSeen.has(z.id)) { this.zonesSeen.add(z.id); this.ui.showZone(z.name); } }
        return;
      }
    }
    this.lastZone = "";
  }

  private near(p: Actor, at: Vec2 | THREE.Vector3, r: number) {
    const x = at instanceof THREE.Vector3 ? at.x : at[0], z = at instanceof THREE.Vector3 ? at.z : at[1];
    return Math.hypot(p.pos.x - x, p.pos.z - z) < r;
  }
  private showMarker(at: Vec2 | THREE.Vector3, h = 0) {
    const x = at instanceof THREE.Vector3 ? at.x : at[0], z = at instanceof THREE.Vector3 ? at.z : at[1];
    this.marker.visible = true; this.marker.position.set(x, this.world.height(x, z) + h, z);
  }

  private updateStep(dt: number, p: Actor, moving: boolean, sprint: boolean, sneak: boolean) {
    const s = this.steps[this.stepI];
    let prompt: string | null = null;
    const act = this.input.hit("interact");
    if (!s) return;
    switch (s.type) {
      case "talk": {
        const a = this.actors.get(s.to); if (!a) { this.completeStep(); return; }
        this.showMarker(a.pos, a.rig.height - 1.2);
        if (this.near(p, a.pos, 2.4)) { prompt = `Talk to ${a.def.name}`; if (act) { this.faceEachOther(p, a); this.playDialogue(s.dialogue, () => this.completeStep()); } }
        break;
      }
      case "goto": {
        const at = this.spot(s.at); this.showMarker(at);
        if (this.near(p, at, s.radius ?? 2.2)) this.completeStep();
        break;
      }
      case "interact": {
        const o = this.world.props.get(s.prop); const sp = this.spot(s.prop); const at = o ? o.position : new THREE.Vector3(sp[0], 0, sp[1]);
        if (o && !o.visible) o.visible = true;
        this.showMarker(at);
        if (this.near(p, at, 2.2)) { prompt = s.verb ?? "Look"; if (act) { if (s.dialogue) this.playDialogue(s.dialogue, () => this.completeStep()); else this.completeStep(); } }
        break;
      }
      case "collect": {
        let left = 0; let nearest: THREE.Object3D | null = null; let nd = 1e9;
        for (const it of s.items) {
          const o = this.items.get(it.id); if (!o || !o.visible) continue; left++;
          o.rotation.y += dt * 2;
          const d = Math.hypot(p.pos.x - o.position.x, p.pos.z - o.position.z);
          if (d < nd) { nd = d; nearest = o; }
          if (d < 1.2) { o.visible = false; left--; this.audio.chime(); this.ui.toast(`Found: ${it.name}`, 1800); }
        }
        if (nearest && left > 0) this.showMarker(nearest.position);
        this.ui.setObjective(`Chapter ${this.chapter.number} · ${this.chapter.title}`, `${s.objective} (${s.items.length - left}/${s.items.length})`);
        if (left === 0) this.completeStep();
        break;
      }
      case "sneak": {
        const at = this.spot(s.to); this.showMarker(at);
        const sleeper = this.actors.get(s.sleeper);
        const limit = s.noiseLimit ?? 1;
        const gain = !moving ? -0.35 : sneak ? 0.02 : sprint ? 0.55 : 0.22;
        const closeness = sleeper ? clamp(1 - p.pos.distanceTo(sleeper.pos) / 10, 0, 1) : 0.5;
        this.noise = clamp(this.noise + gain * dt * (0.5 + closeness), 0, limit);
        if (this.noise >= limit * 0.98 && this.stirT <= 0) {
          this.stirT = 2.2; this.audio.heartbeat();
          this.ui.toast(sleeper ? `${sleeper.def.name} stirs in his sleep… stand still.` : "Too loud… stand still.", 2200);
          if (sleeper) sleeper.yaw += 0.6;
        }
        if (this.stirT > 0) { this.stirT -= dt; if (moving) this.stirT = Math.max(this.stirT, 0.6); }
        if (Math.random() < dt * (0.6 + this.noise * 1.4)) this.audio.heartbeat();
        this.ui.setMeter(this.noise / limit, this.stirT > 0 ? "Freeze…" : "Noise");
        if (this.near(p, at, 1.6)) { prompt = this.stirT > 0 ? "Wait…" : "Take it"; if (act && this.stirT <= 0) this.completeStep(); }
        break;
      }
      case "carry": {
        const o = this.world.props.get(s.prop);
        if (!this.carried) {
          if (!o) { this.completeStep(); return; }
          this.showMarker(o.position);
          if (this.near(p, o.position, 1.8)) { prompt = "Pick up"; if (act) { this.carried = s.prop; p.rig.body.attach(o); o.position.set(0, 0.95, 0.35); o.rotation.set(0, 0, 0); o.scale.setScalar(0.75); this.audio.blip(); } }
        } else {
          const t = this.spot(s.to); this.showMarker(t);
          if (this.near(p, t, 1.8)) { prompt = "Put it down"; if (act) this.completeStep(); }
        }
        break;
      }
      case "minigame": break;
    }
    // ambient chats with NPCs who have an "idle:<id>" dialogue
    if (!prompt) {
      for (const a of this.actors.values()) {
        if (a === p || !a.rig.root.visible || a.pose === "sleep") continue;
        const idle = this.data.story.dialogues[`idle:${a.def.id}`];
        if (idle && this.near(p, a.pos, 2)) { prompt = `Talk to ${a.def.name}`; if (act) { this.faceEachOther(p, a); this.playDialogue(`idle:${a.def.id}`, () => {}); } break; }
      }
    }
    this.ui.setPrompt(prompt);
  }

  private faceEachOther(p: Actor, a: Actor) {
    p.yaw = Math.atan2(a.pos.x - p.pos.x, a.pos.z - p.pos.z);
    if (a.pose !== "sleep" && a.pose !== "sit") a.yaw = Math.atan2(p.pos.x - a.pos.x, p.pos.z - a.pos.z);
    this.cam.focus = a.pos.clone().add(p.pos).multiplyScalar(0.5);
  }

  private switchCharacter() {
    const list = [this.data.story.player, ...this.companions].filter((id) => this.actors.get(id)?.def.playable && this.actors.get(id)!.rig.root.visible);
    if (list.length < 2) { this.ui.toast("No friend to switch to here.", 1500); return; }
    const i = list.indexOf(this.playerId);
    const next = list[(i + 1) % list.length];
    const prev = this.playerId;
    this.playerId = next;
    this.companions = [...new Set([...this.companions.filter((c) => c !== next), prev])];
    this.companions.forEach((c, k) => this.setBehavior(this.actors.get(c)!, { type: "follow", target: next, distance: 1.6 + k * 0.9 }));
    this.ui.toast(`Now playing as ${this.actors.get(next)!.def.name}`, 1600);
  }

  private updateActors(dt: number) {
    for (const a of this.actors.values()) {
      if (!a.rig.root.visible) continue;
      a.t += dt;
      if (a.def.id !== this.playerId) this.npcThink(a, dt);
      a.pos.y = this.world.height(a.pos.x, a.pos.z);
      a.rig.root.position.copy(a.pos);
      a.rig.root.rotation.y = a.yaw;
      const talking = this.state === "dialogue" && this.dlgSpeaker === a.def.id;
      animate(a.rig, dt, a.speed, a.pose === "stand" && talking && Math.sin(a.t * 0.7) > 0.6 ? "wave" : a.pose);
      if (talking) a.rig.head.rotation.y = Math.sin(a.t * 2) * 0.08;
      a.rig.root.visible = !(this.cam.first && a.def.id === this.playerId && this.state === "play");
      if (this.cam.first && a.def.id === this.playerId && this.state !== "play") a.rig.root.visible = true;
    }
  }
  private npcThink(a: Actor, dt: number) {
    const b = a.behavior; let tx: number | null = null, tz: number | null = null, sp = 0;
    if (this.state === "dialogue") { a.speed = damp(a.speed, 0, 8, dt); return; }
    if (b.type === "follow") {
      const t = this.actors.get(b.target); if (!t) return;
      const d = a.pos.distanceTo(t.pos), want = b.distance ?? 1.8;
      if (d > want) { tx = t.pos.x; tz = t.pos.z; sp = d > want + 4 ? 5 : d > want + 1 ? 3.4 : 2; }
      if (d > 25) { a.pos.copy(t.pos).add(new THREE.Vector3(-1, 0, -1)); }
      a.pose = this.input.sneak && t.def.id === this.playerId ? "crouch" : "stand";
    } else if (b.type === "patrol" && b.path.length) {
      const pt = b.path[a.patrolI % b.path.length];
      if (Math.hypot(a.pos.x - pt[0], a.pos.z - pt[1]) < 0.5) { a.t = -(b.pauseAt ?? 2); a.patrolI++; }
      else if (a.t > 0) { tx = pt[0]; tz = pt[1]; sp = b.speed ?? 1.1; }
    } else if (b.type === "wander") {
      if (!a.target || a.pos.distanceTo(a.target) < 0.4 || a.t > 8) { const ang = Math.random() * 6.28; a.target = new THREE.Vector3(a.pos.x + Math.cos(ang) * b.radius * 0.5, 0, a.pos.z + Math.sin(ang) * b.radius * 0.5); a.t = 0; }
      if (a.t > 2) { tx = a.target.x; tz = a.target.z; sp = 0.9; }
    }
    if (tx !== null && tz !== null) {
      const dx = tx - a.pos.x, dz = tz - a.pos.z, l = Math.hypot(dx, dz) || 1;
      a.yaw = angleLerp(a.yaw, Math.atan2(dx, dz), 1 - Math.exp(-6 * dt));
      a.speed = damp(a.speed, sp, 6, dt);
      a.pos.x += (dx / l) * a.speed * dt; a.pos.z += (dz / l) * a.speed * dt;
      this.world.resolve(a.pos, 0.3);
    } else a.speed = damp(a.speed, 0, 6, dt);
  }

  private updateCamera(dt: number) {
    const p = this.actors.get(this.playerId)!;
    const sens = this.settings.sensitivity * 0.0042;
    this.cam.yaw -= this.input.look.x * sens;
    this.cam.pitch = clamp(this.cam.pitch + this.input.look.y * sens * (this.settings.invertY ? -1 : 1), this.cam.first ? -1.2 : -0.25, 1.25);
    this.cam.dist = clamp(this.cam.dist + this.input.zoom * 0.6, 2.2, 11);
    if (this.state === "title") {
      const t = this.clock.elapsedTime * 0.05;
      this.camera.position.set(p.pos.x + Math.sin(t) * 14, p.pos.y + 6, p.pos.z + Math.cos(t) * 14);
      this.camera.lookAt(p.pos.x, p.pos.y + 1.5, p.pos.z); return;
    }
    const head = new THREE.Vector3(p.pos.x, p.pos.y + p.rig.height * 0.92, p.pos.z);
    if (this.state === "dialogue" && this.cam.focus) {
      const f = this.cam.focus; const side = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
      const want = new THREE.Vector3(f.x, f.y + 1.6, f.z).add(side.multiplyScalar(3.2)).add(new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw)).multiplyScalar(-1.4));
      this.camPos.lerp(want, 1 - Math.exp(-4 * dt)); this.camTarget.lerp(new THREE.Vector3(f.x, f.y + 1.2, f.z), 1 - Math.exp(-4 * dt));
    } else if (this.cam.first) {
      this.camPos.copy(head).add(new THREE.Vector3(Math.sin(p.yaw) * 0.15, 0.05, Math.cos(p.yaw) * 0.15));
      p.yaw = this.cam.yaw + Math.PI;
      const look = new THREE.Vector3(-Math.sin(this.cam.yaw) * Math.cos(this.cam.pitch), -Math.sin(this.cam.pitch), -Math.cos(this.cam.yaw) * Math.cos(this.cam.pitch));
      this.camTarget.copy(this.camPos).add(look);
    } else {
      if (this.state !== "dialogue") this.cam.focus = null;
      const off = new THREE.Vector3(Math.sin(this.cam.yaw) * Math.cos(this.cam.pitch), Math.sin(this.cam.pitch), Math.cos(this.cam.yaw) * Math.cos(this.cam.pitch));
      let dist = this.cam.dist;
      // keep the camera out of houses and walls
      for (let k = 1; k <= 10; k++) {
        const q = head.clone().addScaledVector(off, (dist * k) / 10);
        const probe = q.clone(); this.world.resolve(probe, 0.2);
        if (probe.distanceToSquared(q) > 1e-4 && q.y < this.world.height(q.x, q.z) + 5) { dist = Math.max(1.2, (dist * (k - 1)) / 10); break; }
      }
      const want = head.clone().addScaledVector(off, dist);
      want.y = Math.max(want.y, this.world.height(want.x, want.z) + 0.4);
      this.camPos.lerp(want, 1 - Math.exp(-14 * dt));
      this.camTarget.lerp(head, 1 - Math.exp(-18 * dt));
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
    this.world.fillFrom(this.camPos, this.camTarget);
  }

  // ---------------- test API (only with ?test=1) ----------------
  private installTestApi() {
    this.renderer.domElement.addEventListener("click", () => { if (this.state === "card") this.cardClick = true; });
    this.ui.root.addEventListener("click", (e) => {
      if (this.state === "card" && (e.target as HTMLElement).closest(".vgk-card")) this.cardClick = true;
      if (this.state === "dialogue" && (e.target as HTMLElement).closest(".vgk-dialog") && !(e.target as HTMLElement).closest(".vgk-choice")) this.dlgClick = true;
    });
    if (!/[?&]test=1/.test(location.search)) return;
    const g = this;
    (window as unknown as Record<string, unknown>).__game = {
      get state() { return g.state; },
      get chapter() { return g.chapter?.id; },
      get chapterIndex() { return g.chapterI; },
      get step() { return g.stepI; },
      get stepType() { return g.steps[g.stepI]?.type ?? null; },
      get flags() { return { ...g.flags }; },
      get fps() { return g.fpsAvg; },
      get render() { const r = g.renderer.info.render; return { calls: r.calls, triangles: r.triangles }; },
      get player() { const p = g.actors.get(g.playerId)!; return { id: g.playerId, x: p.pos.x, z: p.pos.z, yaw: p.yaw }; },
      get camera() { return { yaw: g.cam.yaw, pitch: g.cam.pitch, dist: g.cam.dist, first: g.cam.first }; },
      perf: () => { const t0 = performance.now(); g.renderer.render(g.scene, g.camera); const t1 = performance.now(); g.updateCamera(0.016); g.updateActors(0.016); const t2 = performance.now(); g.ui.tick(0.016); const t3 = performance.now(); return { render: t1 - t0, sim: t2 - t1, ui: t3 - t2 }; },
      chapters: () => g.data.story.chapters.map((c) => c.id),
      newGame: () => g.newGame(),
      begin: () => { if (g.state === "card") g.beginPlay(); },
      startChapter: (i: number) => { g.ui.clearScreens(); g.ui.closeModal(); g.startChapter(i); },
      press: (a: Parameters<Input["press"]>[0]) => g.input.press(a),
      /** Move the player next to the current objective. */
      toObjective: () => {
        const s = g.steps[g.stepI]; const p = g.actors.get(g.playerId)!; if (!s) return;
        let at: Vec2 | null = null;
        if (s.type === "talk") { const a = g.actors.get(s.to); if (a) at = [a.pos.x + 1.2, a.pos.z + 0.4]; }
        if (s.type === "goto" || s.type === "sneak") at = g.spot(s.type === "goto" ? s.at : s.to);
        if (s.type === "interact") { const o = g.world.props.get(s.prop); at = o ? [o.position.x + 1, o.position.z] : g.spot(s.prop); }
        if (s.type === "carry") { const o = g.world.props.get(s.prop); at = g.carried ? g.spot(s.to) : o ? [o.position.x + 0.8, o.position.z] : null; }
        if (s.type === "collect") { const it = s.items.find((i) => g.items.get(i.id)?.visible); if (it) at = g.spot(it.at); }
        if (at) { p.pos.set(at[0], g.world.height(at[0], at[1]), at[1]); }
      },
      /** Finish whatever is on screen: dialogue lines, choices (first option or index), minigames. */
      advance: (choice = 0) => {
        if (g.state === "card") { g.beginPlay(); return "card"; }
        if (g.state === "dialogue") { if (g.ui.choosing) { const c = g.ui as unknown as { choiceList: { items: { action: () => void }[] } }; c.choiceList.items[Math.min(choice, c.choiceList.items.length - 1)].action(); return "choice"; } g.ui.finishTyping(); g.nextLine(); return "line"; }
        if (g.state === "mini") { g.mini?.complete(); return "mini"; }
        if (g.state === "modal") { const b = g.ui.root.querySelector<HTMLButtonElement>(".vgk-modal .vgk-item"); b?.click(); return "modal"; }
        if (g.state === "play") { g.noise = 0; g.stirT = 0; g.input.press("interact"); return "interact"; }
        return g.state;
      },
    };
  }
}

function slug(s: string) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "game"; }
export function boot(data: GameData) {
  const app = document.getElementById("app") ?? document.body.appendChild(el("div"));
  app.id = "app";
  const problems = validate(data);
  for (const p of problems) console.error(`[game data] ${p}`);
  try { return new Game(app, data); } catch (e) {
    const webgl = !!document.createElement("canvas").getContext("webgl2");
    app.innerHTML = `<div class="vgk-loading">${webgl ? "The game data has a problem" : "This game needs WebGL"}. ${e instanceof Error ? e.message : ""}</div>`; throw e;
  }
}
export { DEFAULT_SETTINGS };
