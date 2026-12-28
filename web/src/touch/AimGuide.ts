import Phaser from 'phaser';
import { HOOK, LOG, SHURIKEN, TOUCH } from '../config';
import type { Enemy } from '../entities/Enemy';
import type { HookWorld } from '../entities/Hook';
import { BODY, type Player } from '../entities/Player';
import type { Aim } from './controls';

type Vec = { x: number; y: number };

/** What the scene knows and aiming needs. */
export type AimWorld = Pick<HookWorld, 'solidHit' | 'enemyHit'> & {
  enemiesInView(): Enemy[];
  logSpot(x: number, y: number): { rect: Phaser.Geom.Rectangle; ok: boolean };
};

const FAR = 1000; // for actions that only need a direction
const BEHIND = 2; // an enemy behind the beaver counts as this many times farther away
const HOOK_SPREAD = 40; // degrees around TOUCH.hookAngle that a tap searches for something to grab…
const HOOK_STEP = 4; // …this finely
const LOG_GAP = 12; // px between the beaver and a log
const COLORS = { line: 0xffffff, yes: 0x7dff7d, no: 0xff6b6b, outline: 0x000000 };

/**
 * Aiming without a mouse: turns a touch button into the point in the world it is used on, and
 * shows that point while the finger is still down. Dragged buttons go the way they are dragged; for
 * a tap the target is picked here.
 */
export class AimGuide {
  private readonly gfx: Phaser.GameObjects.Graphics;

  constructor(
    scene: Phaser.Scene,
    private readonly player: Player,
    private readonly world: AimWorld,
  ) {
    this.gfx = scene.add.graphics().setDepth(8);
  }

  target({ action, drag }: Aim): Vec {
    if (drag) {
      const c = this.player.body.center;
      const reach = action === 'log' ? LOG.range : FAR;
      return { x: c.x + drag.x * reach, y: c.y + drag.y * reach };
    }
    if (action === 'throw') return this.nearestEnemy();
    if (action === 'hook') return this.hookHold();
    return this.logPlace();
  }

  private get ahead() {
    return this.player.facingLeft ? -1 : 1;
  }

  /** The nearest enemy that a shuriken can reach, else straight ahead. */
  private nearestEnemy(): Vec {
    const c = this.player.body.center;
    let best: Vec | null = null;
    let bestDistance = Infinity;
    for (const { body } of this.world.enemiesInView()) {
      const { x, y } = body.center;
      const distance = Phaser.Math.Distance.Between(c.x, c.y, x, y);
      const rated = (x - c.x) * this.ahead < 0 ? distance * BEHIND : distance;
      if (rated >= bestDistance || this.world.solidHit(new Phaser.Geom.Line(c.x, c.y, x, y))) continue;
      bestDistance = rated;
      // Shurikens drop a little on the way: aim higher by as much.
      best = { x, y: y - (SHURIKEN.gravity * (distance / SHURIKEN.speed) ** 2) / 2 };
    }
    return best ?? { x: c.x + this.ahead * FAR, y: c.y };
  }

  /** A platform to swing on, up ahead; else an enemy to pull in; else just up ahead. */
  private hookHold(): Vec {
    const c = this.player.body.center;
    const at = (degrees: number) => {
      const a = Phaser.Math.DegToRad(degrees);
      return { x: c.x + this.ahead * Math.cos(a) * HOOK.range, y: c.y - Math.sin(a) * HOOK.range };
    };
    for (let spread = 0; spread <= HOOK_SPREAD; spread += HOOK_STEP) {
      for (const angle of spread ? [TOUCH.hookAngle + spread, TOUCH.hookAngle - spread] : [TOUCH.hookAngle]) {
        const end = at(angle);
        const hit = this.world.solidHit(new Phaser.Geom.Line(c.x, c.y, end.x, end.y));
        // Closer than this the beaver would let go right away: the wall it is standing at.
        if (hit && Phaser.Math.Distance.Between(c.x, c.y, hit.x, hit.y) > HOOK.arriveDistance * 1.5) return { x: hit.x, y: hit.y };
      }
    }
    const enemy = this.world
      .enemiesInView()
      .map((e) => e.body.center)
      .filter((p) => Phaser.Math.Distance.Between(c.x, c.y, p.x, p.y) < HOOK.range && !this.world.solidHit(new Phaser.Geom.Line(c.x, c.y, p.x, p.y)))
      .sort((a, b) => Math.abs(a.x - c.x) - Math.abs(b.x - c.x))[0];
    return enemy ? { x: enemy.x, y: enemy.y } : at(TOUCH.hookAngle);
  }

