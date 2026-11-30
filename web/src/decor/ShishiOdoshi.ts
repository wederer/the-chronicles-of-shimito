import Phaser from 'phaser';

/**
 * Shishi-odoshi (Japanese "deer scarer"): water drips from a bamboo spout into a pivoting bamboo
 * tube. When the tube is heavy enough it tips, pours into the stone basin, swings back and knocks
 * its closed end on a stone: clack. Drawn in the style of the level art (flat colours, thick black
 * outlines), in art pixels; the container is scaled like the rest of the art.
 *
 * Local origin: the ground, below the pivot post. Call step() every frame.
 */

const C = {
  outline: 0x000000,
  bamboo: 0x7bc043,
  bambooDark: 0x4f8f2a,
  bambooLight: 0xb8e486,
  node: 0x3d6b1f,
  hollow: 0x203d0f,
  wood: 0x8b5a2b,
  woodDark: 0x5e3a17,
  rope: 0xd9b46a,
  stone: 0x9ea2a8,
  stoneLight: 0xc4c8cd,
  stoneDark: 0x6f7378,
  water: 0x4aa3ff,
  waterDark: 0x1f5fa8,
};
const LINE = 2.5; // outline width in art pixels

const PIVOT = { x: -5, y: -50 };
const SPOUT_END = { x: 60, y: -108 };
const OPEN_END = { x: 56, y: -4 }; // in the tube's own frame: where water enters and leaves
const IMPACT = { x: -46, y: -30 }; // where the closed end hits the stone
const POOL = { x: 46, y: -17, w: 54, h: 12 };

const ANGLE = { rest: -20, full: -11, tipped: 32, rebound: 3 }; // degrees; positive = open end down
const MS = { fill: 2800, tip: 380, pour: 450, back: 240, drip: 140, rebound: 160 };
const GRAVITY = 700; // art px/s²

type Phase = 'fill' | 'tip' | 'pour' | 'back';
type Drop = { x: number; y: number; vx: number; vy: number; stopY: number };

export class ShishiOdoshi extends Phaser.GameObjects.Container {
  private readonly tube: Phaser.GameObjects.Container;
  private readonly fx: Phaser.GameObjects.Graphics; // drops, ripples, clack lines
  private drops: Drop[] = [];
  private ripples: { x: number; age: number }[] = [];
  private clackAge = Infinity;
  private phase: Phase = 'fill';
  private phaseMs = 0;
  private dripMs = 0;

