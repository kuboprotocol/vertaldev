// Vertal Game Kit 3D · input: keyboard + mouse, gamepad, touch (engine file, do not edit).
import { el } from "./util";

export type Action = "interact" | "back" | "pause" | "camera" | "switch" | "sneak" | "sprint" | "up" | "down" | "left" | "right" | "confirm" | "c1" | "c2" | "c3" | "c4" | "bag";

/** v3.9 control remapping: actions the player can move to another key / gamepad button (saved per player in Settings). */
export type Bindable = "forward" | "backward" | "strafeLeft" | "strafeRight" | "interact" | "sneak" | "sprint" | "camera" | "switch" | "bag" | "pause";
export const BINDABLE: Bindable[] = ["forward", "backward", "strafeLeft", "strafeRight", "interact", "sneak", "sprint", "camera", "switch", "bag", "pause"];
export const DEFAULT_KEYS: Record<Bindable, string> = { forward: "KeyW", backward: "KeyS", strafeLeft: "KeyA", strafeRight: "KeyD", interact: "KeyE", sneak: "KeyC", sprint: "ShiftLeft", camera: "KeyV", switch: "KeyQ", bag: "KeyI", pause: "Escape" };
/** Standard gamepad layout: 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 Back, 9 Start, 10 L3, 11 R3. Movement stays on the left stick / d-pad. */
export const DEFAULT_PAD: Partial<Record<Bindable, number>> = { interact: 0, camera: 3, switch: 4, sneak: 6, sprint: 7, bag: 2, pause: 9 };
const PAD_NAMES = ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "Back", "Start", "L3", "R3", "↑", "↓", "←", "→"];
/** A key code as the player reads it ("KeyE" → "E", "ShiftLeft" → "Shift"). */
export function keyName(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  const m: Record<string, string> = { ShiftLeft: "Shift", ShiftRight: "Shift (R)", ControlLeft: "Ctrl", ControlRight: "Ctrl (R)", AltLeft: "Alt", Space: "Space", Enter: "Enter", Escape: "Esc", Tab: "Tab", Backspace: "⌫", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };
  return m[code] ?? code;
}
export function padName(i: number | undefined): string { return i === undefined ? "—" : PAD_NAMES[i] ?? `#${i}`; }

