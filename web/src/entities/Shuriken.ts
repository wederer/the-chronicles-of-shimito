import Phaser from 'phaser';
import { PHYSICS, SHURIKEN } from '../config';

/**
 * A thrown shuriken. Instances live in a pooled physics group (see GameScene) and are reused:
 * `throwAt` activates one, and `release` returns it to the pool.
 * Flight follows the Java Shuriken class: constant speed toward the target, light gravity.
 */
export class Shuriken extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;

  private spin = 0;
  private stuckFor = 0; // ms since it stuck into a platform, -1 while flying
  // Flight direction from the last frame. The collider zeroes the velocity component into the
  // surface before `stick` runs, so the current velocity no longer points into the wall.
  private flightDir = new Phaser.Math.Vector2();

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, 'shuriken');
    this.setScale(SHURIKEN.scale);
  }

  throwAt(fromX: number, fromY: number, targetX: number, targetY: number, speed = SHURIKEN.speed) {
    this.enableBody(true, fromX, fromY, true, true);
    this.body.setCircle(this.width / 2);
    this.body.debugShowBody = true;
    this.body.setAllowGravity(true);
    // Arcade adds body gravity to world gravity; this yields the shuriken's own lighter gravity.
    this.body.setGravityY(SHURIKEN.gravity - PHYSICS.gravity);
    const angle = Phaser.Math.Angle.Between(fromX, fromY, targetX, targetY);
    this.scene.physics.velocityFromRotation(angle, speed, this.body.velocity);
    this.flightDir.setToPolar(angle);
    this.spin = Math.sign(Math.cos(angle) || 1) * SHURIKEN.spinSpeed;
    this.setRotation(Math.random() * Math.PI);
    this.setAlpha(1);
    this.stuckFor = -1;
  }

  /** Called by the platform collider: the shuriken embeds itself where it hit. */
  stick() {
    if (this.stuckFor >= 0) return;
    // This runs inside the physics step, before the sprite is synced to its body, so place it
    // from the body. Push it a little along its travel so it looks embedded in the surface.
    const body = this.body;
    const v = this.flightDir;
    const cx = body.x + body.halfWidth;
    const cy = body.y + body.halfHeight;
    this.stuckFor = 0;
    this.spin = 0;
    body.stop();
    body.enable = false;
    body.debugShowBody = false; // Arcade still draws debug outlines of disabled bodies
    this.setPosition(cx + v.x * SHURIKEN.embedPx, cy + v.y * SHURIKEN.embedPx);
  }

  get isFlying() {
    return this.active && this.stuckFor < 0;
  }

  release() {
    this.disableBody(true, true);
    this.body.debugShowBody = false;
  }

  preUpdate(time: number, delta: number) {
    super.preUpdate(time, delta);
    if (!this.active) return;

    if (this.stuckFor >= 0) {
      this.stuckFor += delta;
      const fadeStart = SHURIKEN.stuckLifetimeMs - SHURIKEN.fadeMs;
      if (this.stuckFor > fadeStart) this.setAlpha(1 - (this.stuckFor - fadeStart) / SHURIKEN.fadeMs);
      if (this.stuckFor >= SHURIKEN.stuckLifetimeMs) this.release();
      return;
    }

    this.rotation += this.spin * (delta / 1000);
    this.flightDir.copy(this.body.velocity).normalize();
    const bounds = this.scene.physics.world.bounds;
    if (this.y > bounds.bottom + 50 || this.x < bounds.x - 50 || this.x > bounds.right + 50) this.release();
  }
}
