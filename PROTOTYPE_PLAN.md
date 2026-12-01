# Biber Ninja – web prototype plan

Working title from `Ideen.txt`: **The Chronicles of Shimito**.

## 1. What's in the repo

### Code (Java/Swing, June 2011)
Seven snapshots, `Game 0.12` → `Game 0.17`. **`Game 0.17` is the reference version.** It has the
fixed collision code and a complete `bin/resources` folder. `0.17 mit wolken` is a variant with
drifting clouds and an older ground-line hack.

| Class | What it does |
|---|---|
| `GameFrame` | 800×600 window, input (A/D move, Space jump, mouse click throws a shuriken, Enter resets, `8` toggles editor mode), AABB collision against level rectangles, level save/load via Java serialization |
| `PhysicsThread` | 5 ms fixed step: acceleration/friction, variable-height jump, gravity, shuriken motion, camera scroll switch |
| `WalkCycleThread` | Picks the walk frame from accumulated distance (frames 1-2-3-2 right, 4-5-6-5 left, idle and jump frames) |
| `GamePanel` | Draws 4 parallax layers, the player, debug rectangles, shurikens, the foreground trees and a debug HUD |
| `Shuriken` | Normalised velocity toward the mouse (4 px/step) plus light gravity |
| `Level` | bg1–bg4 + fg images, `ArrayList<Rectangle>` platforms, an unused `enemies` list |
| `MusicList` | jump / land / "yoo" (start) sounds |

Known problems the port avoids: four unsynchronised threads share state, small rectangles glitch
(`bugs.txt`), level save/load is broken, and **no saved level files exist**, so platform geometry
has to be rebuilt.

### Original tuning values (translated to per-second units at 200 steps/s)
| Value | Original | Per second |
|---|---|---|
| Run acceleration | 0.02 px/step² | ~800 px/s² |
| Max run speed | 2 px/step | 400 px/s |
| Ground / air friction | ×0.97 / ×0.99 per step | strong stop on ground, drift in air |
| Jump | yvel 10 (×0.2) held ≤ 250 ms | 400 px/s up, variable height |
| Gravity | 0.2 yvel/step | ~1600 px/s² |
| Shuriken | 4 px/step, gravity ×0.05 | 800 px/s, ~400 px/s² drop |
| Throw origin | player + (37, 24) | hands |
| Camera | locks the player at screen x = 400 once x > 400 | follow with dead zone |
| Parallax | bg1 0, bg2 0.2, bg3 0.5, bg4 1.0 + cloud drift, fg 1.0 | |

### Assets
- **Small sprite set (in game, `Game 0.17/bin/resources/img`)**: `Biber1-6.png` (49×42; 1-3 face
  right, 4-6 are mirrored copies), `Dash1-7.png` (150×120 dash animation, never wired in),
  `shuriken.png` (10×9), `screw-you-tree.png`.
- **Level 1 (`…/resources/levels/level1/img`)**: `bg1` sky (no alpha), `bg2` clouds, `bg3`
  mountains + ground strip, `bg4` clouds (all 1800×600), `fglevel1.png` tree row (2309×619).
  `wusch*.png` and `bglevel1.JPG` are leftovers.
- **Hi-res set (repo root, July 2011, newest art)**: 1000×1000 PNGs with alpha, 4 MB each:
  `Biberbody`, `Biberbody2`, `Biberbody3` (walk), `Biberbodysword1-3` (walk with drawn sword),
  `slash2`, `slash2-2`, `slash2-3` (sword slash with blue arc). `*reverse` files are mirrored copies.
- **`Images/`**: `Biberenemy.jpg` / `Biberenemy2.jpg` (purple ninja beaver with shuriken, 1000×1000
  **JPG with a white background**, needs keying), `Biberenemy3.jpg` (119×110 small version), and
  3000×1000 night backgrounds (`Background0.3.jpg`, `Backgroundmiddle.png`, `mond.png` moon).
- **Sounds**: `jump.wav`, `land.wav`, `yoo.wav` (+ `dash.wav` in 0.12–0.15).

