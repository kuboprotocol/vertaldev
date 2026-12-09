// Vertal Game Kit 3D · gentle minigames (engine file, do not edit).
// No fail state: a miss only costs a little time. Works with keyboard, gamepad, mouse and touch.
import type { Audio } from "./audio";
import type { Input } from "./input";
import type { MinigameDef } from "./types";
import { el, esc } from "./util";
import { t as tr } from "./i18n";

export interface MiniResult { score: number; detail?: Record<string, number> }

export class Minigame {
  done = false;
  result: MiniResult = { score: 1 };
  private wrap: HTMLElement;
  private t = 0;
  private hits = 0;
  private misses = 0;
  private zone = { a: 0.4, b: 0.6 };
  private mark = 0;
  private dir = 1;
  private still = 0;
  private jars = [0, 0, 0];
  private coinsLeft = 0;
  private sel = 0;
  private body: HTMLElement;
  private clicked = false;

  constructor(private def: MinigameDef, private ui: HTMLElement, private input: Input, private audio: Audio) {
    this.wrap = el("div", "vgk-modal");
    const p = el("div", "vgk-paper vgk-mini");
    p.innerHTML = `<h3>${esc(def.title)}</h3><div class="hint">${esc(def.hint)}</div>`;
    this.body = el("div");
    p.appendChild(this.body);
    this.wrap.appendChild(p);
    this.wrap.addEventListener("pointerdown", (e) => { if (!(e.target as HTMLElement).closest(".vgk-jar")) this.clicked = true; });
    ui.appendChild(this.wrap);
    if (def.type === "split") this.coinsLeft = def.coins;
    this.newZone();
    this.render();
  }

  private newZone() {
    const w = this.def.type === "stitch" ? 0.09 : 0.18;
    const a = 0.12 + Math.random() * (0.76 - w);
    this.zone = { a, b: a + w };
  }

  private render() {
    const d = this.def;
    if (d.type === "rhythm" || d.type === "stitch") {
      const total = d.type === "rhythm" ? d.hits : d.stitches;
      this.body.innerHTML = `<div class="vgk-track"><div class="zone" style="left:${this.zone.a * 100}%;width:${(this.zone.b - this.zone.a) * 100}%"></div><div class="mark" style="left:${this.mark * 100}%"></div></div>
        <div class="vgk-dots">${Array.from({ length: total }, (_, i) => `<i class="${i < this.hits ? "on" : ""}"></i>`).join("")}</div>
        <div class="vgk-small">${tr("Press {k1} / {k2} / tap when the marker is in the green.", { k1: `<span class="vgk-key">E</span>`, k2: `<span class="vgk-key">A</span>` })}</div>`;
    } else if (d.type === "patience") {
      const p = Math.min(this.still / d.seconds, 1);
      this.body.innerHTML = `<div class="vgk-ring" style="background:conic-gradient(#6a9a5b ${p * 360}deg, #d9c9a8 0)"><div style="background:var(--paper);width:110px;height:110px;border-radius:50%;display:grid;place-items:center">${Math.ceil(Math.max(0, d.seconds - this.still))}</div></div>
        <div class="vgk-small">${this.misses ? tr("Patience… the glue starts again. Hands off!") : tr("Don't press anything. Just wait.")}</div>`;
    } else if (d.type === "split") {
      this.body.innerHTML = `<div class="vgk-coin">${tr("Coins left")}: <b>${this.coinsLeft}</b></div>
        <div class="vgk-jars">${d.jars.map((j, i) => `<button class="vgk-jar ${i === this.sel ? "sel" : ""}" data-i="${i}"><div class="c">${this.jars[i]}</div><div class="l">${esc(j)}</div><div class="k">${tr("key {n}", { n: i + 1 })}</div></button>`).join("")}</div>
        <div class="vgk-small">${tr("Press 1, 2, 3 (or tap a jar) to drop a coin. Share it so every jar gets its part.")}</div>`;
      this.body.querySelectorAll<HTMLButtonElement>(".vgk-jar").forEach((b) => b.addEventListener("click", () => this.drop(Number(b.dataset.i))));
    }
  }

  private drop(i: number) {
    if (this.coinsLeft <= 0) return;
    this.jars[i]++; this.coinsLeft--; this.audio.tone(79 + i * 3, 0.15, "triangle", 0.1);
    if (this.coinsLeft === 0) {
      const d = this.def as Extract<MinigameDef, { type: "split" }>;
      const fair = Math.max(...this.jars) - Math.min(...this.jars) <= Math.ceil(d.coins / 6);
      this.finish(fair ? 1 : 0.6, { a: this.jars[0], b: this.jars[1], c: this.jars[2] });
    } else this.render();
  }

  private finish(score: number, detail?: Record<string, number>) {
    this.result = { score, detail };
    this.audio.success();
    this.body.innerHTML = `<div class="vgk-badge">${score >= 1 ? tr("Well done") : tr("Done")}</div><div class="vgk-small">${score >= 1 ? tr("Careful hands make good work.") : tr("Next time, try to balance it a bit more.")}</div>`;
    setTimeout(() => { this.wrap.remove(); this.done = true; }, 1300);
    this.finished = true;
  }
  private finished = false;

  /** Force-complete (used by tests and the skip option). */
  complete() { if (!this.finished) this.finish(1); }

  update(dt: number) {
    if (this.finished) return;
    const d = this.def;
    const press = this.input.hit("interact") || this.input.hit("confirm") || this.clicked;
    this.clicked = false;
    if (d.type === "rhythm" || d.type === "stitch") {
      const speed = d.type === "rhythm" ? (d.speed ?? 0.7) : 0.95;
      this.mark += this.dir * dt * speed;
      if (this.mark > 1) { this.mark = 1; this.dir = -1; }
      if (this.mark < 0) { this.mark = 0; this.dir = 1; }
      if (press) {
        if (this.mark >= this.zone.a && this.mark <= this.zone.b) { this.hits++; d.type === "rhythm" ? this.audio.sand() : this.audio.tone(88, 0.08, "sine", 0.08); this.newZone(); }
        else { this.misses++; this.audio.soft(); }
        const total = d.type === "rhythm" ? d.hits : d.stitches;
        if (this.hits >= total) { this.finish(this.misses <= total / 2 ? 1 : 0.7); return; }
      }
      this.render();
    } else if (d.type === "patience") {
      const moving = Math.abs(this.input.move.x) + Math.abs(this.input.move.y) > 0.1;
      if (press || moving) { this.still = 0; this.misses++; this.audio.soft(); }
      else this.still += dt;
      if (this.still >= d.seconds) { this.finish(this.misses === 0 ? 1 : 0.8); return; }
      this.t += dt; if (this.t > 0.25) { this.t = 0; this.render(); }
    } else if (d.type === "split") {
      if (this.input.hit("c1")) this.drop(0);
      if (this.input.hit("c2")) this.drop(1);
      if (this.input.hit("c3")) this.drop(2);
      if (this.input.hit("left")) { this.sel = (this.sel + 2) % 3; this.render(); }
      if (this.input.hit("right")) { this.sel = (this.sel + 1) % 3; this.render(); }
      if (this.input.device === "gamepad" && this.input.hit("interact")) this.drop(this.sel);
    }
  }
}
