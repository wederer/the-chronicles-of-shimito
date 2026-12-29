import Phaser from 'phaser';
import { HOOK } from '../config';
import type { Enemy } from './Enemy';
import type { Player } from './Player';

/** What the scene knows and the hook needs: the first thing on a line. */
export type HookWorld = {
  solidHit(line: Phaser.Geom.Line): { x: number; y: number; rect: Phaser.Geom.Rectangle } | null;
  enemyHit(line: Phaser.Geom.Line): Enemy | null;
  isSolidAlive(rect: Phaser.Geom.Rectangle): boolean;
};

type HookState = 'idle' | 'flying' | 'anchored' | 'enemy' | 'returning';

/**
 * The grappling hook. It flies where it is aimed; in a platform it anchors and the player swings
 * on it (using it again reels in), in an enemy it drags the enemy to the player.
 */
export class Hook {
  private state: HookState = 'idle';
  private x = 0;
  private y = 0;
  private dir = new Phaser.Math.Vector2();
  private flown = 0;
  private anchor: Phaser.Geom.Rectangle | null = null;
  private enemy: Enemy | null = null;
  private readonly gfx: Phaser.GameObjects.Graphics;

  constructor(
    scene: Phaser.Scene,
    private readonly player: Player,
    private readonly world: HookWorld,
  ) {
    this.gfx = scene.add.graphics().setDepth(4);
  }

  /** Using it now reels in rather than shoots. */
  get anchored() {
    return this.state === 'anchored';
  }

  /** The hook key: shoot, or reel in when already anchored. Returns what happened. */
  use(toX: number, toY: number): 'shot' | 'reel' | null {
    if (this.state === 'anchored') {
      if (!this.player.rope || this.player.rope.reeling) return null;
      this.player.rope.reeling = true;
      return 'reel';
    }
    if (this.state !== 'idle') return null;
    const c = this.player.body.center;
    this.dir.set(toX - c.x, toY - c.y).normalize();
    if (this.dir.lengthSq() === 0) return null;
    this.x = c.x;
    this.y = c.y;
    this.flown = 0;
    this.state = 'flying';
    return 'shot';
  }

  /** Moves the hook. Returns 'hit' in the frame it grabs something. */
  step(deltaMs: number): 'hit' | null {
    const c = this.player.body.center;
    let event: 'hit' | null = null;
    switch (this.state) {
      case 'flying': {
        const d = Math.min((HOOK.speed * deltaMs) / 1000, HOOK.range - this.flown);
        const line = new Phaser.Geom.Line(this.x, this.y, this.x + this.dir.x * d, this.y + this.dir.y * d);
        const solid = this.world.solidHit(line);
        // An enemy only counts if no wall comes first.
        if (solid) line.setTo(line.x1, line.y1, solid.x, solid.y);
        const enemy = this.world.enemyHit(line);
        this.x = line.x2;
        this.y = line.y2;
        this.flown += d;
        if (enemy) {
          this.enemy = enemy;
          enemy.startPull();
          this.state = 'enemy';
          event = 'hit';
        } else if (solid) {
          this.anchor = solid.rect;
          this.player.attachRope(this.x, this.y);
          this.state = 'anchored';
          event = 'hit';
        } else if (this.flown >= HOOK.range) this.state = 'returning';
        break;
      }
      case 'anchored':
        // The player let go (jump, dash, hit, arrived), or the log it hung on vanished.
        if (!this.world.isSolidAlive(this.anchor!)) this.player.releaseRope();
        if (!this.player.rope) this.state = 'returning';
        break;
      case 'enemy': {
        const e = this.enemy!;
        if (!e.active || e.dead || this.player.dead || !e.pullToward(c.x, c.y)) {
          if (e.active) e.endPull();
          this.state = 'returning';
        } else {
          this.x = e.body.center.x;
          this.y = e.body.center.y;
        }
        break;
      }
      case 'returning': {
        const back = new Phaser.Math.Vector2(c.x - this.x, c.y - this.y);
        const d = (HOOK.returnSpeed * deltaMs) / 1000;
        if (back.length() <= d) this.state = 'idle';
        else {
          back.setLength(d);
          this.x += back.x;
          this.y += back.y;
        }
        break;
      }
    }
    this.draw();
    return event;
  }

  private draw() {
    const g = this.gfx.clear();
    if (this.state === 'idle') return;
    const c = this.player.body.center;
    g.lineStyle(5, 0x000000).lineBetween(c.x, c.y, this.x, this.y);
    g.lineStyle(2.5, 0xd9b46a).lineBetween(c.x, c.y, this.x, this.y);
    // A three-pronged iron hook pointing away from the player.
    const a = Math.atan2(this.y - c.y, this.x - c.x);
    for (const [w, color] of [[6, 0x000000], [3, 0xb8bcc4]] as const) {
      g.lineStyle(w, color);
      for (const spread of [-2.5, 0, 2.5]) g.lineBetween(this.x, this.y, this.x + Math.cos(a + spread) * 10, this.y + Math.sin(a + spread) * 10);
    }
  }
}
