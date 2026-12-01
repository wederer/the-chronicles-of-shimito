import Phaser from 'phaser';
import { GNAW } from '../config';

// Where the trunk is in the 178x250 tree art (right-facing), in art pixels.
const TRUNK = { cutY: 205, offsetX: 8, halfWidth: 27 };

/**
 * A tree the beaver can gnaw wood from. Every piece takes GNAW.msPerWood of gnawing and bites a
 * bigger notch into the trunk; after the last piece the tree falls over and a stump stays behind.
 */
export class GnawTree {
  woodLeft = GNAW.woodPerTree;
  private progressMs = 0; // toward the next piece; kept when the beaver stops halfway
  private readonly gfx: Phaser.GameObjects.Graphics;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly img: Phaser.GameObjects.Image,
    private readonly groundY: number,
  ) {
    this.gfx = scene.add.graphics().setDepth(img.depth);
  }

  get trunkX() {
    return this.img.x + TRUNK.offsetX * this.img.scaleX * (this.img.flipX ? -1 : 1);
  }

  /** Can someone with their feet at (x, y) reach the trunk with their teeth? */
  inReach(x: number, feetY: number) {
    return this.woodLeft > 0 && Math.abs(x - this.trunkX) < GNAW.reachX && Math.abs(feetY - this.groundY) < GNAW.reachY;
  }

  /** 0..1 toward the next piece. */
  get progress() {
    return this.progressMs / GNAW.msPerWood;
  }

  /** Gnaws for `ms`. Returns true when a piece of wood comes off. `fromLeft`: side of the notch. */
  gnaw(ms: number, fromLeft: boolean): boolean {
    if (this.woodLeft === 0) return false;
    this.progressMs += ms;
    const done = this.progressMs >= GNAW.msPerWood;
    if (done) {
      this.progressMs = 0;
      this.woodLeft--;
    }
    if (this.woodLeft === 0) this.fall(fromLeft);
    else this.drawNotch(fromLeft);
    return done;
  }

  /** The bite in the trunk: pale wood with a black outline, deeper with every bite. */
  private drawNotch(fromLeft: boolean) {
    const s = this.img.scaleX;
    const bitten = (GNAW.woodPerTree - this.woodLeft + this.progress) / GNAW.woodPerTree;
    const side = fromLeft ? -1 : 1;
    const edge = this.trunkX + side * TRUNK.halfWidth * s;
    const depth = side * bitten * TRUNK.halfWidth * 1.8 * s;
    const y = this.img.y - (this.img.height - TRUNK.cutY) * s;
    const half = (6 + 12 * bitten) * s;
    this.gfx.clear().fillStyle(0xe8c48a).fillTriangle(edge, y - half, edge, y + half, edge - depth, y);
    this.gfx.lineStyle(2.5, 0x000000).lineBetween(edge, y - half, edge - depth, y).lineBetween(edge, y + half, edge - depth, y);
  }

  private fall(fromLeft: boolean) {
    const { img, scene } = this;
    const s = img.scaleX;
    const cutY = img.y - (img.height - TRUNK.cutY) * s;

    // The top tips away from the beaver, around the cut.
    const top = scene.add
      .image(this.trunkX, cutY, 'tree')
      .setScale(s)
      .setFlipX(img.flipX)
      .setDepth(img.depth)
      .setCrop(0, 0, img.width, TRUNK.cutY)
      .setOrigin(0.5 + (TRUNK.offsetX / img.width) * (img.flipX ? -1 : 1), TRUNK.cutY / img.height);
    scene.tweens.add({ targets: top, angle: fromLeft ? 85 : -85, duration: 700, ease: 'Quad.easeIn' });
    scene.tweens.add({ targets: top, alpha: 0, delay: 700, duration: 500, onComplete: () => top.destroy() });

    // The stump: the bottom of the art with a pale cut face.
    img.setCrop(0, TRUNK.cutY, img.width, img.height - TRUNK.cutY);
    const w = TRUNK.halfWidth * 2 * s;
    this.gfx.clear().fillStyle(0xe8c48a).fillEllipse(this.trunkX, cutY, w + 8, 12 * s);
    this.gfx.lineStyle(2.5, 0x000000).strokeEllipse(this.trunkX, cutY, w + 8, 12 * s);
  }
}
