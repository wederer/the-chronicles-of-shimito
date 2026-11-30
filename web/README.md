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
- `src/entities/Enemy.ts`: ninja beaver enemy (patrol, spot, throw); `common.ts` holds shared hitbox/hit helpers.
- `src/scenes/`: Boot → Preload (loading bar + animations) → Title → Game (+ UI, the HUD at native resolution); Editor (+ EditorHUD) in dev builds.
- Resolution 1280×720; the game camera zooms 1.2× because the level art is 600 px tall (`config.ts`: `ZOOM`).

Controls: A/D or ←/→ move, Space/W/↑ jump (hold for higher), left click throws a shuriken, right-click (toward the mouse) or J swings the sword, Shift dashes, Enter resets the beaver (or restarts after winning/losing), Esc returns to the title screen, ` toggles the debug overlay, E opens the level editor (dev server only).

In dev builds the running game is available as `window.game` in the browser console.

## Deploy

`../.github/workflows/deploy.yml` builds this folder and publishes `dist/` to GitHub Pages on every
push to `main` (one-time: repo Settings → Pages → Source: GitHub Actions). The build uses relative
paths, so it works under any sub-path. `public/assets` must be committed; CI does not run
`npm run assets`. To try the production build locally: `npm run build && npm run preview`.
