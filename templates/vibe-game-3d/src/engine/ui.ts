// Vertal Game Kit 3D · menus, HUD, dialogue and cards (engine file, do not edit).
import { OPEN_DYSLEXIC_LICENSE } from "./fonts";
import type { Audio } from "./audio";
import type { Input } from "./input";
import type { Settings } from "./save";
import type { CharacterDef, Choice, GameConfig, Line } from "./types";
import { el, esc } from "./util";
import { t as tr } from "./i18n";

export interface MenuItem { label: string; action: () => void; disabled?: boolean }

/** A vertical list navigable with arrows / d-pad / mouse / touch. */
class MenuList {
  sel = 0;
  buttons: HTMLButtonElement[] = [];
  constructor(public root: HTMLElement, public items: MenuItem[], private audio: Audio, cls = "vgk-item") {
    root.classList.add("vgk-list");
    items.forEach((it, i) => {
      const b = el("button", cls, esc(it.label)) as HTMLButtonElement;
      b.disabled = !!it.disabled;
      b.addEventListener("click", () => { if (!it.disabled) { this.audio.click(); it.action(); } });
      b.addEventListener("mouseenter", () => { if (!it.disabled) this.audio.hover(); });
      b.addEventListener("mouseenter", () => this.set(i));
      root.appendChild(b); this.buttons.push(b);
    });
    this.sel = items.findIndex((i) => !i.disabled);
    this.set(this.sel);
  }
  set(i: number) { this.sel = i; this.buttons.forEach((b, k) => b.classList.toggle("sel", k === i)); }
  update(input: Input) {
    const n = this.items.length;
    const step = (d: number) => { let i = this.sel; for (let k = 0; k < n; k++) { i = (i + d + n) % n; if (!this.items[i].disabled) break; } this.set(i); this.audio.blip(); };
    if (input.hit("down")) step(1);
    if (input.hit("up")) step(-1);
    if (input.hit("confirm") || input.hit("interact")) { const it = this.items[this.sel]; if (it && !it.disabled) { this.audio.click(); it.action(); } }
  }
}

export class UI {
  root: HTMLElement;
  private hud: HTMLElement;
  private obj: HTMLElement;
  private prompt: HTMLElement;
  private zone: HTMLElement;
  private toastEl: HTMLElement;
  private fps: HTMLElement;
  meter: HTMLElement;
  private vignette: HTMLElement;
  private help: HTMLElement;
  private dialog: HTMLElement;
  private activeMenu: MenuList | null = null;
  private modal: HTMLElement | null = null;
  private card: HTMLElement;
  private choiceList: MenuList | null = null;
  typing = { full: "", shown: 0, done: true };
  private toastT = 0;
  onBack: (() => void) | null = null;
  /** Fallback portrait (3D snapshot of the character) when the game has no portrait art. */
  portraitFor: ((id: string) => string | undefined) | null = null;

  constructor(app: HTMLElement, private cfg: GameConfig, private audio: Audio, private input: Input) {
    this.root = el("div", "vgk-ui"); app.appendChild(this.root);
    this.hud = el("div", "vgk-hud");
    this.vignette = el("div", "vgk-vignette");
    this.obj = el("div", "vgk-obj");
    this.prompt = el("div", "vgk-prompt");
    this.zone = el("div", "vgk-zone");
    this.toastEl = el("div", "vgk-toast");
    this.fps = el("div", "vgk-fps");
    this.meter = el("div", "vgk-meter", `<span>${tr("Quiet")}</span><div class="bar"><div class="fill"></div></div>`);
    this.help = el("div", "vgk-help");
    this.hud.append(this.vignette, this.obj, this.prompt, this.zone, this.meter, this.help, this.fps);
    this.root.appendChild(this.hud);
    this.dialog = el("div", "vgk-dialog vgk-paper", `<div class="por"></div><div class="who"></div><div class="txt"></div><div class="vgk-choices"></div><div class="next"></div>`);
    this.root.appendChild(this.dialog);
    this.card = el("div", "vgk-card"); this.root.appendChild(this.card);
    this.fadeEl = el("div", "vgk-fade"); this.root.appendChild(this.fadeEl);
    this.root.appendChild(this.toastEl);
    this.showHud(false);
    if (cfg.palette?.accent) document.documentElement.style.setProperty("--accent", cfg.palette.accent);
  }