export class Input {
  move = { x: 0, y: 0 }; // -1..1 (y forward)
  look = { x: 0, y: 0 }; // accumulated this frame (pixels-ish)
  zoom = 0;
  sprint = false;
  sneak = false;
  device: "keyboard" | "gamepad" | "touch" = "keyboard";
  private keys = new Set<string>();
  private pressed = new Set<Action>();
  private dragging = false;
  private padPrev: boolean[] = [];
  private touchUi: HTMLElement | null = null;
  private stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 };
  private lookTouch = { id: -1, x: 0, y: 0 };
  private touchSneak = false;
  enabled = true;
  /** v3.9: the player's key / gamepad bindings (Settings → Change controls); arrows, Enter/Space and the sticks always work too. */
  keys2: Record<Bindable, string> = { ...DEFAULT_KEYS };
  pad2: Partial<Record<Bindable, number>> = { ...DEFAULT_PAD };
  private capture: ((how: { key?: string; pad?: number }) => void) | null = null;
  setBindings(keys?: Partial<Record<Bindable, string>>, pad?: Partial<Record<Bindable, number>>) {
    this.keys2 = { ...DEFAULT_KEYS, ...(keys ?? {}) }; this.pad2 = { ...DEFAULT_PAD, ...(pad ?? {}) };
  }
  /** v3.9: the next key or gamepad button the player presses goes to `cb` (remapping screen); Esc on the keyboard cancels. */
  captureNext(cb: ((how: { key?: string; pad?: number }) => void) | null) { this.capture = cb; this.padPrev = this.padPrev.map(() => true); }
  /** v3.8: "two" thumbs (stick left, buttons right) or one hand: stick and buttons on the "left" / "right" half. */
  layout: "two" | "left" | "right" = "two";
  get hasTouch() { return !!this.touchUi; }
  /** v3.8: true while a finger or the mouse turns the camera (the one-handed auto camera waits for it). */
  get looking() { return this.lookTouch.id >= 0 || this.dragging; }
  setLayout(l: "two" | "left" | "right") {
    this.layout = l === "left" || l === "right" ? l : "two";
    if (this.touchUi) { this.touchUi.classList.toggle("one-left", this.layout === "left"); this.touchUi.classList.toggle("one-right", this.layout === "right"); }
  }

  constructor(private canvas: HTMLElement, private root: HTMLElement) {
    addEventListener("keydown", (e) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      this.device = "keyboard";
      if (this.capture) { const cb = this.capture; this.capture = null; e.preventDefault(); cb(e.code === "Escape" ? {} : { key: e.code }); return; }
      if (!e.repeat) this.keyAction(e.code);
      this.keys.add(e.code);
      if (["Space", "ArrowUp", "ArrowDown", "Tab"].includes(e.code)) e.preventDefault();
    });
    addEventListener("keyup", (e) => this.keys.delete(e.code));
    addEventListener("blur", () => this.keys.clear());
    canvas.addEventListener("mousedown", (e) => { if (e.button === 0 || e.button === 2) { this.dragging = true; this.device = "keyboard"; } });
    addEventListener("mouseup", () => (this.dragging = false));
    addEventListener("mousemove", (e) => {
      if (document.pointerLockElement === canvas || this.dragging) { this.look.x += e.movementX; this.look.y += e.movementY; }
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("wheel", (e) => { this.zoom += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    // v3.4: phones/tablets and the Android app (?mobile=1) start with the touch controls on
    const mobile = /[?&]mobile=1/.test(location.search) || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    if (mobile || matchMedia("(pointer: coarse)").matches || "ontouchstart" in window) { this.buildTouch(); if (mobile) this.device = "touch"; }
  }

  private keyAction(code: string) {
    const b = this.keys2;
    // fixed keys (always work): Enter/Space confirm, Esc pause, arrows navigate menus, 1–4 choices, Backspace back
    const map: Record<string, Action> = {
      Enter: "confirm", Space: "confirm", Escape: "pause", KeyP: "pause", Tab: "switch", Backspace: "back",
      ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Digit1: "c1", Digit2: "c2", Digit3: "c3", Digit4: "c4",
    };
    const a = map[code];
    if (a) this.pressed.add(a);
    // v3.9: the player's bindings
    if (code === b.interact) { this.pressed.add("interact"); this.pressed.add("confirm"); }
    if (code === b.camera) this.pressed.add("camera");
    if (code === b.switch) this.pressed.add("switch");
    if (code === b.pause) this.pressed.add("pause");
    if (code === b.bag) this.pressed.add("bag");
    if (code === b.forward) this.pressed.add("up");
    if (code === b.backward) this.pressed.add("down");
    if (code === "Space" || code === "Enter") this.pressed.add("confirm");
    if (code === "Space") this.pressed.add("interact");
  }

  /** v3.8: is this key held down right now (photo mode up/down). */
  held(code: string) { return this.keys.has(code); }
  /** True once per press. */
  hit(a: Action) { return this.pressed.has(a); }
  press(a: Action) { this.pressed.add(a); }

  update() {
    const k = this.keys, b2 = this.keys2;
    let x = (k.has(b2.strafeRight) || k.has("ArrowRight") ? 1 : 0) - (k.has(b2.strafeLeft) || k.has("ArrowLeft") ? 1 : 0);
    let y = (k.has(b2.forward) || k.has("ArrowUp") ? 1 : 0) - (k.has(b2.backward) || k.has("ArrowDown") ? 1 : 0);
    this.sprint = k.has(b2.sprint) || (b2.sprint === "ShiftLeft" && k.has("ShiftRight"));
    this.sneak = k.has(b2.sneak) || (b2.sneak === "KeyC" && k.has("ControlLeft")) || this.touchSneak;
    // gamepad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const p = pads && [...pads].find((g) => g && g.connected);
    if (p) {
      const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : v);
      const lx = dz(p.axes[0] ?? 0), ly = dz(p.axes[1] ?? 0), rx = dz(p.axes[2] ?? 0), ry = dz(p.axes[3] ?? 0);
      if (lx || ly || rx || ry || p.buttons.some((b) => b.pressed)) this.device = "gamepad";
      if (lx || ly) { x = lx; y = -ly; }
      this.look.x += rx * 14; this.look.y += ry * 10;
      const b = p.buttons.map((bt) => bt.pressed);
      const edge = (i: number | undefined) => i !== undefined && b[i] && !this.padPrev[i];
      if (this.capture) { const i = b.findIndex((v, n) => v && !this.padPrev[n]); if (i >= 0) { const cb = this.capture; this.capture = null; this.padPrev = b; cb({ pad: i }); return; } }
      const P = this.pad2;
      if (edge(P.interact)) { this.pressed.add("interact"); this.pressed.add("confirm"); }
      if (edge(1)) this.pressed.add("back");
      if (edge(P.camera)) this.pressed.add("camera");
      if (edge(P.pause)) this.pressed.add("pause");
      if (edge(P.bag)) this.pressed.add("bag");
      if (edge(P.switch) || (P.switch === 4 && edge(5))) this.pressed.add("switch");
      if (edge(12)) this.pressed.add("up");
      if (edge(13)) this.pressed.add("down");
      if (edge(14)) this.pressed.add("left");
      if (edge(15)) this.pressed.add("right");
      if ((P.sprint !== undefined && b[P.sprint]) || b[10]) this.sprint = true;
      if ((P.sneak !== undefined && b[P.sneak]) || b[11]) this.sneak = true;
      if (b[1] && !this.padPrev[1]) { /* back handled above */ }
      this.padPrev = b;
    }
    if (this.stick.id >= 0) { x = this.stick.x; y = -this.stick.y; }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    this.move.x = this.enabled ? x : 0;
    this.move.y = this.enabled ? y : 0;
  }

  /** Clear per-frame state; call at the end of the frame. */
  endFrame() { this.pressed.clear(); this.look.x = 0; this.look.y = 0; this.zoom = 0; }

  setTouchVisible(v: boolean) { if (this.touchUi) this.touchUi.style.display = v ? "block" : "none"; }

  private buildTouch() {
    const ui = el("div", "vgk-touch");
    const pad = el("div", "vgk-stick"); const knob = el("div", "vgk-knob"); pad.appendChild(knob);
    const btn = (label: string, cls: string, a: Action | "sneak") => {
      const b = el("button", `vgk-tbtn ${cls}`, label);
      b.addEventListener("touchstart", (e) => {
        e.preventDefault(); e.stopPropagation(); this.device = "touch";
        if (a === "sneak") { this.touchSneak = !this.touchSneak; b.classList.toggle("on", this.touchSneak); }
        else { this.pressed.add(a); if (a === "interact") this.pressed.add("confirm"); }
      }, { passive: false });
      ui.appendChild(b);
    };
    ui.appendChild(pad);
    btn("E", "act", "interact");
    btn("◐", "sneak", "sneak");
    btn("◎", "cam", "camera");
    btn("Ⅱ", "pause", "pause");
    btn("⇆", "swap", "switch");
    this.root.appendChild(ui);
    this.touchUi = ui;
    const t = this.canvas;
    t.addEventListener("touchstart", (e) => {
      this.device = "touch";
      for (const touch of Array.from(e.changedTouches)) {
        const stickSide = this.layout === "right" ? touch.clientX > innerWidth * 0.5 : touch.clientX < innerWidth * (this.layout === "left" ? 0.5 : 0.45);
        if (stickSide && this.stick.id < 0) {
          this.stick = { id: touch.identifier, ox: touch.clientX, oy: touch.clientY, x: 0, y: 0 };
          pad.style.left = `${touch.clientX - 60}px`; pad.style.top = `${touch.clientY - 60}px`; pad.classList.add("on");
        } else if (this.lookTouch.id < 0) this.lookTouch = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
      }
      e.preventDefault();
    }, { passive: false });
    t.addEventListener("touchmove", (e) => {
      for (const touch of Array.from(e.changedTouches)) {
        if (touch.identifier === this.stick.id) {
          let dx = (touch.clientX - this.stick.ox) / 50, dy = (touch.clientY - this.stick.oy) / 50;
          const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
          this.stick.x = dx; this.stick.y = dy;
          knob.style.transform = `translate(${dx * 34}px, ${dy * 34}px)`;
        } else if (touch.identifier === this.lookTouch.id) {
          this.look.x += (touch.clientX - this.lookTouch.x) * 1.4; this.look.y += (touch.clientY - this.lookTouch.y) * 1.4;
          this.lookTouch.x = touch.clientX; this.lookTouch.y = touch.clientY;
        }
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e: TouchEvent) => {
      for (const touch of Array.from(e.changedTouches)) {
        if (touch.identifier === this.stick.id) { this.stick.id = -1; this.stick.x = this.stick.y = 0; knob.style.transform = ""; pad.classList.remove("on"); }
        if (touch.identifier === this.lookTouch.id) this.lookTouch.id = -1;
      }
    };
    t.addEventListener("touchend", end); t.addEventListener("touchcancel", end);
  }
}