### Design ideas (`Ideen.txt`)
Summon wood, throw shurikens, sprint, dash, water section in the menu, basic attack on the mouse,
grappling hook, walk on water, enemy AI, health.

## 2. Technology

**Phaser 3 (pinned to 3.90.0, the final 3.x release) + Vite + TypeScript**, a static site with no
backend.

### Requirements, taken from where the old code broke
| Need | Old Java approach | Problem |
|---|---|---|
| Game loop | 4 threads (physics, walk cycle, repaint, clouds), each with its own `sleep()` | Shared state with no coordination: stutter and odd bugs |
| Collision | Hand-written rectangle checks with ±5 px fudge margins | Small platforms glitch (`bugs.txt`) |
| Camera / parallax | Every draw call offset by `-player.x + 400` | Every new object needs the same math |
| Animation | Thread swapping frame numbers by distance walked | Left/right frames are duplicate images |
| Sound | Java `Clip`s | Music disabled because of lag (changelog 0.17) |
| Levels | Java object serialization | Save/load broken, no level files survived |

### Options considered
| Option | Pros | Cons here |
|---|---|---|
| Plain Canvas + TS | No dependencies, closest to the Java code | We'd rewrite loop, collision, camera, loader, audio and input: the parts that broke last time |
| **Phaser 3** ✅ | Covers everything above; most widely used 2D web framework, lots of examples | ~1 MB bundle, its own patterns to learn |
| Kaplay | Very quick to start | Weaker physics-tuning and camera tooling, smaller ecosystem |
| PixiJS | Excellent renderer | Rendering only: no physics, input or scenes |
| Godot (web export) | Real editor, strong 2D tools | Not code-first, larger downloads, slower web start-up, heavier tool change |

### How the old code maps to Phaser
| Java (0.17) | Phaser |
|---|---|
| Physics/Repaint/WalkCycle threads | One `update(time, delta)` per scene |
| `checkCollisions()` (~80 lines) | `physics.add.collider(player, platforms)`; `isGround` → `body.blocked.down` |
| `Level.rectangles` | Static physics group built from `level1.json` (same data model) |
| `GamePanel` offset math | `cameras.main.startFollow(player)` with a dead zone ("lock at x = 400") |
| bg1–bg4 parallax | One image per layer with `setScrollFactor(0 / 0.2 / 0.5 / 1)`; clouds drift slowly each frame |
| `Biber1–6` + walk thread | `anims.create({ frames: [1,2,3,2] })` + `setFlipX()`; mirrored images dropped |
| `Shuriken` | Pooled physics sprite, `velocityFromRotation(angle, 800)` + spin |
| Mouse throw with camera correction | `pointer.worldX/worldY` |
| `MusicList` | `this.sound.play('jump')` (WebAudio) |
| Editor mode | Same idea, saved as JSON (download / localStorage) |

### Physics: Arcade, not Matter
Arcade handles boxes and circles that don't rotate. It's fast and predictable, and the old game
is all rectangles. Matter (full rigid bodies) is unnecessary and feels less precise for a
platformer.
- **Tuning**: the original 5 ms step constants are converted to per-second values (table in
  section 1). Friction is applied manually as `vx *= 0.97 ** (dt * 200)` so the original slide is
  reproduced exactly at any frame rate.
- **Fast objects passing through thin platforms**: a shuriken moves ~13 px/frame at 60 fps but is
  only 9 px wide. Run physics at 120 Hz (`arcade: { fps: 120 }`) and keep platforms ≥ 16 px thick.
- Shurikens get their own lighter gravity via `body.setGravityY(400 - worldGravity)`.

### Vite and TypeScript
- **Vite**: dev server that applies code changes instantly (handy while tuning jumps);
  `vite build` produces a static folder for GitHub Pages / itch.io.
- **TypeScript**: classes and types feel familiar after Java, autocomplete for Phaser's large
  API, and the Java classes port almost line by line.

### Version note
Phaser 3.90.0 (May 2025) is the final 3.x release. Phaser 4 has been stable since April 2026
(4.2.1 as of this writing). It keeps the scene/Arcade API and mainly rewrites the renderer.
We stay on 3.90 for its larger body of examples; switching to 4.x later should be little work
for a project this size.

