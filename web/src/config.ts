// Tuning constants. Physics values started as the 2011 Java ones (5 ms physics step = 200
// steps/s, see PROTOTYPE_PLAN.md section 1); player movement has since been made snappier.

// Canvas resolution (16:9). The browser window scales it further to fit.
export const GAME_WIDTH = 1280;
export const GAME_HEIGHT = 720;
// The level art is 600 px tall, so the game camera zooms to fill the canvas height. The world
// view is then VIEW_WIDTH x VIEW_HEIGHT world pixels (was 800 x 600 before going widescreen).
export const VIEW_HEIGHT = 600;
export const ZOOM = GAME_HEIGHT / VIEW_HEIGHT;
export const VIEW_WIDTH = GAME_WIDTH / ZOOM;

export const PHYSICS = {
  gravity: 2200, // px/s²  (original 1600: floatier)
  fps: 120, // physics step rate, keeps fast shurikens from passing through thin platforms
};

export const PLAYER = {
  maxRunSpeed: 380, // px/s
  groundAccel: 4000, // px/s²: full speed in ~0.1 s (original 800: 0.5 s)
  groundDecel: 5000, // px/s² when no key is held: stops in ~0.08 s / ~15 px (original slid ~67 px)
  turnAccel: 7000, // px/s² when pressing against the current direction: near-instant turnaround
  airAccel: 2400, // px/s²: a bit less control in the air
  airDecel: 1200, // px/s² in the air with no key held
  jumpSpeed: 820, // px/s initial upward speed: full jump ~150 px (same height as before)
  jumpCutFactor: 0.45, // releasing jump early multiplies the upward speed by this: short hops
  fallGravityFactor: 1.4, // falling is faster than rising: less floaty
  maxFallSpeed: 900, // px/s
  coyoteMs: 90, // can still jump this long after running off a ledge
  jumpBufferMs: 110, // a jump pressed this long before landing still happens
  maxHp: 5,
  hurtMs: 300, // no control while knocked back
  invulnerableMs: 1000, // blinking after a hit
  knockback: { x: 280, y: 320 },
};

export const SWORD = {
  damage: 2,
  durationMs: 190, // the 3 slash frames at 16 fps
  activeMs: 125, // hits only while the blue arc is drawn (frames 1–2)
  cooldownMs: 350,
  // Area of the arc relative to the hitbox centre, for a right-facing beaver (mirrored for left).
  reach: { x: 5, y: -90, width: 110, height: 130 },
};

export const DASH = {
  speed: 800, // px/s, twice the run speed
  durationMs: 220, // ~176 px, in any of 8 directions (diagonals ~125 px on each axis)
  cooldownMs: 700,
  damage: 1, // enemies you dash through take a hit (knocked behind you); you can't be hurt while dashing
  graceMs: 150, // still invulnerable briefly after the dash, so you don't run into what you just passed
  exitVerticalSpeed: 250, // px/s kept vertically after an up/down dash (up: a little extra lift)
};

export type EnemyKind = 'purple' | 'black';

export const ENEMY = {
  sightX: 420, // notices the player this far away horizontally…
  sightY: 160, // …and this far vertically
  reactionMs: 600, // delay between spotting the player and the first throw (includes the warning)
  telegraphMs: 500, // a red dot shows above the head this long before every throw
  shurikenSpeed: 450, // slower than the player's, so it can be dodged
  hurtMs: 250,
  knockback: { x: 200, y: 200 },
  contactDamage: 1,
  // Movement AI: black ninjas chase, purple ones keep their distance; both jump between platforms.
  memoryMs: 4000, // keeps looking where it last saw the player for this long
  chaseSpeed: 190,
  retreatSpeed: 150,
  keepDistance: 230, // purple backs off when the player is closer than this
  chaseStopX: 55, // black stops this close, within sword range
  hopSpeed: 640, // px/s up: over a log, or out of the water
  hopCooldownMs: 1000,
  jump: { maxRise: 140, maxDrop: 400, maxReach: 260, maxSpeedX: 380 },
  // Sword: used when the player is this close; warned by the same red dot.
  sword: { rangeX: 85, rangeY: 70, telegraphMs: 380, activeMs: 130, cooldownMs: 1100, damage: 1, reach: { width: 85, height: 90 } },
  // Blocks shurikens that come from the front, but only one per cooldown: two quick ones get through.
  block: { cooldownMs: 900, poseMs: 180 },
  kinds: {
    purple: { texture: 'enemy1', hp: 3, walkSpeed: 70, throwIntervalMs: 1600 },
    black: { texture: 'enemy2', hp: 5, walkSpeed: 95, throwIntervalMs: 1000 },
  } satisfies Record<EnemyKind, { texture: string; hp: number; walkSpeed: number; throwIntervalMs: number }>,
};

