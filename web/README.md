# Biber Ninja – web prototype

Phaser 3 + Vite + TypeScript port of the 2011 Java game (`../Game 0.17`). See `../PROTOTYPE_PLAN.md`.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/
npm run assets   # rebuild public/assets from the original art (needs ImageMagick 7; ffmpeg to trim dash.wav)
```

- `scripts/prepare-assets.sh`: crops and scales the original art and copies sounds. Never edits the originals.
  The big 2011 originals it reads (hi-res PNGs, `Game 0.x/bin`, …) are git-ignored, so it only runs
  where those files exist locally; the processed output in `public/assets` is committed.
- `src/config.ts`: tuning constants converted from the Java physics.
- `src/levels/`: levels as text files (a 20 px ASCII tile grid plus enemies and trees), `format.ts` (validation, canonical layout), `LevelView.ts` (drawing). Format, editor and `npm run levels …` tools: see [LEVELS.md](LEVELS.md).
- `src/entities/Player.ts`: beaver movement (ported from the Java PhysicsThread / WalkCycleThread).
- `src/entities/Shuriken.ts`: pooled thrown shuriken (ported from the Java Shuriken class).
- `src/entities/GnawTree.ts`, `LogPlatform.ts`, `Hook.ts`: gnawing wood, summoned logs, grappling hook.
- `scripts/make-sounds.sh`, `make-clack.sh`: synthesize the sounds that have no 2011 original.
- `src/levels/nav.ts`: where enemies can walk and jump.
- `src/entities/Enemy.ts`: ninja beaver enemy (patrol, chase or keep distance, throw, block, sword); `common.ts` holds shared hitbox/hit helpers.
- `src/touch/`: on-screen controls for phones and tablets (see below).
- `src/scenes/`: Boot → Preload (loading bar + animations) → Title → Game (+ UI, the HUD at native resolution); Editor (+ EditorHUD) in dev builds.
- Resolution 1280×720; the game camera zooms 1.2× because the level art is 600 px tall (`config.ts`: `ZOOM`).

Controls: A/D or ←/→ move, Space/W/↑ jump (hold for higher), left click throws a shuriken, right-click (toward the mouse) or J swings the sword, Shift dashes, hold R at a bright tree to gnaw wood, Q summons a log at the mouse (one wood), F shoots the grappling hook (F again reels in, Space lets go), W/S swim up and down, Enter resets the beaver (or restarts after winning/losing), Esc returns to the title screen, ` toggles the debug overlay, E opens the level editor (dev server only).

In dev builds the running game is available as `window.game` in the browser console.

## Touch controls

On phones and tablets the controls are on the screen: a stick that appears wherever the left thumb
lands, and buttons around the right thumb. Jump and Gnaw work for as long as they are held, Sword and
Dash (toward the stick) right away. Throw, Hook and Log act when they are let go: a tap lets the game
pick the target; dragging away from the button aims, with a preview in the level, and dragging back
onto it cancels. Tapping the picture throws a shuriken there. The buttons at the top right switch to
fullscreen and open the pause menu.

The controls come with the first touch and go with the first mouse click or game key. They are HTML
on top of the canvas (`src/touch/controls.ts`), so that they stay finger-sized and can use the black
bars beside the picture; `AimGuide.ts` picks the targets and draws the preview. Size, opacity and
aiming are in `TOUCH` in `config.ts` and in the settings menu.

iPhones have no fullscreen for web pages. The button explains there how to add the game to the home
screen; started from there, it has no browser bars.

To try local changes on a phone in the same Wi-Fi, run `npm run dev -- --host` and open the "Network"
address that it prints.

## Settings menu

**T** (or the button on the title screen or in the touch pause menu) pauses the game and opens the
tuning values in tiers, for example Hookshot › Shooting › Distance. Changes apply right away (those
marked ↻ after a level restart) and are remembered in this browser only. "Report changed values"
opens the report form below with a list of `name in config.ts: default -> new`; bug and idea reports
include that list too.
`src/settings/schema.ts` defines the menu: a new value in `config.ts` needs a line there.
The pausing, hotkeys and dialog shared with the report form are in `src/ui/`.

## Bug reports and ideas

Players press **B** (or F8), or use "Report a bug or idea" on the title screen or in the touch pause
menu. The game pauses and shows a screenshot to mark up (circles, text), plus bug/idea, a title and a
description (`src/report/`). The game is a static site, so it cannot create issues itself: it opens GitHub's
prefilled "new issue" page for `wederer/the-chronicles-of-shimito` (`REPORT` in `config.ts`), where
the player submits it with their own GitHub account. A link cannot carry an image, so the marked-up
screenshot is copied to the clipboard first (or downloaded if that fails) for the player to paste.
The issue text gets the game version (commit), where in the game it was reported, and the browser.
`.github/workflows/label-issues.yml` labels new issues from their `[Bug]` / `[Idea]` / `[Settings]` title prefix.

## Deploy

`../.github/workflows/deploy.yml` builds this folder and publishes `dist/` to GitHub Pages on every
push to `main` (one-time: repo Settings → Pages → Source: GitHub Actions). The build uses relative
paths, so it works under any sub-path. `public/assets` must be committed; CI does not run
`npm run assets`. To try the production build locally: `npm run build && npm run preview`.