  /** On the ground a step in front of the beaver, in the air something to land on. */
  private logPlace(): Vec {
    const { center: c, bottom } = this.player.body;
    if (this.player.onGround) return { x: c.x + this.ahead * (BODY.width / 2 + LOG.width / 2 + LOG_GAP), y: c.y };
    return { x: c.x, y: bottom + LOG.height / 2 + LOG_GAP };
  }

  /** Call every frame with the button under the finger, or null. */
  draw(aim: Aim | null) {
    this.gfx.clear();
    if (!aim || this.player.dead) return;
    const to = this.target(aim);
    if (aim.action === 'throw') this.drawThrow(to);
    else if (aim.action === 'hook') this.drawHook(to);
    else this.drawLog(to);
  }

  /** Dots along the flight, up to the first thing in the way. */
  private drawThrow(to: Vec) {
    const c = this.player.body.center;
    const side = to.x < c.x ? -1 : 1; // the beaver turns that way to throw
    let from: Vec = { x: c.x + side * SHURIKEN.handOffset.x, y: c.y + SHURIKEN.handOffset.y };
    const v = new Phaser.Math.Vector2(to.x - from.x, to.y - from.y).setLength(SHURIKEN.speed);
    const dt = 0.045;
    for (let i = 0; i < 14; i++) {
      v.y += SHURIKEN.gravity * dt;
      const next = { x: from.x + v.x * dt, y: from.y + v.y * dt };
      const step = new Phaser.Geom.Line(from.x, from.y, next.x, next.y);
      const enemy = this.world.enemyHit(step);
      if (enemy) return this.ring(enemy.body.center, COLORS.yes);
      if (this.world.solidHit(step)) return;
      this.dot(next);
      from = next;
    }
  }

  /** The rope, with a green ring where it grabs or a red one where it runs out. */
  private drawHook(to: Vec) {
    const c = this.player.body.center;
    const way = new Phaser.Math.Vector2(to.x - c.x, to.y - c.y).setLength(HOOK.range);
    const line = new Phaser.Geom.Line(c.x, c.y, c.x + way.x, c.y + way.y);
    const solid = this.world.solidHit(line);
    if (solid) line.setTo(c.x, c.y, solid.x, solid.y);
    const enemy = this.world.enemyHit(line);
    const end = enemy ? { x: enemy.body.center.x, y: enemy.body.center.y } : { x: line.x2, y: line.y2 };
    const dots = Math.floor(Phaser.Math.Distance.Between(c.x, c.y, end.x, end.y) / 26);
    for (let i = 2; i < dots; i++) this.dot({ x: c.x + ((end.x - c.x) * i) / dots, y: c.y + ((end.y - c.y) * i) / dots });
    this.ring(end, enemy || solid ? COLORS.yes : COLORS.no);
  }

  private drawLog(to: Vec) {
    const { rect, ok } = this.world.logSpot(to.x, to.y);
    this.gfx.fillStyle(ok ? COLORS.yes : COLORS.no, 0.35).fillRectShape(rect);
    this.gfx.lineStyle(5, COLORS.outline).strokeRectShape(rect).lineStyle(2.5, ok ? COLORS.yes : COLORS.no).strokeRectShape(rect);
  }

  private dot({ x, y }: Vec) {
    this.gfx.fillStyle(COLORS.outline).fillCircle(x, y, 4.5).fillStyle(COLORS.line).fillCircle(x, y, 2.8);
  }

  private ring({ x, y }: Vec, color: number) {
    this.gfx.lineStyle(7, COLORS.outline).strokeCircle(x, y, 14).lineStyle(3.5, color).strokeCircle(x, y, 14);
  }
}
