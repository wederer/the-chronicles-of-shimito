# The Chronicles of Shimito

A 2D action platformer about a shuriken-throwing ninja beaver. It is a web remake of a 2011 Java/Swing
game made by two friends. The web game lives in `web/`; the root holds the 2011 notes (`Ideen.txt`,
`bugs.txt`, `to do.txt`, `changelog.txt`) and the planning docs.

- `PROTOTYPE_PLAN.md`: analysis of the old game, tech choices, milestones and play-test changes.
- `IDEAS.md`: the idea backlog (IDs like A3, C10 are referred to elsewhere).
- `web/README.md`: code layout, controls, deploy, bug reports.
- `web/LEVELS.md`: the level file format, the in-game editor and the `npm run levels` tools.

The original 2011 files (`Game 0.x/`, the big `Biberbody*.png` / `slash2*.png`) are git-ignored and
only exist on the authors' machines, so `npm run assets` cannot run elsewhere. Never edit
`web/public/assets` by hand; they come from `web/scripts/prepare-assets.sh` (and `make-clack.sh`).

## Stack and commands

Phaser 3.90 (Arcade physics), Vite 7, TypeScript 5.9 (strict). Run everything in `web/`:

```bash
npm ci
npm run dev                  # http://localhost:5173; the level editor (E) only works here
npm run build                # tsc --noEmit + vite build; also fails if a level file has errors
npm run levels check         # validate levels (needs Node 22.18+ or 24 for TypeScript scripts)
npm run levels map level1    # print a level grid with column/row numbers and entities
```

There is no automated test suite yet. `npm run build` must pass. For gameplay checks in a browser,
dev builds expose the game as `window.game`; stepping frames with `game.loop.sleep()` and
`game.step(time, 1000 / 60)` makes physics checks reproducible.

## How the game is put together

- `web/src/config.ts`: all tuning values (movement, dash, sword, enemies, shurikens, parallax).
  Change numbers here, not in the entity code. New ones also need a line in
  `settings/schema.ts`, so that the settings menu (T) shows them.
- Scenes (`web/src/scenes/`): Boot → Preload → Title → Game (+ UI for the HUD); Editor (+ EditorHUD)
  in dev builds.
- The canvas is 1280×720; the game camera zooms 1.2× because the level art is 600 px tall. The HUD
  scenes draw at native resolution.
- Physics: Arcade at 120 Hz, gravity 2200. Hitboxes are smaller than the sprite frames and are
  mirrored when facing left (`entities/common.ts`).
- Levels are text: a 20 px ASCII tile grid plus entities in `web/src/levels/*.json`. Edit them as
  text, then run `npm run levels format` and `npm run levels check`. The format is in `web/LEVELS.md`.
- Touch controls (`web/src/touch/`) are HTML on top of the canvas. `GameScene` reads them next to the
  keys, so whatever the player gets a key for also needs a button there. Phones show the picture at
  about half size: `isTouchMode()` switches to larger texts.
- Tiles, trees and parallax are drawn by `levels/LevelView.ts`; solid tiles are merged into
  rectangles for physics and for the line-of-sight checks that stop shurikens and the sword from
  passing through walls.

## Conventions

- Comments explain why, not what. Keep the existing style: small focused functions, named
  constants, no new dependencies unless clearly needed.
- Art style: flat colours with thick black outlines, like the hand-drawn 2011 art. Things drawn in
  code (tiles, the shishi-odoshi) follow it.
- Pushes to `main` deploy straight to GitHub Pages (`.github/workflows/deploy.yml`), so changes go
  through branches and pull requests.

## Issues from the in-game report button

Players report from inside the game (`web/src/report/`). Such issues have:

- a title starting with `[Bug]`, `[Idea]` or `[Settings]` (a workflow turns that into the `bug` /
  `enhancement` label). Changed settings are listed as `HOOK.range: 440 -> 500`: names and values
  from `web/src/config.ts`. For `[Settings]` issues they are the request: put them into `config.ts`.
  In other issues they only say how the reporter was playing;
- the player's description, then usually a pasted screenshot of the game. **Red ellipses and red text
  with a white outline on the screenshot are the reporter's annotations**, pointing at the problem;
  they are not part of the game;
- a collapsed "Game info" section: the commit the game was built from, where it happened (for
  example `level1, player at cell [56, 24], ...`, matching `npm run levels map`), the browser and
  the window size. Newer reports also list which level cells the screenshot shows and which cells
  each mark covers ("Marked on the screenshot: ellipse around [51–53, 23–25]; note ... at [55, 21]").
  Those marks show where the problem is; the player's cell is only where the player stood.

Images pasted into issues live outside the repository (`github.com/user-attachments/...`), which
cloud sessions cannot open. For issues labeled `claude`, `.github/workflows/issue-assets.yml`
copies them into the branch `issue-assets` as `issue-<number>/1.png` etc., with an index in
`issue-<number>/README.md`:

```bash
git fetch origin issue-assets
git show origin/issue-assets:issue-12/README.md
git show origin/issue-assets:issue-12/1.png > /tmp/issue-12-1.png   # then look at it
```
