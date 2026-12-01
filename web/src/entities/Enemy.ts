import Phaser from 'phaser';
import { ENEMY, HOOK, SHURIKEN, type EnemyKind } from '../config';
import { applyFacing, flashHit, knockback, placeFeetAt, turn, type BodyBox } from './common';

// Hitbox inside the 107x110 enemy frame (torso + head, without tail and hood tip), right-facing.
export const BODY: BodyBox = { width: 46, height: 92, offsetX: 42, offsetY: 17 };

export type ThrowRequest = { fromX: number; fromY: number; targetX: number; targetY: number };

/**
 * Ninja beaver enemy. Patrols between two x positions, turns at walls, and when the player is
 * within sight stops, faces them and throws shurikens at an interval. A red dot above the head
 * warns ENEMY.telegraphMs before every throw. There is only one pose per enemy in the art, so
 * walking is a waddle (rotation wobble).
 */
export class Enemy extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;

  readonly kind: EnemyKind;
  hp: number;
  dead = false;
  private facingLeft = false;
  private dir: 1 | -1 = -1;
  private hurtMs = 0;
  private pullMs = 0; // time left being dragged by the hook
  private stunMs = 0; // dazed afterwards
  private nextThrowAt = 0;
  private sawPlayer = false;
  private waddle = Math.random() * 1000;
  private windupSince: number | null = null; // when the current throw warning started
  private readonly tell: Phaser.GameObjects.Arc;

  constructor(
    scene: Phaser.Scene,
    kind: EnemyKind,
    private readonly patrol: [number, number],
  ) {
    super(scene, 0, 0, ENEMY.kinds[kind].texture);
    this.kind = kind;
    this.hp = ENEMY.kinds[kind].hp;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.tell = scene.add.circle(0, 0, 7, 0xff2020).setStrokeStyle(2, 0x000000).setDepth(7).setVisible(false);
    scene.tweens.add({ targets: this.tell, scale: { from: 0.8, to: 1.25 }, duration: 160, yoyo: true, repeat: -1 });
    this.once(Phaser.GameObjects.Events.DESTROY, () => this.tell.destroy());
  }

  /** Call after adding to a physics group (groups reset body settings when adding). */
  setup(feetX: number, feetY: number) {
    this.body.setSize(BODY.width, BODY.height, false);
    this.body.setCollideWorldBounds(true);
    this.facingLeft = true;
    applyFacing(this, BODY, true);
    placeFeetAt(this, BODY, true, feetX, feetY);
    return this;
  }

  get stats() {
    return ENEMY.kinds[this.kind];
  }

  /** Takes damage. Returns true if this hit killed it. */
  hurt(fromX: number, damage = 1): boolean {
    if (this.dead) return false;
    this.hp -= damage;
    flashHit(this);
    knockback(this, fromX, ENEMY.knockback);
    this.hurtMs = ENEMY.hurtMs;
    // Getting hit from behind makes it turn around and notice you.
    this.face(fromX < this.body.center.x);
    if (this.hp <= 0) {
      this.die();
      return true;
    }
    return false;
  }

  /** Being dragged or dazed: harmless to touch and unable to act. */
  get helpless() {
    return this.pullMs > 0 || this.stunMs > 0;
  }

  startPull() {
    this.pullMs = HOOK.enemyPullMs;
    this.windupSince = null;
    this.body.setAllowGravity(false);
  }

  /** Dragged toward a point. Returns false when it has arrived or the time is up. */
  pullToward(x: number, y: number): boolean {
    const c = this.body.center;
    const dist = Phaser.Math.Distance.Between(c.x, c.y, x, y);
    if (this.pullMs <= 0 || dist < HOOK.enemyStopDistance) return false;
    this.body.setVelocity(((x - c.x) / dist) * HOOK.enemyPullSpeed, ((y - c.y) / dist) * HOOK.enemyPullSpeed);
    return true;
  }

  endPull() {
    this.pullMs = 0;
    this.stunMs = HOOK.enemyStunMs;
    this.body.setAllowGravity(true);
    this.body.setVelocity(0, 0);
  }

  private die() {
    this.dead = true;
    this.body.setAllowGravity(true);
    this.body.setVelocityX(0);
    // Fall through platforms and out of the level.
    this.body.checkCollision.none = true;
    this.body.setCollideWorldBounds(false);
    this.body.setVelocityY(-250);
    this.setTint(0x888888);
    this.scene.tweens.add({ targets: this, angle: this.facingLeft ? -180 : 180, alpha: 0, duration: 900 });
    this.scene.time.delayedCall(900, () => this.destroy());
  }

  /**
   * AI step. Returns a throw request when the enemy throws this frame (the scene owns the pool).
   * `target` is the player's hitbox centre, or null when there is nothing to attack.
   */
  step(time: number, deltaMs: number, target: Phaser.Math.Vector2 | null): ThrowRequest | null {
    const result = this.think(time, deltaMs, target);
    this.tell.setVisible(this.windupSince !== null).setPosition(this.body.center.x, this.body.top - 14);
    return result;
  }

  private think(time: number, deltaMs: number, target: Phaser.Math.Vector2 | null): ThrowRequest | null {
    if (this.dead) {
      this.windupSince = null;
      return null;
    }
    this.hurtMs = Math.max(0, this.hurtMs - deltaMs);
    this.pullMs = Math.max(0, this.pullMs - deltaMs);
    if (this.pullMs > 0) return null;
    this.stunMs = Math.max(0, this.stunMs - deltaMs);
    if (this.stunMs > 0) {
      if (this.hurtMs === 0) this.body.setVelocityX(0);
      return null;
    }
    if (this.hurtMs > 0) {
      this.windupSince = null; // getting hit interrupts the throw; the warning starts over
      return null;
    }

    const c = this.body.center;
    const sees = target !== null && Math.abs(target.x - c.x) < ENEMY.sightX && Math.abs(target.y - c.y) < ENEMY.sightY;

    if (sees) {
      this.body.setVelocityX(0);
      this.setAngle(0);
      this.face(target.x < c.x);
      if (!this.sawPlayer) {
        this.sawPlayer = true;
        this.nextThrowAt = time + ENEMY.reactionMs;
      }
      // Show the warning, and throw only once it has been visible for the full telegraph time.
      if (this.windupSince === null && time >= this.nextThrowAt - ENEMY.telegraphMs) this.windupSince = time;
      if (this.windupSince !== null && time - this.windupSince >= ENEMY.telegraphMs) {
        this.windupSince = null;
        this.nextThrowAt = time + this.stats.throwIntervalMs * Phaser.Math.FloatBetween(0.8, 1.2);
        this.throwPose();
        return this.aimAt(target);
      }
      return null;
    }

    this.sawPlayer = false;
    this.windupSince = null;
    // Patrol: walk to one end of the patrol range, turn, walk back. Walls also turn it around.
    const [minX, maxX] = this.patrol;
    if ((this.dir < 0 && (c.x <= minX || this.body.blocked.left)) || (this.dir > 0 && (c.x >= maxX || this.body.blocked.right))) {
      this.dir = this.dir > 0 ? -1 : 1;
    }
    this.face(this.dir < 0);
    this.body.setVelocityX(this.dir * this.stats.walkSpeed);
    this.waddle += deltaMs;
    this.setAngle(Math.sin(this.waddle * 0.012) * 5);
    return null;
  }

  /** Aims a lob that compensates for the shuriken's gravity, so it arrives near the target. */
  private aimAt(target: Phaser.Math.Vector2): ThrowRequest {
    const c = this.body.center;
    const fromX = c.x + (this.facingLeft ? -30 : 30);
    const fromY = c.y + 5;
    const flightTime = Phaser.Math.Distance.Between(fromX, fromY, target.x, target.y) / ENEMY.shurikenSpeed;
    const drop = 0.5 * SHURIKEN.gravity * flightTime * flightTime;
    return { fromX, fromY, targetX: target.x, targetY: target.y - drop };
  }

  private throwPose() {
    // Quick lean into the throw (rotation only; the hitbox is unaffected).
    this.scene.tweens.add({ targets: this, angle: this.facingLeft ? -12 : 12, duration: 80, yoyo: true });
  }

  private face(left: boolean) {
    if (left === this.facingLeft) return;
    this.facingLeft = left;
    turn(this, BODY, left);
  }
}
