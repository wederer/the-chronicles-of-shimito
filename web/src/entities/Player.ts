import Phaser from 'phaser';
import { DASH, HOOK, PHYSICS, PLAYER, SWIM, SWORD } from '../config';
import { applyFacing, flashHit, knockback, placeFeetAt, turn, type BodyBox } from './common';

/**
 * waterY: the surface of the water the beaver's centre is in, or null. up: swims up without the
 * leap that `jump` does at the surface (the touch stick; on the keyboard, up is also jump).
 */
export type PlayerInput = { left: boolean; right: boolean; jump: boolean; up: boolean; down: boolean; gnaw?: boolean; waterY: number | null };

// Hitbox inside the 191x137 hi-res frame (torso + head, without tail and headband ends),
// for the right-facing art. When facing left the art is mirrored, so the offset is mirrored too.
export const BODY: BodyBox = { width: 50, height: 95, offsetX: 52, offsetY: 42 };
// The dash frames share the 191x137 canvas, with the torso at the hitbox centre (see
// prepare-assets.sh). The dash effect sprite rotates around that point.
const DASH_PIVOT = { x: (BODY.offsetX + BODY.width / 2) / 191, y: (BODY.offsetY + BODY.height / 2) / 137 };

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
  private dashDir = new Phaser.Math.Vector2(1, 0); // unit vector of the current or last dash
  private airDashUsed = false;
  /** Hanging on the grappling hook: a rope of fixed length, or being reeled in. */
  rope: { x: number; y: number; length: number; reeling: boolean } | null = null;
  private reelBlockedMs = 0;
  private wasInWater = false;
  private flung = false; // keeps speed gained on the rope until landing
  // The dash art is a horizontal streak; for up/down/diagonal dashes it is drawn rotated by a
  // separate sprite, so the player's own sprite (and its hitbox offsets) never rotate.
  private readonly dashFx: Phaser.GameObjects.Sprite;

  constructor(scene: Phaser.Scene, feetX: number, feetY: number) {
    super(scene, 0, 0, 'biber-walk2');
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.body.setSize(BODY.width, BODY.height, false);
    this.body.setMaxVelocityY(PLAYER.maxFallSpeed);
    applyFacing(this, BODY, this.facingLeft);
    this.placeFeetAt(feetX, feetY);

    this.dashFx = scene.add.sprite(0, 0, 'dash1').setOrigin(DASH_PIVOT.x, DASH_PIVOT.y).setVisible(false);
    // Position the effect after physics has moved the body this frame, so it never lags behind.
    const sync = () => this.syncDashFx();
    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, sync);
    this.once(Phaser.GameObjects.Events.DESTROY, () => {
      scene.events.off(Phaser.Scenes.Events.POST_UPDATE, sync);
      this.dashFx.destroy();
    });
  }

  /** Moves the sprite so the hitbox stands with its bottom centre at (x, y). */
  placeFeetAt(x: number, y: number) {
    placeFeetAt(this, BODY, this.facingLeft, x, y);
    this.releaseRope();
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

  /** Unit vector of the current or last dash. */
  get dashDirection(): Readonly<Phaser.Math.Vector2> {
    return this.dashDir;
  }

  get slashing() {
    return this.slashMs > 0;
  }

  /** 0 right after dashing → 1 when the dash is ready again. */
  get dashReadiness() {
    return Math.max(0, 1 - this.dashCooldownMs / (DASH.durationMs + DASH.cooldownMs));
  }

  /** 0 right after slashing → 1 when the sword is ready again. */
  get slashReadiness() {
    return Math.max(0, 1 - this.slashCooldownMs / (SWORD.durationMs + SWORD.cooldownMs));
  }

  get busy() {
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

  /**
   * Dashes in the held direction (x/y each -1, 0 or 1; 8 directions). With no direction held it
   * dashes the way the beaver faces; on the ground a downward component is ignored. One dash per
   * time in the air (a dash that goes up counts as that). Returns false if not possible.
   */
  startDash(x: number, y: number): boolean {
    if (this.busy || this.dashCooldownMs > 0 || this.airDashUsed) return false;
    if (this.onGround && y > 0) y = 0;
    if (x === 0 && y === 0) x = this.facingLeft ? -1 : 1;
    this.releaseRope();
    this.dashDir.set(x, y).normalize();
    if (x !== 0) this.setFacing(x < 0);
    this.dashMs = DASH.durationMs;
    this.dashCooldownMs = DASH.durationMs + DASH.cooldownMs;
    if (!this.onGround || y < 0) this.airDashUsed = true;
    this.attackId++;
    // A dash cancels the jump in progress; jumping again needs a fresh press after the dash.
    this.jumping = false;
    this.coyoteMs = 0;
    this.jumpBufferMs = 0;
    this.jumpWasDown = true;
    this.body.setAllowGravity(false);
    this.body.setVelocity(this.dashDir.x * DASH.speed, this.dashDir.y * DASH.speed);

    this.anims.stop();
    this.setVisible(false);
    this.dashFx
      .setVisible(true)
      .setFlipX(this.facingLeft)
      // The art points right (left when flipped); rotate it onto the dash direction.
      .setRotation(Math.atan2(this.dashDir.y, this.dashDir.x) - (this.facingLeft ? Math.PI : 0))
      .play('biber-dash');
    this.syncDashFx();
    return true;
  }

  attachRope(x: number, y: number) {
    const c = this.body.center;
    this.rope = { x, y, length: Phaser.Math.Distance.Between(c.x, c.y, x, y), reeling: false };
    this.reelBlockedMs = 0;
    this.jumping = false; // releasing the jump key must not cut the swing short
  }

  releaseRope() {
    if (!this.rope) return;
    this.rope = null;
    this.flung = true;
    this.airDashUsed = false;
    this.body.setAllowGravity(true);
  }

  /**
   * The rope: taut, it only lets the beaver move on a circle around the hook (the swing); while
   * reeling it accelerates the beaver toward the hook.
   */
  private applyRope(dir: number, deltaMs: number) {
    const rope = this.rope!;
    const dt = deltaMs / 1000;
    const c = this.body.center;
    const out = new Phaser.Math.Vector2(c.x - rope.x, c.y - rope.y);
    const dist = out.length();
    out.normalize();
    const v = this.body.velocity;

    if (rope.reeling) {
      const b = this.body.blocked;
      this.reelBlockedMs = b.up || b.left || b.right ? this.reelBlockedMs + deltaMs : 0;
      this.body.setAllowGravity(false);
      const accel = HOOK.reelSpeed / (HOOK.reelAccelMs / 1000);
      v.x = approach(v.x, -out.x * HOOK.reelSpeed, accel * dt);
      v.y = approach(v.y, -out.y * HOOK.reelSpeed, accel * dt);
      if (dist < HOOK.arriveDistance || this.reelBlockedMs > HOOK.blockedMs) this.releaseRope();
      return;
    }
    if (dir !== 0 && !this.onGround) {
      // Push along the circle, in the held direction.
      const tx = -out.y;
      const ty = out.x;
      const sign = Math.sign(tx) === dir ? 1 : -1;
      v.x += tx * sign * HOOK.swingAccel * dt;
      v.y += ty * sign * HOOK.swingAccel * dt;
    }
    if (dist >= rope.length) {
      const outward = v.x * out.x + v.y * out.y;
      const correction = Math.min((dist - rope.length) / dt, 200); // ease back onto the circle
      const remove = Math.max(outward, 0) + correction;
      v.x -= out.x * remove;
      v.y -= out.y * remove;
    }
  }

  private endDash() {
    this.dashMs = 0;
    this.body.setAllowGravity(true);
    this.invulnerableMs = Math.max(this.invulnerableMs, DASH.graceMs);
    // Leave the dash at running speed (and a little vertical speed) rather than stopping dead.
    this.body.setVelocity(this.dashDir.x * PLAYER.maxRunSpeed, this.dashDir.y * DASH.exitVerticalSpeed);
    this.dashFx.stop().setVisible(false);
    this.setVisible(true);
  }

  private syncDashFx() {
    if (this.dashFx.visible) this.dashFx.setPosition(this.body.center.x, this.body.center.y);
  }

  /** Takes damage unless invulnerable. Returns true if the hit landed. */
  hurt(fromX: number, damage = 1): boolean {
    if (this.invulnerable) return false;
    this.releaseRope();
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

  /** Fell out of the level: costs a heart even while invulnerable. Returns true if it was the last. */
  fallOut(): boolean {
    this.releaseRope();
    this.hp = Math.max(0, this.hp - 1);
    flashHit(this);
    if (this.hp === 0) this.die();
    else this.invulnerableMs = PLAYER.invulnerableMs;
    return this.dead;
  }

  private die() {
    this.dead = true;
    this.anims.stop();
    this.setTexture('biber-walk2').setAlpha(1);
    this.scene.tweens.add({ targets: this, angle: this.facingLeft ? 90 : -90, duration: 400, ease: 'Quad.easeIn' });
    this.scene.time.delayedCall(400, () => this.setTint(0x777777));
  }

  /** Returns 'jump' / 'land' / 'splash' when those events happen this frame (the scene plays the sounds). */
  step(input: PlayerInput, deltaMs: number): 'jump' | 'land' | 'splash' | null {
    const dt = deltaMs / 1000;
    const body = this.body;
    body.setMaxVelocityY(PLAYER.maxFallSpeed); // the settings menu can change it
    const onGround = this.onGround;
    let event: 'jump' | 'land' | 'splash' | null = null;
    const { waterY } = input;
    const inWater = waterY !== null;
    if (inWater && !this.wasInWater) event = 'splash';
    this.wasInWater = inWater;
    if (inWater) {
      this.airDashUsed = false;
      this.flung = false;
    }
    this.faceLockMs = Math.max(0, this.faceLockMs - deltaMs);
    this.hurtMs = Math.max(0, this.hurtMs - deltaMs);
    this.invulnerableMs = Math.max(0, this.invulnerableMs - deltaMs);
    this.slashMs = Math.max(0, this.slashMs - deltaMs);
    this.slashCooldownMs = Math.max(0, this.slashCooldownMs - deltaMs);
    this.dashCooldownMs = Math.max(0, this.dashCooldownMs - deltaMs);
    if (onGround) this.airDashUsed = false;
    if (onGround) this.flung = false;
    if (!this.dead) this.setAlpha(this.invulnerableMs > 0 && Math.floor(this.invulnerableMs / 80) % 2 ? 0.3 : 1);

    // --- Dash: fixed velocity, no gravity, until it runs out or runs into something. ---
    if (this.dashing) {
      this.dashMs = Math.max(0, this.dashMs - deltaMs);
      const d = this.dashDir;
      const b = body.blocked;
      const hit = (d.x > 0 && b.right) || (d.x < 0 && b.left) || (d.y < 0 && b.up) || (d.y > 0 && b.down);
      if (this.dashMs === 0 || hit || this.dead) this.endDash();
      else body.setVelocity(d.x * DASH.speed, d.y * DASH.speed);
      this.wasOnGround = onGround;
      return null;
    }

    const canTurn = this.faceLockMs === 0 && !this.slashing;
    const jumpHeld = input.jump;
    const jumpPressed = jumpHeld && !this.jumpWasDown;
    this.jumpWasDown = jumpHeld;
    // While dead, knocked back or slashing, ignore input; deceleration still applies.
    const locked = this.dead || this.hurtMs > 0 || this.slashing || !!input.gnaw;
    const dir = locked ? 0 : (input.right ? 1 : 0) - (input.left ? 1 : 0);

    // --- Horizontal: move toward the target speed with separate accel / turn / stop rates. ---
    let vx = body.velocity.x;
    const swimming = inWater && !this.rope;
    const swinging = this.rope !== null && (!onGround || this.rope.reeling);
    const keepFling = this.flung && Math.abs(vx) > PLAYER.maxRunSpeed && dir !== -Math.sign(vx);
    if (swimming && !onGround) {
      vx = approach(vx, dir * SWIM.speed, SWIM.accel * dt);
      if (dir !== 0 && canTurn) this.setFacing(dir < 0);
    } else if (swinging) {
      if (dir !== 0 && canTurn) this.setFacing(dir < 0);
    } else if (keepFling) {
      vx = approach(vx, Math.sign(vx) * PLAYER.maxRunSpeed, HOOK.flingDecel * dt);
    } else if (dir !== 0) {
      const turning = vx !== 0 && Math.sign(vx) !== dir;
      const accel = turning ? PLAYER.turnAccel : onGround ? PLAYER.groundAccel : PLAYER.airAccel;
      vx = approach(vx, dir * PLAYER.maxRunSpeed, accel * dt);
      if (canTurn) this.setFacing(dir < 0);
    } else {
      vx = approach(vx, 0, (onGround ? PLAYER.groundDecel : PLAYER.airDecel) * dt);
    }
    body.setVelocityX(vx);

    // In the air, a jump press lets go of the rope.
    if (swinging && jumpPressed && !locked) {
      this.releaseRope();
      if (body.velocity.y < 0) event = 'jump';
    }
    if (this.rope) this.applyRope(dir, deltaMs);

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
    if (swimming) this.swim(waterY, input, locked, jumpPressed, dt);
    else if (!this.rope) body.setAllowGravity(true);
    body.setGravityY(body.velocity.y > 0 && !swinging && !swimming ? PHYSICS.gravity * (PLAYER.fallGravityFactor - 1) : 0);

    if (onGround && !this.wasOnGround && event === null) event = 'land';
    this.wasOnGround = onGround;

    if (input.gnaw && !this.dead) {
      this.anims.play('biber-walk', true); // the head bobs: the closest art there is to gnawing
      this.anims.timeScale = 0.6;
    } else if (!this.dead && !this.slashing) this.updateAnimation(onGround || swimming);
    return event;
  }

  /** Vertical movement in water: float, swim up or down, or leap out at the surface. */
  private swim(waterY: number, input: PlayerInput, locked: boolean, jumpPressed: boolean, dt: number) {
    const body = this.body;
    body.setAllowGravity(false);
    if (this.jumping && body.velocity.y < -SWIM.speed) return; // still rising from a jump or leap
    if (jumpPressed && !locked && body.top < waterY + SWIM.surfaceDepth) {
      body.setVelocityY(-SWIM.leapSpeed);
      this.jumping = true;
      return;
    }
    const up = !locked && (input.jump || input.up);
    const down = !locked && input.down;
    const atSurface = body.center.y < waterY + 12; // floats with the head out, without bobbing out
    const target = down ? SWIM.speed : atSurface ? 0 : up ? -SWIM.speed : -SWIM.floatSpeed;
    body.setVelocityY(approach(body.velocity.y, target, SWIM.accel * 2 * dt));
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
