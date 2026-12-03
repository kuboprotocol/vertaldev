# vertal.dev redesign with Hallmark (site design system)

Design adapted from **Hallmark** (https://github.com/Nutlope/hallmark, by Together AI, MIT,
Copyright (c) 2026 Hallmark contributors). Reference: commit `04977e1`, skill v2.0.0. See
`THIRD_PARTY_NOTICES.md`.

## What changed

- **Theme: Console** (Hallmark's own `theme.mjs deal` offered Furrow, Console and Cobalt for
  "AI app builder for developers"). Console = graphite ground in three steps, hairline panels,
  Host Grotesk for reading, Atkinson Hyperlegible Mono only for measured values (prices, counts,
  step numbers). The accent is the existing **Vertal amber** `hsl(43 80% 55%)`, so the brand stays.
- **Runner-ups** (to switch, swap the tokens in `src/styles/hallmark-site.css`):
  - **Cobalt**: cool near-white paper, Familjen Grotesk over IBM Plex Sans, one electric cobalt.
    A light theme: several pages still use `white/[0.06]` hairlines written for dark, so a switch
    needs a pass on those classes.
  - **Furrow**: warm manila paper, Red Hat Display/Text, tangerine signal. Also light, same note.
- **Scope**: every rule lives under the `.vtl-hm` class. `siteRoot` (from `src/components/site/`)
  adds it, so the home, the public pages, the panels (`AppShell`), the connector pages and the
  auth/reset/404 pages get the theme. Approved by the owner on 2026-11-28: the theme also
  covers the OAuth consent screen, the admin panels and every loading state of the auth page and
  the panels, so no screen flashes the old look. The **Builder / Vibe Code** screens never get it
  (nor the shared `ProtectedRoute` spinner, which also sits in front of the Builder).
  `CreativePage` (Vertal Chat creative panel) and `VertalCodeAIPage` now use `siteRootApp`
  (the old root classes) and the surface helpers fall back to their old values outside the
  scope, so those two core screens keep their look.
- **Home ("/")**: full redesign. Same copy, links, form, handlers and section order; new
  composition: Stage hero (headline left, the prompt box on the right as the page's signature),
  "how it works" as a trail, connectors/ecosystem/referrals as one surface with 1px seams,
  credits shown as a reading in the mono face, FAQ and the final call to action left-aligned.
- **Other pages**: restyle depth (layout kept), plus fixes for what Hallmark's floor names:
  eyebrow labels, tracked capitals, `transition: all`, purple/pink gradients, glow blobs,
  middle-dot meta strings, height animations, arrows glued to link text, scroll reveals.

## Hallmark floor kept by the design system

1. Colours and fonts through tokens (`src/styles/hallmark-site.css`).
2. No `transition: all`; never animate width/height/top/left.
3. No italic or coloured word inside a heading.
4. `overflow-x: clip` on `html` and `body` (scoped with `:has(.vtl-hm)`).
5. Display heads `overflow-wrap: break-word; min-width: 0`.
6. `:focus-visible` on every control, appearing at once.
7. `prefers-reduced-motion` fallback; content visible without scripts (no scroll reveals).
8. No invented metrics, testimonials or logo walls (the site already followed this).
9. No eyebrows, no tracked capitals.
10. No middle-dot meta strings, no decorative status dots.
11. No purple-to-blue gradient, no emoji icons, no fake browser windows.
12. Hero headline, sentence and primary action visible at 1280 x 800.

`src/test/site-hallmark.test.ts` guards the scope and the floor in the design-system files.

## Words changed (before → after, accepted by the owner on 2026-11-28)

- Home hero sentence (approved 2026-11-28): "Write your idea in plain words. Vertal Dev creates
  the app, including the backend, and helps you publish it. You do not need to know how to code."
  → "Write your idea in plain words. Vertal Dev builds the app and helps you publish it."
- Home hero: the small "Vertal Dev" label above the headline was removed (the name is in the
  nav logo and in the next sentence).
- Home section labels removed: "How it works", "Connectors", "Domains", "Ecosystem", "Pricing",
  and the "Vertal Vibe Pay" label (the lede now starts "Vertal Vibe Pay is the digital account…").
- Page labels removed: "Pricing", "Support", "Docs" (MCP API), the docs group label above each
  docs article (it stays in the sidebar).
- Download: "Vertal Local Agent" label → the lede starts "With the Vertal Local Agent, run code…".
- Ecosystem: "Vertal ecosystem" + "Build, run and publish. All connected." →
  "Build, run and publish with the Vertal ecosystem."
- Docs: " · " separators between links and plan facts → commas.

## How it was checked

- Real Chromium (Playwright) at 360, 390, 768, 1024, 1280, 1440, 1920 and 2560 px wide: no
  sideways scroll on the pages checked; screenshots in the PR description.
- Hallmark `sloplint` on the rendered home.
- A fresh review pass with no project context (see the PR description).