  showHud(v: boolean) { this.hud.style.display = v ? "block" : "none"; }
  setHelp(device: string) {
    const k = (a: string, b: string) => `<span><span class="vgk-key">${a}</span>${b}</span>`;
    this.help.innerHTML = device === "gamepad"
      ? k("L", tr("Move")) + k("R", tr("Camera")) + k("A", tr("Interact")) + k("LT", tr("Sneak")) + k("RT", tr("Run")) + k("Y", tr("View")) + k("LB", tr("Switch"))
      : k("WASD", tr("Move")) + k(tr("Drag"), tr("Camera")) + k("E", tr("Interact")) + k("C", tr("Sneak")) + k("Shift", tr("Run")) + k("V", tr("View")) + k("Q", tr("Switch")) + k("Esc", tr("Pause"));
  }
  setObjective(chapter: string, text: string) { this.obj.innerHTML = `<div class="ch">${esc(chapter)}</div><div class="t">${esc(text)}</div>`; }
  private lastPrompt = "";
  setPrompt(text: string | null, key = "E") {
    const sig = `${text}|${this.input.device}`; if (sig === this.lastPrompt) return; this.lastPrompt = sig;
    if (!text) { this.prompt.style.display = "none"; return; }
    const k = this.input.device === "gamepad" ? "A" : this.input.device === "touch" ? tr("Tap") : key;
    this.prompt.innerHTML = `<span class="vgk-key">${k}</span>${esc(text)}`; this.prompt.style.display = "flex";
  }
  showZone(name: string) { this.zone.textContent = name; this.zone.style.opacity = "1"; setTimeout(() => (this.zone.style.opacity = "0"), 2600); }
  toast(text: string, ms = 3200) { this.toastEl.textContent = text; this.toastEl.classList.add("on"); this.toastT = ms / 1000; }
  setFps(v: number | null) { this.fps.textContent = v === null ? "" : `${v.toFixed(0)} fps`; }
  setMeter(v: number | null, label = tr("Quiet")) {
    if (v === null) { this.meter.style.display = "none"; this.vignette.classList.remove("heavy"); return; }
    this.meter.style.display = "block"; (this.meter.querySelector("span") as HTMLElement).textContent = label;
    (this.meter.querySelector(".fill") as HTMLElement).style.width = `${Math.min(v, 1) * 100}%`;
    (this.meter.querySelector(".fill") as HTMLElement).style.background = v > 0.75 ? "#c8553d" : "#f2c14e";
    this.vignette.classList.toggle("heavy", true);
  }