### Trade-offs
- About 1 MB of framework, which doesn't matter for a prototype.
- Phaser's patterns (scenes, game objects, pooling) take some learning.
- No visual level editor: levels are JSON. Rebuild the small in-game editor or use Tiled later.

## 3. Asset pipeline (first step)
1. Copy usable files into `web/public/assets/` and leave the originals untouched.
2. Use a script (`sips` / `sharp`) to trim the 1000×1000 hi-res frames to their bounding box and
   scale them to about 96–128 px tall. That turns 4 MB each into a few KB each. Pack them into
   one atlas (free-tex-packer or a simple strip).
3. Key out the white background of the enemy JPGs and save them as PNG.
4. Use right-facing frames only and flip at runtime.
5. Convert the WAVs to OGG/MP3, or keep them as WAV (they are small).

**Art style choice**: use the hi-res set (newest and nicest) for the player and the purple enemy.
It lacks jump and dash frames, so reuse a walk frame for jumping and scale the old `Dash1-7` until
new art exists. Fallback: the original 49 px set, which works as-is.

## 4. Milestones

**M0 – Skeleton (½ day)** ✅ done: Vite + Phaser project in `web/`, 800×600 scaled to fit, asset
pipeline script, boot → preload → game scene. The level renders with parallax, the beaver and
the enemy land on the JSON ground, and keys 1–4 preview the animations. Dash frames are scaled
2× onto the hi-res canvas size, so the physics body stays fixed when the animation changes.

**M1 – Run & jump in level 1 (1 day)** ✅ done: player with original-feel tuning (table above),
variable jump, walk/idle/jump animations, 4-layer parallax + foreground trees, camera follow,
ground + platforms defined in a JSON file (`levels/level1.json`, list of rectangles: the same
data model as the Java `Level`). Jump/land/yoo sounds. Enter resets.
Verified with a scripted frame-by-frame test: tap jump 48 px and held jump 143 px (original
~50/~150), stopping from full speed slides 69 px (original ~67), and walls, the tiny 24 px block
and ceilings collide correctly. Notes:
- The ground strip was split off `bg3` so it scrolls with the world. The original scrolled it at
  0.5 together with the mountains, which made the beaver slide over the grass.
- The hi-res beaver hitbox is 95 px tall and a full jump reaches 143 px. A floating platform needs
  its underside above ~400 to be walkable beneath; tops above ~357 are out of reach from the
  ground.
- Turning around is slow (800 px/s² acceleration, as in the original). This is the first value
  to tune if the controls feel floaty.

**M2 – Shurikens (½ day)** ✅ done: click to throw toward the mouse in world coordinates, spin, gravity,
stick or break on platforms, small cooldown. A pool of physics sprites.
Implemented in `entities/Shuriken.ts`. Shurikens fly at 800 px/s with their own light gravity
(400 px/s²) from the paws, sink 5 px into whatever they hit, and fade out after 3 s. Throws have a
200 ms cooldown and turn the beaver toward the target for 250 ms. Shurikens that leave the world
are released, and a full pool recycles a stuck one. Right-click is reserved for the sword (M4).
Verified with scripted tests and real clicks. There is no throw/impact sound yet: the original
assets have none.

**M3 – Enemy ninja beaver (1 day)** ✅ done: the purple beaver patrols a platform, turns at edges, throws
shurikens when the player is in range. Health for the player and enemies, hit flash, knockback,
death, HUD hearts.
Implemented in `entities/Enemy.ts`, with shared hitbox/flash/knockback helpers in
`entities/common.ts`. Two kinds, configured in `config.ts`: purple (3 HP, throws every ~1.6 s) and
black (5 HP, faster, throws every ~1 s). Enemies patrol a range from the level JSON and turn at
walls. Within 420×160 px of the player they stop, face the player and throw a slower (450 px/s),
red-tinted shuriken aimed to make up for gravity. They waddle while walking (rotation only,
because the art has a single pose). The player has 5 hearts, gets knocked back and blinks
invulnerable for 1 s after a hit, and touching an enemy also hurts. Win ("Level clear!") and
lose screens; Enter restarts. Each side has its own shuriken pool, so friendly fire can't happen.
Verified with scripted tests and in the browser. Sounds reuse the existing clips (`land` pitched
for hits, `yoo` pitched up on a kill) until real ones exist.