  /** `onClack` is called every time the tube hits the stone (play the sound there). */
  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    private readonly onClack?: () => void,
  ) {
    super(scene, x, y);
    scene.add.existing(this);
    const back = drawBack(scene.add.graphics());
    const basin = drawBasin(scene.add.graphics());
    this.tube = scene.add.container(PIVOT.x, PIVOT.y, [drawTube(scene.add.graphics())]).setAngle(ANGLE.rest);
    const front = drawFront(scene.add.graphics());
    this.fx = scene.add.graphics();
    this.add([back, basin, this.tube, front, this.fx]);
    this.phaseMs = MS.fill * 0.6; // start partly full, so the first clack comes soon
  }

  step(deltaMs: number) {
    const dt = deltaMs / 1000;
    this.phaseMs += deltaMs;
    const k = (ms: number) => Math.min(1, this.phaseMs / ms);

    switch (this.phase) {
      case 'fill': {
        // Slowly sinks as it fills. Right after the clack it rebounds once, a little, and settles
        // back softly: one knock in the sound, so only one hard contact in the animation.
        const f = k(MS.fill);
        const r = this.phaseMs / MS.rebound;
        const bounce = r < 1 ? ANGLE.rebound * Math.sin(Math.PI * Math.sqrt(r)) : 0;
        this.tube.angle = ANGLE.rest + (ANGLE.full - ANGLE.rest) * f * f + bounce;
        if (f >= 1) this.enter('tip');
        break;
      }
      case 'tip': {
        const f = k(MS.tip);
        this.tube.angle = ANGLE.full + (ANGLE.tipped - ANGLE.full) * f * f;
        if (f > 0.6) this.pour();
        if (f >= 1) this.enter('pour');
        break;
      }
      case 'pour':
        this.tube.angle = ANGLE.tipped;
        if (this.phaseMs < MS.pour * 0.8) this.pour();
        if (k(MS.pour) >= 1) this.enter('back');
        break;
      case 'back': {
        const f = k(MS.back);
        this.tube.angle = ANGLE.tipped + (ANGLE.rest - ANGLE.tipped) * f * f; // falls, speeding up
        if (f >= 1) {
          this.tube.angle = ANGLE.rest;
          this.clackAge = 0;
          this.onClack?.();
          this.enter('fill');
        }
        break;
      }
    }

    // The spout drips all the time; while the tube is up the drops land in it, otherwise in the pool.
    this.dripMs += deltaMs;
    while (this.dripMs >= MS.drip) {
      this.dripMs -= MS.drip;
      const intoTube = this.phase === 'fill';
      this.drops.push({
        x: SPOUT_END.x + Phaser.Math.FloatBetween(-1, 1),
        y: SPOUT_END.y + 4,
        vx: -6,
        vy: 30,
        stopY: intoTube ? this.openEnd().y - 2 : POOL.y,
      });
    }

    for (const d of this.drops) {
      d.vy += GRAVITY * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
    }
    for (const d of this.drops) {
      if (d.y >= d.stopY && d.stopY === POOL.y && Math.random() < 0.35 && this.ripples.length < 6) this.ripples.push({ x: d.x, age: 0 });
    }
    this.drops = this.drops.filter((d) => d.y < d.stopY);
    for (const r of this.ripples) r.age += deltaMs;
    this.ripples = this.ripples.filter((r) => r.age < 500);
    this.clackAge += deltaMs;
    this.drawFx();
  }

  private enter(phase: Phase) {
    this.phase = phase;
    this.phaseMs = 0;
  }

  /** Where the tube's open end is right now, in container coordinates. */
  private openEnd() {
    const a = Phaser.Math.DegToRad(this.tube.angle);
    return {
      x: PIVOT.x + OPEN_END.x * Math.cos(a) - OPEN_END.y * Math.sin(a),
      y: PIVOT.y + OPEN_END.x * Math.sin(a) + OPEN_END.y * Math.cos(a),
      angle: a,
    };
  }

  /** A few drops gush out of the open end along the tube, into the pool. */
  private pour() {
    const end = this.openEnd();
    for (let i = 0; i < 2; i++) {
      const speed = Phaser.Math.FloatBetween(40, 110);
      this.drops.push({
        x: end.x,
        y: end.y,
        vx: Math.cos(end.angle) * speed + Phaser.Math.FloatBetween(-15, 15),
        vy: Math.sin(end.angle) * speed,
        stopY: POOL.y,
      });
    }
  }

  private drawFx() {
    const g = this.fx.clear();
    g.fillStyle(C.water, 1).lineStyle(1, C.waterDark, 1);
    for (const d of this.drops) {
      g.fillCircle(d.x, d.y, 2.2);
      g.strokeCircle(d.x, d.y, 2.2);
    }
    for (const r of this.ripples) {
      const t = r.age / 500;
      g.lineStyle(1.5, 0xffffff, 0.8 * (1 - t)).strokeEllipse(r.x, POOL.y, 6 + 16 * t, 2 + 4 * t);
    }
    // Comic "clack" lines around the impact.
    if (this.clackAge < 220) {
      const t = this.clackAge / 220;
      g.lineStyle(2, C.outline, 1 - t);
      for (const a of [-150, -110, -70]) {
        const r = Phaser.Math.DegToRad(a);
        const r0 = 10 + 8 * t;
        const r1 = 18 + 10 * t;
        g.lineBetween(IMPACT.x + Math.cos(r) * r0, IMPACT.y + Math.sin(r) * r0, IMPACT.x + Math.cos(r) * r1, IMPACT.y + Math.sin(r) * r1);
      }
    }
  }
}

// --- Drawing (static parts) ------------------------------------------------------------------------

function outlined(g: Phaser.GameObjects.Graphics, fill: number, points: [number, number][]) {
  const pts = points.map(([x, y]) => new Phaser.Math.Vector2(x, y));
  g.fillStyle(fill, 1).fillPoints(pts, true);
  g.lineStyle(LINE, C.outline, 1).strokePoints(pts, true, true);
}

function stone(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number) {
  g.fillStyle(C.stone, 1).fillEllipse(x, y, w, h);
  g.fillStyle(C.stoneLight, 1).fillEllipse(x - w * 0.15, y - h * 0.22, w * 0.45, h * 0.3);
  g.lineStyle(LINE, C.outline, 1).strokeEllipse(x, y, w, h);
}

