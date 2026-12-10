// Vertal Game Kit 3D · input: keyboard + mouse, gamepad, touch (engine file, do not edit).
import { el } from "./util";

export type Action = "interact" | "back" | "pause" | "camera" | "switch" | "sneak" | "sprint" | "up" | "down" | "left" | "right" | "confirm" | "c1" | "c2" | "c3" | "c4";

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
    const map: Record<string, Action> = {
      KeyE: "interact", Enter: "confirm", Space: "confirm", Escape: "pause", KeyP: "pause", KeyV: "camera",
      KeyQ: "switch", Tab: "switch", Backspace: "back", ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
      KeyW: "up", KeyS: "down", Digit1: "c1", Digit2: "c2", Digit3: "c3", Digit4: "c4",
    };
    const a = map[code];
    if (a) this.pressed.add(a);
    if (code === "KeyE" || code === "Space" || code === "Enter") this.pressed.add("confirm");
    if (code === "Space") this.pressed.add("interact");
  }

  /** v3.8: is this key held down right now (photo mode up/down). */
  held(code: string) { return this.keys.has(code); }
  /** True once per press. */
  hit(a: Action) { return this.pressed.has(a); }
  press(a: Action) { this.pressed.add(a); }

  update() {
    const k = this.keys;
    let x = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
    let y = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
    this.sprint = k.has("ShiftLeft") || k.has("ShiftRight");
    this.sneak = k.has("KeyC") || k.has("ControlLeft") || this.touchSneak;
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
      const edge = (i: number) => b[i] && !this.padPrev[i];
      if (edge(0)) { this.pressed.add("interact"); this.pressed.add("confirm"); }
      if (edge(1)) this.pressed.add("back");
      if (edge(3)) this.pressed.add("camera");
      if (edge(9)) this.pressed.add("pause");
      if (edge(4) || edge(5)) this.pressed.add("switch");
      if (edge(12)) this.pressed.add("up");
      if (edge(13)) this.pressed.add("down");
      if (edge(14)) this.pressed.add("left");
      if (edge(15)) this.pressed.add("right");
      if (b[7] || b[10]) this.sprint = true;
      if (b[6] || b[11]) this.sneak = true;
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