**M4 – Moves (1 day)** ✅ done (without sprint): sword slash on right-click or `J` using `slash2-*` frames and a short
hitbox; dash on Shift using `Dash1-7` with a burst to about 800 px/s and a cooldown; optional
sprint while holding a key.
- **Sword**: right-click turns toward the mouse, `J` slashes in the facing direction. 2 damage,
  so a purple beaver dies in two slashes. The hitbox (110×130 px in front of the beaver) is live
  only while the blue arc is drawn (~120 of ~190 ms), with a 350 ms cooldown. Each slash hits an
  enemy at most once, roots you on the ground and **knocks enemy shurikens out of the air**.
- **Dash**: Shift dashes in the held direction (or the facing direction): 800 px/s for 220 ms
  (~180 px), no gravity, invulnerable, stops at walls, 700 ms cooldown, one dash per jump in the
  air. Enemies you dash through take 1 damage and are knocked behind you. A 150 ms grace period
  afterwards keeps you from running into them. You leave the dash at full running speed.
- **Assets**: the old brown dash frames are shifted 33 px so the dashing torso lines up with the
  walking one. They are still the old 2011 art style and need redrawing. `dash.wav` (5 s, mostly
  silence, clipping) is trimmed to 0.9 s with a fade by the asset script (ffmpeg). The slash uses
  the same whoosh, pitched up.
- **Sprint** (optional) was skipped: the dash already covers fast movement.
Verified with scripted tests and in the browser. The controls hint moved to the bottom of the
screen.

**M5 – Wrap-up (½ day)** ✅ done (deploy prepared, not yet live): title screen "The Chronicles of Shimito", game over / restart, debug
overlay toggle (the old xvel/yvel/isGround HUD), deploy.
- **Title screen** (`scenes/TitleScene.ts`): the level art scrolls slowly behind the title, the
  hero walks in place, the purple ninja waddles, and a controls card is shown. Click, Enter or
  Space starts with the "yoo" shout and a fade.
- **In game**: Esc returns to the title. The win/lose screens offer Enter (play again) or Esc
  (title). The backtick debug overlay (velocity, ground, hitboxes, sword area) is from M1–M4.
- **Deploy**: `.github/workflows/deploy.yml` builds `web/` and publishes it to GitHub Pages on
  every push to `main`. Checked locally: the production build works at the site root and from a
  sub-path like `/biber-ninja/`, as GitHub Pages serves it.
- **Not live yet**: the repo has no commits and no GitHub remote. Before the first commit, decide
  what to do with the ~60 MB of 1000×1000 source PNGs and the Java `bin/` folders (commit them,
  Git LFS, or `.gitignore`). The processed `web/public/assets` (2.6 MB) must be committed: CI uses
  them as-is.

**Play-test round 1 (feedback before publishing)** ✅ done
- **Bigger screen**: canvas is now 1280×720 (16:9). The 600 px tall level art is shown with a
  1.2× camera zoom, so you see 1067×600 world pixels instead of 800×600. The HUD runs in its own
  scene (`scenes/UIScene.ts`) at native resolution so text stays sharp.
