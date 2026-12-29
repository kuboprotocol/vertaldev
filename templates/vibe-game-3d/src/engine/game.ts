// Vertal Game Kit 3D · game loop, camera, player, NPCs and the story runner (engine file, do not edit).
import * as THREE from "three";
import { companionLagIssue, handMeetIssue, HAND_MEET_LIMIT, headTiltIssue, HEAD_TILT_LIMIT, swingIssue, playSilentIssue, propClipIssue, frozenIssue, friendMissingIssue, overlapIssue, checkFrame, clipIssue, Director, frameContext, missingSpeakerIssue, mouthIssue, perfIssue, PERF_BUDGET, type QaActor, type QaIssue } from "./director";
import { Atmosphere } from "./atmosphere";
import { Audio, type Bed, type Surface } from "./audio";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { BokehPass } from "three/examples/jsm/postprocessing/BokehPass.js";
import type { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { buildWater, GRADES, gradePass, HDRI_INTENSITY, hdriEnvironment, tickGrade, type Water } from "./cinematic";
import { animateSkinned, dressRig, loadHumanoidLibrary, retargetGesture } from "./humanoid";
import { LIBRARY_LICENSES } from "./library";
import { applyGeneratedTextures, pbr } from "./textures";
import { animate, buildCharacter, mat, meetDistance, meetPoint, palmAt, portraitOf, reachArm, setExpression, uprightHead, type Rig } from "./characters";
import { seatRider, SWING, swingQa, type SwingBody } from "./swing";
import { arguePhase, busy, gesture, GESTURES, lifeOf, live, reaction, readLine, settle } from "./life";
import { playtest } from "./playtest";
import { lang as uiLang } from "./i18n";
import { actionsFor, actLabel, ACT_ICON, BallBody, bondOf, Bubble, followSlot, followSpeed, handOf, PLAY_CSS, reactionText, REACTIONS, Rope, type PlayAct } from "./play";
import { BINDABLE, DEFAULT_KEYS, DEFAULT_PAD, Input, keyName, padName, type Bindable } from "./input";
import { OPEN_DYSLEXIC_LICENSE, useDyslexicFont } from "./fonts";
import { Minigame } from "./minigames";
import { setLang, t as tr } from "./i18n";
import { Online, type BoardRow } from "./online";
import { DEFAULT_SETTINGS, Save, type SaveData, type Settings } from "./save";
import { CSS } from "./styles";
import type { ChapterDef, CharacterDef, DialogueDef, Emotion, Gesture, GameAssets, GameConfig, Line, NpcBehavior, Step, StoryDef, Vec2, WorldDef } from "./types";
import { UI } from "./ui";
import { angleLerp, clamp, damp, el, lineKey } from "./util";
import { beamAlpha, glowTex, World } from "./world";
import { basePixelRatio, deviceInfo, DynamicResolution, type DeviceInfo } from "./quality";
import { gradeFor, setRimTime, shadeCharacter, type GradingStyle } from "./shading";
import { Ambient, contactShadow } from "./environment";
import { validate } from "./validate";
import { bagIcon, directionWord, hintFor, lookables, MARKER_COLORS, PHOTO_FILTERS, photoFilter, photoName, photoWithFilter, storyPropIds, type Lookable } from "./comfort";
export { VGK_VERSION } from "./version";

type State = "title" | "card" | "play" | "dialogue" | "mini" | "modal" | "ending" | "fade" | "photo";

interface Actor { def: CharacterDef; rig: Rig; pos: THREE.Vector3; yaw: number; speed: number; behavior: NpcBehavior; pose: "stand" | "sit" | "sleep" | "crouch" | "carry" | "wave" | "swing"; t: number; patrolI: number; target?: THREE.Vector3; lens?: boolean; blob?: THREE.Mesh; /** v3.7 walk-in: a far speaker walks up to the player for the talk, then goes back */ approach?: { to: THREE.Vector3; home: THREE.Vector3; t: number; done: boolean; back: boolean; /** v3.8: a listener stepping out of a doorway (no camera change on arrival) */ side?: boolean; /** v3.9: brought in from far away (> 30 m): where they really stand, restored out of sight afterwards */ farHome?: THREE.Vector3 }; /** v3.8.1 walking around solids: the path being followed, where it leads, and the stuck watch */ nav?: { to: THREE.Vector3; pts: [number, number][]; t: number; stuck: number; last: THREE.Vector3 }; /** v3.9 face LOD */ faceFar?: boolean; faceParts?: THREE.Object3D[]; /** v3.9: brought in by a `place` step; checked once more when their talk starts */ joined?: boolean; /** v4.0 social: where the group wants them, how fast, whom they face, seconds of silent chat left, their group */ goal?: THREE.Vector3 | null; goalSp?: number; faceTo?: THREE.Vector3 | null; chat?: number; group?: Group; /** v4.1: lift from a jump (rope) this frame; seconds left answering the player (their game waits) */ hop?: number; reactT?: number; /** v4.2: the swing they ride; head roll this frame (rad, before / after the upright clamp) */ ride?: SwingBody; headRaw?: number; headRoll?: number; /** v4.3 hand-meet: the friend whose palm this high-five meets, seconds left */ meet?: { with: Actor; t: number } }
/** v4.0: people doing something together (play / chat / friendly argument). */
interface Group { kind: "ball" | "tag" | "jumprope" | "hideseek" | "clap" | "chat" | "argue" | "swing"; /** v4.2 the swing they take turns on */ sw?: SwingBody; offer?: number; members: Actor[]; anchor: THREE.Vector3; t: number; next: number; turn: number; dir: number; ball?: THREE.Mesh; fly?: { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; apex: number; to_i: number } | null; holder: number; seeker: number; found: number; hide: THREE.Vector3[]; makeUp: "highfive" | "hug"; phase: string; beat: number; /** v4.1 real props + play with the player */ body?: BallBody; rope?: Rope; temp?: number; rounds?: number; toPlayer?: boolean; jumper?: number; ropeMode?: string }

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
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private gtao: GTAOPass | null = null;
  private portraits = new Map<string, string>();
  private slowT = 0;
  private camDist = 6;
  // v2.1: chapter fade, dialogue camera shot and a soft key light on faces during conversations
  private fadeT = 0;
  private fadeFn: (() => void) | null = null;
  private shot: { focus: THREE.Vector3; pos: THREE.Vector3; aim: THREE.Vector3; t: number; key: string } | null = null;
  /** v3.5 shot director: two-shot / speaker close-up / over-the-shoulder, the faces it frames, and the lens it wants. */
  private shotKind: "two" | "close" | "ots" | "three" = "two";
  /** v4.0 shot director: kid-eye-level (low, looking up at a grown-up) or looking down at a kid (high); the group a three-shot frames. */
  private shotTilt: "" | "low" | "high" = "";
  private shotGroup: Actor[] = [];
  private shotSp: string | null = null;
  private shotLs: string | null = null;
  private lastTalker: string | null = null;
  /** v4.0: who speaks in the conversation on screen (everyone else nearby keeps living). */
  private dlgWho = new Set<string>();
  private dlgLineI = 0;
  private fovWant = 0;
  /** v3.5 establishing shot at the start of a chapter (seconds left). */
  private estT = 0;
  /** v3.6.1: the next third-person camera update is a cut (chapter start after the fade), not a glide from the last place. */
  private camCut = true;
  /** v3.6.1: the establishing shot's clear direction (chosen once per chapter start). */
  private estOff: THREE.Vector3 | null = null;
  private ambient: Ambient | null = null;
  private atmo: Atmosphere | null = null;
  private faceLight!: THREE.PointLight;
  private stepFoot = 0;
  // cinematic tier (config.realism = "cinematic")
  private cinematic = false;
  private grade: ShaderPass | null = null;
  private bokeh: BokehPass | null = null;
  private water: Water | null = null;
  private stools: THREE.Object3D[] = [];
  // v3.7: device tier, dynamic resolution, grading style
  private device!: DeviceInfo;
  private dynres!: DynamicResolution;
  private grading: GradingStyle = "storybook";
  private materialShine = false; // v3.7: cloth sheen + hair highlight only when the game opts in
  // v3.8 kids' comfort: hints when stuck, look-around moments, chapter recap, photo mode
  private hintT = 0;
  private hintPulse = 0;
  private looks: Lookable[] = [];
  private lookNear: Lookable | null = null;
  private lookT = 0;
  private noticed = new Set<string>();
  private noticedCh = 0;
  private picked = new Set<string>();
  private chChoices: string[] = [];
  private chPlayed = 0;
  private photo = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, n: 0, prev: "play" as State, filter: "none" };

  constructor(private app: HTMLElement, private data: GameData) {
    const style = document.createElement("style"); style.textContent = CSS; document.head.appendChild(style);
    if (!document.querySelector("[data-vgk-fonts]") && navigator.onLine !== false) {
      const f = document.createElement("link"); f.rel = "stylesheet"; f.dataset.vgkFonts = "1";
      f.href = "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,800;1,9..144,500;1,9..144,600&family=Nunito:wght@500;600;700;800&display=swap";
      document.head.appendChild(f);
    }
    this.save = new Save(`vgk:${slug(data.config.title)}`);
    // v3.2: interface language + online services (quiet in tests and the self-test: nothing over the network)
    setLang(data.config.lang);
    // ?test=1&online=1 → online on in the test API (live end-to-end check); the self-test never goes online
    const quiet = (/[?&](test|autoplay)=1/.test(location.search) && !/[?&]online=1/.test(location.search)) || /[?&]autoplay=1/.test(location.search) || window.name === "vgk-selftest";
    this.online = new Online(data.config, `vgk:${slug(data.config.title)}`, quiet);
    this.settings = this.save.loadSettings();
    this.cinematic = data.config.realism === "cinematic";
    // v3.7: the first preset comes from the device (phones / weak GPUs start on low, fast computers on high or cinematic);
    // config.quality pins one for every player; the player's own choice in Settings always wins; tests keep "high" unless ?tier=1
    this.device = deviceInfo(this.cinematic);
    const testing = /[?&](test|autoplay)=1/.test(location.search) || window.name === "vgk-selftest";
    const pinned = data.config.quality && data.config.quality !== "auto" ? data.config.quality : null;
    if (!this.save.hasSettings()) {
      if (pinned) this.settings.quality = pinned;
      else if (!testing || /[?&]tier=1/.test(location.search)) this.settings.quality = this.device.tier;
      else if (this.cinematic) this.settings.quality = "cinematic";
    }
    this.grading = data.config.grading ?? (this.cinematic ? "film" : "storybook");
    this.materialShine = data.config.materialShine === true;
    // v3.8: a new player's comfort defaults come from the game (hints, marker) and the device (reduced motion)
    if (!this.save.hasSettings()) {
      if (typeof data.config.hints === "number") this.settings.hints = Math.max(0, data.config.hints);
      if (data.config.markerStyle) this.settings.markerStyle = data.config.markerStyle;
      try { if (matchMedia("(prefers-reduced-motion: reduce)").matches) this.settings.reduceMotion = true; } catch { /* old browsers */ }
    }
    if (this.cinematic) data.config = { ...data.config, licenses: [...(data.config.licenses ?? []), ...LIBRARY_LICENSES] };
    const qp = new URLSearchParams(location.search).get("q"); if (qp === "low" || qp === "medium" || qp === "high" || qp === "cinematic") this.settings.quality = qp;
    this.renderer = new THREE.WebGLRenderer({ antialias: this.settings.quality !== "low", powerPreference: "high-performance", preserveDrawingBuffer: /[?&]test=1/.test(location.search) });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.shadowMap.enabled = this.settings.quality !== "low";
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.className = "vgk-canvas"; this.renderer.domElement.tabIndex = 0;
    this.dynres = new DynamicResolution((k) => { this.renderer.setPixelRatio(basePixelRatio(this.settings.quality, this.device.mobile) * k); this.composer?.setPixelRatio(this.renderer.getPixelRatio()); this.resize(); }, this.device.mobile ? 40 : 45);
    app.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, 1, 0.1, 900);
    this.input = new Input(this.renderer.domElement, app);
    this.audio.themeUrl = data.config.art?.music ?? null;
    this.ui = new UI(app, data.config, this.audio, this.input);
    this.ui.portraitFor = (id) => this.portraitFor(id);
    this.ui.textSpeed = this.settings.textSpeed;
    // v3.9: props the story shows, hides, carries or lets the player pick up keep their own meshes; the rest merge with the scenery
    const dyn = new Set<string>(); const walkSteps = (l: Step[] | undefined) => { for (const s of l ?? []) { if (s.type === "show") for (const id of [...(s.props ?? []), ...(s.hide ?? [])]) dyn.add(id); if (s.type === "carry") dyn.add(s.prop); if (s.type === "if") { walkSteps(s.then); walkSteps(s.else); } } };
    for (const c of data.story.chapters) walkSteps(c.steps);
    for (const p of data.world.props) if (p.id && (p.pickup || p.hidden)) dyn.add(p.id);
    this.world = new World(this.scene, data.world, this.settings.quality, dyn);
    this.water = buildWater(this.scene, data.world, (x, z) => this.world.height(x, z));
    this.ambient = new Ambient(this.scene, this.settings.quality, (x, z) => this.world.height(x, z));
    // v3.6: soft map edge (hedge + haze) and light shafts; world.edge = false keeps the old hard edge
    if (data.world.edge !== false) this.atmo = new Atmosphere(this.scene, data.world, this.settings.quality, (x, z) => this.world.height(x, z));
    this.ambient.collectWet(this.world.group);
    for (const w of data.world.water ?? []) this.world.colliders.push({ x: w.at[0], z: w.at[1], r: Math.min(w.size[0], w.size[1]) * 0.45, h: 0.3 });
    applyGeneratedTextures(data.config.art?.textures);
    this.playerId = data.story.player;
    for (const c of data.world.characters) this.spawn(c);
    // v3.3: stylized games also get the CC0 rigged bodies, with storybook proportions and soft painted skin
    // (config.characterModels = "storybook" keeps the procedural rig; ?chars=storybook|library to compare). Low preset / offline → procedural rig.
    const cq = new URLSearchParams(location.search).get("chars");
    const libAll = this.cinematic || (cq ? cq === "library" : data.config.characterModels !== "storybook");
    // v3.5: per-character body (CharacterDef.model) — e.g. library adults with storybook kids; ?chars= still overrides all
    const wantLib = (d: CharacterDef) => (cq ? cq === "library" : d.model ? d.model === "library" : libAll);
    if (data.world.characters.some(wantLib) && this.settings.quality !== "low") {
      if (!this.cinematic) data.config = { ...data.config, licenses: [...(data.config.licenses ?? []), ...LIBRARY_LICENSES] };
      const stylized = !this.cinematic;
      // v3.5: a thin progress bar while the character library streams in (the game is playable meanwhile)
      const bar = el("div"); bar.setAttribute("role", "progressbar"); bar.className = "vgk-loadbar";
      bar.style.cssText = "position:fixed;left:0;bottom:0;height:4px;width:0;background:linear-gradient(90deg,#f2c14e,#e8a33d);z-index:60;transition:width .3s,opacity .6s;pointer-events:none";
      app.appendChild(bar);
      THREE.DefaultLoadingManager.onProgress = (_u, done, total) => { bar.style.width = `${Math.round((done / Math.max(1, total)) * 100)}%`; bar.setAttribute("aria-valuenow", String(Math.round((done / Math.max(1, total)) * 100))); };
      const finish = () => { bar.style.width = "100%"; bar.style.opacity = "0"; setTimeout(() => bar.remove(), 900); };
      void loadHumanoidLibrary().then((ok) => { finish(); if (ok) for (const a of this.actors.values()) if (wantLib(a.def)) dressRig(a.rig, a.def, { stylized }); });
    }
    this.marker = this.buildMarker(); this.scene.add(this.marker);
    { const st = document.createElement("style"); st.textContent = PLAY_CSS; document.head.appendChild(st); this.bubble = new Bubble(this.ui.root); this.actsEl = document.createElement("div"); this.actsEl.className = "vgk-acts"; this.ui.root.appendChild(this.actsEl); } // v4.1
    // v3.8 look-around: props with the game's own `look` line, plus neutral defaults for benches, swings, signs… (config.lookAround)
    this.applyLanguage(false); // v3.9: menus + story text in the player's language (Settings → Language / the dub)
    this.buildLooks();
    this.faceLight = new THREE.PointLight("#ffd9a8", 0, 7, 1.8); this.faceLight.castShadow = false; this.scene.add(this.faceLight);
    this.applyQuality();
    addEventListener("resize", () => this.resize()); this.resize();
    const unlock = () => this.audio.unlock();
    addEventListener("pointerdown", unlock, { once: false }); addEventListener("keydown", unlock, { once: false });
    this.setTime("dusk");
    const p = this.actors.get(this.playerId);
    if (p) { const s = data.world.spots[data.story.chapters[0]?.playerAt]; if (s) this.place(p, s); }
    for (const p of playtest(data, this.world)) if (p.startsWith("note:")) console.warn(`[playtest] ${p}`); else console.error(`[playtest] ${p}`);
    this.checkSpots();
    if (data.config.debugColliders || /[?&]colliders=1/.test(location.search)) this.world.showColliders(true);
    this.showTitle();
    this.installTestApi();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ---------------- setup ----------------
  private spawn(def: CharacterDef) {
    const rig = buildCharacter(def);
    this.scene.add(rig.root);
    const a: Actor = { def, rig, pos: new THREE.Vector3(), yaw: 0, speed: 0, behavior: { type: "idle" }, pose: "stand", t: Math.random() * 10, patrolI: 0 };
    a.blob = contactShadow(); a.blob.visible = false; this.scene.add(a.blob);
    rig.root.visible = false;
    this.actors.set(def.id, a);
  }
  private place(a: Actor, at: Vec2, seated = false, joining = false) {
    a.approach = undefined;
    a.pos.set(at[0], this.world.height(at[0], at[1]), at[1]);
    if (this.world.outside(a.pos)) console.warn(`[game] ${a.def.id} was placed inside a building; moved to its door.`);
    // v3: a spot in the middle of a stall, table or wall (e.g. "street_fair" = the stall's centre) → nearest free ground around it
    const solid = (x: number, z: number) => this.world.insideAny(new THREE.Vector3(x, this.world.height(x, z) + 1, z), 0.35);
    if (!seated && solid(a.pos.x, a.pos.z)) {
      const x0 = a.pos.x, z0 = a.pos.z;
      search: for (let r = 1; r <= 8; r += 0.75) for (let k = 0; k < 12; k++) {
        const ang = k * (Math.PI / 6) + r, x = x0 + Math.cos(ang) * r, z = z0 + Math.sin(ang) * r;
        if (!solid(x, z)) { a.pos.set(x, this.world.height(x, z), z); break search; }
      }
    }
    // v2.1: two people on the same spot (e.g. Mom and Dad both "at home") stand side by side instead of inside each other
    const taken = (x: number, z: number) => [...this.actors.values()].some((o) => o !== a && o.rig.root.visible && Math.hypot(o.pos.x - x, o.pos.z - z) < 0.9);
    if (taken(a.pos.x, a.pos.z)) {
      const x0 = a.pos.x, z0 = a.pos.z;
      for (let k = 1; k <= 8; k++) {
        const ang = k * 2.4, r = 1.1 + Math.floor((k - 1) / 4) * 0.8, x = x0 + Math.cos(ang) * r, z = z0 + Math.sin(ang) * r, q = new THREE.Vector3(x, this.world.height(x, z) + 1, z);
        if (!taken(x, z) && !this.world.insideAny(q, 0.3)) { a.pos.set(x, this.world.height(x, z), z); break; }
      }
    }
    // v3.8.1: never start inside a tree, bush, fence or rock either (place() above only knew houses/stalls/tables)
    if (!seated && this.world.overlap(a.pos.x, a.pos.z, 0.25).d > 0.05) { const f = this.world.freeSpot(a.pos.x, a.pos.z, 0.32, 8); if (f) a.pos.set(f[0], this.world.height(f[0], f[1]), f[1]); }
    // v3.9: someone a `place` step brings next to a group the player is with must not stand right behind one of them (face
    // hidden / cut in the next shot): pick the nearest free point around the spot that the player can see
    if (joining && !seated) { this.unhide(a); a.joined = true; }
    a.nav = undefined;
    a.rig.root.position.copy(a.pos); a.rig.root.visible = true;
  }
  /** v3.9: is `a` hidden from the player by another person (within 0.6 m of the line, between them) or crowding someone (< 1 m)? */
  private blockedFromPlayer(a: Actor, x: number, z: number): boolean {
    const pl = this.actors.get(this.playerId); if (!pl || pl === a) return false;
    const dx = x - pl.pos.x, dz = z - pl.pos.z, L = Math.hypot(dx, dz); if (L < 0.5 || L > 20) return false;
    for (const o of this.actors.values()) {
      if (o === a || o === pl || !(o.rig.root.visible || o.lens)) continue; // lens = only hidden from this camera, still standing there
      if (Math.hypot(o.pos.x - x, o.pos.z - z) < 1.0) return true;
      const t = ((o.pos.x - pl.pos.x) * dx + (o.pos.z - pl.pos.z) * dz) / (L * L);
      if (t > 0.05 && t < 0.98 && Math.hypot(pl.pos.x + dx * t - o.pos.x, pl.pos.z + dz * t - o.pos.z) < 0.6) return true;
    }
    return false;
  }
  /** v3.9: move a newly placed person to the nearest point around their spot the player can see (no one in front of them). */
  private unhide(a: Actor) {
    if (!this.blockedFromPlayer(a, a.pos.x, a.pos.z)) return;
    const x0 = a.pos.x, z0 = a.pos.z;
    for (let r = 1.1; r <= 3.2; r += 0.5) for (let k = 0; k < 12; k++) {
      const ang = k * (Math.PI / 6) + r * 0.7, x = x0 + Math.cos(ang) * r, z = z0 + Math.sin(ang) * r;
      if (this.blockedFromPlayer(a, x, z) || this.world.insideAny(new THREE.Vector3(x, this.world.height(x, z) + 1, z), 0.3) || this.world.overlap(x, z, 0.25).d > 0.05) continue;
      a.pos.set(x, this.world.height(x, z), z); return;
    }
  }
  /** v3.8.1: story spots that sat inside a solid, moved to the nearest free ground (door side for houses). */
  private freeSpots = new Map<string, Vec2>();
  /** v3.8.1: every spot in world.spots is checked once at boot: inside a tree, house, wall, fence… → nudged out (logged). */
  private checkSpots() {
    for (const [name, v] of Object.entries(this.data.world.spots ?? {})) {
      const o = this.world.overlap(v[0], v[1], 0.3); if (o.d <= 0.05) continue;
      const f = this.world.freeSpot(v[0], v[1], 0.35, 10); if (!f) continue;
      this.freeSpots.set(name, f);
      console.warn(`[collision] spot "${name}" [${v[0]}, ${v[1]}] is inside ${o.c?.kind ?? "a prop"}${o.c?.id ? ` "${o.c.id}"` : ""}; the engine uses [${f[0].toFixed(1)}, ${f[1].toFixed(1)}] instead (better: move it there in world.spots).`);
    }
  }
  /** v3.8.1: where a player can actually stand to use a prop. A prop placed inside a house/stall/wall is reached from
   * the nearest free ground instead (else that objective could never be done by walking). Cached per prop. */
  private reachCache = new Map<string, THREE.Vector3>();
  private reachAt(key: string, at: THREE.Vector3): THREE.Vector3 {
    const c = this.reachCache.get(key); if (c && Math.hypot(c.x - at.x, c.z - at.z) < 12) return c.distanceTo(at) < 0.01 ? at : c;
    const own = this.world.overlap(at.x, at.z, 0.3);
    const f = own.d > 0.05 ? this.world.freeSpot(at.x, at.z, 0.35, 10) : null;
    if (!f || Math.hypot(f[0] - at.x, f[1] - at.z) < 1.5) { this.reachCache.set(key, at); return at; } // free ground within reach: use the prop itself
    const r = new THREE.Vector3(f[0], this.world.height(f[0], f[1]), f[1]);
    console.warn(`[collision] "${key}" sits inside ${own.c?.kind ?? "a prop"}${own.c?.id ? ` "${own.c.id}"` : ""}; the player uses it from [${f[0].toFixed(1)}, ${f[1].toFixed(1)}] (better: move it into the open).`);
    this.reachCache.set(key, r); return r;
  }
  private spot(name: string): Vec2 {
    const fs = this.freeSpots.get(name); if (fs) return fs;
    const s = this.data.world.spots[name];
    if (s) return s;
    const pd = this.world.propDefs.get(name); if (pd) return pd.at;
    const a = this.actors.get(name); if (a) return [a.pos.x, a.pos.z];
    console.warn(`[game] unknown spot "${name}"`); return [0, 0];
  }
  /** Time of day: the painted sky + lights, and (cinematic) image-based light from a real HDR sky. */
  private setTime(t: ChapterDef["time"], weather: ChapterDef["weather"] = "clear") {
    this.world.setTime(t, this.renderer);
    setRimTime(t ?? "dusk"); // v3.7 soft rim light on characters, tinted by the time of day
    // v3.5: weather (rain / mist) and the particles around the camera (dust motes, falling leaves, fireflies, rain)
    this.world.setWeather(weather ?? "clear");
    this.ambient?.set(t, weather ?? "clear");
    this.audio.setWeather(weather ?? "clear");
    this.atmo?.set(t ?? "dusk", weather ?? "clear", (this.scene.fog as THREE.Fog).color, this.world.sunPos());
    if (this.grade) tickGrade(this.grade, this.gradeLook(t), false, 10, this.cinematic);
    if (!this.cinematic || this.settings.quality === "low") return;
    void hdriEnvironment(t, this.renderer).then((env) => {
      if (!env || this.world.time !== t) return;
      this.scene.environment = env;
      (this.scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = HDRI_INTENSITY[t];
    });
  }
  /** Something to sit on: a character told to sit where there is no bench, stool, wall or swing gets a wooden stool. */
  private seat(a: Actor) {
    const near = this.data.world.props.some((p) => /^(bench|stool|wall|swing|bed|table|workbench|crate)$/.test(p.kind) && Math.hypot(p.at[0] - a.pos.x, p.at[1] - a.pos.z) < 1.4);
    if (near) return;
    const g = new THREE.Group(); const wood = pbr("wood", "#8a6440", { rough: 0.8 });
    const h = Math.max(0.3, a.rig.dims.shin + a.rig.height * 0.04 - 0.03);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 16), wood); top.position.y = h; g.add(top);
    for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, h, 6), wood); l.position.set(Math.cos(i * 2.1) * 0.13, h / 2, Math.sin(i * 2.1) * 0.13); g.add(l); }
    g.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
    // under the hips: a little behind the feet
    g.position.set(a.pos.x - Math.sin(a.yaw) * 0.12, a.pos.y, a.pos.z - Math.cos(a.yaw) * 0.12);
    this.scene.add(g); this.stools.push(g);
  }
  private resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.composer?.setSize(w, h);
  }
  /** Quality presets: low = no shadows/post; medium = soft shadows + bloom; high = + ambient occlusion, sharper shadows, 2x pixels. */
  private setupPost() {
    const q = this.settings.quality, hi = q === "high" || q === "cinematic";
    this.composer?.dispose(); this.composer = null; this.bloom = null; this.gtao = null; this.grade = null; this.bokeh = null;
    if (q === "low") return;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: hi ? 4 : 2 });
    const c = new EffectComposer(this.renderer, rt);
    c.addPass(new RenderPass(this.scene, this.camera));
    if (hi) {
      try { const ao = new GTAOPass(this.scene, this.camera, size.x, size.y); ao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 12 }); ao.blendIntensity = 0.85; this.aoSkipFx(ao); c.addPass(ao); this.gtao = ao; } catch { /* AO is optional */ }
    }
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.42, 0.55, 0.82);
    c.addPass(this.bloom);
    // v3.7: gentle depth of field on dialogue close-ups for every game on high (cinematic: the whole conversation)
    if (hi && !this.settings.reduceMotion) { try { this.bokeh = new BokehPass(this.scene, this.camera, { focus: 4, aperture: q === "cinematic" ? 0.0016 : 0.0011, maxblur: q === "cinematic" ? 0.006 : 0.0045 }); this.bokeh.enabled = false; c.addPass(this.bokeh); } catch { /* depth of field is optional */ } }
    c.addPass(new OutputPass());
    // v3.7: colour grading for every game from medium up (time of day + chapter mood; config.grading = "none" turns it off)
    if (this.grading !== "none") { this.grade = gradePass(); tickGrade(this.grade, this.gradeLook(this.world?.time ?? "dusk"), false, 10, this.cinematic); c.addPass(this.grade); }
    c.setPixelRatio(this.renderer.getPixelRatio()); c.setSize(innerWidth, innerHeight);
    this.composer = c;
  }
  /** v3.7: the grade for this time of day, nudged by the chapter's mood (ChapterDef.grade wins), in the game's grading style. */
  private gradeLook(t: ChapterDef["time"]) { return gradeFor(GRADES[t ?? "dusk"] ?? GRADES.dusk, this.chapter?.grade ?? this.chapter?.mood, this.grading); }
  private portraitFor(id: string): string | undefined {
    if (this.portraits.has(id)) return this.portraits.get(id);
    const a = this.actors.get(id); if (!a) return undefined;
    try { const url = portraitOf(this.renderer, a.def, "#e9dcc3"); this.portraits.set(id, url); return url; } catch { return undefined; }
  }
  private applyQuality() {
    const q = this.settings.quality;
    this.renderer.setPixelRatio(basePixelRatio(q, this.device.mobile) * (this.dynres?.scale ?? 1));
    this.renderer.shadowMap.enabled = q !== "low";
    this.setupPost();
    for (const a of this.actors.values()) shadeCharacter(a.rig.root, q, this.shine()); // v3.7 skin / cloth / hair shading (medium and up); v3.8 Settings toggle
    this.camera.fov = this.settings.fov; this.camera.updateProjectionMatrix();
    this.audio.setVolumes(this.settings);
    this.ui.textSpeed = this.settings.textSpeed;
    this.ui.applyText(this.settings);
    if ((this.settings.font ?? (this.settings.easyFont ? "easy" : "standard")) === "dyslexic") useDyslexicFont(); // v3.9 bundled OpenDyslexic
    this.input.setBindings(this.settings.keys, this.settings.pad); // v3.9 the player's controls
    this.input.setLayout(this.settings.touchLayout ?? "two"); // v3.8 one-handed touch
    this.styleMarker(); // v3.8 golden or colour-blind-safe marker
  }
  /** v3.8: cloth + hair shine = the player's Settings choice, else the game's config.materialShine. */
  private shine() { return this.settings.shine ?? this.materialShine; }
  /** v3.8: golden light (default) or high-visibility sky blue + white with a dark ground ring (colour-blind safe). */
  private styleMarker() {
    const c = MARKER_COLORS[this.settings.markerStyle === "contrast" ? "contrast" : "gold"];
    const [gem, beam, glow, ring] = this.marker.children as [THREE.Mesh, THREE.Mesh, THREE.Sprite, THREE.Mesh];
    (gem.material as THREE.MeshBasicMaterial).color.set(c.gem); (beam.material as THREE.MeshBasicMaterial).color.set(c.beam);
    (glow.material as THREE.SpriteMaterial).color.set(c.glow); (ring.material as THREE.MeshBasicMaterial).color.set(c.ring);
    ring.visible = this.settings.markerStyle === "contrast";
    gem.scale.setScalar(this.settings.markerStyle === "contrast" ? 1.35 : 1);
    this.markerBeam = c.beamOpacity;
  }
  /**
   * v4.2.1: see-through effects (the objective light column, light shafts, haze, glow, blob shadows: transparent, no depth
   * write, meshes and sprites) are left out of the ambient-occlusion pass. GTAO drew them into its depth/normal buffer as solids,
   * so each one cast a dark AO band along its silhouette — the "translucent pillar" with dark slabs at its sides, and a dark
   * square round the marker's glow sprite.
   */
  private aoSkipFx(ao: GTAOPass) {
    const pass = ao as unknown as { overrideVisibility: () => void };
    const base = pass.overrideVisibility.bind(ao);
    pass.overrideVisibility = () => {
      base();
      this.scene.traverse((o) => { const m = (o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite ? (o as THREE.Mesh).material : null; if (m && !Array.isArray(m) && m.transparent && !m.depthWrite) o.visible = false; });
    };
  }
  private markerBeam = 0.12;
  private buildMarker() {
    const g = new THREE.Group();
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: "#ffd77a" }));
    gem.position.y = 2.4; g.add(gem);
    // v4.2.1: a softer, narrower column whose alpha fades in from the ground and out toward the top (no hard ring at its foot)
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.28, 6, 12, 1, true), new THREE.MeshBasicMaterial({ color: "#ffd77a", transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, alphaMap: beamAlpha() }));
    beam.position.y = 3; g.add(beam);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: "#ffd77a", transparent: true, opacity: 0.7, depthWrite: false }));
    glow.scale.set(1.4, 1.4, 1); glow.position.y = 2.4; g.add(glow);
    // v3.8: a ground ring (high-visibility marker only): shape as well as colour, readable for colour-blind players
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.78, 40), new THREE.MeshBasicMaterial({ color: "#0b3d91", transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; ring.visible = false; g.add(ring);
    g.visible = false; return g;
  }

  // ---------------- v3.9 language ----------------
  private buildLooks() {
    const used = new Set<string>(); for (const c of this.data.story.chapters) storyPropIds(c.steps ?? [], used);
    this.looks = lookables(this.data.world.props, used, this.data.config.lookAround !== false, (x, z) => this.world.height(x, z));
  }
  /** The interface language right now: Settings → Language, else the dub the player picked, else the story's language. */
  private uiLangCode(): string { return this.settings.uiLang || this.settings.dub || this.data.config.lang || "en"; }
  /** Original (story-language) text of every field this game translated, so switching back is exact. */
  private origText = new Map<object, Record<string, unknown>>();
  /**
   * v3.9: menus (engine strings, en/pt/es) and the story's own words around the dialogue (chapter titles and intros,
   * objectives, verbs, reflections, recaps, choices, prop labels and look lines, ending, achievements) follow the player's
   * language. The translations come from the dub (`dubs[lang].strings`, keyed by the original text; dialogue lines keep
   * using `dubs[lang].text`). Untranslated text stays in the story's language. Live: refreshes what is on screen.
   */
  applyLanguage(refresh = true) {
    const code = this.uiLangCode(); setLang(code);
    const base = (c: string) => c.toLowerCase().split(/[-_]/)[0];
    const dubs = this.data.config.art?.dubs ?? {};
    const entry = dubs[code] ?? Object.entries(dubs).find(([k]) => base(k) === base(code))?.[1];
    const map = base(code) === base(this.data.config.lang ?? "en") ? null : entry?.strings ?? null;
    const norm = (s: string) => s.replace(/\s+/g, " ").trim();
    const tx = (o: unknown, keys: string[]) => {
      if (!o || typeof o !== "object") return;
      const r = o as Record<string, unknown>; let orig = this.origText.get(r);
      for (const k of keys) {
        const cur = r[k];
        const isStr = typeof cur === "string", isArr = Array.isArray(cur) && cur.length > 0 && cur.every((x) => typeof x === "string");
        if (!isStr && !isArr) continue;
        if (!orig) { orig = {}; this.origText.set(r, orig); }
        if (!(k in orig)) orig[k] = isArr ? [...(cur as string[])] : cur;
        const en = orig[k];
        r[k] = Array.isArray(en) ? en.map((x: string) => map?.[norm(x)] ?? x) : map?.[norm(en as string)] ?? en;
      }
    };
    const steps = (list: unknown) => { if (!Array.isArray(list)) return; for (const s of list) { tx(s, ["objective", "verb"]); const st = s as { then?: unknown; else?: unknown }; steps(st.then); steps(st.else); } };
    const cfg = this.data.config;
    tx(cfg, ["subtitle", "tagline"]);
    for (const a of cfg.achievements ?? []) tx(a, ["title", "description"]);
    for (const c of this.data.story.chapters) { tx(c, ["title", "intro", "recap", "reflection"]); steps(c.steps); }
    for (const d of Object.values(this.data.story.dialogues ?? {})) {
      const ch = (d as DialogueDef).choice; if (!ch) continue;
      tx(ch, ["prompt"]); for (const o of ch.options ?? []) tx(o, ["text", "note"]);
    }
    tx(this.data.story.ending, ["title", "lines", "moral"]);
    for (const p of this.data.world.props) tx(p, ["label", "look"]);
    if (!refresh) return;
    this.buildLooks();
    this.ui.setHelp(this.input.device);
    const s = this.steps[this.stepI], ch = this.chapter;
    if (ch && s && (this.state === "play" || this.state === "modal" || this.state === "photo")) this.ui.setObjective(`${tr("Chapter")} ${ch.number} · ${ch.title}`, "objective" in s ? s.objective ?? "" : "");
  }
  /** Languages the player can pick: the story's own, plus every dub (dialogue + menus); en/pt/es menus always exist. */
  private languageRows(): string {
    const dubs = this.data.config.art?.dubs ?? {}; const own = this.data.config.lang ?? "en";
    const names: Record<string, string> = { en: "English", pt: "Português (BR)", es: "Español" };
    const opts: Array<[string, string]> = [["", tr("Same as the voices")], [own, names[own.split("-")[0]] ?? own]];
    for (const [k, d] of Object.entries(dubs)) if (!opts.some(([v]) => v === k)) opts.push([k, d.label ?? names[k.split("-")[0]] ?? k]);
    const esc3 = (x: string) => x.replace(/[<>&"]/g, "");
    return `<div class="vgk-row"><label>${tr("Language")}</label><select data-vgk-lang>${opts.map(([v, l]) => `<option value="${esc3(v)}" ${(this.settings.uiLang ?? "") === v ? "selected" : ""}>${esc3(l)}</option>`).join("")}</select></div>`;
  }

  // ---------------- v3.9 bag (picked-up things) ----------------
  /** Small "Your bag" screen: every little thing the player picked up (look-around `pickup: true` props), with its name. */
  private openBag(back: () => void) {
    const esc2 = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
    const items = [...this.picked].map((id) => this.data.world.props.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
    const body = items.length
      ? `<div class="vgk-bag">${items.map((p) => `<div class="vgk-bagitem"><span class="ic" aria-hidden="true">${bagIcon(p.kind, p.label ?? "")}</span><span class="nm">${esc2(p.label ?? p.kind)}</span></div>`).join("")}</div>`
      : `<p class="vgk-small">${tr("Nothing yet. Look around: some little things can be picked up.")}</p>`;
    this.ui.openModal(`<h2>${tr("Your bag")}</h2><p class="vgk-small">${tr("{n} things found", { n: items.length })}</p>${body}`, [{ label: tr("Back"), action: () => { this.ui.closeModal(); back(); } }], () => { this.ui.closeModal(); back(); });
  }
  // ---------------- v3.9 control remapping ----------------
  private openRemap(back: () => void, waiting?: { a: Bindable; kind: "key" | "pad" }) {
    const keys = { ...DEFAULT_KEYS, ...(this.settings.keys ?? {}) }, pad = { ...DEFAULT_PAD, ...(this.settings.pad ?? {}) };
    const label: Record<Bindable, string> = { forward: tr("Walk forward"), backward: tr("Walk back"), strafeLeft: tr("Step left"), strafeRight: tr("Step right"), interact: tr("Interact"), sneak: tr("Sneak"), sprint: tr("Run"), camera: tr("View"), switch: tr("Switch"), bag: tr("Your bag"), pause: tr("Pause") };
    const rows = BINDABLE.map((a) => {
      const kw = waiting?.a === a && waiting.kind === "key", pw = waiting?.a === a && waiting.kind === "pad";
      const padCell = ["forward", "backward", "strafeLeft", "strafeRight"].includes(a) ? `<span class="vgk-small">${tr("Left stick")}</span>` : `<button class="vgk-btn ghost vgk-key" data-pad="${a}">${pw ? tr("Press a button…") : padName(pad[a])}</button>`;
      return `<div class="vgk-row vgk-remap"><label>${label[a]}</label><span class="vgk-keys"><button class="vgk-btn ghost vgk-key" data-key="${a}">${kw ? tr("Press a key…") : keyName(keys[a])}</button>${padCell}</span></div>`;
    }).join("");
    this.ui.openModal(`<h2>${tr("Change controls")}</h2><p class="vgk-small">${tr("Click an action, then press the new key or gamepad button. Arrows, Enter, Space and the sticks always work too.")}</p>${rows}`,
      [{ label: tr("Reset to default"), action: () => { this.settings = { ...this.settings, keys: undefined, pad: undefined }; this.save.saveSettings(this.settings); this.input.setBindings(); this.ui.closeModal(); this.openRemap(back); } },
       { label: tr("Back"), action: () => { this.input.captureNext(null); this.ui.closeModal(); back(); } }],
      () => { this.input.captureNext(null); this.ui.closeModal(); back(); });
    const set = (a: Bindable, how: { key?: string; pad?: number }) => {
      if (how.key) { const k = { ...keys }; const other = BINDABLE.find((b) => b !== a && k[b] === how.key); if (other) k[other] = k[a]; k[a] = how.key; this.settings = { ...this.settings, keys: k }; }
      if (how.pad !== undefined) { const pd = { ...pad }; const other = BINDABLE.find((b) => b !== a && pd[b] === how.pad); if (other) pd[other] = pd[a]; pd[a] = how.pad; this.settings = { ...this.settings, pad: pd }; }
      this.save.saveSettings(this.settings); this.input.setBindings(this.settings.keys, this.settings.pad);
      this.ui.closeModal(); this.openRemap(back);
    };
    this.ui.root.querySelectorAll<HTMLButtonElement>(".vgk-remap button[data-key]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); const a = b.dataset.key as Bindable; this.ui.closeModal(); this.openRemap(back, { a, kind: "key" }); this.input.captureNext((how) => (how.key ? set(a, how) : (this.ui.closeModal(), this.openRemap(back)))); }));
    this.ui.root.querySelectorAll<HTMLButtonElement>(".vgk-remap button[data-pad]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); const a = b.dataset.pad as Bindable; this.ui.closeModal(); this.openRemap(back, { a, kind: "pad" }); this.input.captureNext((how) => (how.pad !== undefined ? set(a, how) : (this.ui.closeModal(), this.openRemap(back)))); }));
  }

  // ---------------- menus ----------------
  private showTitle() {
    this.state = "title";
    this.ui.showHud(false); this.ui.hideDialog(); this.ui.hideCard(); this.ui.closeModal();
    this.input.setTouchVisible(false);
    this.audio.theme(true);
    const has = !!this.save.load()?.chapter;
    this.ui.title(this.data.config.art?.cover, [
      { label: has ? tr("Continue") : tr("Begin the story"), action: () => (has ? this.continueGame() : this.newGame()) },
      ...(has ? [{ label: tr("New game"), action: () => this.newGame() }] : []),
      { label: tr("Chapters"), action: () => this.chapterSelect() },
      ...(this.online.achievements.length ? [{ label: tr("Achievements"), action: () => this.achievementList() }] : []),
      { label: tr("Settings"), action: () => this.openSettings(() => this.showTitle()) },
      { label: tr("Credits"), action: () => this.ui.credits(() => this.showTitle()) },
    ]);
    // v3.2: a save from another session on this device's cloud copy (local storage was cleared) → offer Continue
    if (!has && !this.cloudChecked) { this.cloudChecked = true; void this.online.pullSave().then((sv) => { if (sv && !this.save.load()?.chapter && this.state === "title") { this.save.save(sv); this.showTitle(); } }); }
    // v3.2: ask once before sending anonymous play stats
    if (this.online.wantsConsent) this.askConsent();
  }
  private cloudChecked = false;
  private askConsent() {
    this.ui.openModal(`<h2>${tr("Help make this game better?")}</h2><p class="vgk-small">${tr("Share anonymous play stats (which chapters are played, how long they take). No names, no personal data. You can change this in Settings.")}</p>`, [
      { label: tr("Yes, share stats"), action: () => { this.online.setConsent(true); this.ui.closeModal(); this.online.track("consent"); } },
      { label: tr("No, thanks"), action: () => { this.online.setConsent(false); this.ui.closeModal(); } },
    ]);
  }
  private achievementList() {
    const list = this.online.achievements; const got = list.filter((a) => this.online.unlocked(a.id)).length;
    const esc2 = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
    this.ui.openModal(`<h2>${tr("Achievements")}</h2><p class="vgk-small">${tr("{a} of {b} unlocked", { a: got, b: list.length })}</p><div class="vgk-credits">${list.map((a) => {
      const on = this.online.unlocked(a.id);
      return `<p class="role">${on ? "🏆" : "🔒"} ${esc2(on || !a.hidden ? a.title : tr("Locked"))}</p><p class="vgk-small">${esc2(on || !a.hidden ? a.description : "…")}</p>`;
    }).join("")}</div>`, [{ label: tr("Back"), action: () => { this.ui.closeModal(); this.showTitle(); } }], () => { this.ui.closeModal(); this.showTitle(); });
  }
  private chapterSelect() {
    const sv = this.save.load();
    const reached = sv ? Math.max(0, this.data.story.chapters.findIndex((c) => c.id === sv.chapter)) : 0;
    this.ui.openModal(`<h2>${tr("Chapters")}</h2><p class="vgk-small">${tr("Replay any chapter you have reached.")}</p>`,
      [...this.data.story.chapters.map((c, i) => ({ label: `${c.number}. ${c.title}`, disabled: i > reached && !/[?&]test=1/.test(location.search), action: () => { this.ui.closeModal(); this.ui.clearScreens(); this.startChapter(i); } })),
        { label: tr("Back"), action: () => { this.ui.closeModal(); this.showTitle(); } }], () => { this.ui.closeModal(); this.showTitle(); });
  }
  private openSettings(back: () => void) {
    this.ui.settings({ ...this.settings }, (s) => { const qChanged = s.quality !== this.settings.quality; this.settings = s; this.save.saveSettings(s); this.applyQuality(); if (qChanged) this.ui.toast(tr("Graphics updated.")); }, back, this.settingsRows(), { shine: this.materialShine, touch: this.input.hasTouch });
    // v3.2: the stats choice lives outside Settings (it is the player's consent, kept even when settings reset)
    this.ui.root.querySelector<HTMLInputElement>('input[data-vgk-stats]')?.addEventListener("change", (e) => this.online.setConsent((e.target as HTMLInputElement).checked));
    this.ui.root.querySelector<HTMLButtonElement>("button[data-vgk-remap]")?.addEventListener("click", (e) => { e.stopPropagation(); this.ui.closeModal(); this.openRemap(() => this.openSettings(back)); });
    const relang = () => { this.applyLanguage(); this.ui.closeModal(); this.openSettings(back); }; // re-drawn in the new language at once
    this.ui.root.querySelector<HTMLSelectElement>("select[data-vgk-dub]")?.addEventListener("change", (e) => { this.settings = { ...this.settings, dub: (e.target as HTMLSelectElement).value }; this.save.saveSettings(this.settings); if (!this.settings.uiLang) relang(); });
    this.ui.root.querySelector<HTMLSelectElement>("select[data-vgk-lang]")?.addEventListener("change", (e) => { this.settings = { ...this.settings, uiLang: (e.target as HTMLSelectElement).value }; this.save.saveSettings(this.settings); relang(); });
  }
  private settingsRows(): string {
    const rows: string[] = [];
    rows.push(`<div class="vgk-row"><label>${tr("Keys and gamepad buttons")}</label><button class="vgk-btn ghost" data-vgk-remap>${tr("Change controls…")}</button></div>`); // v3.9
    if (this.online.enabled) rows.push(`<div class="vgk-row"><label>${tr("Your player name")}</label><span>${this.online.name}</span></div>`);
    const dubs = this.data.config.art?.dubs ?? {};
    if (Object.keys(dubs).length) rows.push(this.languageRows());
    if (Object.keys(dubs).length) rows.push(`<div class="vgk-row"><label>${tr("Voices")}</label><select data-vgk-dub><option value="">${tr("Original")}</option>${Object.entries(dubs).map(([k, d]) => `<option value="${k.replace(/[^\w-]/g, "")}" ${this.settings.dub === k ? "selected" : ""}>${(d.label ?? k).replace(/[<>&"]/g, "")}</option>`).join("")}</select></div>`);
    if (this.online.enabled && this.data.config.online?.analytics) rows.push(`<div class="vgk-row"><label>${tr("Share anonymous play stats")}</label><input type="checkbox" data-vgk-stats ${this.online.consent ? "checked" : ""}></div>`);
    return rows.join("");
  }
  private newGame() {
    this.save.clear(); this.flags = {}; this.played = 0; this.ui.clearScreens(); this.picked.clear();
    const start = this.data.config.startChapter ? Math.max(0, this.data.story.chapters.findIndex((c) => c.id === this.data.config.startChapter)) : 0;
    this.startChapter(start);
  }
  private continueGame() {
    const s = this.save.load(); if (!s) return this.newGame();
    this.flags = s.flags ?? {}; this.played = s.playedSeconds ?? 0; this.ui.clearScreens(); this.picked = new Set(Array.isArray(s.picked) ? s.picked : []);
    const i = Math.max(0, this.data.story.chapters.findIndex((c) => c.id === s.chapter));
    this.startChapter(i, s.step, s.player);
  }
  private pause() {
    if (this.state !== "play") return;
    this.state = "modal"; this.input.setTouchVisible(false);
    const ch = this.chapter;
    const resume = () => { this.ui.closeModal(); this.state = "play"; this.input.setTouchVisible(true); };
    this.ui.openModal(`<h2>${tr("Paused")}</h2><p class="vgk-small">${tr("Chapter")} ${ch.number} · ${ch.title}</p>`, [
      { label: tr("Resume"), action: resume },
      { label: tr("Settings"), action: () => this.openSettings(() => { this.state = "play"; this.pause(); }) },
      ...(this.data.config.inventory !== false ? [{ label: `${tr("Your bag")}${this.picked.size ? ` (${this.picked.size})` : ""}`, action: () => this.openBag(() => { this.state = "play"; this.pause(); }) }] : []),
      ...(this.data.config.photoMode !== false ? [{ label: tr("Photo mode"), action: () => { this.ui.closeModal(); this.enterPhoto(); } }] : []),
      { label: tr("Restart chapter"), action: () => { this.ui.closeModal(); this.startChapter(this.chapterI); } },
      { label: tr("Save and quit to title"), action: () => { this.persist(); this.ui.closeModal(); this.showTitle(); } },
    ], resume);
  }

  // ---------------- story ----------------
  private get chapter(): ChapterDef { return this.data.story.chapters[this.chapterI]; }
  private startChapter(i: number, step = 0, player?: string) {
    const ch = this.data.story.chapters[i]; if (!ch) return this.finishGame();
    this.chapterI = i; this.stepI = 0; this.steps = [...ch.steps]; this.stepState = {};
    this.chChoices = []; this.noticedCh = 0; this.chPlayed = this.played; this.hintT = 0; this.ui.hideCaption(); // v3.8 recap + hints
    this.audio.theme(false);
    for (const a of this.actors.values()) { a.rig.root.visible = false; a.lens = false; a.pose = "stand"; a.behavior = { type: "idle" }; a.ride = undefined; a.rig.ride = null; a.rig.root.rotation.order = "XYZ"; a.rig.root.rotation.x = 0; }
    for (const s of this.world.swings) { s.rider = null; s.pusher = null; s.angle = 0; s.vel = 0; s.brake = false; s.pivot.rotation.x = 0; } this.playRide = null;
    for (const [id, o] of this.items) { this.scene.remove(o); this.items.delete(id); }
    for (const s of this.stools) this.scene.remove(s); this.stools = [];
    this.carried = null;
    for (const p of this.data.world.props) if (p.id) this.world.setVisible(p.id, !p.hidden && !this.picked.has(p.id)); // v3.9: what is in the bag stays picked up
    if (player && this.actors.get(player)?.def.playable) this.playerId = player; else this.playerId = this.data.story.player;
    const pl = this.actors.get(this.playerId)!;
    this.place(pl, this.spot(ch.playerAt));
    for (const c of ch.cast) { const a = this.actors.get(c.who); if (!a || c.who === this.playerId) continue; this.place(a, this.spot(c.at), c.behavior?.type === "sit" || c.behavior?.type === "sleep"); this.setBehavior(a, c.behavior ?? { type: "idle" }); }
    this.companions = (ch.companions ?? []).filter((c) => this.actors.has(c) && c !== this.playerId);
    for (const [k, c] of this.companions.entries()) { const a = this.actors.get(c)!; if (!a.rig.root.visible) this.place(a, [pl.pos.x - 1.2 - k, pl.pos.z - 1.2]); this.setBehavior(a, { type: "follow", target: this.playerId, distance: 1.6 + k * 0.9 }); }
    this.formGroups(); // v4.0: kids playing, chatting, arguing and making up
    this.setTime(ch.time, ch.weather);
    this.audio.setAmbience(ch.time); this.audio.setMood(ch.mood ?? "calm");
    this.cam.yaw = pl.yaw + Math.PI; this.cam.focus = null;
    // fast-forward steps when continuing a save (applies show/place side effects)
    while (this.stepI < step && this.stepI < this.steps.length) { this.applyInstant(this.steps[this.stepI], true); this.stepI++; }
    this.state = "card"; this.ui.showHud(false); this.input.setTouchVisible(false);
    this.ui.chapterCard(ch.number, ch.title, ch.intro, this.data.config.art?.chapters?.[ch.id]);
    this.persist();
  }
  private beginPlay() {
    this.estT = this.stepI === 0 && !this.selfTesting && !this.settings.reduceMotion && !/[?&]test=1/.test(location.search) ? 3.4 : 0;
    this.camCut = true; this.estOff = null; this.shot = null;
    this.ui.hideCard(); this.state = "play"; this.ui.showHud(true); this.ui.setHelp(this.input.device); this.input.setTouchVisible(true);
    this.activateStep();
    this.faceObjective();
  }
  /**
   * v3.9: a chapter opens with the player turned toward the first objective (2–40 m away), so the person to talk to or the
   * goal is in front of the camera instead of behind it. Nothing moves; only the facing and the camera behind the player.
   */
  private faceObjective() {
    const pl = this.actors.get(this.playerId); const o = this.objectiveAt(); if (!pl || !o || pl.pose !== "stand") return;
    const dx = o.at.x - pl.pos.x, dz = o.at.z - pl.pos.z, d = Math.hypot(dx, dz);
    // v3.9: from 0.6 m (the person to talk to standing right next to the player at the start) — otherwise the chapter kept
    // the previous chapter's facing and opened looking down the whole village (more to draw, nothing to do there)
    if (d < 0.6 || d > 40) return;
    pl.yaw = Math.atan2(dx, dz); this.cam.yaw = pl.yaw + Math.PI; this.camCut = true;
  }
  private setBehavior(a: Actor, b: NpcBehavior) {
    a.behavior = b; a.patrolI = 0;
    a.pose = b.type === "sleep" ? "sleep" : b.type === "sit" ? "sit" : "stand";
    if (b.type === "sit") this.seat(a);
  }
  /** Steps that complete instantly. Returns true when handled. */
  private applyInstant(s: Step, silent = false): boolean {
    if (s.type === "show") { for (const p of s.props ?? []) this.world.setVisible(p, true); for (const p of s.hide ?? []) this.world.setVisible(p, false); return true; }
    if (s.type === "place") { const a = this.actors.get(s.who); if (a) { this.place(a, this.spot(s.at), s.behavior?.type === "sit" || s.behavior?.type === "sleep", true); if (s.behavior) this.setBehavior(a, s.behavior); if (a.group || ["play", "chat", "argue"].includes(s.behavior?.type ?? "")) this.formGroups(); } return true; }
    if (s.type === "team") { // v4.1: friends join / leave the player
      const pl = this.actors.get(this.playerId)!;
      for (const id of s.leave ?? []) { const a = this.actors.get(id); if (!a) continue; this.companions = this.companions.filter((c) => c !== id); if (a.behavior.type === "follow") this.setBehavior(a, { type: "idle" }); }
      for (const id of s.join ?? []) { const a = this.actors.get(id); if (!a || id === this.playerId) continue; if (!this.companions.includes(id)) this.companions.push(id); if (!a.rig.root.visible) { const f = this.world.freeSpot(pl.pos.x - 1.2, pl.pos.z - 1.2, 0.33, 4); this.place(a, f ?? [pl.pos.x - 1.2, pl.pos.z - 1.2]); } if (a.group && a.group.temp === undefined) { a.group.members = a.group.members.filter((m) => m !== a); a.group = undefined; } this.setBehavior(a, { type: "follow", target: this.playerId, distance: 1.6 + this.companions.indexOf(id) * 0.9 }); }
      return true;
    }
    if (s.type === "if") {
      const branch = this.flags[s.flag] ? s.then : s.else ?? [];
      this.steps.splice(this.stepI, 1, ...branch); this.stepI--; return true;
    }
    if (silent && (s.type === "scene" || s.type === "talk" || s.type === "interact" || s.type === "minigame" || s.type === "goto" || s.type === "sneak" || s.type === "collect")) return true;
    if (silent && s.type === "carry") { const pd = this.world.propDefs.get(s.prop); if (pd) { const o = this.world.props.get(s.prop)!; const t = this.spot(s.to); o.position.set(t[0], this.world.height(t[0], t[1]), t[1]); } return true; }
    return false;
  }
  private activateStep() {
    this.stepT = 0; this.hintT = 0; this.hintPulse = 0;
    while (this.stepI < this.steps.length && this.applyInstant(this.steps[this.stepI])) this.stepI++;
    const s = this.steps[this.stepI];
    this.stepState = {};
    if (!s) return this.endChapter();
    this.persist();
    const ch = this.chapter;
    const label = `${tr("Chapter")} ${ch.number} · ${ch.title}`;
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
    if (s.type === "sneak") { this.noise = 0; this.ui.setMeter(0, tr("Noise")); this.audio.setMood("tense"); }
    if (s.type !== "minigame" && this.companions.length) this.pointT = 1.6; // v4.1: a friend points the way
    this.audio.blip();
  }
  private completeStep() {
    const s = this.steps[this.stepI];
    if (s?.type === "minigame") { const sc = this.mini?.result?.score ?? 0; this.mini = null; this.state = "play"; this.ui.showHud(true); this.input.setTouchVisible(true); if (sc >= 1) this.unlockFor(`minigame:${this.chapter.id}`); this.online.track("minigame", { chapter: this.chapter.id, score: sc }); }
    if (s?.type === "sneak") { this.ui.setMeter(null); this.audio.setMood(this.chapter.mood ?? "calm"); }
    if (s?.type === "carry" && this.carried) {
      const o = this.world.props.get(this.carried)!; const t = this.spot(s.to);
      this.scene.attach(o); o.position.set(t[0], this.world.height(t[0], t[1]), t[1]); o.rotation.set(0, 0, 0); o.scale.setScalar(1); this.carried = null;
    }
    this.stepI++;
    this.audio.chime();
    if (s && s.type !== "scene") this.companionsReact("done"); // v4.1
    this.activateStep();
  }
  private endChapter() {
    const ch = this.chapter;
    this.unlockFor(`chapter:${ch.id}`); this.online.track("chapter_done", { chapter: ch.id, seconds: Math.round(this.played) });
    this.marker.visible = false;
    const go = () => { if (this.chapterI + 1 < this.data.story.chapters.length) this.startChapter(this.chapterI + 1); else this.finishGame(); };
    // fade to black, swap the scene behind it, then the chapter card (or ending) fades in over it
    const next = () => this.fadeThen(go);
    const reflect = () => { if (ch.reflection?.length) { this.state = "modal"; this.input.setTouchVisible(false); this.ui.reflection(`${ch.title}`, ch.reflection, null, next); } else next(); };
    // v3.8: chapter recap card (what happened, the choices made, little things noticed), then the reflection
    if (this.data.config.recap !== false) {
      this.state = "modal"; this.input.setTouchVisible(false); this.ui.hideCaption();
      const done = ch.recap ? [ch.recap] : [...new Set(ch.steps.map((s) => ("objective" in s ? s.objective : "")).filter(Boolean))].slice(0, 5);
      this.ui.recap(ch.number, ch.title, done, this.chChoices.slice(0, 4), this.noticedCh, Math.round((this.played - this.chPlayed) / 60), reflect);
    } else reflect();
  }
  private fadeThen(fn: () => void) {
    this.state = "fade"; this.ui.showHud(false); this.input.setTouchVisible(false); this.ui.fade(true);
    this.fadeT = 0.7; this.fadeFn = () => { fn(); setTimeout(() => this.ui.fade(false), 80); };
  }
  private finishGame() {
    this.state = "ending"; this.ui.showHud(false); this.input.setTouchVisible(false);
    const e = this.data.story.ending;
    const mins = Math.max(1, Math.round(this.played / 60));
    const kind = Object.entries(this.flags).filter(([, v]) => v === true).length;
    this.save.clear(); this.online.pushSave(null);
    this.unlockFor("ending"); this.online.track("ending", { minutes: mins, choices: kind });
    const lb = this.data.config.online?.leaderboard;
    const extra = lb && this.online.enabled ? [{ label: tr("Leaderboard"), action: () => this.leaderboard(lb.title, lb.score === "time" ? mins : kind, lb.score, () => this.finishGameScreen(e, mins, kind)) }] : undefined;
    this.endingExtra = extra;
    this.finishGameScreen(e, mins, kind);
    this.audio.setMood("joy"); this.audio.theme(true);
  }
  private endingExtra: Array<{ label: string; action: () => void }> | undefined;
  private finishGameScreen(e: GameData["story"]["ending"], mins: number, kind: number) {
    this.ui.ending(e.title, e.lines, e.moral, tr("Played for {m} min · {n} choices that shaped your story.", { m: mins, n: kind }), () => this.showTitle(), this.endingExtra);
  }
  private boardSent: BoardRow[] | null = null;
  private leaderboard(title: string, score: number, kind: "time" | "choices", back: () => void) {
    const show = (rows: BoardRow[] | null, loading = false) => {
      const body = loading ? `<p class="vgk-small">${tr("Loading…")}</p>` : !rows ? `<p class="vgk-small">${tr("Offline: the leaderboard comes back when you are online.")}</p>` : !rows.length ? `<p class="vgk-small">${tr("No scores yet. You could be the first!")}</p>`
        : `<ol class="vgk-board">${rows.map((r) => `<li${r.you ? ' style="font-weight:800;color:var(--accent)"' : ""}>${r.name}${r.you ? ` (${tr("You")})` : ""} · ${r.score}${kind === "time" ? " min" : ""}</li>`).join("")}</ol>`;
      this.ui.openModal(`<h2>${tr("Leaderboard")}</h2><p class="vgk-small">${title} · ${kind === "time" ? tr("Time") : tr("Choices")}</p>${body}`, [{ label: tr("Back"), action: () => { this.ui.closeModal(); back(); } }], () => { this.ui.closeModal(); back(); });
    };
    if (this.boardSent) return show(this.boardSent);
    show(null, true);
    void this.online.submitAndTop(score, kind).then((rows) => { this.boardSent = rows; if (this.ui.modalOpen) show(rows); });
  }
  private persist() {
    if (this.state === "title") return;
    const d: SaveData = { chapter: this.chapter?.id, step: this.stepI, flags: this.flags, companions: this.companions, player: this.playerId, playedSeconds: this.played, savedAt: Date.now(), picked: [...this.picked] };
    this.save.save(d); this.online.pushSave(d);
  }

  // ---------------- dialogue ----------------
  /** v3.1: plays the line's recording (assets.voices / config.art.voices) when there is one; false = no recording. */
  /** v3.6: the dub the player picked in Settings (null = original voices). */
  private dub() { const d = this.settings.dub; return d ? this.data.config.art?.dubs?.[d] ?? null : null; }
  private sayLine(line: { who: string; text: string }, rate: number, from?: Actor): boolean {
    const dub = this.dub();
    const voices = dub ? { ...(this.data.config.art?.voices ?? {}), ...dub.voices } : this.data.config.art?.voices;
    const url = voices && !this.selfTesting ? voices[lineKey(line.who, line.text)] : undefined;
    if (!url) { this.audio.stopLine(); return false; }
    // v3.5: the voice comes from the speaker's head in 3D (narrator: centred); the next lines are fetched ahead
    const at = from && from.rig.root.visible ? { x: from.pos.x, y: from.pos.y + from.rig.height * 0.9, z: from.pos.z } : null;
    this.audio.speakAt(url, rate, at);
    for (const nx of this.lineQueue.slice(0, 2)) { const u = nx && typeof nx.text === "string" ? voices![lineKey(nx.who, nx.text)] : undefined; if (u) void this.audio.preload(u); }
    return true;
  }
  /** v3.5: a character's voice pitch/speed (CharacterDef.voicePitch), else kids a touch brighter and elders deeper. */
  private voiceRate(a: Actor) { const v = a.def.voicePitch; return typeof v === "number" && v >= 0.7 && v <= 1.4 ? v : a.rig.kid ? 1.07 : a.rig.hunch > 0.25 ? 0.94 : 1; }

  private playDialogue(id: string, after: () => void) {
    const d = this.data.story.dialogues[id];
    if (!d) { console.warn(`[game] missing dialogue "${id}"`); after(); return; }
    this.state = "dialogue"; this.input.setTouchVisible(false); this.ui.setPrompt(null);
    // v3.9: someone a `place` step just brought in may now stand right behind a friend (others appeared since): one more
    // look before the first shot (a cut, so nobody sees the step)
    // and two speakers of this talk standing inside each other (< 0.75 m, e.g. two cast on one spot after a walk) are spread
    const pl0 = this.actors.get(this.playerId);
    const crowded = (a: Actor) => [...this.actors.values()].some((o) => o !== a && o !== pl0 && (o.rig.root.visible || o.lens) && Math.hypot(o.pos.x - a.pos.x, o.pos.z - a.pos.z) < 0.75);
    for (const a of this.actors.values()) {
      const here = a.rig.root.visible || !!a.lens;
      if (a === pl0 || !here || a.approach || a.pose !== "stand" || !(d.lines ?? []).some((l) => l.who === a.def.id)) { if (a.joined && !here) continue; a.joined = false; continue; }
      if (a.joined || crowded(a)) { a.joined = false; this.unhide(a); a.rig.root.position.copy(a.pos); }
    }
    this.lineQueue = [...(d.lines ?? [])]; this.pendingChoice = d.choice ?? null; this.afterDialogue = after;
    this.dlgWho = new Set((d.lines ?? []).map((l) => (l.who === "player" ? this.playerId : l.who)));
    this.dlgLineI = 0; this.shotKind = "two"; this.shotSp = null; this.shotLs = null; this.lastTalker = null;
    this.ui.hideCaption();
    this.doorwayListeners();
    this.nextLine();
  }
  private nextLine() {
    let line = this.lineQueue.shift();
    while (line && typeof line.text !== "string") { console.error(`[game data] dialogue line without text: ${JSON.stringify(line).slice(0, 80)}`); line = this.lineQueue.shift(); }
    if (line) {
      const who = line.who === "narrator" ? null : this.actors.get(line.who === "player" ? this.playerId : line.who)?.def ?? null;
      const dubText = this.dub()?.text?.[lineKey(line.who, line.text)]; // v3.6: dubbed games show the dub's subtitles
      this.ui.showLine(dubText ? { ...line, text: dubText } : line, who);
      if (line.mood) this.audio.setMood(line.mood);
      if (!who) this.sayLine(line, 1); else if (!this.actors.get(who.id)) this.sayLine(line, 1);
      this.dlgSpeaker = who ? who.id : null;
      const sp = who ? this.actors.get(who.id) : null;
      if (!who) this.narratorShot(line.text); // v3.6: the narrator's line frames the person or place it mentions
      else if (this.narFocus) { this.narFocus = false; this.cam.focus = null; this.shotSp = null; }
      if (sp) {
        // v4.0: the line's emotion (data tag, else read from the words + mood) drives the face and a gesture; listeners react
        const feel = readLine(line.text, line.mood ?? this.chapter?.mood ?? "calm", line.emotion, line.gesture);
        setExpression(sp.rig, feel.emotion);
        settle(sp.rig); gesture(sp.rig, feel.gesture, 0.15);
        let ri = 0;
        for (const o of this.actors.values()) {
          if (o === sp || !o.rig.root.visible || o.pose === "sleep" || o.pos.distanceTo(sp.pos) > 7) continue;
          const re = reaction(feel.emotion, o.rig.kid, this.dlgLineI * 7 + ri * 3 + o.def.id.length);
          setExpression(o.rig, re.emotion); if (re.gesture) gesture(o.rig, re.gesture, 0.55 + ri * 0.3); ri++;
        }
        if (!this.sayLine(line, this.voiceRate(sp), sp)) this.audio.voice(sp.rig.kid ? 1.25 : sp.rig.hunch > 0.25 ? 0.7 : 0.9);
        // scene dialogues (no "talk" step) still get a two-shot when the speaker is close to the player
        const pl = this.actors.get(this.playerId)!;
        this.maybeApproach(sp, pl); // v3.7 walk-in for far speakers
        if (!this.cam.focus && sp !== pl && sp.rig.root.visible && sp.pos.distanceTo(pl.pos) < 7) this.cam.focus = sp.pos.clone().add(pl.pos).multiplyScalar(0.5);
        this.directShot(sp, pl, line);
      }
      return;
    }
    if (this.pendingChoice) {
      const c = this.pendingChoice; this.pendingChoice = null;
      this.ui.showChoices(c.prompt, c.options, (i) => {
        const o = c.options[i];
        this.chChoices.push(o.text); // v3.8 recap
        Object.assign(this.flags, o.set ?? {});
        for (const [k, v] of Object.entries(o.set ?? {})) if (v) this.unlockFor(`flag:${k}`);
        if (o.note) this.ui.toast(o.note, 4200);
        const next = typeof o.then === "string" ? this.data.story.dialogues[o.then] : null; // then = id of another dialogue (branch)
        this.lineQueue = next ? [...(next.lines ?? [])] : Array.isArray(o.then) ? [...o.then] : [];
        if (next?.choice) this.pendingChoice = next.choice;
        this.persist();
        this.nextLine();
      });
      return;
    }
    this.narFocus = false;
    this.ui.hideDialog(); this.dlgSpeaker = null; this.shot = null; this.audio.stopLine(); this.fovWant = 0; this.far = null; this.farCut = "";
    for (const a of this.actors.values()) setExpression(a.rig, this.chapter?.mood ?? "calm");
    this.state = "play"; this.input.setTouchVisible(true);
    this.audio.setMood(this.chapter.mood ?? "calm");
    const f = this.afterDialogue; this.afterDialogue = null; f?.();
  }

  // ---------------- frame ----------------
  private selfTesting = false;
  private online!: Online;
  /** v3.2: achievements unlocked by a story event → a toast each. */
  private unlockFor(event: string) {
    if (this.selfTesting) return;
    for (const a of this.online.check(event)) { this.audio.success(); this.ui.toast(`🏆 ${tr("Achievement unlocked")}: ${a.title}`, 3600); }
  }
  private frame() {
    if (this.selfTesting) { this.clock.getDelta(); return; } // the self-test drives update() itself; drawing would only slow it down
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.lastDt = dt; // v4.2.1
    const t = this.clock.elapsedTime;
    this.fpsAvg = this.fpsAvg * 0.95 + (dt > 0 ? 1 / dt : 60) * 0.05;
    this.update(dt, t);
    if (this.composer) this.composer.render(dt); else this.renderer.render(this.scene, this.camera);
    this.adaptQuality(dt);
    this.input.endFrame();
  }
  /** One simulation tick (everything but drawing). The self-test calls it directly, so it also runs in a hidden frame. */
  private update(dt: number, t: number) {
    this.input.update();
    this.audio.setIntensity(this.sceneIntensity()); // v3.6 adaptive music stems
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
      case "fade": if ((this.fadeT -= dt) <= 0 && this.fadeFn) { const f = this.fadeFn; this.fadeFn = null; f(); } break;
      case "photo": this.updatePhoto(dt); break;
    }
    if (this.state !== "play") this.marker.visible = false; // the objective marker never shows during talks, cards or menus
    this.cardClick = false; this.dlgClick = false;
    if (this.state === "play" || this.state === "dialogue" || this.state === "mini") this.played += dt;
    this.updateGroups(dt); // v4.0 social groups
    this.updateActors(dt);
    this.updateCamera(dt);
    this.world.tick(t);
    if (this.ambient && !this.selfTesting) this.ambient.tick(t, dt, this.camPos);
    if (this.atmo && !this.selfTesting) this.atmo.tick(dt, this.camPos, (x, z) => this.world.height(x, z));
    this.water?.tick(t);
    if (this.grade) tickGrade(this.grade, this.gradeLook(this.world.time), this.state === "dialogue", dt, this.cinematic);
    if (this.bokeh) {
      // v3.7: stylized games blur only behind close-ups / over-the-shoulder shots, focused on the speaker's face
      const tight = this.shotKind === "close" || this.shotKind === "ots";
      const on = this.state === "dialogue" && !!this.cam.focus && (this.cinematic || tight);
      this.bokeh.enabled = on;
      const sp = tight && this.shotSp ? this.actors.get(this.shotSp) : null;
      if (on) (this.bokeh.uniforms as Record<string, { value: number }>).focus.value = sp ? this.camera.position.distanceTo(this.faceOf(sp)) : this.camera.position.distanceTo(this.cam.focus!.clone().setY(this.cam.focus!.y + 1.4));
    }
    this.world.cull(this.camPos); // v3.7: far world cells hidden / no far shadows
    this.world.follow(this.actors.get(this.playerId)!.pos);
    // v3.8: reduced motion = a still marker; a hint makes it pulse for a few seconds
    if (!this.settings.reduceMotion) { this.marker.rotation.y += dt * 1.5; (this.marker.children[0] as THREE.Mesh).position.y = 2.4 + Math.sin(t * 2.4) * 0.12; }
    if (this.hintPulse > 0) { this.hintPulse -= dt; const k = 1 + (this.settings.reduceMotion ? 0.5 : 0.5 + 0.5 * Math.sin(t * 7)) * 0.6 * Math.min(1, this.hintPulse); (this.marker.children[2] as THREE.Sprite).scale.set(1.4 * k, 1.4 * k, 1); }
    this.fadeMarker();
    this.ui.tick(dt);
    if (this.bubble) { const ba = this.bubble.t > 0 ? this.actors.get(this.bubble.who) : null; this.bubble.tick(dt, this.camera, ba && ba.rig.root.visible ? ba.pos.clone().setY(ba.pos.y + ba.rig.height * (ba.pose === "sit" ? 0.8 : 1.08)) : null, this.renderer.domElement.clientWidth, this.renderer.domElement.clientHeight); } // v4.1
    if (this.state !== "play") this.showActs(null, false);
    this.ui.setFps(this.settings.showFps ? this.fpsAvg : null);
  }
  /** Steps the preset down once if the machine can't keep up (never in test mode). */
  private adaptQuality(dt: number) {
    if (/[?&]test=1/.test(location.search) || this.state === "title") { this.slowT = 0; return; }
    // v3.7: first render fewer pixels (down to 60 %), only then drop a preset
    const r = this.dynres.tick(dt, this.fpsAvg);
    if (this.settings.quality === "low") { this.slowT = 0; return; }
    this.slowT = this.fpsAvg < 26 && (r === "floor" || this.dynres.scale <= this.dynres.min + 1e-3) ? this.slowT + dt : Math.max(0, this.slowT - dt * 2);
    if (this.slowT > 6) {
      this.slowT = 0; this.settings = { ...this.settings, quality: this.settings.quality === "cinematic" ? "high" : this.settings.quality === "high" ? "medium" : "low" };
      this.save.saveSettings(this.settings); this.applyQuality(); this.ui.toast(tr("Graphics adjusted for smoother play."), 2200);
    }
  }
  private lastDevice = "";
  private cardClick = false;
  private dlgClick = false;

  private updatePlay(dt: number) {
    if (this.input.hit("pause")) { this.pause(); return; }
    if (this.input.hit("bag")) { this.state = "modal"; this.input.setTouchVisible(false); this.openBag(() => { this.ui.closeModal(); this.state = "play"; this.input.setTouchVisible(true); }); return; }
    if (this.input.hit("camera")) { this.cam.first = !this.cam.first; this.ui.toast(this.cam.first ? tr("First-person view") : tr("Third-person view"), 1400); }
    if (this.input.hit("switch")) this.switchCharacter();
    const p = this.actors.get(this.playerId)!;
    // movement relative to camera
    const sneak = this.input.sneak, sprint = this.input.sprint && !sneak;
    const speed = sneak ? 1.5 : sprint ? 5.2 : 3.1;
    const mx = this.input.move.x, my = this.input.move.y;
    const fwd = new THREE.Vector3(-Math.sin(this.cam.yaw), 0, -Math.cos(this.cam.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const dir = fwd.multiplyScalar(my).add(right.multiplyScalar(mx));
    let moving = dir.lengthSq() > 0.01;
    if (this.playRide) { if (moving && !this.playRide.brake) this.getOff(p); moving = false; dir.set(0, 0, 0); } // v4.2: on the swing: the stick asks to get off (the seat slows first)
    const target = moving ? speed * Math.min(1, dir.length()) : 0;
    p.speed = damp(p.speed, target, 10, dt);
    if (moving) { dir.normalize(); p.yaw = angleLerp(p.yaw, Math.atan2(dir.x, dir.z), 1 - Math.exp(-12 * dt)); }
    if (p.speed > 0.05) {
      this.stepPlayer(p, dt);
      this.stepT += dt * p.speed;
      if (this.stepT > 1.1) { this.stepT = 0; this.audio.step_(sneak, (this.stepFoot ^= 1) === 1, this.surfaceAt(p.pos)); }
    }
    if (moving) { this.pend = null; if (this.playSit) { this.playSit = null; } }
    if (this.pend) this.pendTick(p, dt);
    p.pose = this.playRide && p.ride ? "swing" : this.carried ? "carry" : sneak ? "crouch" : this.playSit ? "sit" : "stand";
    if (this.pointT > 0 && (this.pointT -= dt) <= 0) this.companionsReact("goal");
    this.tickHint(dt, p);
    this.updateZone(p);
    this.updateStep(dt, p, moving, sprint, sneak);
  }

  /** v3.8.1: the player's step: capsule slide along solids, then a gentle push off people (never into a solid). */
  private stepPlayer(p: Actor, dt: number) {
    const ox = p.pos.x, oz = p.pos.z;
    this.world.move(p.pos, Math.sin(p.yaw) * p.speed * dt, Math.cos(p.yaw) * p.speed * dt, 0.32);
    for (const a of this.actors.values()) {
      if (a === p || !a.rig.root.visible || a.pose === "sleep" || a.pose === "swing") continue;
      const d = Math.hypot(p.pos.x - a.pos.x, p.pos.z - a.pos.z); if (d >= 0.6 || d <= 0) continue;
      const bx = p.pos.x, bz = p.pos.z, k = 0.6 / d;
      p.pos.x = a.pos.x + (p.pos.x - a.pos.x) * k; p.pos.z = a.pos.z + (p.pos.z - a.pos.z) * k;
      this.world.resolve(p.pos, 0.32);
      if (this.world.overlap(p.pos.x, p.pos.z, 0.32).d > 0.02) { p.pos.x = bx; p.pos.z = bz; }
    }
    if (this.world.overlap(p.pos.x, p.pos.z, 0.3).d > 0.05) { p.pos.x = ox; p.pos.z = oz; } // still wedged: stay put
    p.pos.y = this.world.height(p.pos.x, p.pos.z);
  }
  /**
   * v3.8.1 NPC walking: straight when the way is clear, else along a short A* path around trees, houses, fences and
   * stalls (recomputed when the target moves or they get stuck); every step is a capsule slide, so nobody walks
   * through a prop. Returns the distance still to go.
   */
  private steer(a: Actor, tx: number, tz: number, sp: number, dt: number, turn = 6): number {
    const to = new THREE.Vector3(tx, 0, tz);
    let nv = a.nav;
    const far = Math.hypot(tx - a.pos.x, tz - a.pos.z);
    if (nv && nv.to.distanceTo(to) > 1.2) nv = a.nav = undefined;
    if (!nv) {
      nv = a.nav = { to, pts: [[tx, tz]], t: 0, stuck: 0, last: a.pos.clone() };
      if (far > 0.6 && !this.world.lineFree(a.pos.x, a.pos.z, tx, tz, 0.3)) { const path = this.world.path([a.pos.x, a.pos.z], [tx, tz], 0.33); if (path) nv.pts = path; }
    }
    nv.t += dt;
    let wp = nv.pts[0];
    while (nv.pts.length > 1 && Math.hypot(wp[0] - a.pos.x, wp[1] - a.pos.z) < 0.45) { nv.pts.shift(); wp = nv.pts[0]; }
    const dx = wp[0] - a.pos.x, dz = wp[1] - a.pos.z, l = Math.hypot(dx, dz) || 1;
    a.yaw = angleLerp(a.yaw, Math.atan2(dx, dz), 1 - Math.exp(-turn * dt));
    a.speed = damp(a.speed, nv.pts.length === 1 && l < 0.8 ? sp * 0.5 : sp, 6, dt);
    const st = Math.min(l, a.speed * dt);
    this.world.move(a.pos, (dx / l) * st, (dz / l) * st, 0.3);
    // stuck watch: under a third of the intended progress for 0.8 s → find a way round (or give up the straight line)
    if (nv.t > 0.8) {
      const moved = a.pos.distanceTo(nv.last); const want = sp * nv.t * 0.33;
      if (moved < want && far > 0.6) { nv.stuck++; const path = this.world.path([a.pos.x, a.pos.z], [tx, tz], 0.33); nv.pts = path ?? [[tx, tz]]; }
      nv.t = 0; nv.last.copy(a.pos);
    }
    return Math.hypot(tx - a.pos.x, tz - a.pos.z);
  }
  /** v3.8.1: can the lens see this person's face and chest (rays against houses, walls, stalls, trunks, bushes)? */
  private sightOf(a: { pos: THREE.Vector3; height: number; pose: string }): "clear" | "partly" | "blocked" {
    const lens = this.camera.position; let hit = 0;
    for (const k of [a.pose === "sit" ? 0.66 : 0.9, 0.6]) {
      const p = new THREE.Vector3(a.pos.x, a.pos.y + a.height * k, a.pos.z), d = p.clone().sub(lens), len = d.length(); if (len < 0.2) continue;
      if (this.world.rayHit(lens, d.normalize(), len) < len - 0.4) hit++;
    }
    return hit === 0 ? "clear" : hit === 1 ? "partly" : "blocked";
  }
  /** v3.8.1: who stands inside a solid right now (people sitting/sleeping on their seat are fine). For the self-test check. */
  private clipping(): { who: string; name: string; prop: string; depth: number }[] {
    const out: { who: string; name: string; prop: string; depth: number }[] = [];
    for (const a of this.actors.values()) {
      if (!a.rig.root.visible || a.pose === "sit" || a.pose === "sleep" || a.pose === "swing") continue;
      const o = this.world.overlap(a.pos.x, a.pos.z, 0.15); if (o.d <= 0.03 || !o.c) continue;
      out.push({ who: a.def.id, name: a.def.name ?? a.def.id, prop: `${o.c.kind ?? "prop"}${o.c.id ? ` "${o.c.id}"` : ""}`, depth: Math.round(o.d * 100) / 100 });
    }
    return out;
  }
  /**
   * v3.8.1 collision sweep (self-test and test API): the player walks straight into the nearest solids from four sides
   * using the real movement, and every visible person walks to the far side of the solid next to them. Restores
   * everyone afterwards. Counts how often someone ends up inside a prop (should be 0) and walks that never arrive.
   */
  private collisionSweep(maxSolids = 8): { walks: number; clips: { who: string; prop: string; depth: number }[]; stuck: number } {
    const pl = this.actors.get(this.playerId); const res = { walks: 0, clips: [] as { who: string; prop: string; depth: number }[], stuck: 0 };
    if (!pl) return res;
    const keep = [...this.actors.values()].map((a) => ({ a, pos: a.pos.clone(), yaw: a.yaw, speed: a.speed, nav: a.nav }));
    const dt = 1 / 30;
    const note = (a: Actor, at: string) => { const o = this.world.overlap(a.pos.x, a.pos.z, 0.15); if (o.d > 0.03 && o.c && res.clips.length < 20) res.clips.push({ who: a.def.id, prop: `${o.c.kind}${o.c.id ? ` "${o.c.id}"` : ""} (${at})`, depth: Math.round(o.d * 100) / 100 }); return o.d > 0.03; };
    const solids = this.world.near(pl.pos.x, pl.pos.z, 18).filter((c) => !c.edge && c.kind !== "pond").sort((u, v) => Math.hypot(u.x - pl.pos.x, u.z - pl.pos.z) - Math.hypot(v.x - pl.pos.x, v.z - pl.pos.z)).slice(0, maxSolids);
    const ext = (c: { r?: number; hw?: number; hd?: number }) => c.r ?? Math.max(c.hw ?? 0, c.hd ?? 0);
    for (const c of solids) for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + 0.3, R = ext(c) + 2.2, sx = c.x + Math.sin(ang) * R, sz = c.z + Math.cos(ang) * R;
      if (!this.world.free(sx, sz, 0.35)) continue;
      pl.pos.set(sx, this.world.height(sx, sz), sz); res.walks++;
      for (let f = 0; f < 75; f++) { pl.yaw = Math.atan2(c.x - pl.pos.x, c.z - pl.pos.z); pl.speed = f % 2 ? 5.2 : 3.1; this.stepPlayer(pl, dt); if (note(pl, "player walking into it")) break; }
    }
    pl.pos.copy(keep.find((k) => k.a === pl)!.pos);
    for (const a of this.actors.values()) {
      if (a === pl || !a.rig.root.visible || a.pose !== "stand") continue;
      const c = this.world.near(a.pos.x, a.pos.z, 10).filter((q) => !q.edge && q.kind !== "pond").sort((u, v) => Math.hypot(u.x - a.pos.x, u.z - a.pos.z) - Math.hypot(v.x - a.pos.x, v.z - a.pos.z))[0];
      if (!c) continue;
      const dx = c.x - a.pos.x, dz = c.z - a.pos.z, l = Math.hypot(dx, dz) || 1, E = ext(c) + 1.4;
      const f = this.world.freeSpot(c.x + (dx / l) * E, c.z + (dz / l) * E, 0.35, 3); if (!f) continue;
      a.nav = undefined; res.walks++; let t = 0, hit = false;
      for (; t < 16 && Math.hypot(f[0] - a.pos.x, f[1] - a.pos.z) > 0.45; t += dt) { this.steer(a, f[0], f[1], 2.2, dt); if (!hit && note(a, "walking past it")) hit = true; }
      if (Math.hypot(f[0] - a.pos.x, f[1] - a.pos.z) > 0.45) res.stuck++;
    }
    for (const k of keep) { k.a.pos.copy(k.pos); k.a.yaw = k.yaw; k.a.speed = k.speed; k.a.nav = k.nav; k.a.rig.root.position.copy(k.pos); }
    return res;
  }

  private updateZone(p: Actor) {
    for (const z of this.data.world.zones ?? []) {
      if (Math.hypot(p.pos.x - z.at[0], p.pos.z - z.at[1]) < z.radius) {
        if (this.lastZone !== z.id) {
          this.lastZone = z.id; if (!this.zonesSeen.has(z.id)) { this.zonesSeen.add(z.id); this.ui.showZone(z.name); }
          this.audio.setIndoor(!!z.indoor); this.audio.setBed(z.ambience ?? this.bedFor(z.name));
        }
        return;
      }
    }
    if (this.lastZone !== "") { this.audio.setIndoor(false); this.audio.setBed("quiet"); }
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
        if (this.near(p, a.pos, 2.4)) { prompt = tr("Talk to {name}", { name: a.def.name }); if (act) { this.faceEachOther(p, a); this.playDialogue(s.dialogue, () => this.completeStep()); } }
        break;
      }
      case "goto": {
        const at = this.spot(s.at); this.showMarker(at);
        if (this.near(p, at, s.radius ?? 2.2)) this.completeStep();
        break;
      }
      case "interact": {
        const o = this.world.props.get(s.prop); const sp = this.spot(s.prop); const at = this.reachAt(s.prop, o ? o.position : new THREE.Vector3(sp[0], 0, sp[1]));
        if (o && !o.visible) o.visible = true;
        this.showMarker(at);
        if (this.near(p, at, 2.2)) { prompt = s.verb ?? tr("Look"); if (act) { if (s.dialogue) this.playDialogue(s.dialogue, () => this.completeStep()); else this.completeStep(); } }
        break;
      }
      case "collect": {
        let left = 0; let nearest: THREE.Object3D | null = null; let nd = 1e9;
        for (const it of s.items) {
          const o = this.items.get(it.id); if (!o || !o.visible) continue; left++;
          o.rotation.y += dt * 2;
          const d = Math.hypot(p.pos.x - o.position.x, p.pos.z - o.position.z);
          if (d < nd) { nd = d; nearest = o; }
          if (d < 1.2) { o.visible = false; left--; this.audio.chime(); this.ui.toast(tr("Found: {name}", { name: it.name }), 1800); }
        }
        if (nearest && left > 0) this.showMarker(nearest.position);
        this.ui.setObjective(`${tr("Chapter")} ${this.chapter.number} · ${this.chapter.title}`, `${s.objective} (${s.items.length - left}/${s.items.length})`);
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
          this.stirT = 2.2; this.audio.heartbeat(); this.companionsReact("worry"); // v4.1
          this.ui.toast(sleeper ? tr("{name} stirs in his sleep… stand still.", { name: sleeper.def.name }) : tr("Too loud… stand still."), 2200);
          if (sleeper) sleeper.yaw += 0.6;
        }
        if (this.stirT > 0) { this.stirT -= dt; if (moving) this.stirT = Math.max(this.stirT, 0.6); }
        if (Math.random() < dt * (0.6 + this.noise * 1.4)) this.audio.heartbeat();
        this.ui.setMeter(this.noise / limit, this.stirT > 0 ? tr("Freeze…") : tr("Noise"));
        if (this.near(p, at, 1.6)) { prompt = this.stirT > 0 ? tr("Wait…") : tr("Take it"); if (act && this.stirT <= 0) this.completeStep(); }
        break;
      }
      case "carry": {
        const o = this.world.props.get(s.prop);
        if (!this.carried) {
          if (!o) { this.completeStep(); return; }
          const oat = this.reachAt(s.prop, o.position); this.showMarker(oat);
          if (this.near(p, oat, 1.8)) { prompt = tr("Pick up"); if (act) { this.carried = s.prop; p.rig.body.attach(o); o.position.set(0, 0.95, 0.35); o.rotation.set(0, 0, 0); o.scale.setScalar(0.75); this.audio.blip(); } }
        } else {
          const t = this.spot(s.to); this.showMarker(t);
          if (this.near(p, t, 1.8)) { prompt = tr("Put it down"); if (act) this.completeStep(); }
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
        if (idle && this.near(p, a.pos, 2)) { prompt = tr("Talk to {name}", { name: a.def.name }); if (act) { this.faceEachOther(p, a); this.playDialogue(`idle:${a.def.id}`, () => {}); } break; }
      }
    }
    // v4.1 play with the characters: chips for every action next to someone; E / A / a tap does the highlighted one
    const story = !!prompt;
    const pt = s.type === "sneak" || this.pend ? null : this.playTarget(p);
    if (pt && (!this.actNear || this.actNear.a !== pt.a || this.actNear.acts.join() !== pt.acts.join())) this.actSel = 0;
    this.actNear = pt;
    if (pt) {
      const keys = ["c1", "c2", "c3", "c4"] as const;
      for (const [i, k] of keys.entries()) if (i < pt.acts.length && this.input.hit(k)) { this.doPlay(pt.a, pt.acts[i]); this.actSel = i + 1; }
      if (!prompt) {
        const act = pt.acts[this.actSel % pt.acts.length];
        prompt = actLabel(act, pt.a.def.name, this.lang());
        if (this.input.hit("interact")) { this.doPlay(pt.a, act); this.actSel = (this.actSel + 1) % pt.acts.length; }
      }
    }
    this.showActs(pt, story);
    // v3.8 look-around: a gentle "Look" / "Pick up" next to benches, signs, flowers… (the game's own `look` lines first)
    if (!prompt && s.type !== "sneak") {
      if ((this.lookT -= dt) <= 0) { this.lookT = 0.2; this.lookNear = this.nearestLook(p); }
      const lk = this.lookNear;
      if (lk) {
        prompt = lk.pickup ? tr("Pick up") : tr("Look");
        if (act) {
          p.yaw = Math.atan2(lk.at.x - p.pos.x, lk.at.z - p.pos.z);
          this.ui.caption(lk.text);
          if (!this.noticed.has(lk.key)) { this.noticed.add(lk.key); this.noticedCh++; this.audio.chime(); }
          if (lk.pickup && lk.id) { this.world.setVisible(lk.id, false); this.picked.add(lk.id); this.ui.toast(tr("Found: {name}", { name: lk.name }), 1800); this.lookNear = null; }
          this.hintT = 0;
        }
      }
    }
    this.ui.setPrompt(prompt);
  }

  /** Rough surface under the player for footstep sounds: near a building or a stall = paving, otherwise earth/grass. */
  /** v3.5: what the feet are on — paved road / dirt road / grass (doorsteps and yards next to buildings sound like stone). */
  private surfaceAt(pos: THREE.Vector3): Surface {
    const r = this.world.surfaceAt(pos.x, pos.z);
    if (r) return r === "dirt" ? "earth" : "stone";
    for (const c of this.world.colliders) if (c.hw !== undefined && c.kind === "house" && Math.hypot(pos.x - c.x, pos.z - c.z) < Math.max(c.hw, c.hd ?? 0) + 1.2) return "stone";
    return "grass";
  }
  /** Ambience bed guessed from a zone's name when it has none (market/fair → market, park/plaza/hill → park, street → street). */
  private bedFor(name: string): Bed {
    const n = name.toLowerCase();
    if (/fair|market|feira|mercado|mercadillo|stall/.test(n)) return "market";
    if (/park|plaza|praça|praca|square|hill|garden|morro|jard/.test(n)) return "park";
    if (/street|rua|avenue|avenida|calle|corner|esquina|bakery|padaria/.test(n)) return "street";
    return "quiet";
  }
  private faceEachOther(p: Actor, a: Actor) {
    p.yaw = Math.atan2(a.pos.x - p.pos.x, a.pos.z - p.pos.z);
    if (a.pose !== "sleep" && a.pose !== "sit") a.yaw = Math.atan2(p.pos.x - a.pos.x, p.pos.z - a.pos.z);
    this.cam.focus = a.pos.clone().add(p.pos).multiplyScalar(0.5);
  }

  private switchCharacter() {
    const list = [this.data.story.player, ...this.companions].filter((id) => this.actors.get(id)?.def.playable && this.actors.get(id)!.rig.root.visible);
    if (list.length < 2) { this.ui.toast(tr("No friend to switch to here."), 1500); return; }
    const i = list.indexOf(this.playerId);
    const next = list[(i + 1) % list.length];
    const prev = this.playerId;
    this.playerId = next;
    this.companions = [...new Set([...this.companions.filter((c) => c !== next), prev])];
    this.companions.forEach((c, k) => this.setBehavior(this.actors.get(c)!, { type: "follow", target: next, distance: 1.6 + k * 0.9 }));
    this.ui.toast(tr("Now playing as {name}", { name: this.actors.get(next)!.def.name }), 1600);
  }

  /**
   * v3.9 distance LOD for people: past ~13–22 m (by quality) the small face pieces (eyes, brows, mouth, smile, cheeks — a
   * dozen draw calls per person, a few pixels on screen) stop drawing; they come back before a face can be read.
   */
  private faceLod(a: Actor, far: boolean) {
    if (a.faceFar === far) return; a.faceFar = far;
    if (!a.faceParts) { const r = a.rig; a.faceParts = [...r.eyes, ...r.brows, r.mouth, r.smile, ...(r.head?.children ?? []).filter((c) => c.userData.keep && !(c as THREE.Mesh).castShadow)].filter((o): o is THREE.Object3D => !!o); }
    for (const o of a.faceParts) o.traverse((c) => c.layers.set(far ? 3 : 0));
  }
  /**
   * v4.0.1: two standing people never stand inside each other (two cast on one spot after a walk, a walk-in onto a friend,
   * a group slot next to a bystander): they ease apart to ~0.55 m, only onto free ground. Seated/sleeping people stay put.
   */
  private separate(dt: number) {
    const L = [...this.actors.values()].filter((a) => a.rig.root.visible && a.pose !== "sit" && a.pose !== "sleep" && a.pose !== "swing");
    const k = Math.min(1, dt * 8);
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j]; let dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z; const d = Math.hypot(dx, dz), min = 0.55;
      if (d >= min) continue;
      if (d < 1e-3) { dx = Math.sin(i + j); dz = Math.cos(i + j); } else { dx /= d; dz /= d; }
      const push = (min - d) * 0.5 * k, aMove = a.def.id !== this.playerId || this.selfTesting, bMove = b.def.id !== this.playerId || this.selfTesting;
      const sa = aMove && bMove ? push : push * 2;
      if (aMove && this.world.free(a.pos.x - dx * sa, a.pos.z - dz * sa, 0.3)) { a.pos.x -= dx * sa; a.pos.z -= dz * sa; }
      if (bMove && this.world.free(b.pos.x + dx * sa, b.pos.z + dz * sa, 0.3)) { b.pos.x += dx * sa; b.pos.z += dz * sa; }
    }
  }
  /** v4.0.1: would the speaker's lips be clear from this lens position (the same test Auto-QA runs on the final frame)? */
  private mouthClearFrom(pos: THREE.Vector3, aim: THREE.Vector3, sp: Actor): boolean {
    const p0 = this.camera.position.clone(), q0 = this.camera.quaternion.clone();
    this.camera.position.copy(pos); this.camera.lookAt(aim); this.camera.updateMatrixWorld();
    let ok = true; try { ok = !this.mouthCovered(sp); } catch { ok = true; }
    this.camera.position.copy(p0); this.camera.quaternion.copy(q0); this.camera.updateMatrixWorld();
    return ok;
  }
  private updateActors(dt: number) {
    if (dt > 0) this.separate(dt);
    const view = this.camTarget.clone().sub(this.camPos).normalize();
    const pl = this.actors.get(this.playerId);
    const faceD = this.settings.quality === "low" ? 13 : this.settings.quality === "medium" ? 17 : 22;
    for (const a of this.actors.values()) {
      if (!a.rig.root.visible && !a.lens) { if (a.blob) a.blob.visible = false; continue; }
      this.faceLod(a, a.pos.distanceTo(this.camPos) > faceD);
      a.t += dt;
      if (a.def.id !== this.playerId) this.npcThink(a, dt);
      a.pos.y = this.world.height(a.pos.x, a.pos.z);
      a.rig.root.position.copy(a.pos);
      a.rig.root.rotation.y = a.yaw;
      if (a.ride && a.pose === "swing") { const s = a.ride; a.yaw = s.yaw; a.speed = 0; seatRider(a.rig.root, s, a.rig.dims.shin + a.rig.height * 0.04 - 0.03); a.pos.x = a.rig.root.position.x; a.pos.z = a.rig.root.position.z; const pp = s.pumpPose(); a.rig.ride = { pump: pp.pump * (s.brake ? 0.2 : s.pump || 0.6), lean: pp.lean }; } // v4.2
      a.rig.gaze = this.gazeOf(a, pl ?? null); // v3.7 eyes + head on the speaker / listener / the player nearby
      const voiced = this.state === "dialogue" && this.dlgSpeaker === a.def.id ? this.audio.lip() : null; // v3.6 lip-sync from the recording
      const talking = (this.state === "dialogue" && this.dlgSpeaker === a.def.id && (!this.ui.typing.done || !!voiced)) || (a.chat ?? 0) > 0; // v4.0: + silent chat in a group
      a.rig.talking = talking; a.rig.lip = voiced;
      animate(a.rig, dt, a.speed, a.pose);
      if (a.rig.skinned) animateSkinned(a.rig, dt, a.speed, a.pose);
      // v4.0 living characters: gestures, idle fidgets, talking hands, emotion eyes, motion meter
      // v4.0.1: no fidgets inside a conversation
      live(a.rig, dt, { idle: a.speed < 0.05 && a.pose === "stand" && !(this.state === "dialogue" && this.dlgWho.has(a.def.id)), sitting: a.pose === "sit", sleeping: a.pose === "sleep", talking, reduce: !!this.settings.reduceMotion, riding: a.pose === "swing" });
      // v4.1: the same gesture on a library (rigged) body: arms retargeted from the storybook pose, nod / bow on head and spine
      const LG = a.rig.life?.g; if (a.rig.skinned && LG) { const gd = GESTURES[LG.name]; const gp = gd.f(LG.t, Math.min(1, LG.t / LG.dur)); retargetGesture(a.rig, LG.w, { left: LG.left, hands: gd.hands, head: gp.add?.head, torso: gp.add?.torso }); }
      if (a.hop) a.rig.body.position.y += a.hop; // v4.1: jumping the rope
      if (talking) a.rig.head.rotation.y += Math.sin(a.t * 2) * 0.06;
      // v4.3 hand-meet: a high-five with a friend aims the raised palm at the point between both raised shoulders
      if (a.meet) { const m = a.meet; m.t -= dt; const LG2 = a.rig.life?.g; if (m.t <= 0 || a.rig.skinned || m.with.rig.skinned || a.pose === "swing" || a.pose === "sleep") a.meet = undefined; else if (LG2?.name === "highfive" && LG2.w > 0.02) { meetPoint(a.rig, LG2.left, m.with.rig, m.with.rig.life?.g?.left ?? false, this._meetP); reachArm(a.rig, LG2.left, this._meetP, LG2.w); } }
      // v4.2 upright heads: every layer above may turn the head; the roll is clamped to ±4° relative to the body (no crooked heads)
      { const hu = uprightHead(a.rig, a.pose); a.headRaw = hu.raw; a.headRoll = hu.roll; if (a.rig.root.visible) this.noteHead(a, hu); }
      if (a.ride && a.pose === "swing") this.noteRide(a);
      let vis = !(this.cam.first && a.def.id === this.playerId && this.state === "play");
      if (this.cam.first && a.def.id === this.playerId && this.state !== "play") vis = true;
      const body = a.pos.clone().setY(a.pos.y + a.rig.height * 0.6);
      // never block the camera; v3.5: in a conversation, people who are not part of it and stand near the lens step out of shot
      // v3.6.1: the person a close-up is on is only hidden when the lens is really inside them (was 0.9 m: emptied close-ups)
      const onShot = this.state === "dialogue" && (a.def.id === this.dlgSpeaker || a.def.id === this.shotSp);
      let lens = a.def.id !== this.playerId && this.state !== "title" && this.camPos.distanceToSquared(body) < (onShot ? 0.2 : 0.8);
      if (!lens && this.state === "dialogue" && a.def.id !== this.playerId && a.def.id !== this.shotSp && a.def.id !== this.shotLs && a.def.id !== this.dlgSpeaker) {
        const to = body.clone().sub(this.camPos), d = to.length(), along = to.dot(view);
        const off = Math.sqrt(Math.max(0, d * d - along * along));
        lens = along > 0 && (d < 3.2 || (off < 0.7 && along < this.camPos.distanceTo(this.camTarget) - 0.4));
      }
      // v3.6.2: while exploring, someone (not the player) standing right in front of the lens and nearer than the player
      // (a dark head at the bottom edge of the frame) steps out of shot too; they come back as soon as the camera moves on
      if (!lens && this.state === "play" && a.def.id !== this.playerId && pl && !this.cam.first) {
        const to = body.clone().sub(this.camPos), d = to.length(), along = to.dot(view);
        lens = along > -0.2 && d < 2.2 && d < this.camPos.distanceTo(pl.pos) - 0.6;
      }
      a.lens = lens; a.rig.root.visible = vis && !lens;
      // v3.5 soft contact shadow under the feet
      if (a.blob) { a.blob.visible = a.rig.root.visible && a.pose !== "sleep"; a.blob.position.set(a.pos.x, a.pos.y + 0.03, a.pos.z); const k = a.rig.height * (a.pose === "sit" ? 0.62 : 0.5); a.blob.scale.set(k, k, 1); }
    }
    this.noteMeets(); // v4.3 hand-meet: palm gap of each high-five, for Auto-QA
  }
  /** v3.7: where someone looks (relative to their body): in a talk the listeners look at the speaker and the speaker at the
   * one they talk to; while exploring, people standing near the player glance at them. Null = their own idle look-around. */
  private gazeOf(a: Actor, pl: Actor | null): { yaw: number; pitch: number } | null {
    if (a.pose === "sleep") return null;
    let t: Actor | null = null, pt: THREE.Vector3 | null = null;
    if (this.state === "dialogue" && this.dlgSpeaker) {
      const sp = this.actors.get(this.dlgSpeaker) ?? null;
      if (sp === a) t = (this.shotLs ? this.actors.get(this.shotLs) : null) ?? (a !== pl ? pl : this.lastTalker && this.lastTalker !== a.def.id ? this.actors.get(this.lastTalker) ?? null : null);
      else if (sp && sp.rig.root.visible && sp.pos.distanceTo(a.pos) < 8) t = sp;
    } else if (this.state === "play" && pl) {
      // v4.1 eye contact: answering the player → the player; in a game → the ball in the air or the friend they face; the
      // player looks at whoever they are about to play with; otherwise someone standing near the player looks at them
      const g = a.group, B = g?.body;
      if (a !== pl && (a.reactT ?? 0) > 0) t = pl;
      else if (g && B && !(B.held && g.members[g.holder] === a) && a.pos.distanceTo(B.pos) < 14) pt = B.pos;
      else if (g && a.faceTo) { let bd = 1.2; for (const m of g.members) { if (m === a) continue; const d = m.pos.distanceTo(a.faceTo); if (d < bd) { bd = d; t = m; } } }
      else if (a === pl) { const n = this.pend?.a ?? this.actNear?.a; if (n && n.pos.distanceTo(a.pos) < 3.2) t = n; }
      else if (a.speed < 0.1 && a.pos.distanceTo(pl.pos) < 4) t = pl;
    }
    if (!pt && (!t || t === a || !t.rig.root.visible)) return null;
    const me = this.faceOf(a), to = pt ?? this.faceOf(t!);
    let yaw = Math.atan2(to.x - me.x, to.z - me.z) - a.yaw;
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    if (Math.abs(yaw) > 1.9) return null; // behind them: they do not twist round
    return { yaw, pitch: Math.atan2(to.y - me.y, Math.hypot(to.x - me.x, to.z - me.z)) };
  }
  private npcThink(a: Actor, dt: number) {
    if (a.pose === "swing") { a.speed = 0; a.nav = undefined; return; } // v4.2: on the swing (swingTick moves them)
    const b = a.behavior; let tx: number | null = null, tz: number | null = null, sp = 0;
    const ap = a.approach, pl = this.actors.get(this.playerId);
    if (this.state === "dialogue") {
      if (ap && !ap.done && !ap.back) { this.walkTo(a, ap.to, a.rig.hunch > 0.25 ? 1.3 : 2.4, dt); ap.t += dt; if (a.pos.distanceTo(ap.to) < 0.35 || ap.t > 6) this.arrived(a); return; }
      // v4.0: people who are not in this conversation and are away from it keep living (walking their route, wandering)
      const ambient = !ap && !this.dlgWho.has(a.def.id) && a.def.id !== this.shotSp && a.def.id !== this.shotLs && (b.type === "patrol" || b.type === "wander" || !!a.group) && !!pl && a.pos.distanceTo(pl.pos) > 6 && !(a.group && this.groupPaused(a.group));
      if (!ambient) { a.speed = damp(a.speed, 0, 8, dt); return; }
    }
    // v4.0: someone standing or sitting around notices the player walking up: a wave (an elder nods) and they turn to face them
    if (this.state === "play" && pl && a.pose !== "sleep" && !ap && a.rig.root.visible) {
      const L = lifeOf(a.rig), d = a.pos.distanceTo(pl.pos);
      if (d < 4.5 && !L.greeted) { L.greeted = true; if (a.behavior.type !== "follow" && !this.selfTesting) gesture(a.rig, a.rig.hunch > 0.25 || a.pose === "sit" ? "nod" : "wave", 0.25); }
      else if (d > 9) L.greeted = false;
      if (d < 4 && a.pose === "stand" && b.type === "idle" && a.speed < 0.1) {
        let dy = Math.atan2(pl.pos.x - a.pos.x, pl.pos.z - a.pos.z) - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        if (Math.abs(dy) > 0.5) a.yaw += dy * (1 - Math.exp(-2.2 * dt));
      }
    }
    // v3.7 walk-in: after the talk, back to where they were
    if (ap) {
      if (!ap.back) { ap.back = true; ap.t = 0; }
      this.walkTo(a, ap.home, a.rig.hunch > 0.25 ? 1.2 : 1.8, dt); ap.t += dt;
      // v3.9: someone brought in from far away walks out of the shot, then is put back on their own spot (out of sight)
      if (ap.farHome && (a.pos.distanceTo(ap.home) < 0.4 || ap.t > 12) && (!this.inView(a.pos, 1.2) || ap.t > 30)) { a.pos.copy(ap.farHome); a.nav = undefined; a.approach = undefined; a.speed = 0; return; }
      if (!ap.farHome && (a.pos.distanceTo(ap.home) < 0.4 || ap.t > 12)) { a.approach = undefined; a.speed = 0; }
      return;
    }
    if (b.type === "follow" && !a.group) {
      const t = this.actors.get(b.target); if (!t) return;
      const d = a.pos.distanceTo(t.pos), want = b.distance ?? 1.8;
      // v4.1: a child's pace, to a slot behind and beside the player (two friends never walk in one line or inside each other)
      const k = Math.max(0, this.companions.indexOf(a.def.id)); const slot = followSlot(t.pos, t.yaw, k, Math.min(want, 1.6));
      const v = followSpeed(d, want, a.rig.kid, a.rig.hunch > 0.25, t.speed);
      if (v > 0 || (t.speed < 0.1 && Math.hypot(slot.x - a.pos.x, slot.z - a.pos.z) > 0.7 && this.world.free(slot.x, slot.z, 0.33))) { const free = this.world.free(slot.x, slot.z, 0.33); tx = free ? slot.x : t.pos.x; tz = free ? slot.z : t.pos.z; sp = Math.max(v, 1.3); }
      else if (t.speed < 0.1) { let dy = Math.atan2(t.pos.x - a.pos.x, t.pos.z - a.pos.z) - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); if (Math.abs(dy) > 0.5 && !busy(a.rig)) a.yaw += dy * (1 - Math.exp(-3 * dt)); }
      if (d > 25 && (!this.inView(a.pos, 0) || d > 40)) { const f = this.world.freeSpot(t.pos.x - 1, t.pos.z - 1, 0.32, 6); a.pos.set(f ? f[0] : t.pos.x - 1, 0, f ? f[1] : t.pos.z - 1); a.pos.y = this.world.height(a.pos.x, a.pos.z); a.nav = undefined; }
      a.pose = this.input.sneak && t.def.id === this.playerId ? "crouch" : "stand";
    } else if (b.type === "patrol" && b.path.length) {
      const pt = b.path[a.patrolI % b.path.length];
      if (Math.hypot(a.pos.x - pt[0], a.pos.z - pt[1]) < 0.5) { a.t = -(b.pauseAt ?? 2); a.patrolI++; gesture(a.rig, a.rig.sack && a.patrolI % 2 ? "hoist" : "lookaround", 0.3); } // v4.0: a pause on the route is a small moment, not a freeze
      else if (a.t > 0) { tx = pt[0]; tz = pt[1]; sp = b.speed ?? 1.1; }
    } else if (a.group) {
      // v4.0 social (v4.1: also a friend who follows the player and stops to play with them): the group decides where each one goes and whom they face (updateGroups)
      if (a.goal && Math.hypot(a.goal.x - a.pos.x, a.goal.z - a.pos.z) > 0.25) { tx = a.goal.x; tz = a.goal.z; sp = a.goalSp ?? 1.6; }
      else if (a.faceTo) { let dy = Math.atan2(a.faceTo.x - a.pos.x, a.faceTo.z - a.pos.z) - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); a.yaw += dy * (1 - Math.exp(-5 * dt)); }
    } else if (b.type === "wander") {
      if (!a.target || a.pos.distanceTo(a.target) < 0.4 || a.t > 8) { const ang = Math.random() * 6.28; const f = this.world.freeSpot(a.pos.x + Math.cos(ang) * b.radius * 0.5, a.pos.z + Math.sin(ang) * b.radius * 0.5, 0.35, 2); a.target = f ? new THREE.Vector3(f[0], 0, f[1]) : a.pos.clone(); a.t = 0; }
      if (a.t > 2) { tx = a.target.x; tz = a.target.z; sp = 0.9; }
    }
    if (tx !== null && tz !== null) this.steer(a, tx, tz, sp, dt); // v3.8.1: around solids, never through them
    else { a.speed = damp(a.speed, 0, 6, dt); a.nav = undefined; }
  }

  // ---------------- v4.0 social groups: play, chat, friendly arguments ----------------
  private groups: Group[] = [];
  /** Builds the groups from everyone whose behaviour is play / chat / argue (chapter start and after a `place` step). */
  private formGroups() {
    for (const g of this.groups) { if (g.ball) { this.scene.remove(g.ball); g.ball.geometry.dispose(); } g.rope?.dispose(); }
    this.pend = null; this.playSit = null;
    this.groups = [];
    for (const a of this.actors.values()) { a.group = undefined; a.goal = null; a.faceTo = null; a.chat = 0; if (a.ride && !this.isPl(a)) this.dismount(a); }
    const here = (a: Actor | undefined): a is Actor => !!a && a.def.id !== this.playerId && a.rig.root.visible && a.pose === "stand";
    for (const a of this.actors.values()) {
      const b = a.behavior; if (a.group || !here(a) || (b.type !== "play" && b.type !== "chat" && b.type !== "argue")) continue;
      const others = (b.type === "argue" ? [b.with] : b.with ?? []).map((id) => this.actors.get(id)).filter((o): o is Actor => here(o) && !o.group && o !== a);
      const members = [a, ...others];
      const kind: Group["kind"] = b.type === "play" ? b.game ?? "ball" : b.type;
      if (members.length < 2 && kind !== "jumprope" && kind !== "swing") continue; // alone: they just live (idle life + fidgets)
      if (kind === "swing") { this.swingGroup(members); continue; } // v4.2
      const anchor = members.reduce((v, m) => v.add(m.pos), new THREE.Vector3()).multiplyScalar(1 / members.length);
      if (kind === "jumprope") { const f = this.world.freeSpot(anchor.x, anchor.z, 2.3, 6) ?? this.world.freeSpot(anchor.x, anchor.z, 1.45, 5); if (f) anchor.set(f[0], anchor.y, f[1]); } // v4.2: a rope needs open ground (not on top of a swing's path)
      const g: Group = { kind, members, anchor, t: 0, next: 0.6, turn: 0, dir: 1, holder: 0, seeker: 0, found: 0, hide: [], makeUp: b.type === "argue" ? b.makeUp ?? "highfive" : "highfive", phase: "", beat: 0, fly: null };
      // stand in a natural ring around the middle, facing it (free ground only)
      const r = kind === "chat" ? 0.85 : kind === "argue" ? 0.75 : kind === "clap" ? 0.5 : kind === "tag" ? 2.2 : kind === "ball" ? 1.9 : 1.3;
      members.forEach((m, i) => {
        const ang = (i / members.length) * Math.PI * 2 + 0.4, x = anchor.x + Math.cos(ang) * r, z = anchor.z + Math.sin(ang) * r;
        let f = this.world.freeSpot(x, z, 0.33, 3) ?? [m.pos.x, m.pos.z];
        // v4.0.1: never a slot on top of someone else standing there (a bystander at the same fair spot)
        for (let k = 0; k < 10 && [...this.actors.values()].some((o) => o !== m && !members.includes(o) && o.rig.root.visible && Math.hypot(o.pos.x - f[0], o.pos.z - f[1]) < 0.9); k++) { const a2 = ang + 0.5 * (k + 1), r2 = r + 0.6 * Math.ceil((k + 1) / 4); f = this.world.freeSpot(anchor.x + Math.cos(a2) * r2, anchor.z + Math.sin(a2) * r2, 0.33, 3) ?? f; }
        m.pos.set(f[0], this.world.height(f[0], f[1]), f[1]); m.yaw = Math.atan2(anchor.x - m.pos.x, anchor.z - m.pos.z); m.group = g; m.nav = undefined;
      });
      if (kind === "ball") { const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), mat("#e4483b", { rough: 0.55 })); ball.castShadow = true; this.scene.add(ball); g.ball = ball; g.body = new BallBody(ball); }
      if (kind === "jumprope") this.ropeFor(g);
      this.groups.push(g);
    }
  }
  /** A group stops (everyone just lives in place) while one of them is in the conversation on screen or the player stands among them. */
  private groupPaused(g: Group): boolean {
    if (this.state !== "play" && this.state !== "dialogue") return true;
    const pl = this.actors.get(this.playerId);
    return g.members.some((m) => this.dlgWho.has(m.def.id) && this.state === "dialogue") || (!!pl && this.state === "dialogue" && g.members.some((m) => m.pos.distanceTo(pl.pos) < 6)) || this.selfTesting && this.state === "dialogue";
  }
  private isPl(a: Actor | undefined) { return !!a && a.def.id === this.playerId;
  }
  private hand(a: Actor) { return new THREE.Vector3(a.pos.x + Math.sin(a.yaw) * 0.32, a.pos.y + a.rig.height * 0.62, a.pos.z + Math.cos(a.yaw) * 0.32); }
  private updateGroups(dt: number) {
    this.swingsStep(dt); // v4.2: the pendulums run every frame (also while a group waits for a conversation)
    for (const g of this.groups) {
      const M = g.members, n = M.length;
      for (const m of M) if (m.chat) m.chat = Math.max(0, m.chat - dt);
      if (g.ball) g.ball.visible = M.some((m) => m.rig.root.visible || this.isPl(m));
      for (const m of M) if (m.reactT) m.reactT = Math.max(0, m.reactT - dt);
      if (M.some((m) => (m.reactT ?? 0) > 0 && !this.isPl(m))) { for (const m of M) if (!this.isPl(m)) m.goal = null; if (g.body?.held && M[g.holder]) g.body.hold(this.hand(M[g.holder])); continue; } // v4.1: a friend answering the player — their game waits a moment
      if ((g.temp !== undefined || M.some((m) => this.isPl(m))) && this.endTempPlay(g, dt)) continue;
      if (this.groupPaused(g) || M.some((m) => !this.isPl(m) && ((!m.rig.root.visible && !m.lens) || m.group !== g))) { for (const m of M) { m.goal = null; } if (g.ball && g.body?.held && M[g.holder]) g.body.hold(this.hand(M[g.holder])); continue; }
      g.t += dt;
      const tick = g.t >= g.next;
      const say = (m: Actor, secs: number, ge?: Gesture, em?: Emotion) => { m.chat = secs; if (ge) gesture(m.rig, ge, 0.1); if (em) setExpression(m.rig, em); };
      const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
      if (g.kind === "chat") {
        if (tick) {
          g.next = g.t + 2.4 + Math.random() * 1.8; g.beat++;
          const prev = g.turn; g.turn = n > 2 ? (prev + 1 + Math.floor(Math.random() * (n - 1))) % n : (prev + 1) % n;
          const sp = M[g.turn];
          if (g.beat % 4 === 0) for (const m of M) { gesture(m.rig, "laugh", Math.random() * 0.3); setExpression(m.rig, "laugh"); }
          else { say(sp, 2.2, pick<Gesture>(["beat", "point", "shrug", "nod", "beat", "hips"]), pick<Emotion>(["warm", "joy", "curious", "calm"])); for (const m of M) if (m !== sp) { setExpression(m.rig, "warm"); if (Math.random() < 0.5) gesture(m.rig, "nod", 0.6 + Math.random() * 0.8); } }
        }
        const sp = M[g.turn]; for (const m of M) m.faceTo = m === sp ? (M[(g.turn + 1) % n].pos) : sp.pos;
      } else if (g.kind === "argue") {
        const [A, B] = M; const ph = arguePhase(g.t);
        if (ph !== g.phase) {
          g.phase = ph;
          if (ph === "sulk") { gesture(A.rig, "turnaway", 0); gesture(B.rig, "turnaway", 0.4); setExpression(A.rig, "sulky"); setExpression(B.rig, "sulky"); A.chat = B.chat = 0; }
          if (ph === "sorry") { setExpression(A.rig, "shy"); gesture(A.rig, "bow", 0.6); gesture(A.rig, "scratch", 0.2); A.chat = 2.2; gesture(B.rig, "pushaway", 1.2); }
          if (ph === "makeup") { setExpression(A.rig, "warm"); setExpression(B.rig, "joy"); gesture(A.rig, g.makeUp, 0.3, true); gesture(B.rig, g.makeUp, 0.3, true); if (g.makeUp === "highfive") this.highFive(A, B); }
          if (ph === "friends") { g.kind = "chat"; g.next = g.t + 1.5; g.beat = 3; for (const m of M) { m.goal = null; setExpression(m.rig, "joy"); gesture(m.rig, "laugh", 0.2); } continue; }
        }
        if (ph === "argue" && tick) { g.next = g.t + 1.8; g.turn = 1 - g.turn; const s = M[g.turn], l = M[1 - g.turn]; say(s, 1.6, pick<Gesture>(["hips", "point", "shake", "shrug"]), "cross"); setExpression(l.rig, "sulky"); if (Math.random() < 0.4) gesture(l.rig, Math.random() < 0.5 ? "crossed" : "shake", 0.5); }
        const away = (m: Actor, o: Actor) => new THREE.Vector3(m.pos.x * 2 - o.pos.x, m.pos.y, m.pos.z * 2 - o.pos.z);
        if (ph === "argue") { A.faceTo = B.pos; B.faceTo = A.pos; }
        else if (ph === "sulk") { A.faceTo = away(A, B); B.faceTo = away(B, A); }
        else if (ph === "sorry") { const d = A.pos.distanceTo(B.pos); A.faceTo = B.pos; B.faceTo = g.t > 15.6 ? A.pos : away(B, A); A.goal = d > 1.15 ? B.pos.clone().add(A.pos.clone().sub(B.pos).setY(0).normalize().multiplyScalar(1.05)) : null; A.goalSp = 0.8; } // never closer than an arm's length while B still says "leave me be"
        else if (ph === "makeup") { const want = g.makeUp === "hug" ? 0.62 : meetDistance(A.rig, B.rig) /* v4.3 hand-meet: close enough for the palms to touch */, d = A.pos.distanceTo(B.pos); A.faceTo = B.pos; B.faceTo = A.pos; A.goal = d > want + 0.08 ? B.pos.clone().add(A.pos.clone().sub(B.pos).setY(0).normalize().multiplyScalar(want)) : null; A.goalSp = 0.9; }
      } else if (g.kind === "ball") {
        this.ballTick(g, dt, tick);
      } else if (g.kind === "jumprope") {
        this.ropeTick(g, dt, tick);
      } else if (g.kind === "swing") {
        this.swingTick(g, dt, tick);
      } else if (g.kind === "clap") {
        if (tick) { g.next = g.t + 1.7; for (const m of M) { gesture(m.rig, n === 2 ? "pat" : "clap", Math.random() * 0.2, true); setExpression(m.rig, "joy"); } if (Math.random() < 0.3) { const c = M[Math.floor(Math.random() * n)]; if (c.def.id !== this.playerId) setExpression(c.rig, "laugh"); } }
        for (const m of M) m.faceTo = n === 2 ? M[1 - M.indexOf(m)].pos : g.anchor;
      } else if (g.kind === "tag") {
        // running round in a ring and laughing (no chasing anyone down): every few seconds they stop, laugh, and turn round
        const cyc = g.t % 9, running = cyc < 6.5;
        if (tick) { g.next = g.t + 9; g.dir = -g.dir; }
        if (!running && g.phase !== "rest") { g.phase = "rest"; for (const m of M) { gesture(m.rig, Math.random() < 0.5 ? "laugh" : "cheer", Math.random() * 0.3); setExpression(m.rig, "laugh"); } }
        if (running) g.phase = "run";
        const base = g.t * 0.85 * g.dir;
        M.forEach((m, i) => { if (!running) { m.goal = null; m.faceTo = g.anchor; return; } const a = base + (i / n) * Math.PI * 2; const x = g.anchor.x + Math.cos(a) * 2.2, z = g.anchor.z + Math.sin(a) * 2.2; m.goal = this.world.free(x, z, 0.33) ? new THREE.Vector3(x, 0, z) : null; m.goalSp = 2.3; m.faceTo = null; });
      } else if (g.kind === "hideseek") {
        const S = M[g.seeker], hiders = M.filter((m) => m !== S);
        if (g.phase === "") {
          g.phase = "count"; g.t = 0; g.found = 0; gesture(S.rig, "cover", 0, true); gesture(S.rig, "cover", 0); setExpression(S.rig, "calm");
          g.hide = hiders.map((_, i) => { const a = Math.random() * 6.28 + i * 2; const f = this.world.freeSpot(g.anchor.x + Math.cos(a) * 4.2, g.anchor.z + Math.sin(a) * 4.2, 0.33, 3); return f ? new THREE.Vector3(f[0], 0, f[1]) : g.anchor.clone(); });
          hiders.forEach((m, i) => { m.goal = g.hide[i]; m.goalSp = 2.2; setExpression(m.rig, "joy"); });
        }
        if (g.phase === "count") { S.faceTo = new THREE.Vector3(S.pos.x * 2 - g.anchor.x, 0, S.pos.z * 2 - g.anchor.z); hiders.forEach((m, i) => { if (m.pos.distanceTo(g.hide[i]) < 0.4) { m.goal = null; m.pose = "crouch"; } }); if (g.t > 6) { g.phase = "look"; gesture(S.rig, "lookaround", 0, true); setExpression(S.rig, "curious"); } }
        else if (g.phase === "look") { if (g.t > 9) g.phase = "seek"; }
        else if (g.phase === "seek") {
          const h = hiders[g.found];
          if (!h) { g.phase = "home"; g.t = 0; M.forEach((m, i) => { m.pose = "stand"; const a = (i / n) * 6.28; m.goal = new THREE.Vector3(g.anchor.x + Math.cos(a) * 1.3, 0, g.anchor.z + Math.sin(a) * 1.3); m.goalSp = 1.4; }); }
          else { const d = S.pos.distanceTo(h.pos); S.goal = d > 1.2 ? h.pos.clone().add(S.pos.clone().sub(h.pos).setY(0).normalize().multiplyScalar(1.1)) : null; S.goalSp = 1.6; S.faceTo = h.pos;
            if (d <= 1.25) { h.pose = "stand"; gesture(S.rig, "point", 0, true); gesture(S.rig, "laugh", 0.2); gesture(h.rig, "laugh", 0.3, true); setExpression(S.rig, "laugh"); setExpression(h.rig, "laugh"); h.faceTo = S.pos; g.found++; } }
        } else if (g.phase === "home" && g.t > 4) { g.seeker = (g.seeker + 1) % n; g.phase = ""; for (const m of M) { m.goal = null; m.faceTo = g.anchor; } }
      }
    }
  }
  private walkTo(a: Actor, to: THREE.Vector3, sp: number, dt: number) { this.steer(a, to.x, to.z, sp, dt); }

  // ---------------- v4.1 the player plays with the characters ----------------
  private bubble: Bubble | null = null;
  private actsEl: HTMLDivElement | null = null;
  private actsSig = "";
  private actSel = 0;
  private actNear: { a: Actor; acts: PlayAct[] } | null = null;
  /** a context action on its way: the player takes a couple of steps to the right distance first */
  private pend: { a: Actor; act: PlayAct; want: number; t: number } | null = null;
  private playSit: Actor | null = null;
  private pointT = -1;
  /** v4.1 self-test facts: actions answered, ball, rope, companions */
  private playLog: { tried: number; ok: number; failed: Array<{ chapter: string; who: string; act: string }>; acts: Record<string, number> } = { tried: 0, ok: 0, failed: [], acts: {} };
  private ballGround = (x: number, z: number) => this.world.height(x, z);
  private ballSolid = (x: number, z: number, r: number) => !this.world.free(x, z, r);
  private ropeFor(g: Group) {
    if (g.rope) return;
    const r = new Rope(mat("#d9473b", { rough: 0.6 })); /* a bright kid's rope: reads at any distance */ this.scene.add(r.mesh); g.rope = r; g.jumper = 0;
  }
  /** Ball game: real physics; whoever is closest catches it; a missed ball rolls and the nearest one fetches it. */
  private ballTick(g: Group, dt: number, tick: boolean) {
    const M = g.members, n = M.length, B = g.body!; const pl = this.actors.get(this.playerId)!;
    if (!B.held) {
      B.step(dt, this.ballGround, this.ballSolid);
      if (B.pos.y < this.world.height(B.pos.x, B.pos.z) + B.r - 0.03 || !this.world.free(B.pos.x, B.pos.z, B.r * 0.6)) B.facts.clips++;
      const order = [g.fly?.to_i ?? -1, ...M.keys()].filter((i) => i >= 0 && M[i]);
      for (const i of order) {
        const m = M[i]; if (!B.catchable(this.hand(m), m.pos)) continue;
        g.holder = i; B.hold(this.hand(m)); B.facts.catches++; g.fly = null; g.next = g.t + (this.isPl(m) ? 99 : 1.1 + Math.random() * 0.8);
        gesture(m.rig, "catch", 0, true); setExpression(m.rig, "joy");
        if (!this.isPl(m) && g.toPlayer) { this.say(m, "pass"); g.toPlayer = false; }
        if (this.isPl(m)) this.ui.toast(tr("You caught the ball!"), 1400);
        break;
      }
      if (!B.held && (B.rest > 0.4 || B.airT > 5)) {
        // fetch it: the nearest friend (never the player) walks over and picks it up
        let best: Actor | null = null, bd = 1e9; for (const m of M) { if (this.isPl(m)) continue; const d = m.pos.distanceTo(B.pos); if (d < bd) { bd = d; best = m; } }
        if (best) { if (bd < 0.55) { B.facts.misses++; g.holder = M.indexOf(best); B.hold(this.hand(best)); gesture(best.rig, "catch", 0, true); g.next = g.t + 1; for (const m of M) m.goal = null; } else { best.goal = B.pos.clone(); best.goalSp = 2.2; } }
        else if (pl.pos.distanceTo(B.pos) < 0.8) { g.holder = M.indexOf(pl); B.hold(this.hand(pl)); }
      }
    } else {
      const h = M[g.holder] ?? M[0]; B.hold(this.hand(h));
      if (!this.isPl(h) && tick && n > 1) {
        const inGame = M.findIndex((m) => this.isPl(m));
        let to = inGame >= 0 && inGame !== g.holder && Math.random() < 0.55 ? inGame : (g.holder + 1 + Math.floor(Math.random() * (n - 1))) % n;
        if (to === g.holder) to = (to + 1) % n;
        this.passBall(g, h, M[to], Math.random() < 0.35);
      }
    }
    const tgt = g.fly ? M[g.fly.to_i] : M[g.holder];
    for (const m of M) m.faceTo = !tgt ? null : m === tgt ? (B.held ? M[(M.indexOf(m) + 1) % n].pos : B.pos) : (B.held ? tgt.pos : B.pos);
  }
  private passBall(g: Group, from: Actor, to: Actor, kick: boolean) {
    const B = g.body!; const M = g.members;
    gesture(from.rig, kick ? "kick" : "throw", 0, true); gesture(to.rig, "catch", kick ? 0.35 : 0.5, true);
    setExpression(from.rig, "joy"); setExpression(to.rig, "curious");
    from.yaw = Math.atan2(to.pos.x - from.pos.x, to.pos.z - from.pos.z);
    const d = from.pos.distanceTo(to.pos);
    if (kick) B.kickTo(new THREE.Vector3(from.pos.x + Math.sin(from.yaw) * 0.35, from.pos.y + B.r, from.pos.z + Math.cos(from.yaw) * 0.35), to.pos);
    else B.throwTo(this.hand(from), this.hand(to), clamp(0.55 + d * 0.09, 0.6, 1.3));
    g.fly = { from: B.pos.clone(), to: to.pos.clone(), t: 0, dur: 1, apex: 0, to_i: M.indexOf(to) };
  }
  /**
   * Jump rope: two holders turn a real rope and the others take turns jumping in the middle; with only two, each turns
   * their own rope in turn while the other cheers. The player joins in the middle.
   */
  private ropeTick(g: Group, dt: number, tick: boolean) {
    const M = g.members, n = M.length, R = g.rope!; if (!R) return;
    const pi = M.findIndex((m) => this.isPl(m));
    const holders = n >= 3 ? M.filter((m, i) => i !== pi && (pi >= 0 || i !== g.jumper)).slice(0, 2) : [];
    if (tick) { g.next = g.t + 7; if (pi < 0) g.jumper = ((g.jumper ?? 0) + 1) % n; }
    const J = pi >= 0 ? M[pi] : M[(g.jumper ?? 0) % n];
    if (holders.length === 2) {
      // holders 1.4 m either side of the middle, facing each other; the jumper in the middle
      let [A, B] = holders; if (g.ropeMode !== "two") { g.ropeMode = "two"; this.ropeAxis(g, 1.45, 1.0); if (this.isPl(J)) { const f = this.world.freeSpot(g.anchor.x, g.anchor.z, 0.3, 1.5); if (f) J.pos.set(f[0], this.world.height(f[0], f[1]), f[1]); J.yaw = Math.atan2(-Math.sin(g.dir), Math.cos(g.dir)); } }
      const ax = new THREE.Vector3(Math.cos(g.dir), 0, Math.sin(g.dir));
      const mid = g.anchor;
      const want = (s: number) => { const x = mid.x + ax.x * 1.45 * s, z = mid.z + ax.z * 1.45 * s; const f = this.world.freeSpot(x, z, 0.33, 2); return f ? new THREE.Vector3(f[0], 0, f[1]) : new THREE.Vector3(x, 0, z); };
      const wa = want(-1), wb = want(1); if (A.pos.distanceTo(wa) + B.pos.distanceTo(wb) > A.pos.distanceTo(wb) + B.pos.distanceTo(wa)) [A, B] = [B, A]; // nobody crosses over
      A.goal = wa; B.goal = wb; A.goalSp = B.goalSp = 1.7; A.faceTo = B.pos; B.faceTo = A.pos;
      if (!this.isPl(J)) { J.goal = mid.clone(); J.goalSp = 1.2; J.faceTo = new THREE.Vector3(mid.x + ax.z, 0, mid.z - ax.x); }
      if (!this.isPl(J) && J.rig.life?.g?.name === "jumprope") settle(J.rig);
      for (const h of holders) if (h.rig.life?.g?.name !== "turnrope" && !h.rig.life?.q.length) { gesture(h.rig, "turnrope", 0, true); setExpression(h.rig, "joy"); }
      const ha = handOf(A.rig, "R"), hb = handOf(B.rig, "R");
      const gy = this.world.height(mid.x, mid.z), hy = (ha.y + hb.y) / 2 - gy;
      R.update(dt, ha, hb, Math.max(hy, J.rig.height + 0.22 - hy), this.world.height(J.pos.x, J.pos.z), false); // over the jumper's head, brushing the ground
      J.hop = R.hop(J.rig.kid ? 0.2 : 0.16);
      for (const m of M) if (m !== J && !holders.includes(m)) { m.faceTo = J.pos; if (tick) { gesture(m.rig, "clap", 0.2); setExpression(m.rig, "joy"); } m.hop = 0; }
      for (const h of holders) h.hop = 0;
    } else {
      // one rope, turned by the jumper (hands by the hips, over the head and under the feet)
      if (!this.isPl(J) && J.rig.life?.g?.name !== "jumprope" && !J.rig.life?.q.length) { gesture(J.rig, "jumprope", 0, true); setExpression(J.rig, "laugh"); }
      if (g.ropeMode !== `solo:${J.def.id}`) { g.ropeMode = `solo:${J.def.id}`; const a0 = g.anchor.clone(); g.anchor.copy(J.pos); this.ropeAxis(g, 0.35, 0.95); g.anchor.copy(a0); g.dir += Math.PI / 2; }
      if (!this.isPl(J) && n > 1) { J.faceTo = new THREE.Vector3(J.pos.x + Math.sin(g.dir), 0, J.pos.z + Math.cos(g.dir)); }
      const fwd = new THREE.Vector3(Math.sin(J.yaw), 0, Math.cos(J.yaw));
      R.update(dt, handOf(J.rig, "L"), handOf(J.rig, "R"), J.rig.height * 0.62, this.world.height(J.pos.x, J.pos.z), true, fwd);
      J.hop = R.hop(J.rig.kid ? 0.2 : 0.15);
      for (const m of M) if (m !== J) { if (["jumprope", "turnrope"].includes(m.rig.life?.g?.name ?? "")) settle(m.rig); m.hop = 0; m.faceTo = J.pos; if (tick) { gesture(m.rig, Math.random() < 0.3 ? "cheer" : "clap", Math.random() * 0.2, true); setExpression(m.rig, "joy"); } }
      if (n === 1) J.faceTo = null;
    }
    R.mesh.visible = M.some((m) => m.rig.root.visible);
  }
  /**
   * v4.1: the line a rope turns around: the first direction (and a nearby middle) where the whole sweep — `half` m each
   * way along the line and `reach` m out to both sides — is open ground (no swing post, trunk or wall in the way).
   */
  private ropeAxis(g: Group, half: number, reach: number) {
    let best = { score: 1e9, ang: 0, at: g.anchor.clone() };
    // v4.2: a second ring 2.8 m out (a swing's seat path is solid now: a rope game "at the swing" turns beside it)
    const centers = [g.anchor.clone(), ...[1.4, 2.8].flatMap((rr) => [0, 1, 2, 3, 4, 5].map((k) => { const f = this.world.freeSpot(g.anchor.x + Math.cos(k + (rr > 2 ? 0.5 : 0)) * rr, g.anchor.z + Math.sin(k + (rr > 2 ? 0.5 : 0)) * rr, 0.5, 3); return f ? new THREE.Vector3(f[0], g.anchor.y, f[1]) : null; })).filter((v): v is THREE.Vector3 => !!v)];
    for (const c of centers) for (let k = 0; k < 8; k++) {
      const ang = (k * Math.PI) / 8, ux = Math.cos(ang), uz = Math.sin(ang); let bad = 0;
      for (let t = -half - 0.3; t <= half + 0.31; t += 0.3) for (const o of [-reach, -reach / 2, 0, reach / 2, reach]) if (!this.world.free(c.x + ux * t - uz * o, c.z + uz * t + ux * o, 0.06)) bad++;
      const score = bad * 10 + c.distanceTo(g.anchor);
      if (score < best.score) best = { score, ang, at: c };
      if (bad === 0 && c === centers[0]) break;
    }
    g.dir = best.ang + 1e-4; g.anchor.copy(best.at);
  }
  /** Temporary play with the player (clapping game, hide-and-seek, ball, rope): ends when the player walks away. */
  private endTempPlay(g: Group, dt: number): boolean {
    const pl = this.actors.get(this.playerId)!;
    if (g.temp === undefined) { if (pl.pos.distanceTo(g.anchor) > (g.kind === "ball" ? 16 : 5) || this.state === "dialogue") this.leavePlay(g); return false; }
    g.temp += dt;
    const far = g.members.every((m) => this.isPl(m) || m.pos.distanceTo(pl.pos) > (g.kind === "hideseek" ? 16 : 5.5));
    const done = far || g.temp! > (g.kind === "clap" ? 9 : g.kind === "hideseek" ? 60 : 1e9) || this.state === "dialogue";
    if (!done) return false;
    this.leavePlay(g);
    return true;
  }
  private leavePlay(g: Group) {
    const pl = this.actors.get(this.playerId)!;
    if (g.temp === undefined) {
      // the player leaves a game the kids were already playing: they go on without them
      const i = g.members.indexOf(pl); if (i >= 0) { g.members.splice(i, 1); if (g.holder >= g.members.length || g.holder === i) { g.holder = 0; } if (g.body && !g.body.held && g.fly?.to_i === i) g.fly = null; pl.group = undefined; pl.hop = 0; }
      if (g.jumper !== undefined) g.jumper = 0;
      return;
    }
    for (const m of g.members) { m.group = undefined; m.goal = null; m.faceTo = null; m.hop = 0; if (m.pose === "crouch" && !this.isPl(m)) m.pose = "stand"; if (!this.isPl(m)) gesture(m.rig, "wave", 0.2); }
    if (g.ball) { this.scene.remove(g.ball); g.ball.geometry.dispose(); }
    g.rope?.dispose();
    this.groups = this.groups.filter((x) => x !== g);
  }
  /** A short kind bubble over someone's head for an action (no voice recording needed, never story words). */
  private say(a: Actor, act: PlayAct) {
    if (!this.bubble) return;
    this.bubble.say(a.def.id, reactionText(act, this.lang(), a.def.id.length * 7 + Math.floor(this.played)), 2.2);
    if (!this.selfTesting) this.audio.voice(a.rig.kid ? 1.3 : a.rig.hunch > 0.25 ? 0.75 : 0.95);
  }
  private lang() { return uiLang(); }
  /** What the player can do next to someone right now. */
  private playTarget(p: Actor): { a: Actor; acts: PlayAct[] } | null {
    if (this.carried || this.input.sneak) return null;
    // holding the ball: pass or kick to whoever you face in that game (any distance up to 14 m)
    const g0 = this.groups.find((g) => g.kind === "ball" && g.members.includes(p) && g.body?.held && g.members[g.holder] === p);
    if (g0) {
      let best: Actor | null = null, bs = -1e9;
      for (const m of g0.members) { if (m === p) continue; const d = m.pos.distanceTo(p.pos); if (d > 14) continue; const a = Math.atan2(m.pos.x - p.pos.x, m.pos.z - p.pos.z) - p.yaw; const c = Math.cos(a); const sc = c * 2 - d * 0.08; if (sc > bs) { bs = sc; best = m; } }
      if (best) return { a: best, acts: ["pass", "kick"] };
    }
    if (this.playSit) return { a: this.playSit, acts: ["stand", "wave"] };
    if (this.playRide) return { a: p, acts: ["getoff"] }; // v4.2
    const free = this.freeSwingNear(p);
    let best: Actor | null = null, bd = 2.3;
    for (const a of this.actors.values()) {
      if (a === p || !a.rig.root.visible || a.pose === "sleep" || a.approach) continue;
      const d = Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z); if (d < bd) { bd = d; best = a; }
    }
    if (!best) return free && !this.carried && !this.input.sneak ? { a: p, acts: ["swing"] } : null;
    const calm = !["tense", "sad"].includes(this.chapter?.mood ?? "calm") && this.world.time !== "night";
    const acts = actionsFor({ bond: bondOf(best.def, best.rig.kid, p.rig.kid, this.companions.includes(best.def.id)), kid: best.rig.kid, pose: best.pose, sleeping: best.pose === "sleep", game: best.group?.kind, joined: !!best.group && best.group.members.includes(p) }, { hasBall: false, sitting: p.pose === "sit", calm, sneaking: this.input.sneak, carrying: !!this.carried, freeSwing: !!free });
    return acts.length ? { a: best, acts } : null;
  }
  /** Chips over the prompt: every action next to that person, the highlighted one is what E / A / a tap on the prompt does. */
  private showActs(t: { a: Actor; acts: PlayAct[] } | null, storyPrompt: boolean) {
    if (!this.actsEl) return;
    const sig = t ? `${t.a.def.id}|${t.acts.join(",")}|${this.actSel}|${storyPrompt}|${this.lang()}` : "";
    if (sig === this.actsSig) return; this.actsSig = sig;
    this.actsEl.classList.toggle("on", !!t); this.actsEl.innerHTML = "";
    if (!t) return;
    t.acts.slice(0, 4).forEach((act, i) => {
      const b = document.createElement("button"); if (i === this.actSel % t.acts.length && !storyPrompt) b.className = "sel";
      b.innerHTML = `<b>${i + 1}</b>${ACT_ICON[act]} ${actLabel(act, t.a.def.name, this.lang())}`;
      b.addEventListener("click", (e) => { e.stopPropagation(); this.doPlay(t.a, act); });
      this.actsEl!.appendChild(b);
    });
  }
  /** Do a context action: walk to the right distance, then both play their part. */
  private doPlay(a: Actor, act: PlayAct, now = false) {
    const p = this.actors.get(this.playerId)!;
    const want = act === "hug" ? 0.62 : act === "highfive" ? meetDistance(p.rig, a.rig) /* v4.3 hand-meet */ : act === "clap" ? 0.7 : act === "wave" || act === "pass" || act === "kick" || act === "ball" || act === "stand" || act === "swing" || act === "pushswing" || act === "getoff" ? 99 : act === "sit" ? 99 : 1.4;
    this.pend = { a, act, want, t: 0 };
    if (now) this.pendTick(p, 0, true);
  }
  private pendTick(p: Actor, dt: number, force = false) {
    const pd = this.pend; if (!pd) return;
    const a = pd.a, d = Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z);
    pd.t += dt;
    if (!force && d > pd.want + 0.06 && pd.t < 1.6) {
      p.yaw = Math.atan2(a.pos.x - p.pos.x, a.pos.z - p.pos.z); p.speed = 1.4; this.stepPlayer(p, dt * Math.min(1, (d - pd.want) / (1.4 * dt + 1e-6))); return;
    }
    if (force && d > pd.want && pd.want < 5) {
      // the self-test: stand at the right distance at once (on free ground)
      const k = (d - pd.want) / Math.max(d, 1e-3); const x = p.pos.x + (a.pos.x - p.pos.x) * k, z = p.pos.z + (a.pos.z - p.pos.z) * k;
      if (this.world.free(x, z, 0.3)) { p.pos.set(x, this.world.height(x, z), z); }
      else if (pd.act === "highfive" || pd.act === "hug") { // v4.3: the straight line is blocked: try round the friend at the same distance
        const a0 = Math.atan2(p.pos.x - a.pos.x, p.pos.z - a.pos.z);
        let put = false; for (const rr of [0.3, 0.2]) { for (const da of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, Math.PI]) { const xx = a.pos.x + Math.sin(a0 + da) * pd.want, zz = a.pos.z + Math.cos(a0 + da) * pd.want; if (this.world.free(xx, zz, rr)) { p.pos.set(xx, this.world.height(xx, zz), zz); put = true; break; } } if (put) break; }
      }
    }
    this.pend = null; p.speed = 0; this.firePlay(p, a, pd.act);
  }
  private firePlay(p: Actor, a: Actor, act: PlayAct) {
    this.beamQuiet = 6; // v4.2.1: no light column across a play moment
    const re = REACTIONS[act]; this.playLog.acts[act] = (this.playLog.acts[act] ?? 0) + 1;
    const face = () => { p.yaw = Math.atan2(a.pos.x - p.pos.x, a.pos.z - p.pos.z); if (a.pose === "stand" && (!a.group || act === "highfive" || act === "hug")) a.yaw = Math.atan2(p.pos.x - a.pos.x, p.pos.z - a.pos.z); }; // v4.3: a high-five / hug turns the friend to the player even inside a game
    if (act === "pass" || act === "kick") {
      const g = this.groups.find((x) => x.kind === "ball" && x.members.includes(p)); if (!g) return;
      face(); this.passBall(g, p, a, act === "kick"); g.toPlayer = true; this.say(a, act); return;
    }
    if (act === "ball") {
      const g = a.group; if (!g || g.kind !== "ball") return;
      if (!g.members.includes(p)) g.members.push(p); p.group = g; g.toPlayer = true;
      const h = g.members[g.holder]; if (h && h !== p && g.body?.held) { g.next = g.t + 0.6; this.passBall(g, h, p, false); }
      this.say(a, "ball"); face(); this.ui.toast(tr("Catch it! Then press {key} to pass.", { key: this.keyLabel() }), 2600); return;
    }
    if (act === "rope") {
      const g = a.group; if (!g || g.kind !== "jumprope") return;
      if (!g.members.includes(p)) g.members.push(p); p.group = g; g.next = g.t + 9;
      // the player stands in the middle; the two friends become the holders
      const mid = g.anchor; const f = this.world.freeSpot(mid.x, mid.z, 0.3, 2); if (f) p.pos.set(f[0], this.world.height(f[0], f[1]), f[1]);
      for (const m of g.members) if (m !== p) { setExpression(m.rig, "laugh"); }
      this.say(a, "rope"); this.ui.toast(tr("Jump! The rope comes round in time."), 2200); return;
    }
    if (act === "sit") {
      const right = new THREE.Vector3(Math.cos(a.yaw), 0, -Math.sin(a.yaw));
      for (const s of [0.62, -0.62, 0.8, -0.8]) { const x = a.pos.x + right.x * s, z = a.pos.z + right.z * s; if (this.world.free(x, z, 0.22) || this.seatAt(x, z)) { p.pos.set(x, a.pos.y, z); break; } }
      p.yaw = a.yaw; p.pose = "sit"; p.speed = 0; this.playSit = a; this.seat(p);
      gesture(a.rig, "nod", 0.4); setExpression(a.rig, "warm"); setExpression(p.rig, "warm"); this.say(a, "sit"); return;
    }
    if (act === "stand") { this.playSit = null; p.pose = "stand"; this.say(a, "stand"); gesture(a.rig, "wave", 0.3); return; }
    // v4.2 swings: ride a free one, push a friend's seat gently from behind, get off (the seat slows down first)
    if (act === "swing") { const sw = this.freeSwingNear(p, 3); if (!sw) return; this.mount(p, sw); this.playRide = sw; setExpression(p.rig, "joy"); const f = this.swingFriend(sw); if (f) { this.say(f, "swing"); setExpression(f.rig, "joy"); gesture(f.rig, "cheer", 0.2); } this.ui.toast(tr("Hold on tight! Press {key} to get off.", { key: this.keyLabel() }), 2600); return; }
    if (act === "getoff") { this.getOff(p); return; }
    if (act === "pushswing") {
      const sw = a.ride; if (!sw) return;
      const at = sw.pushSpot(Math.max(sw.amplitude(), 0.4)); const f = this.world.freeSpot(at.x, at.z, 0.32, 1.2) ?? [at.x, at.z];
      p.pos.set(f[0], this.world.height(f[0], f[1]), f[1]); p.yaw = sw.yaw; p.speed = 0; this.pend = null;
      this.playerPush = { sw, t: 0 }; a.reactT = 2.2;
      gesture(p.rig, "push", 0.2, true); setExpression(p.rig, "joy");
      gesture(a.rig, "laugh", 0.5, true); setExpression(a.rig, "laugh"); this.say(a, "pushswing"); this.audio.chime(); return;
    }
    if (act === "clap" || act === "hide") {
      face();
      const g: Group = { kind: act === "clap" ? "clap" : "hideseek", members: act === "clap" ? [a, p] : [a, p], anchor: a.pos.clone().add(p.pos).multiplyScalar(0.5), t: 0, next: 0.4, turn: 0, dir: 1, holder: 0, seeker: 0, found: 0, hide: [], makeUp: "highfive", phase: "", beat: 0, fly: null, temp: 0 };
      if (a.group && a.group.temp === undefined) return; // already in a game of their own
      a.group = g; p.group = g; this.groups.push(g);
      if (act === "clap") { gesture(p.rig, "pat", 0, true); gesture(a.rig, "pat", 0.1, true); }
      this.say(a, act); if (act === "hide") this.ui.toast(tr("{name} is counting… go hide!", { name: a.def.name }), 2600); return;
    }
    // wave / high-five / hug
    a.reactT = act === "wave" ? 1.6 : 2.2;
    face(); settle(a.rig);
    if (act === "highfive") this.highFive(p, a, 0); // v4.3 hand-meet: both palms to one point
    if (re.player) gesture(p.rig, re.player, 0, true);
    if (re.gesture) gesture(a.rig, re.gesture, act === "wave" ? 0.35 : 0.12, true);
    setExpression(a.rig, re.emotion); setExpression(p.rig, re.emotion);
    this.say(a, act);
    if (act !== "wave") this.audio.chime();
  }
  /**
   * v4.1 self-test of playing with the characters (once per chapter, then everyone is put back): every action next to up
   * to three people must get an answer (gesture + face + bubble), the ball must be caught and stay out of solids, the
   * rope must turn without going through anything while the jumper is in the air, and friends must keep up with a walk.
   */
  private playCheck(chapter: string, part: "all" | "team" = "all") {
    const p = this.actors.get(this.playerId)!;
    const keep = [...this.actors.values()].map((a) => ({ a, pos: a.pos.clone(), yaw: a.yaw, pose: a.pose, nav: a.nav }));
    const out = { tried: 0, ok: 0, failed: [] as Array<{ chapter: string; who: string; act: string }>, ball: { catches: 0, clips: 0, passes: 0 }, rope: { sweeps: 0, clips: 0, miss: 0, holders: 0 }, companions: [] as Array<{ who: string; gap: number }>, overlaps: 0, swing: { groups: 0, pushes: 0, playerRide: 0, playerPush: 0, getOff: 0, turns: 0 } };
    const sim = (secs: number, each?: () => void) => { for (let t = 0; t < secs; t += 0.05) { this.updateGroups(0.05); this.updateActors(0.05); each?.(); } };
    try {
      const people = part === "team" ? [] : [...this.actors.values()].filter((a) => a !== p && a.rig.root.visible && a.pose !== "sleep" && !a.approach).slice(0, 3);
      for (const a of people) {
        const acts = actionsFor({ bond: bondOf(a.def, a.rig.kid, p.rig.kid, this.companions.includes(a.def.id)), kid: a.rig.kid, pose: a.pose, sleeping: false }, { hasBall: false, sitting: false, calm: true, sneaking: false, carrying: false }).filter((x) => x === "wave" || x === "highfive" || x === "hug");
        for (const act of acts) {
          const f = this.world.freeSpot(a.pos.x + Math.sin(a.yaw) * 1.2, a.pos.z + Math.cos(a.yaw) * 1.2, 0.33, 3); if (!f) continue;
          p.pos.set(f[0], this.world.height(f[0], f[1]), f[1]);
          const L = lifeOf(a.rig); L.q.length = 0; L.g = null; this.bubble?.hide(); if (this.bubble) this.bubble.who = "";
          out.tried++; this.doPlay(a, act, true);
          let moved = false; sim(1.0, () => { if (L.g || L.q.length) moved = true; });
          const said = !!this.bubble && this.bubble.who === a.def.id && !!this.bubble.el.textContent;
          const face = a.rig.mood === REACTIONS[act].emotion;
          if (moved && said && face) out.ok++; else out.failed.push({ chapter, who: a.def.name ?? a.def.id, act });
        }
      }
      const ropeWatch = (g: Group) => { const R = g.rope!; for (const q of R.pts) if (!this.world.free(q.x, q.z, 0.01) && q.y < this.world.height(q.x, q.z) + 2.2) { out.rope.clips++; break; } const pi = g.members.findIndex((m) => this.isPl(m)); const J = pi >= 0 ? g.members[pi] : g.members[(g.jumper ?? 0) % g.members.length]; if (R.low < 0.03 && Math.cos(R.angle) < -0.95 && (J?.hop ?? 0) < 0.03) out.rope.miss++; };
      for (const g of part === "team" ? [] : [...this.groups]) {
        if (g.kind === "ball" && g.body && g.members.length >= 2 && g.members.every((m) => m.rig.root.visible)) {
          const a = g.members[0]; const f = this.world.freeSpot(g.anchor.x + 1.6, g.anchor.z + 1.6, 0.33, 4); if (f) p.pos.set(f[0], this.world.height(f[0], f[1]), f[1]);
          const c0 = g.body.facts.catches; this.doPlay(a, "ball", true);
          let held = false; sim(6, () => { if (!held && g.body!.held && g.members[g.holder] === p) held = true; });
          if (held) { const to = g.members.find((m) => m !== p)!; this.doPlay(to, "pass", true); out.ball.passes++; sim(4); }
          out.ball.catches += g.body.facts.catches - c0; out.ball.clips += g.body.facts.clips;
          this.leavePlay(g);
        }
        if (g.kind === "jumprope" && g.rope && g.members.every((m) => m.rig.root.visible)) {
          const s0 = g.rope.sweeps; sim(3, () => ropeWatch(g));
          const a = g.members[0]; this.doPlay(a, "rope", true); sim(4, () => ropeWatch(g));
          out.rope.holders = g.members.filter((m) => m.rig.life?.g?.name === "turnrope").length;
          out.rope.sweeps += g.rope.sweeps - s0; this.leavePlay(g);
        }
      }
      // v4.2 swings: kids take turns and push; the player pushes a friend's seat, rides, and gets off again
      for (const g of part === "team" ? [] : this.groups.filter((x) => x.kind === "swing" && x.sw)) {
        const s = g.sw!; out.swing.groups++; const p0 = s.facts.pushes, t0 = s.facts.turns;
        if (!s.rider) { const m = g.members.find((x) => x.pose === "stand" && x.rig.root.visible); if (m) this.mount(m, s); }
        g.rounds = g.t + 9; sim(8);
        const rider = s.rider ? this.actors.get(s.rider) : undefined;
        if (rider && !this.isPl(rider)) { const L = lifeOf(rider.rig); L.q.length = 0; L.g = null; this.bubble?.hide(); if (this.bubble) this.bubble.who = ""; this.doPlay(rider, "pushswing", true); let moved = false; sim(3.4, () => { if (L.g || L.q.length) moved = true; }); out.tried++; const said = !!this.bubble && this.bubble.who === rider.def.id; if (moved && said && rider.rig.mood === REACTIONS.pushswing.emotion) { out.ok++; out.swing.playerPush++; } else out.failed.push({ chapter, who: rider.def.name ?? rider.def.id, act: "pushswing" }); }
        // the seat comes to rest, the rider steps off; the player climbs on, swings, gets off
        if (s.rider) { const r0 = this.actors.get(s.rider); if (r0) this.dismount(r0); } s.angle = 0; s.vel = 0; s.brake = false;
        p.pos.copy(s.waitSpot(1)); p.pos.y = this.world.height(p.pos.x, p.pos.z); g.offer = 99;
        out.tried++; this.doPlay(p, "swing", true); sim(5);
        if (p.ride === s && p.pose === "swing") { out.ok++; out.swing.playerRide++; } else out.failed.push({ chapter, who: "swing", act: "swing" });
        this.getOff(p); sim(7); if (!p.ride && !this.playRide) out.swing.getOff++; else { this.dismount(p); out.failed.push({ chapter, who: "swing", act: "getoff" }); }
        out.swing.pushes += s.facts.pushes - p0; out.swing.turns += s.facts.turns - t0; g.offer = 0;
      }
      // friends keep up with a walk (6 s at walking pace, then a run)
      const comp = this.companions.map((id) => this.actors.get(id)).filter((a): a is Actor => !!a && a.rig.root.visible && a.behavior.type === "follow");
      if (comp.length) {
        let dir = -1; for (let k = 0; k < 8 && dir < 0; k++) { const ang = k * Math.PI / 4; let ok = true; for (let d = 1; d <= 14 && ok; d += 1) ok = this.world.free(p.pos.x + Math.sin(ang) * d, p.pos.z + Math.cos(ang) * d, 0.4); if (ok) dir = ang; }
        if (dir >= 0) {
          comp.forEach((c, k) => { const sl = followSlot(p.pos, dir, k, 1.6); const f = this.world.freeSpot(sl.x, sl.z, 0.33, 3); if (f) c.pos.set(f[0], this.world.height(f[0], f[1]), f[1]); });
          const gap = new Map<string, number>(); let t = 0;
          sim(6.5, () => { t += 0.05; p.yaw = dir; p.speed = t < 4 ? 3.1 : 5.2; this.stepPlayer(p, 0.05); if (t > 1.5) for (const c of comp) gap.set(c.def.id, Math.max(gap.get(c.def.id) ?? 0, Math.hypot(c.pos.x - p.pos.x, c.pos.z - p.pos.z))); for (let i = 0; i < comp.length; i++) { if (Math.hypot(comp[i].pos.x - p.pos.x, comp[i].pos.z - p.pos.z) < 0.4) out.overlaps++; for (let j = i + 1; j < comp.length; j++) if (Math.hypot(comp[i].pos.x - comp[j].pos.x, comp[i].pos.z - comp[j].pos.z) < 0.4) out.overlaps++; } });
          p.speed = 0;
          for (const c of comp) out.companions.push({ who: c.def.name ?? c.def.id, gap: +(gap.get(c.def.id) ?? 0).toFixed(2) });
        }
      }
    } catch (e) { console.warn("[selftest] play check", e); }
    for (const g of [...this.groups]) if (g.temp !== undefined || g.members.includes(p)) this.leavePlay(g);
    for (const k of keep) { k.a.pos.copy(k.pos); k.a.yaw = k.yaw; k.a.pose = k.pose; k.a.nav = k.nav; k.a.hop = 0; k.a.goal = null; }
    // v4.2: nobody is left half on a swing (the seat's rider is the only one in the swing pose)
    if (p.ride) this.dismount(p); this.playRide = null; this.playerPush = null;
    for (const a of this.actors.values()) { if (a.pose === "swing" && (!a.ride || a.ride.rider !== a.def.id)) { a.pose = "stand"; a.ride = undefined; a.rig.ride = null; a.rig.root.rotation.order = "XYZ"; a.rig.root.rotation.x = 0; } else if (a.ride && a.pose !== "swing") a.ride = undefined; }
    this.pend = null; this.playSit = null; this.bubble?.hide();
    return out;
  }
  // ---------------- v4.2 swings: ride, take turns, push the seat gently ----------------
  private playRide: SwingBody | null = null;
  private playerPush: { sw: SwingBody; t: number } | null = null;
  private headMax = new Map<string, { chapter: string; who: string; raw: number; roll: number }>();
  private _meetP = new THREE.Vector3();
  /** v4.3: closest palm gap per high-five pair and chapter (metres), for Auto-QA `hand-meet`. */
  private meetMax = new Map<string, { chapter: string; who: string; gap: number; apart: number }>();
  private meetLog = { fives: 0 };
  /** v4.3: two people high-five: both palms go to one point; the walk-up distance comes from their arm length. */
  private highFive(a: Actor, b: Actor, delay = 0.3) {
    a.meet = { with: b, t: 2.2 + delay }; b.meet = { with: a, t: 2.2 + delay }; this.meetLog.fives++;
  }
  /** v4.3: after everyone moved this frame, the gap between the two palms of each high-five at full reach. */
  private noteMeets() {
    for (const a of this.actors.values()) {
      const m = a.meet, g = a.rig.life?.g, h = m?.with.rig.life?.g; if (!m || !g || !h || g.name !== "highfive" || h.name !== "highfive" || g.w < 0.85 || h.w < 0.85 || a.def.id > m.with.def.id) continue;
      const gap = palmAt(a.rig, g.left, new THREE.Vector3()).distanceTo(palmAt(m.with.rig, h.left, new THREE.Vector3()));
      const ch = this.chapter?.id ?? String(this.chapterI), k = `${ch}|${a.def.id}|${m.with.def.id}`, e = this.meetMax.get(k);
      const apart = Math.hypot(a.pos.x - m.with.pos.x, a.pos.z - m.with.pos.z);
      if (!e) this.meetMax.set(k, { chapter: ch, who: `${a.def.name ?? a.def.id} + ${m.with.def.name ?? m.with.def.id}`, gap, apart }); else if (gap < e.gap) { e.gap = gap; e.apart = apart; }
    }
  }
  private rideMax = new Map<string, { chapter: string; who: string; attach: number; foot: number; amp: number; clips: number }>();
  private swingLog = { rides: 0, pushes: 0, turns: 0 };
  /** The biggest head roll per character and chapter (degrees, before and after the upright clamp) for Auto-QA. */
  private noteHead(a: Actor, h: { raw: number; roll: number }) {
    const ch = this.chapter?.id ?? String(this.chapterI), k = `${ch}|${a.def.id}`, e = this.headMax.get(k);
    const raw = Math.abs(h.raw) * 57.2958, roll = Math.abs(h.roll) * 57.2958;
    if (!e) this.headMax.set(k, { chapter: ch, who: a.def.name ?? a.def.id, raw, roll }); else { e.raw = Math.max(e.raw, raw); e.roll = Math.max(e.roll, roll); }
  }
  /** Rider checks every frame: hips on the seat, feet clear of the ground, swing height. */
  private noteRide(a: Actor) {
    const s = a.ride!; const top = s.seatTop(new THREE.Vector3()), up = s.up(new THREE.Vector3());
    const hp = a.rig.hips.getWorldPosition(new THREE.Vector3()).sub(top); const dUp = hp.dot(up), lat = hp.addScaledVector(up, -dUp).length();
    const attach = Math.max(Math.abs(dUp - 0.03), lat - 0.1, 0);
    let foot = 9; for (const f of [a.rig.footL, a.rig.footR]) { const w = f.getWorldPosition(new THREE.Vector3()); foot = Math.min(foot, w.y - 0.05 - this.world.height(w.x, w.z)); }
    const clip = attach > 0.12 || foot < 0 ? 1 : 0;
    s.facts.attachErr = Math.max(s.facts.attachErr, attach); s.facts.footClear = Math.min(s.facts.footClear, foot); s.facts.clips += clip;
    const ch = this.chapter?.id ?? String(this.chapterI), k = `${ch}|${a.def.id}`, e = this.rideMax.get(k);
    if (!e) this.rideMax.set(k, { chapter: ch, who: a.def.name ?? a.def.id, attach, foot, amp: Math.abs(s.angle), clips: clip });
    else { e.attach = Math.max(e.attach, attach); e.foot = Math.min(e.foot, foot); e.amp = Math.max(e.amp, Math.abs(s.angle)); e.clips += clip; }
  }
  /** A free, still swing whose seat is within `r` m of the player. */
  private freeSwingNear(p: Actor, r = 1.9): SwingBody | null {
    let best: SwingBody | null = null, bd = r;
    for (const s of this.world.swings) { if (s.rider || !s.still() || !s.pivot.parent?.visible) continue; const d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  /** Someone from the swing group (not riding) to cheer / push. */
  private swingFriend(sw: SwingBody): Actor | null {
    const g = this.groups.find((x) => x.kind === "swing" && x.sw === sw); return g?.members.find((m) => m.pose !== "swing" && m.rig.root.visible) ?? null;
  }
  private mount(a: Actor, s: SwingBody) {
    if (s.rider && s.rider !== a.def.id) { const o = this.actors.get(s.rider); if (o) this.dismount(o); }
    s.rider = a.def.id; s.brake = false; s.pump = 1; s.facts.rides++; this.swingLog.rides++;
    a.ride = s; a.pose = "swing"; a.goal = null; a.faceTo = null; a.nav = undefined; a.speed = 0; a.hop = 0; settle(a.rig);
    if (s.pusher === a.def.id) s.pusher = null;
    setExpression(a.rig, "joy");
  }
  /** Off the seat to the side of the frame (the seat is still by then), standing. */
  private dismount(a: Actor) {
    const s = a.ride; a.ride = undefined; a.rig.ride = null; a.pose = "stand"; a.rig.root.rotation.order = "XYZ"; a.rig.root.rotation.x = 0;
    if (!s) return;
    if (s.rider === a.def.id) { s.rider = null; s.brake = true; s.pump = 0; }
    const w = s.waitSpot(Math.random() < 0.5 ? 1 : -1); const f = this.world.freeSpot(w.x, w.z, 0.33, 2) ?? [w.x, w.z];
    a.pos.set(f[0], this.world.height(f[0], f[1]), f[1]); a.yaw = s.yaw + Math.PI / 2;
    if (this.playRide === s && this.isPl(a)) { this.playRide = null; const g = this.groups.find((x) => x.kind === "swing" && x.sw === s); if (g) g.offer = 6; }
  }
  /** Ask to get off: the seat slows with the feet, then the rider steps off (swingsStep). */
  private getOff(a: Actor) {
    const s = a.ride; if (!s) { if (this.isPl(a)) this.playRide = null; return; }
    s.brake = true; s.pump = 0; if (this.isPl(a)) { const f = this.swingFriend(s); if (f) { this.say(f, "getoff"); } }
  }
  /** Every frame: pendulums, braking riders getting off, NPC pushers and the player's one gentle push. */
  private swingsStep(dt: number) {
    if (dt <= 0) return;
    for (const s of this.world.swings) {
      const rider = s.rider ? this.actors.get(s.rider) : undefined;
      // a rider in the conversation on screen (or the whole game waiting) slows down and steps off
      const g = this.groups.find((x) => x.kind === "swing" && x.sw === s);
      const paused = !!g && this.groupPaused(g) && this.state === "dialogue";
      if (rider && !this.isPl(rider) && paused) { s.brake = true; s.pump = 0; }
      const wasBack = s.vel < 0;
      const back = s.step(dt);
      if (rider && s.brake && s.still()) { if (this.isPl(rider)) { this.dismount(rider); this.say(this.swingFriend(s) ?? rider, "getoff"); } else if (paused || (g && g.phase === "slow")) this.dismount(rider); }
      // NPC pusher: hands forward as the seat comes back, a gentle push when it turns round
      const pu = s.pusher ? this.actors.get(s.pusher) : undefined;
      if (pu && rider && !s.brake && !paused && pu.rig.root.visible) {
        const spot = s.pushSpot(Math.max(s.amplitude(), 0.4)); const near = Math.hypot(spot.x - pu.pos.x, spot.z - pu.pos.z) < 0.6;
        if (near && wasBack && s.angle < -s.amplitude() * 0.45 && !busy(pu.rig)) gesture(pu.rig, "push", 0, true);
        if (near && back && s.push()) { this.swingLog.pushes++; if (Math.random() < 0.35) { gesture(rider.rig, "laugh", 0.1); setExpression(rider.rig, "laugh"); } }
      }
      // the player's push (pushswing): once, at the next turn at the back
      const pp = this.playerPush; if (pp && pp.sw === s) { pp.t += dt; if (back || pp.t > 3.2) { if (s.push(SWING.push * 1.1) || pp.t > 3.2) { if (s.facts.pushes) this.swingLog.pushes++; this.playerPush = null; } } }
    }
  }
  /** Builds a swing group: the nearest swing; the first one rides, the next one pushes, the others wait beside it. */
  private swingGroup(members: Actor[]) {
    const c = members.reduce((v, m) => v.add(m.pos), new THREE.Vector3()).multiplyScalar(1 / members.length);
    let sw: SwingBody | null = null, bd = 10; for (const s of this.world.swings) { const d = Math.hypot(s.x - c.x, s.z - c.z); if (d < bd) { bd = d; sw = s; } }
    if (!sw) return;
    const g: Group = { kind: "swing", sw, members, anchor: new THREE.Vector3(sw.x, sw.ground, sw.z), t: 0, next: 0.5, turn: 0, dir: 1, holder: 0, seeker: 0, found: 0, hide: [], makeUp: "highfive", phase: "", beat: 0, fly: null };
    members.forEach((m, i) => { m.group = g; m.nav = undefined; const w = i === 1 ? sw!.pushSpot(0.4) : sw!.waitSpot(i % 2 ? 1 : -1); const f = this.world.freeSpot(w.x, w.z, 0.33, 2) ?? [w.x, w.z]; m.pos.set(f[0], this.world.height(f[0], f[1]), f[1]); m.yaw = sw!.yaw; });
    this.mount(members[0], sw); sw.angle = 0.25; g.rounds = 12; // already swinging when the chapter opens
    this.groups.push(g);
  }
  /**
   * v4.2 taking turns on the swing: the rider swings for 10–14 s (pumping), the next one pushes the seat from behind,
   * the others wait beside the frame and cheer. Then the seat slows, the rider gets off and the next one climbs on.
   * When the player stands close at the change, the kids leave the seat free for them for a few seconds.
   */
  private swingTick(g: Group, dt: number, tick: boolean) {
    const s = g.sw!, M = g.members, n = M.length, pl = this.actors.get(this.playerId)!;
    const rider = s.rider ? this.actors.get(s.rider) ?? null : null;
    const plRides = !!rider && this.isPl(rider);
    if (!rider) {
      g.phase = "";
      const near = Math.hypot(pl.pos.x - s.x, pl.pos.z - s.z) < 3.2 && this.state === "play" && !this.selfTesting;
      if (near && (g.offer ?? 0) < 6) { if ((g.offer ?? 0) === 0) { const f = M.find((m) => m.rig.root.visible); if (f) { this.say(f, "swing"); gesture(f.rig, "wave", 0.2); } } g.offer = (g.offer ?? 0) + dt; for (const m of M) { m.goal = null; m.faceTo = pl.pos; } return; }
      if (!s.still()) { s.brake = true; return; }
      g.offer = 0; g.turn = (g.turn + 1) % n; const next = M[g.turn];
      if (next.rig.root.visible && next.pose === "stand") { this.mount(next, s); g.rounds = g.t + 10 + Math.random() * 4; g.next = g.t + 2.5; s.facts.turns++; this.swingLog.turns++; }
      return;
    }
    // riding: one pusher behind, the others wait beside the frame and cheer now and then
    const others = M.filter((m) => m !== rider);
    const pusher = n > 1 ? others[0] : null; s.pusher = pusher?.def.id ?? null;
    others.forEach((m, i) => {
      const w = m === pusher ? s.pushSpot(Math.max(s.amplitude(), 0.4)) : s.waitSpot(i % 2 ? 1 : -1);
      m.goal = Math.hypot(w.x - m.pos.x, w.z - m.pos.z) > 0.3 ? new THREE.Vector3(w.x, 0, w.z) : null; m.goalSp = 1.2;
      m.faceTo = m === pusher ? s.seatTop(new THREE.Vector3()) : rider.pos;
      if (tick && m !== pusher && Math.random() < 0.5) { gesture(m.rig, Math.random() < 0.5 ? "clap" : "cheer", Math.random() * 0.3); setExpression(m.rig, "joy"); }
    });
    if (tick) { g.next = g.t + 2.5; if (!plRides && Math.random() < 0.4) { setExpression(rider.rig, Math.random() < 0.5 ? "laugh" : "joy"); if (Math.random() < 0.5) gesture(rider.rig, "laugh", 0.1); } }
    if (!plRides && g.t > (g.rounds ?? 12) && g.phase !== "slow") { g.phase = "slow"; s.brake = true; s.pump = 0; }
  }
  private seatAt(x: number, z: number) { return this.data.world.props.some((q) => /^(bench|wall|swing)$/.test(q.kind) && Math.hypot(q.at[0] - x, q.at[1] - z) < 1.6); }
  private keyLabel() { return this.input.device === "gamepad" ? "A" : this.input.device === "touch" ? tr("Tap") : keyName(this.input.keys2.interact); }
  /** v4.1 companions: they point at a new goal, cheer when a step is done, worry when it gets loud. */
  private companionsReact(kind: "goal" | "done" | "worry" | "surprise") {
    const pl = this.actors.get(this.playerId)!; let i = 0;
    for (const id of this.companions) {
      const a = this.actors.get(id); if (!a || !a.rig.root.visible || a.pose === "sleep" || a.pos.distanceTo(pl.pos) > 12) continue;
      if (kind === "goal") {
        const o = this.objectiveAt(); if (!o || i > 0) continue;
        const d = Math.hypot(o.at.x - a.pos.x, o.at.z - a.pos.z); if (d < 3 || d > 45) continue;
        a.yaw = Math.atan2(o.at.x - a.pos.x, o.at.z - a.pos.z); gesture(a.rig, "point", 0, true); setExpression(a.rig, "curious");
        if (this.bubble && !this.selfTesting) this.bubble.say(a.def.id, tr("That way!"), 1.8);
      } else if (kind === "done") { gesture(a.rig, a.rig.kid ? (i % 2 ? "laugh" : "cheer") : "nod", 0.15 + i * 0.25); setExpression(a.rig, "joy"); }
      else if (kind === "worry") { gesture(a.rig, "cover", 0.1 + i * 0.2, true); setExpression(a.rig, "scared"); }
      else { gesture(a.rig, "surprised", 0.2 + i * 0.2); setExpression(a.rig, "surprised"); }
      i++;
    }
  }
  /** v3.7: the far speaker reached the player: face each other and frame them in a two-shot. */
  private arrived(a: Actor) {
    const ap = a.approach; if (!ap) return; ap.done = true; a.speed = 0;
    const pl = this.actors.get(this.playerId); if (!pl) return;
    if (ap.side) { a.yaw = Math.atan2(pl.pos.x - a.pos.x, pl.pos.z - a.pos.z); return; } // v3.8 doorway listener: just face the talk
    a.yaw = Math.atan2(pl.pos.x - a.pos.x, pl.pos.z - a.pos.z);
    if (pl.pose === "stand") pl.yaw = Math.atan2(a.pos.x - pl.pos.x, a.pos.z - pl.pos.z);
    if (this.state === "dialogue") { this.cam.focus = a.pos.clone().add(pl.pos).multiplyScalar(0.5); this.shotKind = "two"; this.shotSp = a.def.id; this.shotLs = this.playerId; this.shot = null; this.far = null; this.farCut = ""; this.fovWant = 0; }
  }
  /**
   * v3.7 walk-in (camera grammar, story data untouched): someone who talks to the player from 7–30 m away walks up to
   * ~2.3 m first (the far over-the-shoulder shot follows them meanwhile), so the talk gets a real two-shot and close-ups;
   * afterwards they walk back to their spot. Not for seated/sleeping people, followers, or someone with no free ground.
   */
  private maybeApproach(sp: Actor, pl: Actor) {
    // v3.9: still walking back from an earlier talk → a new talk starts fresh (someone brought in from far is first put back home)
    if (sp.approach?.back) { if (sp.approach.farHome) sp.pos.copy(sp.approach.farHome); sp.approach = undefined; sp.nav = undefined; }
    if (sp === pl || sp.approach || !sp.rig.root.visible || sp.pose !== "stand" || sp.behavior.type === "follow" || sp.behavior.type === "sit" || sp.behavior.type === "sleep") return;
    const d = Math.hypot(sp.pos.x - pl.pos.x, sp.pos.z - pl.pos.z);
    const dir = new THREE.Vector3(sp.pos.x - pl.pos.x, 0, sp.pos.z - pl.pos.z).normalize();
    // v3.7: someone talking from a doorway / against a wall (half hidden by the frame) first steps out toward the player
    const solidAt = (v: THREE.Vector3, pad: number) => this.world.insideAny(new THREE.Vector3(v.x, v.y + 1, v.z), pad);
    if (d < 7 && solidAt(sp.pos, 0.8)) {
      const best = this.stepOutSpot(sp, pl);
      if (best) sp.approach = { to: best, home: sp.pos.clone(), t: 0, done: false, back: false };
      return;
    }
    if (d < 7) return;
    if (d > 30) { if (d <= 80 && this.state === "dialogue") this.bringIn(sp, pl, dir); return; }
    for (const r of [2.3, 2.8, 3.4]) {
      const to = pl.pos.clone().addScaledVector(dir, r); to.y = this.world.height(to.x, to.z);
      if (this.world.insideAny(new THREE.Vector3(to.x, to.y + 1, to.z), 0.35) || !this.world.free(to.x, to.z, 0.35)) continue; // v3.8.1: also trees, bushes, fences
      // the straight walk must not cross a house / wall (else they would slide along it): ray at hip height
      const from = sp.pos.clone().setY(sp.pos.y + 0.9), aim = to.clone().setY(to.y + 0.9), len = from.distanceTo(aim);
      if (this.world.rayHit(from, aim.clone().sub(from).normalize(), len) < len - 0.5 && !this.world.path([sp.pos.x, sp.pos.z], [to.x, to.z], 0.33)) return; // v3.8.1: a way round is fine
      sp.approach = { to, home: sp.pos.clone(), t: 0, done: false, back: false };
      return;
    }
  }

  /**
   * v3.9 Auto-QA: in a shot that faces the speaker (camera in front, within 7 m), is the front of their mouth covered by
   * something (their own beard / hat / a prop / another person)? Ray from the lens to the front point of the mouth mesh.
   */
  private mouthHit: { dist: number; len: number; type: string; color: string; owner: string } | null = null;
  private mouthCovered(a: Actor): boolean {
    const m = a.rig.mouth; if (!m) return false;
    let o: THREE.Object3D | null = m; while (o) { if (!o.visible) return false; o = o.parent; } // library body on top: no storybook mouth
    a.rig.root.updateMatrixWorld(true); this.camera.updateMatrixWorld();
    const front = m.localToWorld(new THREE.Vector3(0, 0, 0.9)), ctr = m.localToWorld(new THREE.Vector3(0, 0, 0));
    const lens = this.camera.position.clone(), len = front.distanceTo(lens);
    if (len > 7) return false;
    const fwd = front.clone().sub(ctr).setY(0).normalize(), toCam = lens.clone().sub(front).setY(0).normalize();
    // v3.9.0 (checked): 3/4 views graze the speaker's own cheek, which is how a face looks, not a covered mouth → only judge
    // shots that face the speaker (≤ ~45°), and only call it covered when the centre AND both corners of the lips are blocked
    if (fwd.dot(toCam) < 0.7) return false;
    const n = front.clone().project(this.camera); if (n.z >= 1 || Math.abs(n.x) > 1 || Math.abs(n.y) > 1) return false;
    const targets = [...this.actors.values()].filter((x) => x.rig.root.visible && x.pos.distanceTo(a.pos) < 3).map((x) => x.rig.root);
    for (const r of targets) r.updateMatrixWorld(true); // the self-test skips drawing: bring every bone/part matrix up to date first
    const rc = new THREE.Raycaster();
    let first: THREE.Intersection | null = null;
    for (const lx of [0, -0.6, 0.6]) {
      const pt = m.localToWorld(new THREE.Vector3(lx, 0, 0.9)), l = pt.distanceTo(lens);
      rc.set(lens, pt.clone().sub(lens).normalize()); rc.near = 0.05; rc.far = l;
      const hit = rc.intersectObjects(targets, true).find((h) => h.object !== m && h.object.visible && !(h.object as THREE.Mesh).userData?.qaIgnore && h.distance < l - 0.012);
      if (!hit) { this.mouthHit = null; return false; }
      first = first ?? hit;
    }
    const hit = first!;
    this.mouthHit = { dist: +hit.distance.toFixed(3), len: +len.toFixed(3), type: (hit.object as THREE.Mesh).geometry?.type ?? hit.object.type, color: ((hit.object as THREE.Mesh).material as THREE.MeshStandardMaterial)?.color?.getHexString?.() ?? "", owner: [...this.actors.values()].find((x) => { let p: THREE.Object3D | null = hit.object; while (p) { if (p === x.rig.root) return true; p = p.parent; } return false; })?.def.id ?? "" };
    return true;
  }
  /** v3.9: is this point inside the camera's view right now (with a margin in metres)? */
  private inView(p: THREE.Vector3, margin = 0.5): boolean {
    this.camera.updateMatrixWorld(); const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    return fr.intersectsSphere(new THREE.Sphere(p.clone().setY(p.y + 0.9), margin + 0.9));
  }
  /**
   * v3.9 far speaker (30–80 m, e.g. a "place" step put them on a spot far from where the player really is): they come
   * into the scene from their side, starting out of shot ~9–12 m away on free ground, and walk up for the talk; afterwards
   * they walk back out and are put back on their own spot once nobody sees it. Story data untouched.
   */
  private bringIn(sp: Actor, pl: Actor, dir: THREE.Vector3) {
    for (const r of [10, 12, 8, 14]) for (const turn of [0, 0.5, -0.5, 1, -1]) {
      const c = Math.cos(turn), s = Math.sin(turn), dx = dir.x * c - dir.z * s, dz = dir.x * s + dir.z * c;
      const st = new THREE.Vector3(pl.pos.x + dx * r, 0, pl.pos.z + dz * r); st.y = this.world.height(st.x, st.z);
      if (this.world.outside(st) || !this.world.free(st.x, st.z, 0.35) || this.world.insideAny(new THREE.Vector3(st.x, st.y + 1, st.z), 0.35)) continue;
      let to: THREE.Vector3 | null = null;
      for (const k of [2.3, 2.8, 3.4]) { const v = pl.pos.clone().add(new THREE.Vector3(dx * k, 0, dz * k)); v.y = this.world.height(v.x, v.z); if (this.world.free(v.x, v.z, 0.35) && !this.world.insideAny(new THREE.Vector3(v.x, v.y + 1, v.z), 0.35)) { to = v; break; } }
      if (!to || !this.world.path([st.x, st.z], [to.x, to.z], 0.33)) continue;
      const farHome = sp.pos.clone();
      sp.pos.copy(st); sp.nav = undefined; sp.yaw = Math.atan2(to.x - st.x, to.z - st.z);
      sp.approach = { to, home: st.clone(), t: 0, done: false, back: false, farHome };
      return;
    }
  }

  // ---------------- v3.8 comfort ----------------
  /** Nearest look-around spot within reach (1.7 m) and roughly in front of the player. */
  private nearestLook(p: Actor): Lookable | null {
    let best: Lookable | null = null, bd = 1.7;
    for (const l of this.looks) {
      if (l.id && (this.picked.has(l.id) || !(this.world.props.get(l.id)?.visible ?? true))) continue;
      const d = Math.hypot(l.at.x - p.pos.x, l.at.z - p.pos.z); if (d > bd) continue;
      best = l; bd = d;
    }
    return best;
  }
  /** Where the current objective is (null when it has no place, e.g. a minigame). */
  private objectiveAt(): { at: THREE.Vector3; who: string | null } | null {
    const s = this.steps[this.stepI]; if (!s) return null;
    if (s.type === "talk") { const a = this.actors.get(s.to); return a ? { at: a.pos.clone(), who: a.def.name } : null; }
    if (s.type === "collect") { const it = s.items.find((i) => this.items.get(i.id)?.visible); return it ? { at: this.items.get(it.id)!.position.clone(), who: null } : null; }
    if (s.type === "carry" && !this.carried) { const o = this.world.props.get(s.prop); return o ? { at: o.position.clone(), who: null } : null; }
    const name = s.type === "goto" ? s.at : s.type === "sneak" || s.type === "carry" ? s.to : s.type === "interact" ? s.prop : null;
    if (!name) return null;
    const o = s.type === "interact" ? this.world.props.get(s.prop) : null; if (o) return { at: o.position.clone(), who: null };
    const sp = this.spot(name); return { at: new THREE.Vector3(sp[0], 0, sp[1]), who: null };
  }
  /** The hint text right now (also the test API's `hint`). */
  private hintText(p: Actor): string | null {
    const o = this.objectiveAt(); const s = this.steps[this.stepI]; if (!o && s?.type !== "sneak") return null;
    const at = o?.at ?? p.pos, d = Math.hypot(at.x - p.pos.x, at.z - p.pos.z);
    const key = this.input.device === "gamepad" ? "A" : this.input.device === "touch" ? tr("Tap") : "E";
    return hintFor(s, o?.who ?? null, directionWord(this.camPos, this.camTarget, p.pos, at), d, d < 2.6 && s?.type !== "goto", key);
  }
  /** v3.8: no progress for `settings.hints` seconds → a gentle hint (where to go, which way) and the marker pulses. */
  private tickHint(dt: number, p: Actor) {
    const n = this.settings.hints ?? 45;
    if (!n || this.selfTesting || (/[?&](test|autoplay)=1/.test(location.search) && !/[?&]hints=1/.test(location.search))) return;
    if (this.input.hit("interact")) this.hintT = Math.min(this.hintT, n * 0.5);
    if ((this.hintT += dt) < n) return;
    this.hintT = 0;
    const h = this.hintText(p); if (!h) return;
    this.ui.caption(`💡 ${h}`, 6000); this.hintPulse = 6; this.audio.blip();
  }
  /** v3.8: people in this conversation's group who stand flat in a doorway / against a wall step out onto clear ground. */
  private doorwayListeners() {
    const pl = this.actors.get(this.playerId); if (!pl) return;
    for (const a of this.actors.values()) {
      if (a === pl || a.approach || !a.rig.root.visible || a.pose !== "stand" || a.behavior.type === "follow" || a.behavior.type === "sit" || a.behavior.type === "sleep") continue;
      if (Math.hypot(a.pos.x - pl.pos.x, a.pos.z - pl.pos.z) > 6) continue;
      const to = this.stepOutSpot(a, pl); if (to) a.approach = { to, home: a.pos.clone(), t: 0, done: false, back: false, side: true };
    }
  }
  /** Clear ground ~1 m out of a doorway / off a wall, on the player's side (null = not in a doorway, or no room). */
  private stepOutSpot(sp: Actor, pl: Actor): THREE.Vector3 | null {
    const solidAt = (v: THREE.Vector3, pad: number) => this.world.insideAny(new THREE.Vector3(v.x, v.y + 1, v.z), pad);
    if (!solidAt(sp.pos, 0.8)) return null;
    let best: THREE.Vector3 | null = null, bestD = Infinity;
    for (const k of [1.3, 0.9]) for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, to = sp.pos.clone().add(new THREE.Vector3(Math.sin(a) * k, 0, Math.cos(a) * k)); to.y = this.world.height(to.x, to.z);
      const dp = Math.hypot(to.x - pl.pos.x, to.z - pl.pos.z);
      if (dp < 1.1 || solidAt(to, 0.5)) continue;
      if (!this.world.free(to.x, to.z, 0.32)) continue; // v3.8.1: free ground for the whole body (trees, bushes, fences too)
      if ([...this.actors.values()].some((o) => o !== sp && o.rig.root.visible && Math.hypot(o.pos.x - to.x, o.pos.z - to.z) < 0.7)) continue; // not onto someone
      if (dp < bestD) { bestD = dp; best = to; }
    }
    return best;
  }
  /** v3.8 photo mode: free camera around the scene (within 25 m of the player), HUD hidden, Save photo → PNG. */
  private enterPhoto() {
    this.photo.prev = this.state === "modal" ? "play" : this.state; this.state = "photo";
    this.photo.pos.copy(this.camPos); const f = this.camTarget.clone().sub(this.camPos).normalize();
    this.photo.yaw = Math.atan2(-f.x, -f.z); this.photo.pitch = Math.asin(clamp(-f.y, -1, 1));
    this.input.setTouchVisible(true); this.ui.hideCaption();
    this.ui.photoMode(true, () => this.savePhoto(), () => this.exitPhoto(), { list: PHOTO_FILTERS.map((f) => ({ id: f.id, label: tr(f.label) })), current: this.photo.filter, pick: (id) => this.setPhotoFilter(id) });
    this.setPhotoFilter(this.photo.filter);
  }
  /** v3.9: photo filter preview (CSS on the canvas + a soft vignette layer); the saved PNG bakes in the same look. */
  private setPhotoFilter(id: string) {
    const f = photoFilter(id); this.photo.filter = f.id;
    this.renderer.domElement.style.filter = f.css === "none" ? "" : f.css;
    this.ui.photoVignette(f.vignette);
  }
  private exitPhoto() {
    if (this.state !== "photo") return;
    this.renderer.domElement.style.filter = ""; this.ui.photoVignette(0);
    this.ui.photoMode(false); this.state = "play"; this.camCut = true; this.input.setTouchVisible(true);
  }
  private updatePhoto(dt: number) {
    if (this.input.hit("pause") || this.input.hit("back")) { this.exitPhoto(); return; }
    if (this.input.hit("confirm") && !this.input.held("KeyE")) this.savePhoto(); // Enter / Space / A (E is "up" here)
    const sens = this.settings.sensitivity * 0.0042;
    this.photo.yaw -= this.input.look.x * sens; this.photo.pitch = clamp(this.photo.pitch + this.input.look.y * sens * (this.settings.invertY ? -1 : 1), -1.3, 1.3);
    const fwd = new THREE.Vector3(-Math.sin(this.photo.yaw) * Math.cos(this.photo.pitch), -Math.sin(this.photo.pitch), -Math.cos(this.photo.yaw) * Math.cos(this.photo.pitch));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
    const up = (this.input.held("KeyE") ? 1 : 0) - (this.input.held("KeyQ") ? 1 : 0);
    const v = fwd.clone().multiplyScalar(this.input.move.y).add(right.multiplyScalar(this.input.move.x)).add(new THREE.Vector3(0, up, 0)).multiplyScalar(4 * dt);
    const p = this.photo.pos.add(v), pl = this.actors.get(this.playerId)!.pos;
    const off = p.clone().sub(pl); if (off.length() > 25) p.copy(pl).add(off.setLength(25));
    p.y = clamp(p.y, this.world.height(p.x, p.z) + 0.3, pl.y + 18);
    this.camPos.copy(p); this.camTarget.copy(p).add(fwd);
    this.camera.position.copy(p); this.camera.lookAt(this.camTarget);
  }
  /** Draws one frame and saves the canvas as a PNG (download; the Android app shows its own save prompt). */
  private savePhoto(): string | null {
    try {
      if (this.composer) this.composer.render(0); else this.renderer.render(this.scene, this.camera);
      const url = photoWithFilter(this.renderer.domElement, this.photo.filter ?? "none"); // v3.9 photo filters
      const a = document.createElement("a"); a.href = url; a.download = photoName(this.data.config.title, ++this.photo.n); document.body.appendChild(a); a.click(); a.remove();
      this.ui.flash(); this.ui.toast(tr("Photo saved."), 1600); this.audio.click();
      return url;
    } catch (e) { console.warn("[vgk] photo failed", e); return null; }
  }

  private updateCamera(dt: number) {
    if (this.state === "photo") return; // v3.8: photo mode drives the camera itself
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
      const sp = this.shotSp ? this.actors.get(this.shotSp) ?? null : null, ls = this.shotLs ? this.actors.get(this.shotLs) ?? null : null;
      let f = this.cam.focus;
      // v3.6.1: a two-shot frames whoever is talking now: when the speaker stands away from the talk's focus (a third
      // person joins in), the shot moves to the speaker and their listener instead of leaving them out of the frame
      // v3.9: a speaker only hidden because the lens is right next to them (lens) counts as there — that is exactly the frame to fix
      if (this.shotKind === "two" && sp && (sp.rig.root.visible || sp.lens) && sp.pos.distanceTo(f) > 2.2) {
        const o = ls && (ls.rig.root.visible || ls.lens) ? ls : p;
        f = o !== sp && o.pos.distanceTo(sp.pos) < 7 ? sp.pos.clone().add(o.pos).multiplyScalar(0.5) : sp.pos.clone();
      }
      if (this.shotKind === "three" && this.shotGroup.length >= 3) f = this.shotGroup.reduce((v, a) => v.add(a.pos), new THREE.Vector3()).multiplyScalar(1 / this.shotGroup.length); // v4.0 three-shot
      const key = `${this.shotKind}|${this.shotSp}|${this.shotLs}|${this.shotTilt}`;
      if (!this.shot || this.shot.focus.distanceToSquared(f) > 0.01 || this.shot.key !== key || (this.shot.t -= dt) < 0) {
        // v3.5 shot director: close-up / over-the-shoulder on the speaker when there is room, else the two-shot
        let pick: { pos: THREE.Vector3; aim: THREE.Vector3 } | null = null;
        if (sp && this.shotKind === "close") pick = this.closeShot(sp, ls);
        else if (sp && ls && this.shotKind === "ots") pick = this.otsShot(sp, ls) ?? this.closeShot(sp, ls);
        const pos = pick?.pos ?? this.dialogueShot(f, p), aim = pick?.aim ?? new THREE.Vector3(f.x, f.y + 1.2, f.z);
        this.fovWant = !pick ? 0 : this.shotKind === "close" ? 30 : 36;
        // a new shot is a cut (film grammar), and so is a big jump through a wall; small re-framings glide
        const jump = pos.distanceTo(this.camPos), d = pos.clone().sub(this.camPos).normalize();
        // v3.6.1: any glide that would pass through a wall/house is a cut too (was only jumps > 2.5 m)
        if (!this.shot || this.shot.key !== key || (jump > 0.05 && this.world.rayHit(this.camPos, d, jump) < jump - 0.2)) { this.camPos.copy(pos); this.camTarget.copy(aim); }
        this.shot = { focus: f.clone(), pos, aim, t: 1.2, key };
      }
      const gk = this.settings.reduceMotion ? 1 : 1 - Math.exp(-4 * dt); // v3.8 reduced motion: shots cut, never glide
      this.camPos.lerp(this.shot.pos, gk); this.camTarget.lerp(this.shot.aim, gk);
      if (this.world.insideAny(this.camPos, 0.12)) { this.camPos.copy(this.shot.pos); this.camTarget.copy(this.shot.aim); } // v3.6.1: never inside a wall mid-glide
      // soft key light from the camera side, slightly above, so faces read in dusk/night conversations
      const night = this.world.time !== "noon" && this.world.time !== "morning";
      this.faceLight.position.copy(this.camPos).lerp(new THREE.Vector3(f.x, f.y + 1.9, f.z), 0.45).add(new THREE.Vector3(0, 0.6, 0));
      this.faceLight.intensity = damp(this.faceLight.intensity, night ? 4.5 : 1.2, 4, dt);
    } else if (this.state === "dialogue" && !this.cam.first && this.farShot()) {
      // v3.6.2: a line from someone visible but far away (no two-shot): over the player's shoulder with a long lens on them
      const fs = this.far!.shot!;
      if (this.farCut !== this.far!.key) { this.farCut = this.far!.key; this.camPos.copy(fs.pos); this.camTarget.copy(fs.aim); this.camera.fov = fs.fov; this.camera.updateProjectionMatrix(); }
      const gk = this.settings.reduceMotion ? 1 : 1 - Math.exp(-4 * dt);
      this.camPos.lerp(fs.pos, gk); this.camTarget.lerp(fs.aim, gk);
      this.fovWant = fs.fov;
    } else if (this.cam.first) {
      this.camPos.copy(head).add(new THREE.Vector3(Math.sin(p.yaw) * 0.15, 0.05, Math.cos(p.yaw) * 0.15));
      p.yaw = this.cam.yaw + Math.PI;
      const look = new THREE.Vector3(-Math.sin(this.cam.yaw) * Math.cos(this.cam.pitch), -Math.sin(this.cam.pitch), -Math.cos(this.cam.yaw) * Math.cos(this.cam.pitch));
      this.camTarget.copy(this.camPos).add(look);
    } else {
      if (this.state !== "dialogue") this.cam.focus = null;
      // v3.8 one-handed touch: while walking (and no finger turns the camera) it swings gently behind the player
      if (this.state === "play" && this.input.device === "touch" && this.input.layout !== "two" && p.speed > 0.4 && !this.input.looking) {
        this.cam.yaw = angleLerp(this.cam.yaw, p.yaw + Math.PI, 1 - Math.exp(-1.6 * dt));
      }
      this.faceLight.intensity = damp(this.faceLight.intensity, 0, 5, dt);
      const off = new THREE.Vector3(Math.sin(this.cam.yaw) * Math.cos(this.cam.pitch), Math.sin(this.cam.pitch), Math.cos(this.cam.yaw) * Math.cos(this.cam.pitch));
      // keep the camera out of houses, walls, stalls and trunks: ray from the head, pull in fast, ease back out
      const hit = this.world.rayHit(head, off, this.cam.dist + 0.35);
      const safe = Math.max(0.9, Math.min(this.cam.dist, hit - 0.35));
      this.camDist = safe < this.camDist ? safe : damp(this.camDist, safe, 3, dt);
      const want = head.clone().addScaledVector(off, this.camDist);
      want.y = Math.max(want.y, this.world.height(want.x, want.z) + 0.4);
      // v3.6.1: the centre ray can miss a corner: pull in until the lens itself is outside every wall/house/roof
      for (let k = this.camDist; k > 0.7 && this.world.insideAny(want, 0.18); k -= 0.25) { want.copy(head).addScaledVector(off, k); want.y = Math.max(want.y, this.world.height(want.x, want.z) + 0.4); this.camDist = Math.min(this.camDist, k); }
      // v3.5 establishing shot: the chapter opens wide and high over the place, then the camera settles behind the player
      if (this.estT > 0) {
        if (Math.abs(this.input.look.x) + Math.abs(this.input.look.y) > 0.5 || Math.abs(this.input.move.x) + Math.abs(this.input.move.y) > 0.1) this.estT = Math.min(this.estT, 0.6);
        this.estT -= dt; const k = THREE.MathUtils.smoothstep(this.estT / 3.4, 0, 1);
        if (!this.estOff) this.estOff = this.establishingOffset(head, off);
        const wide = head.clone().add(this.estOff);
        wide.y = Math.max(wide.y, this.world.height(wide.x, wide.z) + 4);
        // v3.6.1: the wide shot always looks at the player (head, never the ground in front of the lens)
        this.camPos.copy(want.clone().lerp(wide, k)); this.camTarget.copy(head.clone().lerp(head.clone().add(new THREE.Vector3(0, -0.3, 0)), k));
        this.camCut = false;
      } else if (this.camCut) {
        // v3.6.1: chapter start = cut behind the player (no glide from the previous place / the title orbit)
        this.camPos.copy(want); this.camTarget.copy(head); this.camCut = false;
      } else {
        this.camPos.lerp(want, 1 - Math.exp(-14 * dt));
        this.camTarget.lerp(head, 1 - Math.exp(-18 * dt));
      }
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
    { const fw = this.camTarget.clone().sub(this.camPos).normalize(); this.audio.setListener(this.camPos.x, this.camPos.y, this.camPos.z, fw.x, fw.y, fw.z); }
    const fov = this.fovWant || this.settings.fov;
    if (Math.abs(this.camera.fov - fov) > 0.05) { this.camera.fov = this.state === "dialogue" && this.shot && this.shot.t > 1.15 ? fov : damp(this.camera.fov, fov, 6, dt); this.camera.updateProjectionMatrix(); }
    this.world.fillFrom(this.camPos, this.camTarget);
  }

  /** v3.5: who is listening and which shot this line gets (two-shot first, then shot/reverse-shot, close-ups for runs and feelings). */
  private directShot(sp: Actor, pl: Actor, line: Line) {
    // v3.6.1: a voice from someone not on screen (inside a house, off stage) keeps the scene's two-shot, never a close-up of nobody
    // v4.0.1: someone only hidden because they stood near the lens (stepped out of the previous shot) is there: frame them
    if (!sp.rig.root.visible && !sp.lens) { ++this.dlgLineI; this.shotKind = "two"; this.shotSp = null; this.shotLs = null; this.lastTalker = sp.def.id; return; }
    let ls: Actor | null = null;
    const near = (a: Actor | null | undefined) => !!a && a !== sp && a.rig.root.visible && a.pos.distanceTo(sp.pos) < 6;
    if (sp !== pl) ls = near(pl) ? pl : null;
    else {
      const last = this.lastTalker ? this.actors.get(this.lastTalker) : null;
      if (near(last)) ls = last!;
      else { let best = 4; for (const a of this.actors.values()) if (a !== sp && a.rig.root.visible) { const d = a.pos.distanceTo(sp.pos); if (d < best) { best = d; ls = a; } } }
    }
    const n = ++this.dlgLineI, changed = this.lastTalker !== sp.def.id;
    // v4.0 more angles: three people or more around the speaker → a three-shot that keeps every face in; otherwise close-up /
    // over-the-shoulder (alternating shoulders) / two-shot; close-ups between a grown-up and a kid sit at the kid's eye level
    const grp = [...this.actors.values()].filter((a) => (a.rig.root.visible || a.lens) && a.pose !== "sleep" && a.pos.distanceTo(sp.pos) < 3.2).sort((a, b) => a.pos.distanceTo(sp.pos) - b.pos.distanceTo(sp.pos)).slice(0, 4);
    if (ls && !grp.includes(ls)) grp.push(ls);
    let kind: "two" | "close" | "ots" | "three" = grp.length >= 3 && (n === 1 || n % 4 === 0) ? "three" : "two";
    if (ls && n > 1 && kind !== "three" && n % 5 !== 0) kind = line.mood === "sad" || line.mood === "warm" || line.mood === "tense" || !changed ? "close" : "ots";
    if (!ls && grp.length >= 3 && n > 1 && n % 3 === 0) kind = "three";
    this.shotGroup = kind === "three" ? grp : [];
    this.shotTilt = kind === "close" && ls && Math.abs(sp.rig.height - ls.rig.height) > 0.3 ? (sp.rig.height > ls.rig.height ? "low" : "high") : "";
    this.shotKind = kind; this.shotSp = sp.def.id; this.shotLs = ls?.def.id ?? null; this.lastTalker = sp.def.id;
  }
  /** v3.6: how intense the music should be right now (chapter mood/intensity, conversations, sneaking, minigames). */
  private sceneIntensity(): number {
    const MOOD: Record<string, number> = { calm: 0.45, curious: 0.5, warm: 0.4, joy: 0.62, sad: 0.3, tense: 0.75 };
    const ch = this.chapter;
    let x = typeof ch?.intensity === "number" ? ch.intensity : MOOD[ch?.mood ?? "calm"] ?? 0.45;
    if (this.state === "dialogue") x = Math.min(x, 0.35);
    else if (this.state === "mini") x = Math.max(x, 0.8);
    else if (this.state === "play" && (this.steps[this.stepI]?.type === "sneak" || this.noise > 0.5)) x = Math.max(x, 0.9);
    return x;
  }
  private narFocus = false;
  /** v3.6.2: how much of the objective beam shows (0 = faded because it stands right at the lens). */
  private markerFade = 1;
  /** v4.2.1: how much of the light column shows (lens × player distance × play); seconds the beam stays down after an action. */
  private beamFade = 1; private beamK = 1; private beamQuiet = 0; private lastDt = 0.016;
  /**
   * v3.6.2: the objective beam (a 6 m light column) fades out when it stands within ~1.5 m of the lens (an objective right
   * behind/at the camera would fill the whole view with a translucent slab) and is fully back from ~4 m.
   */
  private fadeMarker() {
    const mk = this.marker.position, dl = Math.hypot(mk.x - this.camPos.x, mk.z - this.camPos.z);
    const k = THREE.MathUtils.smoothstep(dl, 1.5, 4); this.markerFade = k;
    const [gem, beam, glow] = this.marker.children as [THREE.Mesh, THREE.Mesh, THREE.Sprite];
    // v4.2.1: the light column is a far guide. It fades out while the player is already close to the objective (gem + glow
    // stay), and while the player plays with friends (an action, riding/pushing a swing, sitting together), so a play moment
    // or a close-up is never cut by a translucent pillar.
    const p = this.actors.get(this.playerId); const dp = p ? Math.hypot(mk.x - p.pos.x, mk.z - p.pos.z) : 99;
    const playing = this.beamQuiet > 0 || !!this.pend || !!this.playRide || !!this.playSit || !!this.playerPush;
    this.beamK += ((playing ? 0 : 1) - this.beamK) * Math.min(1, (this.lastDt || 0.016) * 3);
    if (this.beamQuiet > 0) this.beamQuiet -= this.lastDt || 0.016;
    const kb = k * THREE.MathUtils.smoothstep(dp, 2.5, 7) * this.beamK; this.beamFade = kb;
    if (beam) { (beam.material as THREE.MeshBasicMaterial).opacity = this.markerBeam * kb; beam.visible = kb > 0.05; }
    if (glow) (glow.material as THREE.SpriteMaterial).opacity = 0.7 * k;
    if (gem) gem.visible = k > 0.15;
  }
  /** v3.6.2: the far-speaker shot (cached per speaker + places; shot null = no clear view, keep the follow camera). */
  private far: { key: string; shot: { pos: THREE.Vector3; aim: THREE.Vector3; fov: number } | null } | null = null;
  private farCut = "";
  /**
   * v3.6.2 (camera only, story data untouched): when the person talking (or, on the player's own line, the one they answer)
   * is visible but more than 7 m from the player and no two-shot is running, frame them over the player's shoulder with a
   * longer lens so their body fills ~40 % of the frame. Tries both shoulders and two distances; needs a clear view.
   */
  private farShot(): boolean {
    const ok = this.pickFarShot();
    if (!ok && this.farCut) { this.farCut = ""; this.fovWant = 0; } // back to the follow camera's own lens
    return ok;
  }
  private pickFarShot(): boolean {
    const p = this.actors.get(this.playerId); if (!p || !this.dlgSpeaker) return false;
    let sp = this.actors.get(this.dlgSpeaker) ?? null;
    if (sp === p) sp = this.lastTalker && this.lastTalker !== this.playerId ? this.actors.get(this.lastTalker) ?? null : null;
    if (!sp || sp === p || !sp.rig.root.visible) { this.far = null; return false; }
    const d = Math.hypot(sp.pos.x - p.pos.x, sp.pos.z - p.pos.z); if (d < 7 || d > 45) { this.far = null; return false; }
    const key = `${sp.def.id}|${Math.round(sp.pos.x)}|${Math.round(sp.pos.z)}|${Math.round(p.pos.x)}|${Math.round(p.pos.z)}`;
    if (this.far?.key === key) return !!this.far.shot;
    const face = this.faceOf(sp), head = this.faceOf(p);
    const dir = face.clone().sub(head).setY(0).normalize(), side = new THREE.Vector3(dir.z, 0, -dir.x);
    this.far = { key, shot: null };
    for (const back of [2.6, 1.8]) for (const s of [1, -1]) {
      const pos = head.clone().addScaledVector(dir, -back).addScaledVector(side, s * 0.8).add(new THREE.Vector3(0, 0.3, 0));
      pos.y = Math.max(pos.y, this.world.height(pos.x, pos.z) + 0.5);
      if (this.world.insideAny(pos, 0.25) || !this.faceClear(pos, face, sp)) continue;
      const dist = pos.distanceTo(face);
      const fov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(sp.rig.height / 0.4 / 2 / dist)), 14, this.settings.fov);
      this.far.shot = { pos, aim: face.clone().add(new THREE.Vector3(0, -0.3, 0)), fov };
      break;
    }
    return !!this.far.shot;
  }
  /**
   * v3.6 shot director for narration: when the narrator names someone in the scene ("Seu Bento sat on the wall…") or a
   * place/prop ("the bakery"), the camera frames them (close-up for people, wide for places); otherwise it stays put.
   */
  private narratorShot(text: string) {
    const p = this.actors.get(this.playerId); if (!p || typeof text !== "string") return;
    const t = ` ${text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")} `;
    const has = (name: string) => { const n = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim(); return n.length >= 3 && new RegExp(`[^a-z0-9]${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^a-z0-9]`).test(t); };
    let best: Actor | null = null, bestD = 22;
    for (const a of this.actors.values()) {
      if (a === p || !a.rig.root.visible) continue;
      const full = a.def.name ?? a.def.id, first = full.split(/\s+/).slice(-1)[0];
      if (!(has(full) || (first.length >= 4 && has(first)) || has(a.def.id))) continue;
      const d = a.pos.distanceTo(p.pos); if (d < bestD) { bestD = d; best = a; }
    }
    if (best) { this.cam.focus = best.pos.clone(); this.shotKind = "close"; this.shotSp = best.def.id; this.shotLs = null; this.narFocus = true; return; }
    for (const [id, o] of this.world.props) {
      const words = id.replace(/[-_]+/g, " ").replace(/\d+/g, "").trim(); if (words.length < 4 || !has(words)) continue;
      if (o.position.distanceTo(p.pos) > 30) continue;
      this.cam.focus = o.position.clone(); this.shotKind = "two"; this.shotSp = null; this.shotLs = null; this.narFocus = true; return;
    }
  }
  /**
   * v3.6.1: where the establishing shot sits relative to the player's head: wide and high behind them by default, but
   * never inside a house/wall/roof and always with a clear line to the player (tries other sides and closer distances).
   */
  private establishingOffset(head: THREE.Vector3, off: THREE.Vector3): THREE.Vector3 {
    const flat = off.clone().setY(0); if (flat.lengthSq() < 1e-6) flat.set(0, 0, 1); flat.normalize();
    for (const dist of [16, 12, 9, 6]) for (const turn of [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, Math.PI]) {
      const dir = flat.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
      const up = dist * 0.56, p = head.clone().addScaledVector(dir, dist).add(new THREE.Vector3(0, up, 0));
      p.y = Math.max(p.y, this.world.height(p.x, p.z) + 4);
      if (this.world.insideAny(p, 0.6)) continue;
      const to = head.clone().sub(p); const len = to.length(); to.normalize();
      if (this.world.rayHit(p, to, len) < len - 0.4) continue;
      return p.sub(head);
    }
    return flat.multiplyScalar(4).add(new THREE.Vector3(0, 2.5, 0)); // tight spot: a short high shot behind the player
  }
  /**
   * v3.6.1 Auto-QA: lets the camera finish its glide (shot transition) before a frame is judged. Steps the camera only
   * (nothing else in the game moves) until it stops moving; false when it never settles (timeout → frame skipped).
   */
  private settleCamera(maxSteps = 90): boolean {
    let still = 0; const lp = this.camPos.clone(), lt = this.camTarget.clone();
    for (let i = 0; i < maxSteps; i++) {
      this.updateCamera(0.05);
      const moved = this.camPos.distanceTo(lp) + this.camTarget.distanceTo(lt) * 0.5 + Math.abs(this.camera.fov - (this.fovWant || this.settings.fov)) * 0.01;
      lp.copy(this.camPos); lt.copy(this.camTarget);
      if (moved < 0.004 && this.state !== "fade") { if (++still >= 3) { this.updateActors(0); return true; } } else still = 0; // updateActors(0): who stands in the lens, for the settled view
    }
    return false;
  }
  private faceOf(a: Actor) { return new THREE.Vector3(a.pos.x, a.pos.y + a.rig.height * (a.pose === "sit" ? 0.66 : 0.9), a.pos.z); }
  /** Is the view from `pos` to `face` free of walls, carried props (sack, cane) and other people's bodies? */
  private faceClear(pos: THREE.Vector3, face: THREE.Vector3, sp: Actor, also: Actor | null = null, lips = true): boolean {
    // v3.9: the lips must be clear too (a listener's cap/shoulder low in a close-up hid the mouth while the eyes showed)
    if (lips && sp.rig.mouth) { sp.rig.root.updateMatrixWorld(true); const m = sp.rig.mouth.localToWorld(new THREE.Vector3(0, 0, 0.9)); if (!this.faceClear(pos, m, sp, also, false)) return false; }
    const fd = face.clone().sub(pos); const fl = fd.length(); fd.normalize();
    if (this.world.rayHit(pos, fd, fl) < fl - 0.2) return false;
    const blockers: THREE.Object3D[] = [];
    for (const a of this.actors.values()) { if (!a.rig.root.visible && !a.lens) continue; blockers.push(...a.rig.props); if (a !== sp && a !== also) blockers.push(a.rig.root); }
    const ray = new THREE.Raycaster(pos, fd, 0.05, fl - 0.12);
    if (blockers.length && ray.intersectObjects(blockers, true).some((h) => (h.object as THREE.Mesh).isMesh && h.object.visible)) return false;
    for (const o of this.actors.values()) {
      if (o === sp || o === also || (!o.rig.root.visible && !o.lens)) continue;
      const t = (o.pos.x - pos.x) * fd.x + (o.pos.z - pos.z) * fd.z; if (t < 0.2 || t > fl - 0.2) continue;
      if (Math.hypot(o.pos.x - (pos.x + fd.x * t), o.pos.z - (pos.z + fd.z * t)) < 0.4 && pos.y + fd.y * t < o.pos.y + o.rig.height + 0.05) return false;
    }
    return true;
  }
  /** Close-up: the speaker's face from the front 3/4, about 1.3 m away (a little closer for kids), long lens. */
  private closeShot(sp: Actor, ls: Actor | null): { pos: THREE.Vector3; aim: THREE.Vector3 } | null {
    const face = this.faceOf(sp);
    const toL = ls ? Math.atan2(ls.pos.x - sp.pos.x, ls.pos.z - sp.pos.z) : sp.yaw;
    const side = ls ? (Math.sin(toL - sp.yaw) >= 0 ? 1 : -1) : 1;
    const dist = 1.25 * THREE.MathUtils.clamp(sp.rig.height / 1.7, 0.85, 1.1);
    let best: { pos: THREE.Vector3; aim: THREE.Vector3; score: number } | null = null;
    for (const da of [0.55, 0.35, 0.8, 0.2, 1.05, -0.35, -0.6, 0]) {
      const a = sp.yaw + side * da; const dir = new THREE.Vector3(Math.sin(a), 0.06, Math.cos(a)).normalize();
      const pos = face.clone().addScaledVector(dir, dist);
      if (this.shotTilt === "low" && ls) pos.y = Math.min(pos.y, this.faceOf(ls).y + 0.05); // v4.0: from the kid's eye level, looking up
      if (this.shotTilt === "high" && ls) pos.y = Math.max(pos.y, Math.min(this.faceOf(ls).y, face.y + 0.45)); // looking down at the kid
      if (pos.y < this.world.height(pos.x, pos.z) + 0.35 || this.world.insideAny(pos, 0.25)) continue;
      if (ls && ls !== sp && Math.hypot(ls.pos.x - pos.x, ls.pos.z - pos.z) < 0.55) continue; // not inside the listener
      if (!this.faceClear(pos, face, sp)) continue;
      const score = Math.cos(da) * 2 - Math.abs(da - 0.5) * 0.6;
      if (!best || score > best.score) best = { pos, aim: face.clone().add(new THREE.Vector3(0, -0.06, 0)), score };
    }
    return best ? { pos: best.pos, aim: best.aim } : null;
  }
  /** Over-the-shoulder: from just behind the listener's shoulder onto the speaker's face (shot / reverse shot). */
  private otsShot(sp: Actor, ls: Actor): { pos: THREE.Vector3; aim: THREE.Vector3 } | null {
    const face = this.faceOf(sp), lh = this.faceOf(ls);
    const d = new THREE.Vector3(lh.x - face.x, 0, lh.z - face.z); if (d.lengthSq() < 0.01) return null; d.normalize();
    const r = new THREE.Vector3(d.z, 0, -d.x);
    let best: { pos: THREE.Vector3; aim: THREE.Vector3; score: number } | null = null;
    for (const [back, sideW] of [[0.8, 0.5], [0.8, -0.5], [1.1, 0.65], [1.1, -0.65]]) {
      // v4.0.1: a bearded speaker is seen from lip level (from below, the beard hides the lips)
      const pos = lh.clone().addScaledVector(d, back).addScaledVector(r, sideW); pos.y = Math.max(lh.y, face.y - (sp.def.look?.beard ? 0.04 : 0.25)) + 0.12;
      if (pos.y < this.world.height(pos.x, pos.z) + 0.35 || this.world.insideAny(pos, 0.25)) continue;
      if (!this.faceClear(pos, face, sp, ls)) continue;
      // the listener's head must not sit in the middle of the frame
      const to = face.clone().sub(pos).normalize(), toL = lh.clone().sub(pos).normalize();
      const score = -to.dot(toL) * 0.5 - back * 0.4 + (Math.sign(sideW) === (this.dlgLineI % 2 ? 1 : -1) ? 0.25 : 0); // v4.0: shot / reverse shot alternate shoulders
      if (to.dot(toL) > 0.985) continue;
      const aim = face.clone().addScaledVector(r, -sideW * 0.12).add(new THREE.Vector3(0, -0.05, 0));
      if (!this.mouthClearFrom(pos, aim, sp)) continue; // v4.0.1: the shoulder we look over must not cover the lips
      if (!best || score > best.score) best = { pos, aim, score };
    }
    return best ? { pos: best.pos, aim: best.aim } : null;
  }

  /**
   * Dialogue camera (v2.1): tries a ring of angles around the two speakers and keeps the shot with the most room,
   * a clear view of both faces and the smallest turn from the usual side angle — so it never ends up inside a
   * bakery wall, a kitchen or a stall.
   */
  private dialogueShot(f: THREE.Vector3, p: Actor): THREE.Vector3 {
    const from = new THREE.Vector3(f.x, f.y + 1.35, f.z), aim = new THREE.Vector3(f.x, f.y + 1.2, f.z);
    const sp = this.dlgSpeaker ? this.actors.get(this.dlgSpeaker) : null;
    // v3.3: start from the speaker's front 3/4 (about 35° off their nose, on the player's side) instead of the side angle
    let base = Math.atan2(Math.cos(p.yaw), -Math.sin(p.yaw)); // the classic side angle
    if (sp && sp !== p) {
      const side = Math.sin(sp.yaw) * (p.pos.z - sp.pos.z) - Math.cos(sp.yaw) * (p.pos.x - sp.pos.x) >= 0 ? 1 : -1;
      base = sp.yaw + side * 0.6;
    }
    const face = sp ? new THREE.Vector3(sp.pos.x, sp.pos.y + sp.rig.height * 0.9, sp.pos.z) : null;
    // carried props (sack, cane) and other people's bodies must not sit between the lens and the speaker's face
    const blockers: THREE.Object3D[] = [];
    for (const a of this.actors.values()) {
      if (!a.rig.root.visible) continue;
      blockers.push(...a.rig.props);
      if (a !== sp) blockers.push(a.rig.root);
    }
    const ray = new THREE.Raycaster();
    // v3.9: a speaker standing 3+ m from the one they talk to (someone who just joined the group) needs a wider two-shot,
    // and both faces must land inside the frame (a 3.4 m shot from between them left the speaker beside the lens)
    const other = this.shotLs ? this.actors.get(this.shotLs) ?? p : p;
    let spread = sp && other && sp !== other ? Math.hypot(sp.pos.x - other.pos.x, sp.pos.z - other.pos.z) : 0;
    const grp = this.shotKind === "three" ? this.shotGroup : []; // v4.0 three-shot: the widest pair sets the distance, every face must be in
    for (const a of grp) for (const b of grp) spread = Math.max(spread, Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z));
    const halfH = Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * (this.camera.aspect || 16 / 9));
    const outOfFrame = (pos: THREE.Vector3, q: THREE.Vector3) => { const a = Math.atan2(aim.x - pos.x, aim.z - pos.z), b = Math.atan2(q.x - pos.x, q.z - pos.z); let d = Math.abs(b - a); if (d > Math.PI) d = Math.PI * 2 - d; return d > halfH * 0.8; };
    const want = spread > 3 || grp.length ? Math.min(7, Math.max(3.4, 1.4 + spread * 0.85)) : 3.4; let best: { pos: THREE.Vector3; score: number; hidden: boolean } | null = null;
    // v4.0: when every angle has the speaker's mouth behind someone (a hat brim in a group), look again from higher up
    for (const el of [0.2, 0.42]) { if (best && !best.hidden) break;
    for (const da of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, Math.PI, Math.PI - 0.6, Math.PI + 0.6]) {
      const a = base + da; const dir = new THREE.Vector3(Math.sin(a), el, Math.cos(a)).normalize();
      const hit = this.world.rayHit(from, dir, want + 0.6);
      let room = Math.min(want, hit - 0.55); if (room < 1.3) continue;
      for (let k = 0.6; k < room; k += 0.5) if (this.world.insideAny(from.clone().addScaledVector(dir, k), 0.1)) { room = k - 0.5; break; }
      if (room < 1.3) continue;
      const pos = from.clone().addScaledVector(dir, room);
      pos.y = Math.max(pos.y, this.world.height(pos.x, pos.z) + 0.6);
      if (this.world.insideAny(pos, 0.7)) continue; // the speakers may stand right at a wall: never park the lens inside it
      const to = aim.clone().sub(pos); const len = to.length(); to.normalize();
      const body = new THREE.Vector3(f.x, f.y + 0.55, f.z).sub(pos); const blen = body.length(); body.normalize();
      const clear = this.world.rayHit(pos, to, len) >= len - 0.25 && this.world.rayHit(pos, body, blen) >= blen - 0.6; // v3.1: bodies too (no shot from behind a low wall)
      // v3.3: how frontal the shot is on the speaker (1 = straight on, 0 = profile, -1 = their back) and whether a prop hides the face
      let front = 0, hidden = false;
      if (sp && sp !== p && face) {
        const dx = pos.x - sp.pos.x, dz = pos.z - sp.pos.z, dl = Math.hypot(dx, dz) || 1;
        front = (Math.sin(sp.yaw) * dx + Math.cos(sp.yaw) * dz) / dl;
        const fd = face.clone().sub(pos); const fl = fd.length(); fd.normalize();
        ray.set(pos, fd); ray.far = fl - 0.15;
        hidden = blockers.length > 0 && ray.intersectObjects(blockers, true).some((h) => (h.object as THREE.Mesh).isMesh && h.object.visible);
        // v3.9: and the lips (a neighbour's shoulder low in the frame hid the mouth while the eyes showed)
        if (!hidden && blockers.length && sp.rig.mouth) {
          sp.rig.root.updateMatrixWorld(true); const mp = sp.rig.mouth.localToWorld(new THREE.Vector3(0, 0, 0.9)), md = mp.clone().sub(pos), ml = md.length();
          ray.set(pos, md.normalize()); ray.far = ml - 0.03;
          hidden = ray.intersectObjects(blockers, true).some((h) => (h.object as THREE.Mesh).isMesh && h.object.visible);
        }
        // people standing in the line of sight (cheap cylinder test, works for every body type)
        if (!hidden) for (const o of this.actors.values()) {
          if (o === sp || !o.rig.root.visible) continue;
          const t = THREE.MathUtils.clamp(((o.pos.x - pos.x) * fd.x + (o.pos.z - pos.z) * fd.z) / Math.max(1e-4, fd.x * fd.x + fd.z * fd.z), 0, fl);
          const qx = pos.x + fd.x * t, qz = pos.z + fd.z * t, qy = pos.y + fd.y * t;
          if (t > 0.3 && t < fl - 0.3 && Math.hypot(o.pos.x - qx, o.pos.z - qz) < 0.38 && qy < o.pos.y + o.rig.height + 0.05) { hidden = true; break; }
        }
      }
      // best around 3/4 front (front ≈ 0.82), still fine straight on; profiles and backs lose
      const frontScore = front > 0 ? 2.2 - Math.abs(front - 0.82) * 1.6 : front * 2.5;
      const framed = (spread > 3 || grp.length) && sp && face ? (outOfFrame(pos, face) ? -4 : 0) + (other && other !== sp && outOfFrame(pos, other.pos) ? -2 : 0) + grp.reduce((v, g) => v + (g !== sp && g !== other && outOfFrame(pos, g.pos) ? -1.5 : 0), 0) : 0; // v3.9 + v4.0 group
      const score = room * 0.5 - Math.abs(da) * 0.25 + (clear ? 0 : -3) + frontScore + (hidden ? -5 : 0) + framed - (el > 0.3 ? 0.4 : 0);
      if (!best || score > best.score) best = { pos, score, hidden };
    } }
    if (best) return best.pos;
    // nowhere roomy (tight alley): high over-the-shoulder shot behind the player
    const back = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    return new THREE.Vector3(p.pos.x, p.pos.y + p.rig.height + 0.9, p.pos.z).addScaledVector(back, 1.6);
  }

  // ---------------- test API (only with ?test=1) ----------------
  private installTestApi() {
    this.renderer.domElement.addEventListener("click", () => { if (this.state === "card") this.cardClick = true; });
    this.ui.root.addEventListener("click", (e) => {
      if (this.state === "card" && (e.target as HTMLElement).closest(".vgk-card")) this.cardClick = true;
      if (this.state === "dialogue" && (e.target as HTMLElement).closest(".vgk-dialog") && !(e.target as HTMLElement).closest(".vgk-choice")) this.dlgClick = true;
    });
    const selfTest = window.name === "vgk-selftest" || /[?&]autoplay=1/.test(location.search);
    if (!/[?&]test=1/.test(location.search) && !selfTest) return;
    const g = this;
    if (selfTest) setTimeout(() => void this.runSelfTest(), 300);
    (window as unknown as Record<string, unknown>).__game = {
      get state() { return g.state; },
      get chapter() { return g.chapter?.id; },
      get chapterIndex() { return g.chapterI; },
      get step() { return g.stepI; },
      get stepType() { return g.steps[g.stepI]?.type ?? null; },
      get flags() { return { ...g.flags }; },
      get fps() { return g.fpsAvg; },
      get render() { const r = g.renderer.info.render; return { calls: r.calls, triangles: r.triangles }; },
      /** v3.9: what draws (visible meshes by group) and the mouth check for a character (Auto-QA debug). */
      drawStats: () => { const out: Record<string, number> = {}; const tag = (o: THREE.Object3D): string => { let p: THREE.Object3D | null = o; while (p) { if (p === g.world.group) return g.world.treeHi.includes(o as THREE.Mesh) ? "treesFull" : g.world.treeLo.includes(o as THREE.Mesh) ? "treesLight" : g.world.chunks.includes(o as THREE.Mesh) ? "worldCells" : "worldOther"; for (const a of g.actors.values()) if (p === a.rig.root) return "people"; p = p.parent; } return "other"; }; g.scene.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite || (o as THREE.Points).isPoints) { const k = tag(o); out[k] = (out[k] ?? 0) + 1; } }); return out; },
      /** v4.0: who is alive on screen: motion energy (joint+body change per second), seconds without motion, gesture, face. */
      motion: () => [...g.actors.values()].filter((a) => a.rig.root.visible).map((a) => ({ id: a.def.id, energy: +(a.rig.life?.energy ?? 0).toFixed(3), still: +(a.rig.life?.still ?? 0).toFixed(1), gesture: a.rig.life?.g?.name ?? null, face: a.rig.mood, pose: a.pose, speed: +a.speed.toFixed(2) })),
      /** v4.0.1 (tests / screenshots): the player stands `dist` m from someone, turned to them, camera behind the player. */
      watch: (id: string, dist = 4.5, ang = 0.6) => { const a = g.actors.get(id), p = g.actors.get(g.playerId); if (!a || !p || a === p) return false; const yw = a.yaw + ang, x = a.pos.x + Math.sin(yw) * dist, z = a.pos.z + Math.cos(yw) * dist; const f = g.world.freeSpot(x, z, 0.33, 4) ?? [x, z]; p.pos.set(f[0], g.world.height(f[0], f[1]), f[1]); p.nav = undefined; p.yaw = Math.atan2(a.pos.x - p.pos.x, a.pos.z - p.pos.z); g.cam.yaw = p.yaw + Math.PI; g.camCut = true; return true; },
      /** v4.3 (tests / screenshots): orbit the follow camera round the player without moving anyone (side = radians off "behind"). */
      orbit: (side = 1.6, dist = 2.6, pitch = 0.14) => { const p = g.actors.get(g.playerId); if (!p) return false; g.cam.yaw = p.yaw + Math.PI + side; g.cam.dist = dist; g.cam.pitch = pitch; g.cam.first = false; g.camCut = true; return true; },
      gesture: (id: string, name: string) => { const a = g.actors.get(id); if (a) gesture(a.rig, name as never, 0, true); return !!a; },
      mouthCheck: (id: string) => { const a = g.actors.get(id); if (!a) return null; return { covered: g.mouthCovered(a), hit: g.mouthHit }; },
      get speaker() { return g.dlgSpeaker; },
      /** v3.4: live online round trip (needs ?online=1): unlock, cloud save + load, leaderboard score. */
      onlineCheck: (achievement?: string) => g.online.selfCheck(achievement),
      get onlinePlayer() { return { id: g.online.player, name: g.online.name, enabled: g.online.enabled }; },
      /** v3.5: the current dialogue shot ("two" | "close" | "ots"), who it frames, decorations, queued online calls. */
      get shotInfo() { return { kind: g.shotKind, speaker: g.shotSp, listener: g.shotLs, fov: +g.camera.fov.toFixed(1), tilt: g.shotTilt, group: g.shotGroup.map((a) => a.def.id) }; },
      get decor() { return g.world.decor; },
      /** v3.7: device tier, dynamic resolution scale, current preset, merged world cells. */
      get device() { return { ...g.device, quality: g.settings.quality, scale: g.dynres.scale, chunks: g.world.chunks.length + g.world.treeHi.length + g.world.treeLo.length, lod: g.world.lodStats(), grading: g.grading }; },
      get scene() { return g.scene; },
      meshStats: () => { let world = 0, chars = 0, scene = 0; const n = (o: THREE.Object3D) => ((o as THREE.Mesh).isMesh || (o as THREE.InstancedMesh).isInstancedMesh ? 1 : 0); g.world.group.traverseVisible((o) => { world += n(o); }); for (const a of g.actors.values()) a.rig.root.traverseVisible((o) => { chars += n(o); }); g.scene.traverseVisible((o) => { scene += n(o); }); return { world, chars, scene }; },
      get approaching() { return [...g.actors.values()].filter((a) => a.approach).map((a) => ({ id: a.def.id, done: a.approach!.done, back: a.approach!.back })); },
      get onlinePending() { return g.online?.pending ?? 0; },
      /** v3.8: comfort + accessibility state, the hint text right now, look-around spots, settings / photo mode for tests. */
      get comfort() { const s = g.settings; return { textSize: s.textSize, easyFont: !!s.easyFont, boldText: s.boldText, markerStyle: s.markerStyle, reduceMotion: !!s.reduceMotion, hints: s.hints, touchLayout: s.touchLayout, shine: g.shine(), bokeh: !!g.bokeh, looks: g.looks.length, noticed: g.noticed.size, photo: g.state === "photo" }; },
      hint: () => g.hintText(g.actors.get(g.playerId)!),
      setSettings: (patch: Partial<Settings>) => { g.settings = { ...g.settings, ...patch }; g.applyQuality(); return g.settings; },
      openSettings: () => { g.state = "modal"; g.openSettings(() => { g.ui.closeModal(); g.state = "play"; }); },
      photo: (on = true) => { if (on) g.enterPhoto(); else g.exitPhoto(); return g.state; },
      savePhoto: () => (g.savePhoto() ?? "").length,
      nearLook: () => { const l = g.looks[0]; if (!l) return null; const p = g.actors.get(g.playerId)!; p.pos.set(l.at.x + 1, g.world.height(l.at.x + 1, l.at.z), l.at.z); return l.text; },
      get actors() { return [...g.actors.values()].filter((a) => a.rig.root.visible).map((a) => ({ id: a.def.id, x: +a.pos.x.toFixed(2), z: +a.pos.z.toFixed(2), yaw: +a.yaw.toFixed(2), pose: a.pose })); },
      get player() { const p = g.actors.get(g.playerId)!; return { id: g.playerId, x: p.pos.x, z: p.pos.z, yaw: p.yaw }; },
      get camera() { return { yaw: g.cam.yaw, pitch: g.cam.pitch, dist: g.cam.dist, first: g.cam.first, pos: g.camPos.toArray().map((v) => +v.toFixed(2)), focus: g.cam.focus?.toArray().map((v) => +v.toFixed(2)) ?? null, shot: g.shot?.pos.toArray().map((v) => +v.toFixed(2)) ?? null }; },
      perf: () => { const t0 = performance.now(); g.renderer.render(g.scene, g.camera); const t1 = performance.now(); g.updateCamera(0.016); g.updateActors(0.016); const t2 = performance.now(); g.ui.tick(0.016); const t3 = performance.now(); return { render: t1 - t0, sim: t2 - t1, ui: t3 - t2 }; },
      chapters: () => g.data.story.chapters.map((c) => c.id),
      /** v4.1: do a context action next to `who` (or the nearest person); `now` skips the walk to the right distance. */
      act: (act: PlayAct, who?: string, now = false) => { const p = g.actors.get(g.playerId)!; const t = who ? g.actors.get(who) : g.playTarget(p)?.a; if (!t) return null; g.doPlay(t, act, now); return t.def.id; },
      /** v4.1: the player stands `dist` m in front of `who`, facing them (free ground; screenshots and tests). */
      standBy: (who: string, dist = 1.2, side = 0) => { const a = g.actors.get(who), p = g.actors.get(g.playerId)!; if (!a) return false; const yy = a.yaw + side; const f = g.world.freeSpot(a.pos.x + Math.sin(yy) * dist, a.pos.z + Math.cos(yy) * dist, 0.33, 3); if (!f) return false; p.pos.set(f[0], g.world.height(f[0], f[1]), f[1]); p.yaw = Math.atan2(a.pos.x - p.pos.x, a.pos.z - p.pos.z); p.nav = undefined; return true; },
      actionsNear: () => { const t = g.playTarget(g.actors.get(g.playerId)!); return t ? { who: t.a.def.id, acts: t.acts } : null; },
      get playFacts() { return { groups: g.groups.map((x) => ({ kind: x.kind, members: x.members.map((m) => m.def.id), temp: x.temp !== undefined, ball: x.body ? { held: x.body.held, holder: x.members[x.holder]?.def.id ?? null, ...x.body.facts, y: +x.body.pos.y.toFixed(2) } : null, rope: x.rope ? { sweeps: x.rope.sweeps, low: +x.rope.low.toFixed(3), visible: x.rope.mesh.visible, inScene: !!x.rope.mesh.parent, verts: (x.rope.mesh.geometry.getAttribute("position") as THREE.BufferAttribute)?.count ?? 0, radius: +(x.rope.mesh.geometry.boundingSphere?.radius ?? -1).toFixed(2), ndc: x.rope.pts[10]?.clone().project(g.camera).toArray().map((v) => +v.toFixed(2)), parent: x.rope.mesh.parent?.type, pts: [0, 10, 20].map((i) => x.rope!.pts[i]?.toArray().map((v) => +v.toFixed(2))) } : null })), companions: [...g.companions], bubble: g.bubble?.t ? { who: g.bubble.who, text: g.bubble.el.textContent } : null, sitting: !!g.playSit, beam: +g.beamFade.toFixed(2), marker: g.marker.visible }; },
      playCheck: () => g.playCheck(g.chapter?.id ?? ""),
      /** v4.2: every visible head's roll (degrees, before / after the upright clamp) and every swing (angle, rider, pusher). */
      heads: () => [...g.actors.values()].filter((a) => a.rig.root.visible).map((a) => ({ id: a.def.id, raw: +((a.headRaw ?? 0) * 57.2958).toFixed(2), roll: +((a.headRoll ?? 0) * 57.2958).toFixed(2) })),
      get swings() { return g.world.swings.map((s) => ({ id: s.id, angle: +(s.angle * 57.2958).toFixed(1), amp: +(s.amplitude() * 57.2958).toFixed(1), rider: s.rider, pusher: s.pusher, brake: s.brake, ...s.facts })); },
      get rides() { return [...g.rideMax.values()]; },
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
        if (s.type === "interact") { const o = g.world.props.get(s.prop); const sp0 = g.spot(s.prop); const r = g.reachAt(s.prop, o ? o.position : new THREE.Vector3(sp0[0], 0, sp0[1])); at = [r.x, r.z]; }
        if (s.type === "carry") { const o = g.world.props.get(s.prop); const r = o && !g.carried ? g.reachAt(s.prop, o.position) : null; at = g.carried ? g.spot(s.to) : r ? [r.x, r.z] : null; }
        if (s.type === "collect") { const it = s.items.find((i) => g.items.get(i.id)?.visible); if (it) at = g.spot(it.at); }
        // v3.3: a goto never drops the player onto someone standing or sitting on that spot (as a real walk would stop short)
        if (at && s.type === "goto") for (const a of g.actors.values()) if (a !== p && a.rig.root.visible && Math.hypot(a.pos.x - at[0], a.pos.z - at[1]) < 1.1) { at = [a.pos.x + Math.sin(a.yaw) * 1.6 + 0.5, a.pos.z + Math.cos(a.yaw) * 1.6]; break; }
        // v3.8.1: the self-test stands where a walking player could (never inside a stall, wall or trunk)
        if (at) { const f = g.world.freeSpot(at[0], at[1], 0.33, 6) ?? at; p.pos.set(f[0], g.world.height(f[0], f[1]), f[1]); p.nav = undefined; }
      },
      /** v3.8.1: collision facts: colliders, people inside a solid right now, the debug overlay, a walk-into sweep. */
      get colliders() { return g.world.colliders.length; },
      clipping: () => g.clipping(),
      collisionSweep: (n?: number) => g.collisionSweep(n),
      showColliders: (on = true) => { g.world.showColliders(on); return on; },
      free: (x: number, z: number) => g.world.free(x, z, 0.35),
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
  /**
   * Self-test playthrough: plays the whole story by itself (walks to every objective, reads every line, takes the
   * first option of each choice, finishes minigames) and reports where it stops. Errors and the stuck step are logged
   * as "[selftest] …" (→ Fix errors in the Vertal Preview) and posted to the parent window as { type: "vgk-selftest" }.
   */
  private async runSelfTest() {
    const errors: string[] = []; const orig = console.error.bind(console);
    console.error = (...a: unknown[]) => { const m = a.map(String).join(" "); if (!m.startsWith("[selftest]")) errors.push(m.slice(0, 300)); orig(...a); };
    addEventListener("error", (e) => errors.push(String(e.message)));
    const api = (window as unknown as { __game: Record<string, (...a: unknown[]) => unknown> }).__game;
    const t0 = performance.now(); let guard = 0, stuck = 0, last = "", lastT = t0; const reached = new Set<number>();
    api.newGame(); this.selfTesting = true;
    // v3.6 AI Director / Auto-QA: looks at the frame a player would see at each chapter start and on the first lines of every conversation
    const qa = new Director(); let qaKey = "";
    const perf: { chapter: string; calls: number; tris: number }[] = []; const perfSeen = new Set<string>(); // v3.9 perf budget per chapter
    // v3.9: the last self-test's numbers on this tier for this game (this browser) are the baseline: only growth is news
    const perfKey = `vgk-perf:${slug(this.data.config.title)}:${this.settings.quality}`;
    const perfBase: Record<string, { calls: number; tris: number }> = (() => { try { return JSON.parse(localStorage.getItem(perfKey) ?? "{}") ?? {}; } catch { return {}; } })();
    const mouthSeen: Array<{ chapter: string; who: string; at: string; hit: unknown }> = []; // v3.9: what covered each flagged mouth (debug)
    const qaLook = () => {
      const ch = this.chapter?.id ?? String(this.chapterI);
      const dialogue = this.state === "dialogue";
      const key = `${this.chapterI}|${dialogue ? `${this.dlgLineI}|${this.dlgSpeaker}` : this.stepI === 0 ? "start" : ""}`;
      if (key === qaKey || (!dialogue && this.stepI !== 0) || (dialogue && (this.dlgLineI > 3 || !this.dlgSpeaker)) || (this.state !== "play" && !dialogue)) return;
      qaKey = key;
      // v3.8: people stepping out of a doorway / walking in for the talk finish their few steps first (a player sees them
      // out by the time a line is read), then v3.6.1: judge the frame only once the camera has settled; a cut/fade is never judged
      for (let i = 0; i < 140 && [...this.actors.values()].some((a) => a.approach && !a.approach.done && !a.approach.back); i++) this.updateActors(0.05);
      if (!this.settleCamera()) { qa.skipped++; return; }
      const view = (a: Actor | undefined | null): QaActor | null => a ? { id: a.def.id, name: a.def.name ?? a.def.id, pos: a.pos, height: a.rig.height, pose: a.pose, visible: a.rig.root.visible, yaw: a.yaw } : null;
      const sp = dialogue ? view(this.actors.get(this.dlgSpeaker!)) : null;
      const cast = (dialogue ? [sp, view(this.actors.get(this.shotLs ?? this.playerId))] : [view(this.actors.get(this.playerId))]).filter((a): a is QaActor => !!a); // v3.6.1: no listener → the player
      const at = dialogue ? `line ${this.dlgLineI}, ${this.shotKind} shot` : "chapter start";
      const frameIssues = checkFrame({ camera: this.camera, world: this.world, speaker: sp, cast, dialogue, chapter: ch, at, settled: true, playerId: this.playerId });
      qa.add(frameIssues);
      if (frameIssues.some((i) => i.kind === "face-cut" && (i.severity ?? "high") === "high")) { qa.snap(this.renderer, this.scene, this.camera, ch, `${at} · face-cut`, undefined, true); mouthSeen.push({ chapter: ch, who: sp?.id ?? "", at: `${at} · face-cut`, hit: { cam: this.camera.position.toArray().map((v) => +v.toFixed(2)), sp: sp ? [+sp.pos.x.toFixed(2), +sp.pos.z.toFixed(2)] : null, people: [...this.actors.values()].filter((a) => a.rig.root.visible).map((a) => `${a.def.id}@${a.pos.x.toFixed(1)},${a.pos.z.toFixed(1)}`) } }); }
      // v3.9 Auto-QA: hidden mouth in shots facing the speaker, a standing far speaker the engine could not bring in, perf budget
      const spA = dialogue ? this.actors.get(this.dlgSpeaker!) : null, plA = this.actors.get(this.playerId)!;
      if (spA && spA !== plA && spA.rig.root.visible && this.mouthCovered(spA)) { qa.add([mouthIssue(ch, spA.def.name ?? spA.def.id, at)]); mouthSeen.push({ chapter: ch, who: spA.def.id, at, hit: this.mouthHit }); qa.snap(this.renderer, this.scene, this.camera, ch, `${at} · mouth-hidden`, undefined, true); }
      if (spA && spA !== plA && spA.rig.root.visible && spA.pose === "stand" && !spA.approach) { const m = Math.hypot(spA.pos.x - plA.pos.x, spA.pos.z - plA.pos.z); if (m > 30 && !this.inView(spA.pos, 0)) qa.add([missingSpeakerIssue(ch, spA.def.name ?? spA.def.id, at, m)]); }
      if (!dialogue && this.stepI === 0 && !perfSeen.has(ch)) {
        perfSeen.add(ch);
        try { const info = this.renderer.info; this.renderer.render(this.scene, this.camera); const c = info.render.calls, tr0 = info.render.triangles; perf.push({ chapter: ch, calls: c, tris: tr0 }); const pi = perfIssue(ch, at, this.settings.quality, c, tr0, perfBase[ch]); if (pi) qa.add([pi]); } catch { /* no GL: skip */ }
      }
      if (dialogue || this.stepI === 0) {
        // v3.6.2: scene facts for the vision check (player from behind, speaker + distance, people in frame, objective light beam)
        const others = [...this.actors.values()].filter((a) => a.rig.root.visible && a.pos.distanceTo(this.camPos) < 40).map((a) => view(a)!);
        const context = frameContext({ camera: this.camera, player: view(this.actors.get(this.playerId)), speaker: sp, listener: dialogue ? view(this.actors.get(this.shotLs ?? "")) : null, people: others, marker: this.marker.visible && (this.fadeMarker(), this.beamFade > 0.3) ? this.marker.position.clone() : null, narrator: dialogue && !this.dlgSpeaker, time: this.world.time, shot: dialogue ? `${this.shotKind} shot` : "chapter start", clipping: this.clipping().map((c) => ({ who: c.name, prop: c.prop })), sight: (a) => this.sightOf(a) });
        qa.snap(this.renderer, this.scene, this.camera, ch, at, context);
      }
    };
    // v3.8.1 collision check: every frame, nobody may stand inside a solid; once per chapter a walk-into sweep
    const clips = new Map<string, { chapter: string; who: string; prop: string; depth: number; frames: number; at: string }>();
    let checks = 0, sweepWalks = 0, sweepStuck = 0; const swept = new Set<number>();
    const clipWatch = (at: string) => {
      checks++;
      for (const c of this.clipping()) {
        const ch = this.chapter?.id ?? String(this.chapterI), k = `${ch}|${c.who}|${c.prop}`;
        const e = clips.get(k) ?? { chapter: ch, who: c.name, prop: c.prop, depth: 0, frames: 0, at }; e.frames++; e.depth = Math.max(e.depth, c.depth); clips.set(k, e);
      }
    };
    // v4.0 living-characters watch: nobody on screen frozen for 4+ s, everyone who speaks in a chapter seen in it, no two people inside each other
    const frozen = new Map<string, { chapter: string; who: string; secs: number }>(), overl = new Map<string, { chapter: string; a: string; b: string; at: string; m: number }>();
    let seenCh = -1; const seen = new Set<string>(); const ovF = new Map<string, number>();
    const lifeWatch = (at: string) => {
      const ch = this.chapter?.id ?? String(this.chapterI);
      if (seenCh !== this.chapterI) { if (seenCh >= 0) missingCheck(seenCh); seenCh = this.chapterI; seen.clear(); }
      const vis = [...this.actors.values()].filter((a) => a.rig.root.visible);
      for (const a of vis) {
        seen.add(a.def.id);
        const st = a.rig.life?.still ?? 0;
        if (a.def.id !== this.playerId && a.pose !== "sleep" && st > 4 && this.inView(a.pos, 0)) { const k = `${ch}|${a.def.id}`; const e = frozen.get(k); if (!e || e.secs < st) frozen.set(k, { chapter: ch, who: a.def.name ?? a.def.id, secs: st }); }
      }
      for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
        const a = vis[i], b = vis[j]; if (a.pose === "sleep" || b.pose === "sleep" || a.pose === "sit" || b.pose === "sit" || a.def.id === this.playerId || b.def.id === this.playerId) continue; // the self-test teleports the player
        const m = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z); if (m >= 0.4) continue;
        // v4.0.1: only people who STAY inside each other (≥ 0.5 s of game time), not two passing on a walk-in
        const k = `${ch}|${[a.def.id, b.def.id].sort().join("+")}`; const nF = (ovF.get(k) ?? 0) + 1; ovF.set(k, nF);
        if (nF >= 10 && !overl.has(k)) overl.set(k, { chapter: ch, a: a.def.name ?? a.def.id, b: b.def.name ?? b.def.id, at, m });
      }
    };
    const missing: QaIssue[] = [];
    // v4.1 playing with the characters (playCheck per chapter)
    let teamSeen = "";
    const play = { tried: 0, ok: 0, failed: [] as Array<{ chapter: string; who: string; act: string }>, ball: { catches: 0, clips: 0, passes: 0 }, rope: { sweeps: 0, clips: 0, miss: 0, holders: 0 }, companions: [] as Array<{ chapter: string; who: string; gap: number }>, overlaps: 0, swing: { groups: 0, pushes: 0, playerRide: 0, playerPush: 0, getOff: 0, turns: 0 } };
    this.headMax.clear(); this.rideMax.clear(); this.swingLog = { rides: 0, pushes: 0, turns: 0 }; // v4.2
    this.meetMax.clear(); this.meetLog = { fives: 0 }; // v4.3 hand-meet
    const missingCheck = (ci: number) => {
      const c = this.data.story.chapters[ci]; if (!c) return;
      const ids = new Set<string>(); const walk = (st: Step[]) => { for (const x of st) { if (x.type === "if") { walk(x.then); walk(x.else ?? []); continue; } const d = "dialogue" in x && x.dialogue ? this.data.story.dialogues[x.dialogue] : null; for (const l of d?.lines ?? []) if (l.who !== "narrator" && l.who !== "player" && l.who !== this.playerId) ids.add(l.who); } };
      walk(c.steps);
      const cast = new Set([...c.cast.map((x) => x.who), ...c.steps.filter((x) => x.type === "place").map((x) => (x as { who: string }).who), ...(c.companions ?? [])]);
      for (const id of ids) if (!seen.has(id) && this.actors.has(id)) missing.push(friendMissingIssue(c.id, this.actors.get(id)!.def.name ?? id, cast.has(id)));
    };
    while (guard++ < 6000 && performance.now() - t0 < 120000) {
      if (this.state === "ending" || this.state === "title") break;
      if (this.state === "play" && this.companions.join() !== teamSeen) { // v4.1: friends who joined mid-chapter keep up too
        const was = teamSeen; teamSeen = this.companions.join();
        if (swept.has(this.chapterI) && this.companions.length && teamSeen !== was) try { const ch = this.chapter?.id ?? String(this.chapterI); const pc = this.playCheck(ch, "team"); play.overlaps += pc.overlaps; for (const c of pc.companions) { play.companions.push({ chapter: ch, ...c }); if (c.gap > 6) qa.add([companionLagIssue(ch, c.who, c.gap)]); } } catch { /* never breaks the self-test */ }
      }
      if (this.state === "play" && !swept.has(this.chapterI)) {
        swept.add(this.chapterI);
        try { const ch = this.chapter?.id ?? String(this.chapterI); const pc = this.playCheck(ch); play.tried += pc.tried; play.ok += pc.ok; play.failed.push(...pc.failed); play.ball.catches += pc.ball.catches; play.ball.clips += pc.ball.clips; play.ball.passes += pc.ball.passes; play.rope.sweeps += pc.rope.sweeps; play.rope.clips += pc.rope.clips; play.rope.miss += pc.rope.miss; play.rope.holders = Math.max(play.rope.holders, pc.rope.holders); play.overlaps += pc.overlaps; for (const k of Object.keys(play.swing) as Array<keyof typeof play.swing>) play.swing[k] += pc.swing[k]; for (const c of pc.companions) play.companions.push({ chapter: ch, ...c }); if (pc.ball.clips) qa.add([propClipIssue(ch, "ball", "ball game")]); if (pc.rope.clips) qa.add([propClipIssue(ch, "jump rope", "jump rope")]); for (const f of pc.failed) qa.add([playSilentIssue(f.chapter, f.who, f.act)]); for (const c of pc.companions) if (c.gap > 6) qa.add([companionLagIssue(ch, c.who, c.gap)]); } catch { /* never breaks the self-test */ }
        try { const sw = this.collisionSweep(6); sweepWalks += sw.walks; sweepStuck += sw.stuck; for (const c of sw.clips) { const ch = this.chapter?.id ?? String(this.chapterI), k = `${ch}|${c.who}|${c.prop}`; if (!clips.has(k)) clips.set(k, { chapter: ch, who: this.actors.get(c.who)?.def.name ?? c.who, prop: c.prop, depth: c.depth, frames: 1, at: "walk-into sweep" }); } } catch { /* never breaks the self-test */ }
      }
      if (this.state === "play") {
        reached.add(this.chapterI); api.toObjective(); this.update(0.05, 0);
        const ty = this.steps[this.stepI]?.type; if (ty === "talk" || ty === "interact" || ty === "sneak" || ty === "carry") api.advance();
      } else api.advance();
      this.update(0.05, 0); this.input.endFrame();
      try { clipWatch(this.state === "dialogue" ? "during a conversation" : this.state === "play" ? `step ${this.stepI + 1}` : this.state); } catch { /* never breaks the self-test */ }
      try { qaLook(); } catch { /* QA never breaks the self-test */ }
      try { lifeWatch(this.state === "dialogue" ? "during a conversation" : `step ${this.stepI + 1}`); } catch { /* never breaks the self-test */ }
      const key = `${this.chapterI}:${this.stepI}:${this.state}:${this.lineQueue.length}:${this.carried ?? ""}`; // carry = two actions on one step
      if (key === last) { stuck++; if (performance.now() - lastT > 8000) break; } else { stuck = 0; last = key; lastT = performance.now(); }
      if (guard % 20 === 0 || stuck > 3) await new Promise((r) => setTimeout(r, stuck > 3 ? 60 : 0));
    }
    this.selfTesting = false;
    const ok = this.state === "ending";
    const step = this.steps[this.stepI];
    if (!ok) console.error(`[selftest] the story stops at chapter "${this.chapter?.id}" step ${this.stepI + 1} (${step?.type ?? this.state}): ${step ? JSON.stringify(step).slice(0, 160) : ""}. Make sure this objective can be completed (ids exist, spot reachable, dialogue exists).`);
    for (const c of clips.values()) qa.add([clipIssue(c.chapter, c.who, c.prop, c.at)]);
    if (seenCh >= 0) missingCheck(seenCh);
    qa.add([...missing, ...[...frozen.values()].map((f) => frozenIssue(f.chapter, f.who, f.secs)), ...[...overl.values()].map((o) => overlapIssue(o.chapter, o.a, o.b, o.at, o.m))]);
    // v4.2: crooked heads (roll after the upright clamp) and swing rides (seat attachment, feet, height, clips)
    const heads = [...this.headMax.values()];
    qa.add(heads.filter((h) => h.roll > HEAD_TILT_LIMIT).map((h) => headTiltIssue(h.chapter, h.who, h.roll)));
    const rides = [...this.rideMax.values()];
    for (const r of rides) { const v = swingQa({ maxAngle: r.amp, pushes: 0, rides: 1, attachErr: r.attach, footClear: r.foot, clips: r.clips, turns: 0 }); if (!v.ok) qa.add([swingIssue(r.chapter, r.who, v.why.join("; "))]); }
    // v4.3: high-fives whose palms stayed apart (closest gap at full reach)
    const meets = [...this.meetMax.values()];
    qa.add(meets.filter((m) => m.gap > HAND_MEET_LIMIT).map((m) => handMeetIssue(m.chapter, m.who, m.gap, m.apart)));
    const meetOut = { limit: HAND_MEET_LIMIT, fives: this.meetLog.fives, pairs: meets.length, met: meets.filter((m) => m.gap <= HAND_MEET_LIMIT).length, worstGap: meets.length ? +Math.max(...meets.map((m) => m.gap)).toFixed(3) : null };
    const headOut = { limit: HEAD_TILT_LIMIT, maxRoll: +Math.max(0, ...heads.map((h) => h.roll)).toFixed(2), maxRaw: +Math.max(0, ...heads.map((h) => h.raw)).toFixed(2), fails: heads.filter((h) => h.roll > HEAD_TILT_LIMIT).length, clamped: heads.filter((h) => h.raw > h.roll + 0.5).length, checked: heads.length, worst: heads.sort((a, b) => b.raw - a.raw).slice(0, 6).map((h) => ({ chapter: h.chapter, who: h.who, raw: +h.raw.toFixed(1), roll: +h.roll.toFixed(1) })) };
    const swingOut = { ...play.swing, rides: this.swingLog.rides, autoPushes: this.swingLog.pushes, riders: rides.length, maxAngleDeg: +(Math.max(0, ...rides.map((r) => r.amp)) * 57.2958).toFixed(1), maxAttach: +Math.max(0, ...rides.map((r) => r.attach)).toFixed(3), minFoot: rides.length ? +Math.min(...rides.map((r) => r.foot)).toFixed(3) : null, clips: rides.reduce((n, r) => n + r.clips, 0) };
    const qaOut = qa.report();
    for (const i of qaOut.issues) console.warn(i.text);
    try { if (perf.length) localStorage.setItem(perfKey, JSON.stringify(Object.fromEntries(perf.map((p) => [p.chapter, { calls: p.calls, tris: p.tris }])))); } catch { /* private mode */ }
    const result = { type: "vgk-selftest", ok: ok && errors.length === 0, finished: ok, chapters: this.data.story.chapters.length, reached: reached.size, seconds: Math.round((performance.now() - t0) / 100) / 10, errors: errors.slice(0, 10), qa: { version: 1, issues: qaOut.issues, shots: qaOut.shots, notes: qaOut.notes, skipped: qaOut.skipped }, collision: { colliders: this.world.colliders.length, checks, sweepWalks, sweepStuck, clips: [...clips.values()].slice(0, 20) }, perf: { tier: this.settings.quality, budget: PERF_BUDGET[this.settings.quality] ?? PERF_BUDGET.medium, maxCalls: Math.max(0, ...perf.map((p) => p.calls)), maxTris: Math.max(0, ...perf.map((p) => p.tris)), chapters: perf, baseline: Object.keys(perfBase).length ? perfBase : null, lod: this.world.lodStats?.() ?? null }, mouth: mouthSeen.slice(0, 20), life: { frozen: frozen.size, overlaps: overl.size, missing: missing.length, groups: this.groups.length }, play: { ...play, failed: play.failed.slice(0, 20), maxGap: Math.max(0, ...play.companions.map((c) => c.gap)) }, head: headOut, swing: swingOut, handMeet: meetOut };
    (window as unknown as Record<string, unknown>).__vgkSelfTest = result;
    try { parent.postMessage(result, "*"); } catch { /* not framed */ }
    console.error = orig;
  }
}

function slug(s: string) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "game"; }
/** config.art wins; src/game/assets.ts (generated by Vertal) fills what is missing. */
export function withAssets(config: GameConfig, a: GameAssets | undefined): GameConfig {
  if (!a) return config;
  const art = config.art ?? {};
  return {
    ...config,
    art: { ...art, textures: { ...(a.textures ?? {}), ...(art.textures ?? {}) }, voices: { ...(a.voices ?? {}), ...(art.voices ?? {}) }, dubs: { ...(a.dubs ?? {}), ...(art.dubs ?? {}) }, cover: art.cover ?? a.cover, titleBackground: art.titleBackground, music: art.music ?? a.music, portraits: { ...(a.portraits ?? {}), ...(art.portraits ?? {}) }, chapters: { ...(a.chapters ?? {}), ...(art.chapters ?? {}) } },
    licenses: [...(config.licenses ?? []), ...(a.notes ?? [])],
    // v3.4: Vertal turns online services on for published kit games (config.online always wins)
    ...(config.online || !a.online ? {} : { online: a.online }),
  };
}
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
