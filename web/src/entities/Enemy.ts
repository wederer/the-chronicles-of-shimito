import Phaser from 'phaser';
import { ENEMY, HOOK, SHURIKEN, type EnemyKind } from '../config';
import type { Link, Nav, Surface } from '../levels/nav';
import { applyFacing, flashHit, knockback, placeFeetAt, turn, type BodyBox } from './common';

// Hitbox inside the 107x110 enemy frame (torso + head, without tail and hood tip), right-facing.
export const BODY: BodyBox = { width: 46, height: 92, offsetX: 42, offsetY: 17 };

export type ThrowRequest = { kind: 'throw'; fromX: number; fromY: number; targetX: number; targetY: number };
export type EnemyAction = ThrowRequest | { kind: 'slash' };

/**
 * Ninja beaver enemy. Patrols between two x positions. When it sees the player, a black ninja
 * chases them and a purple one keeps its distance and throws shurikens (black throws only when
 * there is no way to the player). Both jump between platforms (levels/nav.ts). A red dot above the head
 * warns before every throw and sword attack. Up close it slashes, and it blocks shurikens that
 * come from the front with its sword. There is only one pose per enemy in the art, so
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
  private nav: Nav | null = null;
  private home: Surface | null = null;
  private memoryMs = 0; // time left looking for the player after losing sight
  private lastSeen = new Phaser.Math.Vector2();
  private jumpVx: number | null = null; // horizontal speed of the jump in progress
  private hopCooldownMs = 0;
  private swordWindupMs = 0; // counts up while the sword attack is being warned
  private swordCooldownMs = 0;
  private slashMs = 0; // time left in the slash
  private slashHit = false; // this slash already hit
  private blockCooldownMs = 0;
  private blockPoseMs = 0;
  private readonly swordGfx: Phaser.GameObjects.Graphics;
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
    this.swordGfx = scene.add.graphics().setDepth(1);
    this.once(Phaser.GameObjects.Events.DESTROY, () => {
      this.tell.destroy();
      this.swordGfx.destroy();
    });
  }

  /** Call after adding to a physics group (groups reset body settings when adding). */
  setup(feetX: number, feetY: number, nav: Nav) {
    this.nav = nav;
    this.home = nav.surfaceBelow(feetX, feetY);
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
    this.jumpVx = null;
    // Getting hit from behind makes it turn around and notice you.
    this.face(fromX < this.body.center.x);
    if (this.hp <= 0) {
      this.die();
      return true;
    }
    return false;
  }

  /**
   * Tries to block a shuriken flying with horizontal velocity `vx`. Works only against ones from
   * the front, when not busy, and not again within the cooldown.
   */
  tryBlock(vx: number): boolean {
    const fromFront = this.facingLeft ? vx > 0 : vx < 0;
    if (!fromFront || this.dead || this.helpless || this.hurtMs > 0 || this.slashMs > 0 || this.blockCooldownMs > 0) return false;
    this.blockCooldownMs = ENEMY.block.cooldownMs;
    this.blockPoseMs = ENEMY.block.poseMs;
    return true;
  }

  /** The sword's damage area while the slash is out and has not hit yet, else null. */
  slashHitbox(): Phaser.Geom.Rectangle | null {
    if (this.slashMs <= 0 || this.slashHit || this.dead) return null;
    const c = this.body.center;
    const { width, height } = ENEMY.sword.reach;
    return new Phaser.Geom.Rectangle(this.facingLeft ? c.x - width : c.x, c.y - height / 2, width, height);
  }

  markSlashHit() {
    this.slashHit = true;
  }

  /** The sword, drawn in code (the art has none): raised while warning or blocking, an arc in the slash. */
  private drawSword() {
    const g = this.swordGfx.clear();
    const blocking = this.blockPoseMs > 0;
    const winding = this.swordWindupMs > 0;
    if (this.dead || (!blocking && !winding && this.slashMs <= 0)) return;
    const dir = this.facingLeft ? -1 : 1;
    const hx = this.body.center.x + dir * 22;
    const hy = this.body.center.y + 8;
    let angle = blocking ? -80 : -115; // degrees; 0 = forward, negative = up
    if (this.slashMs > 0) {
      const t = 1 - this.slashMs / ENEMY.sword.activeMs;
      angle = -115 + 165 * t;
      g.lineStyle(10, 0x000000, 0.8).beginPath();
      const arc = (deg: number) => Phaser.Math.DegToRad(dir > 0 ? deg : 180 - deg);
      g.arc(hx, hy, 52, arc(-115), arc(angle), dir < 0).strokePath();
      g.lineStyle(6, 0xe8eef5, 1).beginPath().arc(hx, hy, 52, arc(-115), arc(angle), dir < 0).strokePath();
    }
    const a = Phaser.Math.DegToRad(angle);
    const tipX = hx + dir * Math.cos(a) * 58;
    const tipY = hy + Math.sin(a) * 58;
    g.lineStyle(8, 0x000000).lineBetween(hx, hy, tipX, tipY);
    g.lineStyle(4, blocking ? 0xffffff : 0xc9ced6).lineBetween(hx, hy, tipX, tipY);
  }

  /** Being dragged or dazed: harmless to touch and unable to act. */
  get helpless() {
    return this.pullMs > 0 || this.stunMs > 0;
  }

  startPull() {
    this.pullMs = HOOK.enemyPullMs;
    this.windupSince = null;
    this.swordWindupMs = 0;
    this.slashMs = 0;
    this.jumpVx = null;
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
   * AI step. Returns what the enemy does this frame: a throw (the scene owns the pool) or a slash.
   * `target` is the player's hitbox centre, or null when there is nothing to attack.
   */
  step(time: number, deltaMs: number, target: Phaser.Math.Vector2 | null): EnemyAction | null {
    this.swordCooldownMs = Math.max(0, this.swordCooldownMs - deltaMs);
    this.slashMs = Math.max(0, this.slashMs - deltaMs);
    this.blockCooldownMs = Math.max(0, this.blockCooldownMs - deltaMs);
    this.blockPoseMs = Math.max(0, this.blockPoseMs - deltaMs);
    const result = this.think(time, deltaMs, target);
    this.drawSword();
    this.tell.setVisible(this.windupSince !== null || this.swordWindupMs > 0).setPosition(this.body.center.x, this.body.top - 14);
    return result;
  }

  private think(time: number, deltaMs: number, target: Phaser.Math.Vector2 | null): EnemyAction | null {
    if (this.dead) {
      this.windupSince = null;
      this.swordWindupMs = 0;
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
      this.swordWindupMs = 0;
      this.slashMs = 0;
      return null;
    }

    const c = this.body.center;
    // In the air: keep the jump's speed until landing.
    if (this.jumpVx !== null) {
      if (!this.body.blocked.down || this.body.velocity.y < 0) {
        this.body.setVelocityX(this.jumpVx);
        return null;
      }
      this.jumpVx = null;
    }

    const slash = this.swordAttack(deltaMs, target);
    if (slash === 'busy') return null;
    if (slash === 'slash') return { kind: 'slash' };

    const sees = target !== null && Math.abs(target.x - c.x) < ENEMY.sightX && Math.abs(target.y - c.y) < ENEMY.sightY;

    this.hopCooldownMs = Math.max(0, this.hopCooldownMs - deltaMs);
    this.memoryMs = sees ? ENEMY.memoryMs : Math.max(0, this.memoryMs - deltaMs);
    if (sees) this.lastSeen.set(target.x, target.y);
    if (sees && !this.sawPlayer) {
      this.sawPlayer = true;
      this.nextThrowAt = time + ENEMY.reactionMs;
    }

    if (this.memoryMs > 0 && this.kind === 'black' && this.chase(deltaMs)) {
      this.windupSince = null;
      return null;
    }
    if (sees && this.kind === 'purple' && this.windupSince === null && this.retreat(target, deltaMs)) return null;
    if (sees) return this.throwAtSight(time, target);

    this.sawPlayer = false;
    this.windupSince = null;
    if (this.memoryMs > 0) {
      this.body.setVelocityX(0); // looks out for the player for a moment
      this.setAngle(0);
    } else this.patrolHome(deltaMs);
    return null;
  }

  /** Stands, warns and throws. */
  private throwAtSight(time: number, target: Phaser.Math.Vector2): EnemyAction | null {
    this.body.setVelocityX(0);
    this.setAngle(0);
    this.face(target.x < this.body.center.x);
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

  /** Black: run to where the player is (or was last seen). Returns false if there is no way. */
  private chase(deltaMs: number): boolean {
    const goal = this.nav!.surfaceBelow(this.lastSeen.x, this.lastSeen.y);
    return goal !== null && this.travel(goal, this.lastSeen.x, ENEMY.chaseStopX, ENEMY.chaseSpeed, deltaMs);
  }

  /** Purple: back away from a close player, if need be to another platform. False if cornered. */
  private retreat(target: Phaser.Math.Vector2, deltaMs: number): boolean {
    const c = this.body.center;
    if (Math.abs(target.x - c.x) >= ENEMY.keepDistance) return false;
    const here = this.nav!.surfaceAt(c.x, this.body.bottom);
    if (!here) return false;
    const away = c.x < target.x ? -1 : 1;
    const [minX, maxX] = this.nav!.range(here);
    const blocked = away < 0 ? this.body.blocked.left : this.body.blocked.right;
    if (!blocked && (away < 0 ? c.x > minX + 5 : c.x < maxX - 5)) {
      this.walk(away, ENEMY.retreatSpeed, deltaMs, target.x < c.x); // backs off facing the player
      return true;
    }
    // At the edge: jump, if that leads farther away without passing the player.
    const escape = this.nav!.linksFrom(here).find((l) => (l.landingX - target.x) * away > Math.abs(c.x - target.x) + 40 && (l.takeoffX - target.x) * away > 60);
    if (!escape) return false;
    this.takeLink(escape, ENEMY.retreatSpeed, deltaMs);
    return true;
  }

  /** Back to the home platform, then up and down the patrol range. */
  private patrolHome(deltaMs: number) {
    const [minX, maxX] = this.patrol;
    const c = this.body.center;
    if (this.home && this.nav!.surfaceAt(c.x, this.body.bottom) !== this.home) {
      if (!this.travel(this.home, (minX + maxX) / 2, 10, this.stats.walkSpeed, deltaMs)) this.hop(Math.sign((minX + maxX) / 2 - c.x));
      return;
    }
    if ((this.dir < 0 && (c.x <= minX || this.body.blocked.left)) || (this.dir > 0 && (c.x >= maxX || this.body.blocked.right))) {
      this.dir = this.dir > 0 ? -1 : 1;
    }
    this.walk(this.dir, this.stats.walkSpeed, deltaMs);
  }

  /** Moves toward x on the surface `goal`, jumping between platforms. False if there is no way. */
  private travel(goal: Surface, x: number, stopX: number, speed: number, deltaMs: number): boolean {
    const c = this.body.center;
    if (!this.body.blocked.down) return true; // falling: wait for the ground
    const here = this.nav!.surfaceAt(c.x, this.body.bottom);
    if (!here) {
      this.hop(Math.sign(x - c.x)); // on a log or in the water
      return true;
    }
    if (here === goal) {
      const [minX, maxX] = this.nav!.range(here);
      const dx = Phaser.Math.Clamp(x, minX, maxX) - c.x;
      if (Math.abs(dx) > stopX) this.walk(Math.sign(dx) as 1 | -1, speed, deltaMs);
      else {
        this.body.setVelocityX(0);
        this.setAngle(0);
        this.face(x < c.x);
      }
      return true;
    }
    const link = this.nav!.firstStep(here, goal);
    if (!link) return false;
    this.takeLink(link, speed, deltaMs);
    return true;
  }

  /** Walks to a jump's takeoff spot and jumps. */
  private takeLink(link: Link, speed: number, deltaMs: number) {
    const dx = link.takeoffX - this.body.center.x;
    if (Math.abs(dx) > 5) {
      this.walk(Math.sign(dx) as 1 | -1, Math.min(speed, Math.abs(dx) * 20), deltaMs);
      return;
    }
    this.face(link.vx < 0);
    this.setAngle(0);
    this.jumpVx = link.vx;
    this.body.setVelocity(link.vx, -link.vy);
  }

  private walk(dir: 1 | -1, speed: number, deltaMs: number, faceLeft = dir < 0) {
    this.face(faceLeft);
    this.body.setVelocityX(dir * speed);
    this.waddle += deltaMs;
    this.setAngle(Math.sin(this.waddle * 0.012) * 5);
    const wall = dir < 0 ? this.body.blocked.left : this.body.blocked.right;
    if (wall) this.hop(dir); // something new in the way, like a log
  }

  private hop(dir: number) {
    if (this.hopCooldownMs > 0 || !this.body.blocked.down) return;
    this.hopCooldownMs = ENEMY.hopCooldownMs;
    this.jumpVx = dir * 160;
    this.body.setVelocity(this.jumpVx, -ENEMY.hopSpeed);
  }

  /** Sword: warn, then slash, when the player is within reach. 'busy' while warning or slashing. */
  private swordAttack(deltaMs: number, target: Phaser.Math.Vector2 | null): 'slash' | 'busy' | null {
    const s = ENEMY.sword;
    const c = this.body.center;
    const near = target !== null && Math.abs(target.x - c.x) < s.rangeX && Math.abs(target.y - c.y) < s.rangeY;
    if (this.swordWindupMs === 0) {
      if (this.slashMs > 0) return 'busy';
      if (!near || this.swordCooldownMs > 0 || !this.body.blocked.down) return null;
      this.face(target!.x < c.x);
      this.windupSince = null;
    }
    // Once begun, the attack goes through even if the player steps back: that is how to dodge it.
    this.body.setVelocityX(0);
    this.setAngle(0);
    this.swordWindupMs += deltaMs;
    if (this.swordWindupMs < s.telegraphMs) return 'busy';
    this.swordWindupMs = 0;
    this.slashMs = s.activeMs;
    this.slashHit = false;
    this.swordCooldownMs = s.cooldownMs;
    return 'slash';
  }

  /** Aims a lob that compensates for the shuriken's gravity, so it arrives near the target. */
  private aimAt(target: Phaser.Math.Vector2): ThrowRequest {
    const c = this.body.center;
    const fromX = c.x + (this.facingLeft ? -30 : 30);
    const fromY = c.y + 5;
    const flightTime = Phaser.Math.Distance.Between(fromX, fromY, target.x, target.y) / ENEMY.shurikenSpeed;
    const drop = 0.5 * SHURIKEN.gravity * flightTime * flightTime;
    return { kind: 'throw', fromX, fromY, targetX: target.x, targetY: target.y - drop };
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