- **Trees**: the original single tree, upscaled 2.5× (~250 px, about 2.4× the beaver's height),
  placed one by one from `level1.json`. 9 darker, bluish trees stand behind everything; 3 stand
  in front of the characters and fade to 45% while the beaver is behind one. They are placed
  where no platform sits behind them. The old foreground strip is no longer used.
- **Enemy warning**: a pulsing red dot above the head for 500 ms before every throw. Getting
  hit cancels it, and the throw always waits for the full warning.
- **Movement**: acceleration, stopping and turning are now separate rates, with a fixed-speed
  jump that you cut short by releasing, faster falling, 90 ms coyote time and a 110 ms jump
  buffer. Jump height is unchanged (~150 px), so every platform is still reachable. All values
  are in `config.ts` → `PLAYER`.
- **Cooldown bars** under the feet: white for the dash, blue for the sword, shown only while
  recharging.

**Play-test round 2** ✅ done
- **Dash in 8 directions**: Shift dashes toward the held direction (A/D or ←/→ plus W/S or
  ↑/↓, diagonals included). With nothing held it goes the way you face; on the ground a downward
  input is ignored. It still lasts 220 ms at 800 px/s (~180 px straight, ~130 px per axis
  diagonally) and stops at walls, ceilings and the ground. Afterwards you keep running speed
  sideways and 250 px/s vertically. An upward dash counts as your one air dash. The dash art is
  drawn by a separate sprite rotated to the dash direction, so the player's hitbox never rotates.
- **Bug fix, shuriken through walls**: standing against a wall, the shuriken spawned partly inside
  it, and Arcade treats a body that starts embedded as not colliding, so it flew through. Now the
  line from the thrower's centre to the shuriken's far edge is checked against all platforms; if
  it hits one, the shuriken sticks in that wall right away. This also applies to enemy throws.
- **Bug fix, sword through walls**: the sword's damage area is a plain rectangle, so it hit
  enemies (and knocked away shurikens) on the other side of a pillar or through a platform. Now
  it only hits where the beaver has a clear line from its centre (the centre and corners of the
  overlap are checked). Low obstacles like the 24 px block or a box edge don't block the blade.

**Tile levels and level editor** ✅ done (IDEAS C1 + C2, done as our own format instead of Tiled)
- Levels are a **20 px tile grid** stored as ASCII rows in the level JSON (`.` air, `#` earth,
  `=` wood), plus a short list of enemies and trees placed on grid cells. Level 1 was converted
  to 116 × 30 tiles with the same layout (platforms snapped to the grid).
- One text file is the source of truth for people, the editor and AI tools. `format.ts` validates
  it (unknown keys, bad tiles, entities inside walls, patrols over gaps) and defines a canonical
  layout with one entity per line, so diffs stay readable.
- Tiles are drawn into one canvas texture in the style of the original art; for physics, solid
  tiles are merged into as few rectangles as possible (level 1: 10 bodies).
- **Editor** (E in the game, dev server only): paint tiles, place/move/delete the player start,
  enemies, patrol ends and trees, undo/redo, resize, play from the start or from the cursor. Each
  change is saved to the file through a small Vite dev-server endpoint.
- **Live reload**: when the file changes on disk (hand edit, tool), the running game or editor
  reloads the level without a page reload. A broken file keeps the last good version.
- **Pits** now exist: falling out of the level costs a heart and respawns at the start.
- `npm run levels check | map | format | render` for the command line; the build fails on level
  errors. Details: `web/LEVELS.md`.

**Stretch (from `Ideen.txt`)**: grappling hook (raycast to a platform + rope constraint),
summon a wood block (temporary platform), walk on water (a water zone that holds you while
sprinting), second level using the night/moon backgrounds.

**Ideas from `Ideen.txt`** ✅ done, except sprint and running on water (postponed)
- Wood: gnaw bright trees (hold R, 3 pieces each), summon logs at the mouse (Q, 6 s).
- Grappling hook (F): swing, reel in, drag enemies. Water: float, swim, dive.
- AI: black ninjas chase, purple ones keep their distance; both jump, block and use swords.
- Level 1 is 272 columns wide, with an enemy-free start. The menu's water part is the shishi-odoshi.

## 5. Proposed layout
```
web/
  index.html
  src/main.ts            Phaser config
  src/scenes/{Boot,Title,Game,UI}.ts
  src/entities/{Player,Shuriken,Enemy}.ts
  src/levels/level1.json
  public/assets/{sprites,bg,audio}/
  scripts/prepare-assets.sh
```
The Java folders stay as the archive.

## 6. Open questions
1. Art style: hi-res 2011-07 beaver (recommended) or the original small sprites?
2. Keep the old controls (A/D, Space, mouse) or add arrow keys and gamepad?
3. Rebuild the level editor, or hand-write level JSON for now?
