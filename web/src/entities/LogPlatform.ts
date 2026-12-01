import Phaser from 'phaser';
import { LOG } from '../config';

const C = { bark: 0x7a4a1e, barkLight: 0x9c6530, cut: 0xe8c48a, ring: 0xb98a4e, outline: 0x000000 };

/**
 * A summoned log: appears and disappears in a puff of smoke, and is solid while it exists. The
 * scene owns the physics zone; this class is the drawing and the lifetime.
 */
export class LogPlatform {
  private readonly gfx: Phaser.GameObjects.Graphics;
  private leftMs = LOG.lifetimeMs;

  constructor(
    private readonly scene: Phaser.Scene,
    readonly rect: Phaser.Geom.Rectangle,
    readonly zone: Phaser.GameObjects.Zone,
  ) {
    this.gfx = drawLog(scene.add.graphics(), rect);
    puff(scene, rect);
  }

  /** Counts down. Returns true when the log is gone. Blinks shortly before that. */
  step(deltaMs: number): boolean {
    this.leftMs -= deltaMs;
    const ending = this.leftMs < LOG.warnMs;
    this.gfx.setAlpha(ending && Math.floor(this.leftMs / 90) % 2 ? 0.4 : 1);
    if (this.leftMs > 0) return false;
    puff(this.scene, this.rect);
    this.gfx.destroy();
    this.zone.destroy();
    return true;
  }
}

function drawLog(g: Phaser.GameObjects.Graphics, r: Phaser.Geom.Rectangle) {
  g.fillStyle(C.bark).fillRect(r.x, r.y, r.width, r.height);
  g.fillStyle(C.barkLight).fillRect(r.x, r.y + 3, r.width, 4);
  g.lineStyle(1.5, C.outline, 0.5);
  g.lineBetween(r.x + 18, r.y + 11, r.x + 52, r.y + 11).lineBetween(r.x + 45, r.y + 16, r.x + 84, r.y + 16);
  g.lineStyle(2.5, C.outline).strokeRect(r.x, r.y, r.width, r.height);
  // The cut face on the right end, with a year ring.
  g.fillStyle(C.cut).fillEllipse(r.right - 2, r.centerY, 11, r.height).lineStyle(2.5, C.outline).strokeEllipse(r.right - 2, r.centerY, 11, r.height);
  g.lineStyle(1.5, C.ring).strokeEllipse(r.right - 2, r.centerY, 5, r.height * 0.5);
  return g;
}

/** A ninja puff: outlined white smoke balls that burst out of `r`, shrink and fade. */
function puff(scene: Phaser.Scene, r: Phaser.Geom.Rectangle) {
  for (let i = 0; i < LOG.puffs; i++) {
    const x = r.x + ((i + 0.5) / LOG.puffs) * r.width;
    const y = r.centerY + Phaser.Math.Between(-6, 6);
    const ball = scene.add
      .circle(x, y, Phaser.Math.Between(13, 22), 0xf4f4f4)
      .setStrokeStyle(2.5, C.outline)
      .setDepth(8);
    scene.tweens.add({
      targets: ball,
      x: x + (x - r.centerX) * 0.6,
      y: y + Phaser.Math.Between(-34, 8),
      scale: 0.15,
      duration: Phaser.Math.Between(350, 600),
      ease: 'Quad.easeOut',
      onComplete: () => ball.destroy(),
    });
  }
}