export const SHURIKEN = {
  speed: 800, // px/s   (4 px/step)
  gravity: 400, // px/s²  (5% of the original gravity factor)
  scale: 2, // the 10x9 original art, doubled to match the hi-res beaver
  spinSpeed: 20, // rad/s
  cooldownMs: 200,
  maxActive: 30, // pool size; the oldest stuck shuriken is reused when it runs out
  embedPx: 5, // how deep a shuriken sinks into what it hits
  stuckLifetimeMs: 3000,
  fadeMs: 500,
  // Spawn point relative to the hitbox centre, for a right-facing beaver (mirrored when facing
  // left). The original used +37/+24 from the 49x42 sprite's top-left: the paws.
  handOffset: { x: 22, y: 4 },
  faceThrowMs: 250, // the beaver faces the throw direction for this long
};

// Parallax scroll factors of the level layers (bg1 is the static sky).
export const PARALLAX = { bg1: 0, bg2: 0.2, bg3: 0.5, bg4: 1 };

// Trees (the single tree from the original art, prepared at 2.5x). Background trees stand behind
// everything and are dimmed for depth; trees that can be gnawed keep their full colours.
export const TREES = {
  backTint: 0x8f96b4, // darker and bluer than the foreground: reads as further away in the night
};
// Gnawing wood from trees (hold R).
export const GNAW = {
  woodPerTree: 3, // then only a stump is left
  msPerWood: 1000,
  reachX: 60, // px between the beaver's centre and the trunk's
  reachY: 30,
  soundMs: 220,
};
// Summoned logs (Q): appear at the mouse and cost one wood each.
export const LOG = {
  width: 100,
  height: 24,
  range: 280, // px from the beaver; farther clicks summon at this distance
  lifetimeMs: 6000,
  warnMs: 1200, // blinks this long before it disappears
  puffs: 9, // smoke balls
};
// Grappling hook (F): swing on platforms, F again reels in, jump lets go; enemies get dragged.
export const HOOK = {
  range: 440,
  speed: 1800,
  returnSpeed: 2600,
  swingAccel: 700, // px/s² along the swing while holding left/right in the air
  reelAccelMs: 270, // from standing still to reelSpeed
  reelSpeed: 800,
  arriveDistance: 60, // reeling ends this close to the hook (the beaver's half height plus a bit)
  blockedMs: 120, // …or after being stuck against something this long
  flingDecel: 300, // px/s²: momentum above running speed fades this slowly until landing
  enemyPullSpeed: 700,
  enemyPullMs: 900, // gives up after this
  enemyStopDistance: 75,
  enemyStunMs: 500, // dazed after being dragged: cannot act or hurt by touch
};
// Swimming: the beaver floats, up/jump and down swim, a jump press at the surface leaps out.
export const SWIM = {
  speed: 260,
  accel: 1500, // px/s²
  floatSpeed: 70, // px/s upward when no key is held
  leapSpeed: 720, // a bit less than a jump from the ground
  surfaceDepth: 45, // px: hitbox top at most this far below the surface counts as "at the surface"
};
// On-screen controls for phones and tablets (src/touch). Lengths are CSS pixels on a phone that is
// 390 px across its short side; everything grows and shrinks a little with the screen.
export const TOUCH = {
  size: 1, // scales the stick and all buttons
  opacity: 0.8,
  stickRadius: 36, // thumb travel; further out the stick follows the thumb. Small: quick to turn around
  deadZone: 0.25, // share of the radius where the stick does nothing yet
  aimDeadZone: 14, // dragging a button less than this counts as a tap: the game picks the target
  aimDrag: 75, // dragging this far reaches the full distance (logs)
  hookAngle: 60, // degrees above the horizon: a tap on the hook prefers platforms in this direction
};
/** In-game "report a bug or idea" (src/report): issues go to this GitHub repo. */
export const REPORT = { repo: 'wederer/the-chronicles-of-shimito', maxTitle: 120, maxDescription: 1500 };
export const CLOUD_DRIFT = 6.7; // px/s, original: 1 px per 30 repaints at 5 ms
