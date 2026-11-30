import Phaser from 'phaser';
import { DASH, PHYSICS, PLAYER, SWORD } from '../config';
import { applyFacing, flashHit, knockback, placeFeetAt, turn, type BodyBox } from './common';

export type PlayerInput = { left: boolean; right: boolean; jump: boolean };

// Hitbox inside the 191x137 hi-res frame (torso + head, without tail and headband ends),
// for the right-facing art. When facing left the art is mirrored, so the offset is mirrored too.
const BODY: BodyBox = { width: 50, height: 95, offsetX: 52, offsetY: 42 };

/**
 * The beaver. Movement started as a port of the Java PhysicsThread and is now tuned to be snappy:
 * quick acceleration and stopping, near-instant turnaround, a variable jump (release early for a
 * short hop), faster falling, coyote time and jump buffering. Also health, knockback, death, the
 * sword slash and the dash.
 */
export class Player extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;

  facingLeft = false;
  private jumping = false; // rising from a jump, jump key still held
  private coyoteMs = 0; // time left to jump after leaving the ground
  private jumpBufferMs = 0; // a recent jump press waiting for the ground
  private jumpWasDown = true; // a jump needs a fresh press (Space also starts the game)
  private wasOnGround = false;
  private faceLockMs = 0; // while > 0, movement input does not turn the beaver (after a throw)
  hp = PLAYER.maxHp;
  dead = false;
  private hurtMs = 0; // knocked back, no control
  private invulnerableMs = 0;

  /** Increments with every slash or dash, so the scene can hit each enemy once per attack. */
  attackId = 0;
  private slashMs = 0; // time left in the current slash
  private slashCooldownMs = 0;
  private dashMs = 0; // time left in the current dash
  private dashCooldownMs = 0;
  private dashDir: 1 | -1 = 1;
  private airDashUsed = false;

  constructor(scene: Phaser.Scene, feetX: number, feetY: number) {
    super(scene, 0, 0, 'biber-walk2');
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.body.setSize(BODY.width, BODY.height, false);
    this.body.setMaxVelocityY(PLAYER.maxFallSpeed);
    applyFacing(this, BODY, this.facingLeft);
    this.placeFeetAt(feetX, feetY);
  }

  /** Moves the sprite so the hitbox stands with its bottom centre at (x, y). */
  placeFeetAt(x: number, y: number) {
    placeFeetAt(this, BODY, this.facingLeft, x, y);
    this.jumping = false;
    this.wasOnGround = true; // spawn points are on the ground: no landing sound on (re)spawn
  }

  get onGround() {
    return this.body.blocked.down || this.body.touching.down;
  }

  get invulnerable() {
    return this.invulnerableMs > 0 || this.dead || this.dashing;
  }

  get dashing() {
    return this.dashMs > 0;
  }

  /** Direction of the current or last dash. */
  get dashDirection() {
    return this.dashDir;
  }

  get slashing() {
    return this.slashMs > 0;
  }

  /** 0 right after dashing → 1 when the dash is ready again. */
  get dashReadiness() {
    return 1 - this.dashCooldownMs / (DASH.durationMs + DASH.cooldownMs);
  }

  /** 0 right after slashing → 1 when the sword is ready again. */
  get slashReadiness() {
    return 1 - this.slashCooldownMs / (SWORD.durationMs + SWORD.cooldownMs);
  }

  private get busy() {
    return this.dead || this.hurtMs > 0 || this.slashing || this.dashing;
  }

  /** Starts a sword slash, optionally turning toward a world x first. Returns false if not possible. */
  startSlash(towardX?: number): boolean {
    if (this.busy || this.slashCooldownMs > 0) return false;
    if (towardX !== undefined) this.setFacing(towardX < this.body.center.x);
    this.slashMs = SWORD.durationMs;
    this.slashCooldownMs = SWORD.durationMs + SWORD.cooldownMs;
    this.attackId++;
    this.jumping = false;
    this.anims.timeScale = 1;
    this.play('biber-slash');
    return true;
  }

  /** The sword's damage area while the arc is out, else null. */
  slashHitbox(): Phaser.Geom.Rectangle | null {
    if (!this.slashing || SWORD.durationMs - this.slashMs > SWORD.activeMs) return null;
    const c = this.body.center;
    const r = SWORD.reach;
    const x = this.facingLeft ? c.x - r.x - r.width : c.x + r.x;
    return new Phaser.Geom.Rectangle(x, c.y + r.y, r.width, r.height);
  }

  /** Dashes in `dir` (or the facing direction when 0). One dash per jump. Returns false if not possible. */
  startDash(dir: -1 | 0 | 1): boolean {
    if (this.busy || this.dashCooldownMs > 0 || this.airDashUsed) return false;
    this.dashDir = dir === 0 ? (this.facingLeft ? -1 : 1) : dir;
    this.setFacing(this.dashDir < 0);
    this.dashMs = DASH.durationMs;
    this.dashCooldownMs = DASH.durationMs + DASH.cooldownMs;
    if (!this.onGround) this.airDashUsed = true;
    this.attackId++;
    this.jumping = false;
    this.body.setAllowGravity(false);
    this.body.setVelocity(this.dashDir * DASH.speed, 0);
    this.anims.timeScale = 1;
    this.play('biber-dash');
    return true;
  }

  private endDash() {
    this.dashMs = 0;
    this.body.setAllowGravity(true);
    this.invulnerableMs = Math.max(this.invulnerableMs, DASH.graceMs);
    // Leave the dash at full running speed rather than stopping dead.
    this.body.setVelocityX(this.dashDir * PLAYER.maxRunSpeed);
  }

  /** Takes damage unless invulnerable. Returns true if the hit landed. */
  hurt(fromX: number, damage = 1): boolean {
    if (this.invulnerable) return false;
    this.hp = Math.max(0, this.hp - damage);
    this.jumping = false;
    flashHit(this);
    knockback(this, fromX, PLAYER.knockback);
    if (this.hp === 0) {
      this.die();
    } else {
      this.hurtMs = PLAYER.hurtMs;
      this.invulnerableMs = PLAYER.invulnerableMs;
    }
    return true;
  }

  private die() {
    this.dead = true;
    this.anims.stop();
    this.setTexture('biber-walk2').setAlpha(1);
    this.scene.tweens.add({ targets: this, angle: this.facingLeft ? 90 : -90, duration: 400, ease: 'Quad.easeIn' });
    this.scene.time.delayedCall(400, () => this.setTint(0x777777));
  }

  /** Returns 'jump' / 'land' when those events happen this frame (the scene plays the sounds). */
  step(input: PlayerInput, deltaMs: number): 'jump' | 'land' | null {
    const dt = deltaMs / 1000;
    const body = this.body;
    const onGround = this.onGround;
    let event: 'jump' | 'land' | null = null;
    this.faceLockMs = Math.max(0, this.faceLockMs - deltaMs);
    this.hurtMs = Math.max(0, this.hurtMs - deltaMs);
    this.invulnerableMs = Math.max(0, this.invulnerableMs - deltaMs);
    this.slashMs = Math.max(0, this.slashMs - deltaMs);
    this.slashCooldownMs = Math.max(0, this.slashCooldownMs - deltaMs);
    this.dashCooldownMs = Math.max(0, this.dashCooldownMs - deltaMs);
    if (onGround) this.airDashUsed = false;
    if (!this.dead) this.setAlpha(this.invulnerableMs > 0 && Math.floor(this.invulnerableMs / 80) % 2 ? 0.3 : 1);

    // --- Dash: fixed horizontal speed, no gravity, until it runs out or hits a wall. ---
    if (this.dashing) {
      this.dashMs = Math.max(0, this.dashMs - deltaMs);
      const hitWall = this.dashDir > 0 ? body.blocked.right : body.blocked.left;
      if (this.dashMs === 0 || hitWall || this.dead) this.endDash();
      else body.setVelocity(this.dashDir * DASH.speed, 0);
      this.wasOnGround = onGround;
      return null;
    }

    const canTurn = this.faceLockMs === 0 && !this.slashing;
    const jumpHeld = input.jump;
    const jumpPressed = jumpHeld && !this.jumpWasDown;
    this.jumpWasDown = jumpHeld;
    // While dead, knocked back or slashing, ignore input; deceleration still applies.
    const locked = this.dead || this.hurtMs > 0 || this.slashing;
    const dir = locked ? 0 : (input.right ? 1 : 0) - (input.left ? 1 : 0);

    // --- Horizontal: move toward the target speed with separate accel / turn / stop rates. ---
    let vx = body.velocity.x;
    if (dir !== 0) {
      const turning = vx !== 0 && Math.sign(vx) !== dir;
      const accel = turning ? PLAYER.turnAccel : onGround ? PLAYER.groundAccel : PLAYER.airAccel;
      vx = approach(vx, dir * PLAYER.maxRunSpeed, accel * dt);
      if (canTurn) this.setFacing(dir < 0);
    } else {
      vx = approach(vx, 0, (onGround ? PLAYER.groundDecel : PLAYER.airDecel) * dt);
    }
    body.setVelocityX(vx);

    // --- Jump: coyote time + input buffer, fixed launch speed, cut short when released. ---
    this.coyoteMs = onGround ? PLAYER.coyoteMs : Math.max(0, this.coyoteMs - deltaMs);
    this.jumpBufferMs = jumpPressed && !locked ? PLAYER.jumpBufferMs : Math.max(0, this.jumpBufferMs - deltaMs);
    if (this.jumpBufferMs > 0 && this.coyoteMs > 0 && !locked) {
      body.setVelocityY(-PLAYER.jumpSpeed);
      this.jumping = true;
      this.jumpBufferMs = 0;
      this.coyoteMs = 0;
      event = 'jump';
    }
    if (this.jumping && (body.velocity.y >= 0 || body.blocked.up)) this.jumping = false;
    if (this.jumping && !jumpHeld) {
      body.setVelocityY(body.velocity.y * PLAYER.jumpCutFactor); // short hop
      this.jumping = false;
    }
    // Fall faster than rising (extra gravity on top of the world's while moving down).
    body.setGravityY(body.velocity.y > 0 ? PHYSICS.gravity * (PLAYER.fallGravityFactor - 1) : 0);

    if (onGround && !this.wasOnGround && event === null) event = 'land';
    this.wasOnGround = onGround;

    if (!this.dead && !this.slashing) this.updateAnimation(onGround);
    return event;
  }

  private updateAnimation(onGround: boolean) {
    const { velocity, blocked } = this.body;
    const pushingWall = (velocity.x > 0 && blocked.right) || (velocity.x < 0 && blocked.left);
    const speed = pushingWall ? 0 : Math.abs(velocity.x);
    if (!onGround) {
      this.anims.stop();
      this.setTexture('biber-walk1'); // jump frame, as in the original
    } else if (speed > 10) {
      this.anims.play('biber-walk', true);
      // Original walk cycle advanced with distance travelled: ~13 frames/s at full speed.
      this.anims.timeScale = Phaser.Math.Clamp(speed / PLAYER.maxRunSpeed, 0.3, 1);
    } else {
      this.anims.stop();
      this.setTexture('biber-walk2'); // idle frame
    }
  }

  /** Turns toward a world x position and holds that facing for `lockMs` (used when throwing). */
  faceToward(worldX: number, lockMs: number) {
    this.setFacing(worldX < this.body.center.x);
    this.faceLockMs = lockMs;
  }

  /** World position of the paws, where thrown shurikens spawn. */
  handPosition(offset: { x: number; y: number }) {
    const c = this.body.center;
    return { x: c.x + (this.facingLeft ? -offset.x : offset.x), y: c.y + offset.y };
  }

  private setFacing(left: boolean) {
    if (left === this.facingLeft) return;
    this.facingLeft = left;
    turn(this, BODY, left);
  }
}

/** Moves `value` toward `target` by at most `maxDelta`. */
function approach(value: number, target: number, maxDelta: number) {
  return value < target ? Math.min(value + maxDelta, target) : Math.max(value - maxDelta, target);
}
