// Vertal Game Kit 3D · storybook UI styles, injected at boot (engine file, do not edit).
// Kept as a string so it works in the Vertal instant Preview (which drops CSS imports).
export const CSS = `
/* Vertal Game Kit 3D · storybook UI (engine file, do not edit). Paper and ink, no glass, no neon. */
:root { --ink: #2a1f17; --paper: #f4ead6; --paper2: #e9dcc0; --accent: #c8553d; --night: #0e1424; --line: rgba(42, 31, 23, .18); }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; overflow: hidden; background: var(--night); color: var(--ink); font-family: "Nunito", "Trebuchet MS", system-ui, sans-serif; -webkit-tap-highlight-color: transparent; user-select: none; }
#app { position: fixed; inset: 0; }
canvas.vgk-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; outline: none; touch-action: none; }
.vgk-ui { position: absolute; inset: 0; pointer-events: none; }
.vgk-ui > * { pointer-events: auto; }
.serif { font-family: "Fraunces", Georgia, "Times New Roman", serif; }

/* screens */
.vgk-screen { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
.vgk-title { background: #0b0f1c; overflow: hidden; }
.vgk-title.bare { background: transparent; }
.vgk-title .art { position: absolute; inset: 0; background-size: cover; background-position: center 30%; filter: saturate(1.05); transform: scale(1.04); animation: vgk-drift 30s ease-in-out infinite alternate; }
.vgk-title .shade { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(8,10,20,.92) 0%, rgba(8,10,20,.72) 38%, rgba(8,10,20,.05) 75%); }
.vgk-title .menu { position: relative; margin-right: auto; margin-left: clamp(24px, 7vw, 120px); max-width: 460px; color: #f6ecd6; }
.vgk-title h1 { font-family: "Fraunces", Georgia, serif; font-weight: 800; font-size: clamp(34px, 5.2vw, 68px); line-height: .98; margin: 0 0 14px; letter-spacing: -.01em; color: #fbe3a6; text-shadow: 0 2px 0 rgba(0,0,0,.35); }
.vgk-title .sub { font-size: 15px; opacity: .85; margin-bottom: 34px; line-height: 1.5; }
.vgk-title .cover { position: absolute; right: clamp(16px, 6vw, 110px); top: 50%; transform: translateY(-50%) rotate(2deg); width: min(30vw, 360px); aspect-ratio: 2/3; background-size: cover; background-position: center; border-radius: 4px; box-shadow: 0 30px 60px rgba(0,0,0,.55), 0 0 0 1px rgba(255,255,255,.08); }
@keyframes vgk-drift { from { transform: scale(1.04) translateX(0); } to { transform: scale(1.1) translateX(-1.5%); } }
.vgk-list { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.vgk-item { background: none; border: 0; color: inherit; font: 600 20px/1.2 "Fraunces", Georgia, serif; padding: 8px 0 8px 22px; cursor: pointer; position: relative; opacity: .78; transition: opacity .15s, transform .15s; }
.vgk-item::before { content: ""; position: absolute; left: 0; top: 50%; width: 10px; height: 2px; background: currentColor; opacity: 0; transition: opacity .15s, width .15s; }
.vgk-item.sel, .vgk-item:hover { opacity: 1; transform: translateX(4px); }
.vgk-item.sel::before, .vgk-item:hover::before { opacity: 1; width: 14px; }
.vgk-item[disabled] { opacity: .3; cursor: default; }
.vgk-foot { position: absolute; left: clamp(24px, 7vw, 120px); bottom: 26px; font-size: 12px; color: #c9bda5; opacity: .75; letter-spacing: .02em; }

/* paper panel */
.vgk-paper { background: var(--paper); color: var(--ink); border-radius: 6px; box-shadow: 0 1px 0 rgba(255,255,255,.6) inset, 0 18px 50px rgba(0,0,0,.45); position: relative; }
.vgk-paper::after { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; background-image: radial-gradient(rgba(90,60,30,.06) 1px, transparent 1px); background-size: 3px 3px; mix-blend-mode: multiply; }
.vgk-modal { position: absolute; inset: 0; background: rgba(8,10,18,.62); display: flex; align-items: center; justify-content: center; }
.vgk-modal .vgk-paper { width: min(560px, 92vw); max-height: 86vh; overflow: auto; padding: 30px 34px; }
.vgk-modal h2 { font: 800 28px/1.1 "Fraunces", Georgia, serif; margin: 0 0 18px; }
.vgk-modal .vgk-item { color: var(--ink); }
.vgk-row { display: grid; grid-template-columns: 1fr 180px; align-items: center; gap: 16px; padding: 9px 0; border-bottom: 1px solid var(--line); font-size: 15px; }
.vgk-row input[type=range] { width: 100%; accent-color: var(--accent); }
.vgk-row select { width: 100%; min-width: 0; max-width: 100%; text-overflow: ellipsis; font: inherit; padding: 4px 6px; background: var(--paper2); border: 1px solid var(--line); border-radius: 4px; color: var(--ink); }
.vgk-btn { font: 700 15px "Nunito", system-ui, sans-serif; background: var(--ink); color: var(--paper); border: 0; border-radius: 999px; padding: 11px 22px; cursor: pointer; }
.vgk-btn.ghost { background: transparent; color: var(--ink); box-shadow: inset 0 0 0 1.5px var(--ink); }
.vgk-btn:focus-visible, .vgk-item:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.vgk-credits p { margin: 0 0 6px; } .vgk-credits .role { font-size: 12px; text-transform: uppercase; letter-spacing: .08em; opacity: .6; margin-top: 12px; }
.vgk-small { font-size: 12px; opacity: .7; line-height: 1.5; }

/* HUD */
.vgk-hud { position: absolute; inset: 0; pointer-events: none; }
.vgk-hud.talking .vgk-help, .vgk-hud.talking .vgk-prompt, .vgk-hud.talking .vgk-meter { display: none !important; }
.vgk-obj { position: absolute; left: 22px; top: 20px; max-width: min(420px, 70vw); color: #f8eed8; text-shadow: 0 1px 3px rgba(0,0,0,.7); }
.vgk-obj .ch { font: 700 11px "Nunito", sans-serif; letter-spacing: .14em; text-transform: uppercase; opacity: .75; }
.vgk-obj .t { font: 600 calc(18px * var(--vgk-ts, 1))/1.3 "Fraunces", Georgia, serif; margin-top: 3px; }
.vgk-prompt { position: absolute; left: 50%; bottom: 17%; transform: translateX(-50%); background: rgba(20,16,12,.78); color: #f8eed8; padding: 8px 16px 8px 8px; border-radius: 999px; font-size: 15px; display: none; align-items: center; gap: 10px; }
.vgk-key { display: inline-grid; place-items: center; min-width: 28px; height: 28px; padding: 0 7px; border-radius: 7px; background: var(--paper); color: var(--ink); font: 800 13px "Nunito", sans-serif; box-shadow: 0 2px 0 #b9a888; }
.vgk-zone { position: absolute; left: 50%; top: 16%; transform: translateX(-50%); color: #fbe9c0; font: italic 600 24px "Fraunces", Georgia, serif; text-shadow: 0 2px 8px rgba(0,0,0,.6); opacity: 0; transition: opacity .8s; }
.vgk-toast { position: absolute; right: 22px; top: 20px; background: var(--paper); color: var(--ink); padding: 10px 14px; border-radius: 6px; font-size: 14px; box-shadow: 0 8px 24px rgba(0,0,0,.35); opacity: 0; transform: translateY(-6px); transition: all .3s; max-width: 320px; }
.vgk-toast.on { opacity: 1; transform: none; }
.vgk-fps { position: absolute; right: 10px; bottom: 8px; color: #9fe39f; font: 11px ui-monospace, monospace; }
.vgk-meter { position: absolute; left: 50%; top: 22px; transform: translateX(-50%); width: 240px; text-align: center; color: #f6ecd6; font-size: 12px; letter-spacing: .1em; text-transform: uppercase; display: none; }
.vgk-meter .bar { height: 6px; border-radius: 3px; background: rgba(255,255,255,.18); margin-top: 6px; overflow: hidden; }
.vgk-meter .fill { height: 100%; width: 0; background: #f2c14e; transition: width .1s; }
.vgk-vignette { position: absolute; inset: 0; pointer-events: none; box-shadow: inset 0 0 180px rgba(0,0,0,.55); transition: box-shadow .4s; }
.vgk-vignette.heavy { box-shadow: inset 0 0 260px rgba(20,0,0,.8); }
.vgk-help { position: absolute; left: 22px; bottom: 18px; color: #e8dcc4; font-size: 12px; opacity: .8; display: flex; gap: 14px; flex-wrap: wrap; text-shadow: 0 1px 2px rgba(0,0,0,.8); }
.vgk-help span { display: inline-flex; gap: 6px; align-items: center; }
.vgk-help .vgk-key { min-width: 22px; height: 22px; font-size: 11px; }

/* dialogue */
.vgk-dialog { position: absolute; left: 50%; bottom: 26px; transform: translateX(-50%); width: min(760px, 94vw); padding: 20px 26px 18px 118px; min-height: 128px; display: none; }
.vgk-dialog .por { position: absolute; left: 18px; top: 18px; width: 82px; height: 82px; border-radius: 50%; background: var(--paper2) center/cover; box-shadow: inset 0 0 0 3px rgba(42,31,23,.25); display: grid; place-items: center; font: 800 32px "Fraunces", serif; color: var(--paper); }
.vgk-dialog .who { font: 800 13px "Nunito", sans-serif; text-transform: uppercase; letter-spacing: .12em; color: var(--accent); margin-bottom: 6px; }
.vgk-dialog .txt { font: 500 calc(19px * var(--vgk-ts, 1))/1.45 "Fraunces", Georgia, serif; min-height: 54px; }
.vgk-dialog .next { position: absolute; right: 18px; bottom: 12px; font-size: 12px; opacity: .6; }
.vgk-dialog.narrator { padding-left: 26px; background: #1d1913; color: #f3e7cf; }
.vgk-dialog.narrator .por { display: none; } .vgk-dialog.narrator .who { color: #d9b36a; }
.vgk-choices { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
.vgk-choice { text-align: left; font: 600 calc(16px * var(--vgk-ts, 1))/1.35 "Nunito", sans-serif; background: var(--paper2); color: var(--ink); border: 0; border-radius: 6px; padding: 10px 14px 10px 42px; cursor: pointer; position: relative; }
.vgk-choice .n { position: absolute; left: 12px; top: 9px; font-weight: 800; opacity: .5; }
.vgk-choice.sel, .vgk-choice:hover { background: var(--ink); color: var(--paper); }

/* chapter card & reflection */
.vgk-card { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: radial-gradient(ellipse at center, rgba(14,18,32,.75), rgba(5,6,12,.96)); color: #f6ecd6; text-align: center; opacity: 0; transition: opacity .9s; pointer-events: none; }
.vgk-card.on { opacity: 1; pointer-events: auto; }
.vgk-card .n { font: 700 12px "Nunito", sans-serif; letter-spacing: .3em; text-transform: uppercase; opacity: .7; }
.vgk-card h2 { font: 800 clamp(30px, 5vw, 54px)/1.05 "Fraunces", Georgia, serif; margin: 12px 0 16px; color: #fbe3a6; }
.vgk-card p { max-width: 560px; margin: 0 auto; font: italic 18px/1.5 "Fraunces", Georgia, serif; opacity: .9; }
.vgk-card .art { width: min(380px, 70vw); aspect-ratio: 1; margin: 0 auto 20px; background: center/cover; border-radius: 4px; box-shadow: 0 20px 50px rgba(0,0,0,.6); }
.vgk-card .go { margin-top: 26px; font-size: 13px; opacity: .65; }
.vgk-reflect h2 { color: var(--ink); }
.vgk-reflect ol { padding-left: 20px; margin: 0 0 18px; } .vgk-reflect li { margin: 0 0 12px; font: 500 17px/1.45 "Fraunces", Georgia, serif; }
.vgk-badge { display: inline-block; font-size: 12px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; background: var(--accent); color: #fff; padding: 4px 10px; border-radius: 999px; margin-bottom: 12px; }

/* minigames */
.vgk-mini { width: min(560px, 92vw); padding: 26px 30px; text-align: center; }
.vgk-mini h3 { font: 800 24px "Fraunces", Georgia, serif; margin: 0 0 6px; }
.vgk-mini .hint { font-size: 15px; opacity: .75; margin-bottom: 18px; }
.vgk-track { position: relative; height: 44px; border-radius: 22px; background: #d9c9a8; overflow: hidden; margin: 10px 0 14px; box-shadow: inset 0 2px 6px rgba(0,0,0,.15); }
.vgk-track .zone { position: absolute; top: 0; bottom: 0; background: rgba(106,154,91,.55); border-left: 2px solid #4b7a3e; border-right: 2px solid #4b7a3e; }
.vgk-track .mark { position: absolute; top: 4px; bottom: 4px; width: 10px; margin-left: -5px; border-radius: 5px; background: var(--ink); }
.vgk-dots { display: flex; justify-content: center; gap: 8px; margin: 8px 0 4px; } .vgk-dots i { width: 12px; height: 12px; border-radius: 50%; background: #d9c9a8; } .vgk-dots i.on { background: var(--accent); }
.vgk-ring { width: 140px; height: 140px; margin: 6px auto 12px; border-radius: 50%; display: grid; place-items: center; font: 800 30px "Fraunces", serif; }
.vgk-jars { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 14px 0; }
.vgk-jar { background: var(--paper2); border-radius: 10px; padding: 14px 8px; cursor: pointer; border: 0; font: inherit; color: inherit; }
.vgk-jar .c { font: 800 28px "Fraunces", serif; } .vgk-jar .l { font-size: 13px; font-weight: 700; } .vgk-jar .k { font-size: 11px; opacity: .55; }
.vgk-coin { font: 700 15px "Nunito"; margin: 6px 0; }

/* touch */
.vgk-touch { position: absolute; inset: 0; pointer-events: none; display: none; }
.vgk-stick { position: absolute; left: 40px; bottom: 60px; width: 120px; height: 120px; border-radius: 50%; background: rgba(255,255,255,.08); box-shadow: inset 0 0 0 2px rgba(255,255,255,.2); opacity: .5; }
.vgk-stick.on { opacity: 1; }
.vgk-knob { position: absolute; left: 35px; top: 35px; width: 50px; height: 50px; border-radius: 50%; background: rgba(244,234,214,.85); }
.vgk-tbtn { position: absolute; pointer-events: auto; width: 62px; height: 62px; border-radius: 50%; border: 0; background: rgba(244,234,214,.88); color: var(--ink); font: 800 20px "Nunito"; box-shadow: 0 4px 12px rgba(0,0,0,.35); }
.vgk-tbtn.act { right: 34px; bottom: 70px; width: 76px; height: 76px; }
.vgk-tbtn.sneak { right: 124px; bottom: 50px; } .vgk-tbtn.sneak.on { background: var(--accent); color: #fff; }
.vgk-tbtn.cam { right: 40px; bottom: 166px; width: 50px; height: 50px; font-size: 16px; }
.vgk-tbtn.swap { right: 104px; bottom: 140px; width: 50px; height: 50px; font-size: 16px; }
.vgk-tbtn.pause { right: 18px; top: 18px; width: 44px; height: 44px; font-size: 14px; }
.vgk-loading { position: absolute; inset: 0; display: grid; place-items: center; background: #0b0f1c; color: #e9dcc0; font: italic 18px "Fraunces", Georgia, serif; }
.vgk-fade { position: absolute; inset: 0; background: #05060c; opacity: 0; transition: opacity .6s ease; pointer-events: none; z-index: 5; }
.vgk-fade.on { opacity: 1; }
.vgk-bold .vgk-dialog .txt, .vgk-bold .vgk-obj .t, .vgk-bold .vgk-choice { font-weight: 800; }
.vgk-bold .vgk-dialog { background: #fffaf0; color: #120d08; box-shadow: 0 0 0 3px #120d08; }
.vgk-bold .vgk-dialog.narrator { background: #0c0a07; color: #ffffff; }
.vgk-bold .vgk-obj { background: rgba(0,0,0,.72); padding: 8px 12px; border-radius: 8px; }
/* v3.8 settings groups, easy-read font, captions, recap, photo mode, one-handed touch, reduced motion */
.vgk-sec { font: 800 11px "Nunito", sans-serif; letter-spacing: .14em; text-transform: uppercase; opacity: .55; margin: 18px 0 2px; }
.vgk-settings .vgk-row { grid-template-columns: minmax(0, 1fr) minmax(200px, 240px); }
.vgk-easy, .vgk-easy .vgk-dialog .txt, .vgk-easy .vgk-obj .t, .vgk-easy .vgk-choice, .vgk-easy .vgk-item, .vgk-easy .vgk-caption, .vgk-easy .vgk-toast, .vgk-easy .vgk-card p, .vgk-easy .vgk-reflect li, .vgk-easy .vgk-modal h2, .vgk-easy .vgk-recap li {
  font-family: Verdana, "Atkinson Hyperlegible", Tahoma, "Trebuchet MS", system-ui, sans-serif !important; font-style: normal !important; letter-spacing: .03em; word-spacing: .12em; }
.vgk-easy .vgk-dialog .txt { line-height: 1.65; }
.vgk-dys, .vgk-dys .vgk-dialog .txt, .vgk-dys .vgk-obj .t, .vgk-dys .vgk-choice, .vgk-dys .vgk-item, .vgk-dys .vgk-caption, .vgk-dys .vgk-toast, .vgk-dys .vgk-card p, .vgk-dys .vgk-card h2, .vgk-dys .vgk-reflect li, .vgk-dys .vgk-modal h2, .vgk-dys .vgk-recap li, .vgk-dys .vgk-row label {
  font-family: "OpenDyslexic", Verdana, sans-serif !important; font-style: normal !important; letter-spacing: .02em; word-spacing: .1em; }
.vgk-dys .vgk-dialog .txt { line-height: 1.75; }
.vgk-bag { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; margin: 6px 0 14px; }
.vgk-bagitem { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 14px; background: rgba(43,36,56,.06); box-shadow: inset 0 0 0 1px rgba(43,36,56,.08); }
.vgk-bagitem .ic { font-size: 26px; line-height: 1; } .vgk-bagitem .nm { font: 600 calc(14px * var(--vgk-ts, 1))/1.3 "Nunito", sans-serif; }
.vgk-remap .vgk-keys { display: flex; gap: 8px; justify-content: flex-end; align-items: center; } .vgk-key { min-width: 64px; padding: 6px 10px; font: 700 13px "Nunito", sans-serif; }
.vgk-filters { position: absolute; left: 50%; bottom: calc(100% + 10px); transform: translateX(-50%); display: flex; gap: 8px; white-space: nowrap; }
.vgk-chip { border: 0; border-radius: 999px; padding: 7px 14px; background: rgba(244,234,214,.86); color: var(--ink); font: 700 13px "Nunito", sans-serif; cursor: pointer; box-shadow: 0 6px 18px rgba(0,0,0,.25); }
.vgk-chip.on { background: var(--accent); color: #1b1408; }
.vgk-vignette { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity .25s; background: radial-gradient(ellipse at center, rgba(20,14,8,0) 55%, rgba(20,14,8,calc(var(--v, .2) * 1.6)) 100%); }
.vgk-caption { position: absolute; left: 50%; bottom: 24%; transform: translate(-50%, 6px); max-width: min(620px, 88vw); background: rgba(20,16,12,.8); color: #f8eed8; padding: 10px 18px; border-radius: 12px; font: italic 500 calc(17px * var(--vgk-ts, 1))/1.4 "Fraunces", Georgia, serif; text-align: center; opacity: 0; transition: opacity .35s, transform .35s; pointer-events: none; }
.vgk-caption.on { opacity: 1; transform: translate(-50%, 0); }
.vgk-bold .vgk-caption { background: #0c0a07; color: #fff; font-weight: 800; box-shadow: 0 0 0 2px #fff; }
.vgk-recap ul { list-style: none; padding: 0; margin: 0 0 14px; } .vgk-recap li { margin: 0 0 8px; font: 500 calc(16px * var(--vgk-ts, 1))/1.45 "Fraunces", Georgia, serif; display: flex; gap: 10px; }
.vgk-recap li .m { color: var(--accent); font-weight: 800; flex: none; width: 16px; } .vgk-rh { font: 800 11px "Nunito", sans-serif; letter-spacing: .14em; text-transform: uppercase; opacity: .55; margin: 12px 0 8px; }
.vgk-photo { position: absolute; left: 50%; bottom: 22px; transform: translateX(-50%); display: flex; gap: 12px; align-items: center; background: rgba(244,234,214,.92); color: var(--ink); padding: 10px 14px; border-radius: 999px; box-shadow: 0 10px 30px rgba(0,0,0,.35); }
.vgk-photo-on .vgk-hud, .vgk-photo-on .vgk-dialog, .vgk-photo-on .vgk-caption, .vgk-photo-on .vgk-toast { display: none !important; }
.vgk-flash { position: absolute; inset: 0; background: #fff; opacity: .7; animation: vgk-flash .45s ease-out forwards; pointer-events: none; }
@keyframes vgk-flash { to { opacity: 0; } }
.vgk-touch.one-left .vgk-tbtn.act, .vgk-touch.one-right .vgk-tbtn.act { width: 84px; height: 84px; bottom: 210px; }
.vgk-touch.one-left .vgk-tbtn.act { left: 40px; right: auto; } .vgk-touch.one-left .vgk-tbtn.sneak { left: 140px; right: auto; bottom: 236px; }
.vgk-touch.one-left .vgk-tbtn.cam { left: 46px; right: auto; bottom: 312px; } .vgk-touch.one-left .vgk-tbtn.swap { left: 132px; right: auto; bottom: 318px; }
.vgk-touch.one-left .vgk-tbtn.pause { left: 18px; right: auto; }
.vgk-touch.one-right .vgk-tbtn.act { right: 40px; } .vgk-touch.one-right .vgk-tbtn.sneak { right: 140px; bottom: 236px; }
.vgk-touch.one-right .vgk-tbtn.cam { right: 46px; bottom: 312px; } .vgk-touch.one-right .vgk-tbtn.swap { right: 132px; bottom: 318px; }
.vgk-touch.one-right .vgk-stick { left: auto; right: 40px; }
@media (pointer: coarse) { .vgk-item { min-height: 46px; } .vgk-choice { min-height: 48px; } .vgk-row input[type=checkbox] { width: 26px; height: 26px; } .vgk-row select { min-height: 38px; } }
.vgk-reduce *, .vgk-reduce *::before, .vgk-reduce *::after { animation: none !important; transition: none !important; }
@media (max-width: 720px) { .vgk-title .cover { display: none; } .vgk-title .shade { background: rgba(8,10,20,.72); } .vgk-help { display: none; } .vgk-dialog { padding-left: 22px; } .vgk-dialog .por { display: none; } }
`;