/** Behind the tube: the spout on its post, the rear support post, and the stone it knocks on. */
function drawBack(g: Phaser.GameObjects.Graphics) {
  // Spout post with a pointed cap.
  outlined(g, C.wood, [[112, 0], [112, -116], [117, -123], [122, -116], [122, 0]]);
  // Bamboo spout pipe resting on the post, sloping down to the left.
  outlined(g, C.bamboo, [[132, -127], [58, -114], [58, -103], [132, -116]]);
  g.fillStyle(C.bambooLight, 1).fillPoints([new Phaser.Math.Vector2(128, -124), new Phaser.Math.Vector2(62, -112), new Phaser.Math.Vector2(62, -110), new Phaser.Math.Vector2(128, -122)], true);
  g.lineStyle(2.5, C.node, 1).lineBetween(96, -121, 96, -110);
  g.fillStyle(C.hollow, 1).fillEllipse(58, -108.5, 4, 11);
  g.lineStyle(LINE, C.outline, 1).strokeEllipse(58, -108.5, 4, 11);
  // Rope binding where the pipe sits on the post.
  g.lineStyle(2, C.rope, 1);
  for (const x of [115, 119]) g.lineBetween(x, -124, x - 1, -112);
  // Rear support post (darker: it is in shadow behind the tube).
  outlined(g, C.woodDark, [[1, 0], [1, -56], [9, -56], [9, 0]]);
  // The stone the closed end knocks on.
  stone(g, -47, -15, 30, 26);
  return g;
}

/** The stone basin with its little pool. */
function drawBasin(g: Phaser.GameObjects.Graphics) {
  stone(g, POOL.x, -11, 72, 24);
  g.fillStyle(C.water, 1).fillEllipse(POOL.x, POOL.y, POOL.w, POOL.h);
  g.fillStyle(0x8fc8ff, 1).fillEllipse(POOL.x - 8, POOL.y - 1.5, 20, 3);
  g.lineStyle(2, C.waterDark, 1).strokeEllipse(POOL.x, POOL.y, POOL.w, POOL.h);
  stone(g, 14, -6, 20, 13);
  stone(g, 84, -7, 22, 15);
  return g;
}

/** In front of the tube: the front support post and the axle. */
function drawFront(g: Phaser.GameObjects.Graphics) {
  outlined(g, C.wood, [[-14, 0], [-14, -56], [-4, -56], [-4, 0]]);
  g.fillStyle(C.woodDark, 1).fillCircle(PIVOT.x, PIVOT.y, 4);
  g.lineStyle(2, C.outline, 1).strokeCircle(PIVOT.x, PIVOT.y, 4);
  return g;
}

/** The tube along +x from the pivot: closed end left, open end cut at a slant on the right. */
function drawTube(g: Phaser.GameObjects.Graphics) {
  const v = (x: number, y: number) => new Phaser.Math.Vector2(x, y);
  // The cut slants so the long side is underneath: the opening faces up, toward the spout.
  g.fillStyle(C.bamboo, 1).fillPoints([v(-46, -9), v(50, -9), v(64, 9), v(-46, 9)], true);
  g.fillStyle(C.bambooDark, 1).fillPoints([v(-46, 3), v(59.3, 3), v(64, 9), v(-46, 9)], true);
  g.fillStyle(C.bambooLight, 1).fillRect(-42, -6.5, 93, 2.5);
  // Nodes (the rings of the bamboo).
  for (const x of [-20, 22]) {
    g.lineStyle(3, C.node, 1).lineBetween(x, -9, x, 9);
    g.lineStyle(1, C.outline, 0.6).lineBetween(x + 2, -9, x + 2, 9);
  }
  g.lineStyle(LINE, C.outline, 1).strokePoints([v(-46, -9), v(50, -9), v(64, 9), v(-46, 9)], true, true);
  // Closed end.
  g.fillStyle(C.bambooDark, 1).fillEllipse(-46, 0, 7, 18);
  g.lineStyle(LINE, C.outline, 1).strokeEllipse(-46, 0, 7, 18);
  // Open end: the slanted cut shows the hollow inside as an ellipse along the cut.
  const cx = 57;
  const cy = 0;
  const u = { x: 0.614, y: 0.789 }; // along the cut
  const w = { x: 0.789, y: -0.614 }; // across it
  const rim: Phaser.Math.Vector2[] = [];
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * Math.PI * 2;
    rim.push(v(cx + u.x * 11.4 * Math.cos(t) + w.x * 3.5 * Math.sin(t), cy + u.y * 11.4 * Math.cos(t) + w.y * 3.5 * Math.sin(t)));
  }
  g.fillStyle(C.hollow, 1).fillPoints(rim, true);
  g.lineStyle(LINE, C.outline, 1).strokePoints(rim, true, true);
  return g;
}