  tick(dt: number) {
    this.tickCaption(dt);
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.toastEl.classList.remove("on"); }
    if (!this.typing.done) {
      this.typing.shown = Math.min(this.typing.full.length, this.typing.shown + dt * 55 * this.textSpeed);
      (this.dialog.querySelector(".txt") as HTMLElement).textContent = this.typing.full.slice(0, Math.floor(this.typing.shown));
      if (this.typing.shown >= this.typing.full.length) this.typing.done = true;
    }
    this.activeMenu?.update(this.input);
    this.choiceList?.update(this.input);
    if (this.input.hit("back") && this.onBack) { const f = this.onBack; f(); }
  }
  textSpeed = 1;
  private fadeEl!: HTMLElement;
  /** Full-screen fade to black (chapter changes). */
  fade(on: boolean) { this.fadeEl.classList.toggle("on", on); }
  /** Text size and bold/high-contrast text for dialogue, objectives and menus. */
  applyText(s: Settings) {
    this.root.style.setProperty("--vgk-ts", String(s.textSize === "xl" ? 1.5 : s.textSize === "large" ? 1.25 : s.textSize === "small" ? 0.88 : 1));
    this.root.classList.toggle("vgk-bold", !!s.boldText);
    const font = s.font ?? (s.easyFont ? "easy" : "standard");
    this.root.classList.toggle("vgk-easy", font !== "standard"); // v3.8 easy-read font
    this.root.classList.toggle("vgk-dys", font === "dyslexic"); // v3.9 bundled OpenDyslexic
    document.documentElement.classList.toggle("vgk-reduce", !!s.reduceMotion); // v3.8: no CSS motion either
  }

  // ---------- dialogue ----------
  showLine(line: Line, who: CharacterDef | null) {
    const narr = line.who === "narrator" || !who;
    this.dialog.classList.toggle("narrator", narr);
    this.dialog.style.display = "block";
    (this.dialog.querySelector(".who") as HTMLElement).textContent = narr ? "" : who!.name;
    const por = this.dialog.querySelector(".por") as HTMLElement;
    const img = who ? this.cfg.art?.portraits?.[who.id] ?? this.portraitFor?.(who.id) : undefined;
    por.style.backgroundImage = img ? `url("${img}")` : "";
    this.hud.classList.add("talking");
    por.style.backgroundColor = who ? who.look.shirt : "";
    por.textContent = img || !who ? "" : who.name[0];
    (this.dialog.querySelector(".vgk-choices") as HTMLElement).innerHTML = "";
    (this.dialog.querySelector(".next") as HTMLElement).textContent = this.input.device === "gamepad" ? "A ▸" : this.input.device === "touch" ? "tap ▸" : "E / Space ▸";
    this.typing = { full: line.text, shown: 0, done: false };
    this.audio.page();
  }
  finishTyping() { this.typing.shown = (this.typing.full ?? "").length; }
  showChoices(prompt: string, options: Choice[], onPick: (i: number) => void) {
    this.dialog.classList.add("narrator"); this.dialog.style.display = "block"; this.hud.classList.add("talking");
    (this.dialog.querySelector(".who") as HTMLElement).textContent = tr("Your choice");
    (this.dialog.querySelector(".txt") as HTMLElement).textContent = prompt;
    this.typing = { full: prompt, shown: prompt.length, done: true };
    const box = this.dialog.querySelector(".vgk-choices") as HTMLElement; box.innerHTML = "";
    (this.dialog.querySelector(".next") as HTMLElement).textContent = "";
    this.choiceList = new MenuList(box, options.map((o, i) => ({ label: `${o.text}`, action: () => { this.choiceList = null; onPick(i); } })), this.audio, "vgk-choice");
    this.choiceList.buttons.forEach((b, i) => b.insertAdjacentHTML("afterbegin", `<span class="n">${i + 1}</span>`));
    const keyPick = () => { for (const [i, a] of (["c1", "c2", "c3", "c4"] as const).entries()) if (this.input.hit(a) && options[i]) { this.choiceList = null; this.audio.click(); onPick(i); return true; } return false; };
    this.pickByKey = keyPick;
  }
  pickByKey: (() => boolean) | null = null;
  get choosing() { return !!this.choiceList; }
  hideDialog() { this.hud.classList.remove("talking"); this.dialog.style.display = "none"; this.choiceList = null; this.pickByKey = null; }

  // ---------- cards ----------
  chapterCard(n: number, title: string, intro: string | undefined, art: string | undefined) {
    this.card.innerHTML = `<div>${art ? `<div class="art" style="background-image:url('${art}')"></div>` : ""}<div class="n">${tr("Chapter")} ${n}</div><h2>${esc(title)}</h2>${intro ? `<p>${esc(intro)}</p>` : ""}<div class="go">${tr("Press {k} to begin", { k: this.input.device === "gamepad" ? "A" : "E" })}</div></div>`;
    this.card.classList.add("on"); this.audio.page();
  }
  hideCard() { this.card.classList.remove("on"); }
  get cardOn() { return this.card.classList.contains("on"); }

  reflection(title: string, qs: string[], note: string | null, onDone: () => void) {
    this.openModal(`<div class="vgk-reflect"><div class="vgk-badge">${tr("Let's talk?")}</div><h2>${esc(title)}</h2><ol>${qs.map((q) => `<li>${esc(q)}</li>`).join("")}</ol>${note ? `<p class="vgk-small">${esc(note)}</p>` : ""}<p class="vgk-small">${tr("There are no wrong answers. Talk about it with someone at home, then continue.")}</p></div>`,
      [{ label: tr("Continue"), action: () => { this.closeModal(); onDone(); } }]);
  }

  ending(title: string, lines: string[], moral: string | undefined, stats: string, onMenu: () => void, extra?: MenuItem[]) {
    this.openModal(`<div class="vgk-reflect"><div class="vgk-badge">${tr("The end")}</div><h2>${esc(title)}</h2>${lines.map((l) => `<p style="font:500 17px/1.5 Fraunces,Georgia,serif">${esc(l)}</p>`).join("")}${moral ? `<p style="font:italic 700 19px/1.45 Fraunces,Georgia,serif;color:var(--accent)">${esc(moral)}</p>` : ""}<p class="vgk-small">${esc(stats)}</p></div>`,
      [{ label: tr("Credits"), action: () => this.credits(() => this.ending(title, lines, moral, stats, onMenu, extra)) }, ...(extra ?? []), { label: tr("Back to title"), action: () => { this.closeModal(); onMenu(); } }]);
  }

  // ---------- menus ----------
  title(art: string | undefined, items: MenuItem[]) {
    this.clearScreens();
    const s = el("div", `vgk-screen vgk-title vgk-scr${art || this.cfg.art?.titleBackground ? "" : " bare"}`);
    const bg = this.cfg.art?.titleBackground ?? art;
    s.innerHTML = `${bg ? `<div class="art" style="background-image:url('${bg}');filter:blur(${this.cfg.art?.titleBackground ? 0 : 14}px) brightness(.55)"></div>` : ""}<div class="shade"></div>${art ? `<div class="cover" style="background-image:url('${art}')"></div>` : ""}`;
    const m = el("div", "menu");
    m.innerHTML = `<h1>${esc(this.cfg.title)}</h1><div class="sub">${esc(this.cfg.tagline ?? this.cfg.subtitle ?? "")}</div>`;
    const list = el("div"); m.appendChild(list); s.appendChild(m);
    s.appendChild(el("div", "vgk-foot", esc(this.cfg.author ? `© ${this.cfg.author}` : "")));
    this.root.appendChild(s);
    this.activeMenu = new MenuList(list, items, this.audio);
    this.onBack = null;
  }
  clearScreens() { this.root.querySelectorAll(".vgk-scr").forEach((e) => e.remove()); this.activeMenu = null; }

  openModal(html: string, items: MenuItem[], onBack?: () => void) {
    this.closeModal();
    const m = el("div", "vgk-modal"); const p = el("div", "vgk-paper"); p.innerHTML = html;
    const list = el("div"); list.style.marginTop = "14px"; p.appendChild(list); m.appendChild(p); this.root.appendChild(m);
    this.modal = m;
    this.prevMenu = this.activeMenu;
    this.activeMenu = new MenuList(list, items, this.audio);
    this.onBack = onBack ?? null;
  }
  private prevMenu: MenuList | null = null;
  closeModal() { if (this.modal) { this.modal.remove(); this.modal = null; this.activeMenu = this.prevMenu; this.prevMenu = null; this.onBack = null; } }
  get modalOpen() { return !!this.modal; }

  credits(back: () => void) {
    const c = this.cfg;
    this.openModal(`<h2>${tr("Credits")}</h2><div class="vgk-credits">${c.credits.map((x) => `<p class="role">${esc(x.role)}</p><p>${esc(x.name)}</p>`).join("")}
      <p class="role">${tr("Engine")}</p><p>Made with Vertal Dev · three.js (MIT)</p>
      ${(c.licenses ?? []).length ? `<p class="role">${tr("Licenses")}</p>${(c.licenses ?? []).map((l) => `<p class="vgk-small">${esc(l)}</p>`).join("")}` : ""}
      <p class="vgk-small" style="margin-top:12px">${tr("Music and sound are generated live in your browser. Fonts: Fraunces and Nunito (SIL Open Font License).")}</p><p class="vgk-small">${OPEN_DYSLEXIC_LICENSE}</p></div>`,
      [{ label: tr("Back"), action: () => { this.closeModal(); back(); } }], () => { this.closeModal(); back(); });
  }

  /**
   * Settings, grouped: sound, controls, text + accessibility (v3.8: subtitle size up to extra large, easy-read font,
   * colour-blind-safe objective marker, reduced motion, hints when stuck, one-handed touch), graphics (+ v3.8 shine toggle).
   */
  settings(s: Settings, onChange: (s: Settings) => void, back: () => void, extraRows?: string, opts?: { shine?: boolean; touch?: boolean }) {
    const row = (label: string, input: string) => `<div class="vgk-row"><label>${label}</label>${input}</div>`;
    const rng = (k: keyof Settings, min: number, max: number, step: number) => `<input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${s[k]}">`;
    const chk = (k: keyof Settings, on: boolean) => `<input type="checkbox" data-k="${k}" ${on ? "checked" : ""}>`;
    const sel = (k: keyof Settings, o: Array<[string | number, string]>, num = false) => `<select data-k="${k}"${num ? " data-num" : ""}>${o.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>`;
    const h = (t: string) => `<h3 class="vgk-sec">${t}</h3>`;
    this.openModal(`<h2>${tr("Settings")}</h2>
      ${h(tr("Sound"))}${row(tr("Master volume"), rng("master", 0, 1, 0.05))}${row(tr("Music"), rng("music", 0, 1, 0.05))}${row(tr("Sound effects"), rng("sfx", 0, 1, 0.05))}
      ${h(tr("Controls"))}${row(tr("Camera sensitivity"), rng("sensitivity", 0.3, 2.5, 0.1))}${row(tr("Field of view"), rng("fov", 45, 85, 1))}
      ${row(tr("Invert camera Y"), chk("invertY", s.invertY))}
      ${opts?.touch ? row(tr("Touch controls"), sel("touchLayout", [["two", tr("Two thumbs")], ["left", tr("One hand (left)")], ["right", tr("One hand (right)")]])) : ""}
      ${h(tr("Text and accessibility"))}${row(tr("Text speed"), rng("textSpeed", 0.5, 3, 0.25))}
      ${row(tr("Subtitle and text size"), sel("textSize", [["small", tr("Small")], ["normal", tr("Normal")], ["large", tr("Large")], ["xl", tr("Extra large")]]))}
      ${row(tr("Reading font"), sel("font", [["standard", tr("Storybook")], ["easy", tr("Easy-read")], ["dyslexic", "OpenDyslexic"]]))}
      ${row(tr("Bold, high-contrast text"), chk("boldText", !!s.boldText))}
      ${row(tr("Objective marker"), sel("markerStyle", [["gold", tr("Golden light")], ["contrast", tr("Colour-blind safe")]]))}
      ${row(tr("Reduce motion (no blur, no camera glides)"), chk("reduceMotion", !!s.reduceMotion))}
      ${row(tr("Hints when stuck"), sel("hints", [[0, tr("Off")], [30, tr("After {n} s", { n: 30 })], [45, tr("After {n} s", { n: 45 })], [90, tr("After {n} s", { n: 90 })]], true))}
      ${h(tr("Graphics"))}${row(tr("Quality"), sel("quality", [["low", tr("Low (fast)")], ["medium", tr("Medium")], ["high", tr("High")], ["cinematic", tr("Cinematic")]]))}
      ${row(tr("Cloth and hair shine"), chk("shine", s.shine ?? !!opts?.shine))}
      ${row(tr("Show FPS"), chk("showFps", s.showFps))}${extraRows ?? ""}`,
      [{ label: tr("Back"), action: () => { this.closeModal(); back(); } }], () => { this.closeModal(); back(); });
    const p = this.modal!;
    p.classList.add("vgk-settings");
    const setSel = (k: string, v: string | number | undefined) => { const e = p.querySelector(`select[data-k="${k}"]`) as HTMLSelectElement | null; if (e && v !== undefined) e.value = String(v); };
    setSel("quality", s.quality); setSel("textSize", s.textSize ?? "normal"); setSel("markerStyle", s.markerStyle ?? "gold"); setSel("touchLayout", s.touchLayout ?? "two"); setSel("font", s.font ?? (s.easyFont ? "easy" : "standard"));
    setSel("hints", [0, 30, 45, 90].includes(s.hints ?? 45) ? s.hints ?? 45 : 45);
    p.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-k]").forEach((inp) => inp.addEventListener("input", () => {
      const k = inp.dataset.k as keyof Settings;
      const v = inp instanceof HTMLInputElement && inp.type === "checkbox" ? inp.checked : inp instanceof HTMLInputElement && inp.type === "range" ? Number(inp.value) : inp.hasAttribute("data-num") ? Number(inp.value) : inp.value;
      const extra = k === "font" ? { easyFont: v !== "standard" } : {}; // v3.9: older readers of easyFont keep working
      onChange({ ...s, [k]: v, ...extra } as Settings); (s as unknown as Record<string, unknown>)[k] = v; Object.assign(s, extra);
    }));
  }

  // ---------- v3.8: look-at captions, chapter recap, photo mode bar, hint pointer ----------
  private capEl: HTMLElement | null = null;
  private capT = 0;
  /** A short caption at the bottom (a thought when the player looks at something). */
  caption(text: string, ms = 3800) {
    if (!this.capEl) { this.capEl = el("div", "vgk-caption"); this.root.appendChild(this.capEl); }
    this.capEl.textContent = text; this.capEl.classList.add("on"); this.capT = ms / 1000;
  }
  tickCaption(dt: number) { if (this.capT > 0 && (this.capT -= dt) <= 0) this.capEl?.classList.remove("on"); }
  hideCaption() { this.capT = 0; this.capEl?.classList.remove("on"); }
  /** Chapter recap card: what happened, the choices made, what was noticed, then Continue. */
  recap(n: number, title: string, done: string[], choices: string[], noticed: number, mins: number, onDone: () => void) {
    const li = (x: string, mark: string) => `<li><span class="m">${mark}</span>${esc(x)}</li>`;
    this.openModal(`<div class="vgk-recap"><div class="vgk-badge">${tr("Chapter {n} complete", { n })}</div><h2>${esc(title)}</h2>
      ${done.length ? `<p class="vgk-rh">${tr("What happened")}</p><ul>${done.map((d) => li(d, "✓")).join("")}</ul>` : ""}
      ${choices.length ? `<p class="vgk-rh">${tr("Your choices")}</p><ul>${choices.map((c) => li(c, "◆")).join("")}</ul>` : ""}
      <p class="vgk-small">${noticed ? tr("You noticed {n} little things.", { n: noticed }) + " · " : ""}${tr("{m} min", { m: Math.max(1, mins) })}</p></div>`,
      [{ label: tr("Continue"), action: () => { this.closeModal(); onDone(); } }]);
  }
  private photoBar: HTMLElement | null = null;
  photoMode(on: boolean, onShot?: () => void, onExit?: () => void, filters?: { list: Array<{ id: string; label: string }>; current: string; pick: (id: string) => void }) {
    this.photoBar?.remove(); this.photoBar = null;
    this.root.classList.toggle("vgk-photo-on", on);
    if (!on) return;
    const b = el("div", "vgk-photo", `<span class="vgk-small">${this.input.device === "touch" ? tr("Stick: move · drag: look") : tr("WASD: move · drag: look · Q/E: down/up")}</span>`);
    // v3.9 photo filters: a row of gentle looks above the bar
    if (filters?.list.length) {
      const row = el("div", "vgk-filters"); row.setAttribute("role", "radiogroup"); row.setAttribute("aria-label", tr("Filter"));
      for (const f of filters.list) {
        const c = el("button", `vgk-chip${f.id === filters.current ? " on" : ""}`, f.label) as HTMLButtonElement; c.setAttribute("role", "radio"); c.setAttribute("aria-checked", String(f.id === filters.current));
        c.addEventListener("click", (e) => { e.stopPropagation(); filters.pick(f.id); row.querySelectorAll(".vgk-chip").forEach((x) => { x.classList.toggle("on", x === c); x.setAttribute("aria-checked", String(x === c)); }); });
        row.appendChild(c);
      }
      b.appendChild(row);
    }
    const shot = el("button", "vgk-btn", `📷 ${tr("Save photo")}`) as HTMLButtonElement; shot.addEventListener("click", (e) => { e.stopPropagation(); onShot?.(); });
    const exit = el("button", "vgk-btn ghost", tr("Exit")) as HTMLButtonElement; exit.addEventListener("click", (e) => { e.stopPropagation(); onExit?.(); });
    b.append(shot, exit); this.root.appendChild(b); this.photoBar = b;
  }
  private vignetteEl: HTMLElement | null = null;
  /** v3.9: soft vignette over the view while a photo filter is picked (0 = off). */
  photoVignette(v: number) {
    if (!this.vignetteEl) { this.vignetteEl = el("div", "vgk-vignette"); this.root.insertBefore(this.vignetteEl, this.root.firstChild?.nextSibling ?? null); }
    this.vignetteEl.style.opacity = String(v > 0 ? 1 : 0); this.vignetteEl.style.setProperty("--v", String(v));
  }
  /** Brief flash after a photo is saved. */
  flash() { const f = el("div", "vgk-flash"); this.root.appendChild(f); setTimeout(() => f.remove(), 450); }
}
