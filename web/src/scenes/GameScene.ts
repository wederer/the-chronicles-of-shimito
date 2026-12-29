import Phaser from 'phaser';
import { DASH, ENEMY, GNAW, LOG, PHYSICS, SHURIKEN, SWORD, VIEW_HEIGHT, ZOOM } from '../config';
import { BODY as ENEMY_BODY, Enemy } from '../entities/Enemy';
import { GnawTree } from '../entities/GnawTree';
import { Hook } from '../entities/Hook';
import { LogPlatform } from '../entities/LogPlatform';
import { Player, type PlayerInput } from '../entities/Player';
import { Shuriken } from '../entities/Shuriken';
import { feetOf, levelSize, patrolOf, solidRects, waterRects } from '../levels/format';
import { getLevel, onLevelChanged } from '../levels';
import type { ReportContext } from '../report/report';
import { Nav } from '../levels/nav';
import { LevelView } from '../levels/LevelView';
import { AimGuide } from '../touch/AimGuide';
import { isTouchMode, showTouchControls, touch, updateTouchControls, type Aim } from '../touch/controls';
import { openGameMenu } from '../ui/gameMenu';

export type State = 'playing' | 'lost' | 'won';
/** Scene data: which level, and optionally where to start instead of the level's player start. */
export type GameStart = { levelKey?: string; spawn?: { x: number; y: number }; notice?: string };
type Point = { x: number; y: number };

const ENEMY_SHURIKEN_TINT = 0xff8080;
// Cooldown bars under the feet.
const BAR = { width: 44, height: 4, gap: 3, dashColor: 0xffffff, slashColor: 0x3fa9ff, gnawColor: 0xd9a05b };

/**
 * A level: run and jump, throw shurikens, fight ninja beavers, sword and dash. Enter resets the
 * player (or restarts after winning/losing), Esc returns to the title screen, backtick toggles the
 * debug overlay, E opens the level editor (dev builds). The HUD lives in UIScene, the touch controls
 * in src/touch.
 */
export class GameScene extends Phaser.Scene {
  private start: GameStart = {};
  private view!: LevelView;
  private spawn = { x: 0, y: 0 };
  private tileSize = 20;
  /** Shown by the HUD for a few seconds, e.g. after the level file changed. */
  notice: { text: string; until: number } | null = null;
  private player!: Player;
  private enemies!: Phaser.Physics.Arcade.Group;
  private playerShurikens!: Phaser.Physics.Arcade.Group;
  private enemyShurikens!: Phaser.Physics.Arcade.Group;
  private solids: Phaser.Geom.Rectangle[] = []; // platform rectangles, for spawn checks
  private pools: Phaser.Geom.Rectangle[] = [];
  private lastThrowAt = -Infinity;
  private platforms!: Phaser.Physics.Arcade.StaticGroup;
  private hook!: Hook;
  private aimGuide!: AimGuide;
  private hideTouchControls!: () => void;
  private logs: LogPlatform[] = [];
  private trees: GnawTree[] = [];
  private wood = 0;
  private gnawing: GnawTree | null = null;
  private nextGnawSoundAt = 0;
  private hintText!: Phaser.GameObjects.Text;
  private state: State = 'playing';
  private keys!: Record<'left' | 'right' | 'a' | 'd' | 'space' | 'w' | 'up' | 's' | 'down' | 'r', Phaser.Input.Keyboard.Key>;
  // Enemies already hit by the current slash/dash (each attack hits an enemy at most once).
  private struck = new Set<Enemy>();
  private struckAttackId = -1;
  private cooldownGfx!: Phaser.GameObjects.Graphics;
  private debugGfx!: Phaser.GameObjects.Graphics;
  private debugOn = false;

  constructor() {
    super('Game');
  }

  create(data: GameStart) {
    // The scene instance is reused on restart, so reset per-run state here.
    this.start = { levelKey: data.levelKey ?? 'level1', spawn: data.spawn };
    const { level, issues } = getLevel(this.start.levelKey!);
    this.notice = issues.some((i) => i.severity === 'error')
      ? { text: 'Level file has errors (see console); showing the last good version', until: Infinity }
      : data.notice
        ? { text: data.notice, until: this.time.now + 2000 }
        : null;
    this.solids = [];
    this.struck.clear();
    this.struckAttackId = -1;
    this.lastThrowAt = -Infinity;
    this.wood = 0;
    this.logs = [];
    this.gnawing = null;
    this.state = 'playing';

    const { width, height } = levelSize(level);
    const T = level.tileSize;
    this.tileSize = T;
    // No floor at the bottom of the world: falling into a pit leaves the level (see checkFallOut).
    this.physics.world.setBounds(0, 0, width, height).setBoundsCollision(true, true, true, false);
    this.cameras.main.setBounds(0, 0, width, height).setZoom(ZOOM);

    // Backgrounds, trees and the drawn tile grid.
    this.view = new LevelView(this, level);
    this.trees = this.view.gnawTrees.map(({ img, groundY }) => new GnawTree(this, img, groundY));

    // Solid tiles, merged into rectangles: static bodies, and the shapes for line-of-sight checks.
    const platforms = (this.platforms = this.physics.add.staticGroup());
    for (const r of solidRects(level)) {
      const rect = new Phaser.Geom.Rectangle(r.col * T, r.row * T, r.cols * T, r.rows * T);
      platforms.add(this.add.zone(rect.centerX, rect.centerY, rect.width, rect.height));
      this.solids.push(rect);
    }

    this.pools = waterRects(level).map((r) => new Phaser.Geom.Rectangle(r.col * T, r.row * T, r.cols * T, r.rows * T));

    const nav = new Nav(level, { gravity: PHYSICS.gravity, bodyWidth: ENEMY_BODY.width, bodyHeight: ENEMY_BODY.height, ...ENEMY.jump });
    this.enemies = this.physics.add.group();
    for (const e of level.enemies) {
      const [from, to] = patrolOf(level, e);
      const enemy = new Enemy(this, e.kind, [(from + 0.5) * T, (to + 0.5) * T]);
      this.enemies.add(enemy);
      const feet = feetOf(level, e.at);
      enemy.setup(feet.x, feet.y, nav);
    }
    this.physics.add.collider(this.enemies, platforms);

    this.spawn = this.start.spawn ?? feetOf(level, level.player);
    this.player = new Player(this, this.spawn.x, this.spawn.y);
    this.player.setCollideWorldBounds(true);
    this.physics.add.collider(this.player, platforms);

    this.hook = new Hook(this, this.player, {
      solidHit: (line) => this.firstSolid(line),
      enemyHit: (line) => this.firstEnemy(line),
      isSolidAlive: (rect) => this.solids.includes(rect),
    });

    // Shurikens: one pool per side, so friendly fire is impossible by construction.
    this.playerShurikens = this.physics.add.group({ classType: Shuriken, maxSize: SHURIKEN.maxActive });
    this.enemyShurikens = this.physics.add.group({ classType: Shuriken, maxSize: 20 });
    for (const pool of [this.playerShurikens, this.enemyShurikens]) {
      this.physics.add.collider(pool, platforms, (s) => (s as Shuriken).stick(), (s) => (s as Shuriken).isFlying);
    }
    this.setupCombat();

    this.input.mouse?.disableContextMenu(); // the right button swings the sword
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      // Convert at click time: the camera may have moved since the pointer last moved.
      const target = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      if (pointer.leftButtonDown()) this.throwShuriken(target);
      else if (pointer.rightButtonDown()) this.slash(target.x);
    });

    this.cooldownGfx = this.add.graphics().setDepth(6);
    this.debugGfx = this.add.graphics().setDepth(9);
    this.hintText = this.add.text(0, 0, '', { fontSize: '14px', color: '#ffffff' }).setOrigin(0.5, 1).setResolution(2).setStroke('#000', 4).setDepth(8).setVisible(false);

    // Keep the beaver near the middle of the screen (the original locked it at screen x = 400).
    const cam = this.cameras.main;
    cam.startFollow(this.player, false, 0.15, 0.15);
    cam.fadeIn(300);
    cam.setDeadzone(60, VIEW_HEIGHT / 3); // vertical follow only matters in levels taller than the view

    this.scene.launch('UI'); // (re)starts the HUD on top of this scene

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys({ left: 'LEFT', right: 'RIGHT', a: 'A', d: 'D', space: 'SPACE', w: 'W', up: 'UP', s: 'S', down: 'DOWN', r: 'R' }) as typeof this.keys;
    kb.on('keydown-ENTER', () => (this.state === 'playing' ? this.resetPlayer() : this.restartLevel()));
    kb.on('keydown-ESC', () => this.toTitle());
    kb.on('keydown-BACKTICK', () => this.setDebug(!this.debugOn));
    if (import.meta.env.DEV) {
      kb.on('keydown-E', () => {
        this.scene.stop('UI');
        const cam = this.cameras.main;
        this.scene.start('Editor', { levelKey: this.start.levelKey, scrollX: cam.scrollX, scrollY: cam.scrollY });
      });
    }

    // The level file changed on disk (editor save, hand edit, tool): start this level over.
    const off = onLevelChanged((key) => {
      if (key !== this.start.levelKey) return;
      this.scene.restart({ ...this.start, notice: 'Level file changed: reloaded' });
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
    kb.on('keydown-Q', (e: KeyboardEvent) => {
      if (!e.metaKey && !e.ctrlKey && !e.repeat) this.summonLog(this.mouse());
    });
    kb.on('keydown-F', (e: KeyboardEvent) => {
      if (!e.metaKey && !e.ctrlKey && !e.repeat) this.useHook(this.mouse());
    });
    kb.on('keydown-J', () => this.slash());
    kb.on('keydown-SHIFT', () => this.dash());
    this.setupTouch();

    this.setDebug(this.debugOn);
  }

  private setupTouch() {
    this.aimGuide = new AimGuide(this, this.player, {
      solidHit: (line) => this.firstSolid(line),
      enemyHit: (line) => this.firstEnemy(line),
      enemiesInView: () => (this.enemies.getChildren() as Enemy[]).filter((e) => !e.dead && this.cameras.main.worldView.contains(e.body.center.x, e.body.center.y)),
      logSpot: (x, y) => {
        const { rect, blocked } = this.logSpot({ x, y });
        return { rect, ok: !blocked && this.wood > 0 };
      },
    });
    this.hideTouchControls = showTouchControls(this, {
      slash: () => this.slash(),
      dash: () => this.dash(),
      press: (action) => {
        // Hanging on the hook, its button pulls in at once: there is nothing to aim.
        const reel = action === 'hook' && this.hook.anchored;
        if (reel) this.useHook(this.player.body.center);
        return reel;
      },
      fire: (aim) => this.fire(aim),
      menu: () => openGameMenu(this.game, { reset: () => this.resetPlayer(), restart: () => this.restartLevel(), title: () => this.toTitle() }),
    });
  }

  /** A touch button that needs a target was let go. */
  private fire(aim: Aim) {
    const target = this.aimGuide.target(aim);
    if (aim.action === 'throw') this.throwShuriken(target);
    else if (aim.action === 'hook') this.useHook(target);
    else this.summonLog(target);
  }

  /** The point in the world under the mouse. */
  private mouse() {
    const pointer = this.input.activePointer;
    return this.cameras.main.getWorldPoint(pointer.x, pointer.y);
  }

  update(time: number, delta: number) {
    this.physics.world.gravity.y = PHYSICS.gravity; // the settings menu can change it
    const k = this.keys;
    const input: PlayerInput = {
      left: k.left.isDown || k.a.isDown || touch.x < 0,
      right: k.right.isDown || k.d.isDown || touch.x > 0,
      jump: k.space.isDown || k.w.isDown || k.up.isDown || touch.jump,
      up: touch.y < 0,
      down: k.s.isDown || k.down.isDown || touch.y > 0,
      waterY: this.waterSurfaceAt(this.player.body.center.x, this.player.body.center.y),
    };
    input.gnaw = this.updateGnawing(time, delta);
    const event = this.player.step(input, delta);
    if (event === 'jump') this.sound.play('jump', { volume: 0.5 });
    if (event === 'splash') this.splash();
    if (event === 'land') this.sound.play('land', { volume: 0.5 });
    if (this.hook.step(delta) === 'hit') this.sound.play('hookhit', { volume: 0.5 });
    this.resolveMeleeHits();

    const target = this.player.dead ? null : this.player.body.center;
    for (const enemy of this.enemies.getChildren() as Enemy[]) {
      const req = enemy.step(time, delta, target);
      if (req?.kind === 'slash') this.sound.play('dash', { volume: 0.25, rate: 2 });
      else if (req) {
        this.spawnShuriken(this.enemyShurikens, enemy.body.center, req.fromX, req.fromY, req.targetX, req.targetY, ENEMY.shurikenSpeed)?.setTint(ENEMY_SHURIKEN_TINT);
      }
    }

    this.updateLogs(delta);
    this.resolveEnemySlashes();
    this.checkFallOut();
    this.view.update(this.cameras.main.scrollX, delta);

    this.drawCooldowns();
    this.aimGuide.draw(touch.aim);
    updateTouchControls({ wood: this.wood, roped: this.player.rope !== null, canGnaw: this.treeInReach() !== undefined });
    if (this.debugOn) this.drawDebug();
  }

  private treeInReach() {
    const { center, bottom } = this.player.body;
    return this.trees.find((t) => t.inReach(center.x, bottom));
  }

  /** Holding R (or the button) at a gnawable tree gnaws wood off it. Returns whether the beaver is gnawing. */
  private updateGnawing(time: number, delta: number) {
    const p = this.player;
    const c = p.body.center;
    const tree = p.busy || !p.onGround ? undefined : this.treeInReach();
    this.gnawing = tree && (this.keys.r.isDown || touch.gnaw) && this.state === 'playing' ? tree : null;
    this.hintText.setVisible(!!tree && !this.gnawing).setText(isTouchMode() ? 'Hold Gnaw' : 'Hold R').setFontSize(isTouchMode() ? 20 : 14);
    if (tree) this.hintText.setPosition(tree.trunkX, p.body.top - 14);
    if (!this.gnawing) return false;

    p.faceToward(this.gnawing.trunkX, 100);
    if (time >= this.nextGnawSoundAt) {
      this.nextGnawSoundAt = time + GNAW.soundMs;
      this.sound.play('gnaw', { volume: 0.5 });
    }
    if (this.gnawing.gnaw(delta, c.x < this.gnawing.trunkX)) {
      this.wood++;
      this.sound.play('land', { volume: 0.7, rate: 1.6 });
    }
    return true;
  }

  /** Surface height of the water at a point, or null outside water. */
  private waterSurfaceAt(x: number, y: number): number | null {
    const inside = (py: number) => this.pools.find((r) => r.contains(x, py));
    let pool = inside(y);
    if (!pool) return null;
    // Uneven pools are several rectangles: go up to the topmost one above this point.
    for (let above = inside(pool.y - 1); above; above = inside(pool.y - 1)) pool = above;
    return pool.y;
  }

  private splash() {
    const b = this.player.body;
    const y = this.waterSurfaceAt(b.center.x, b.center.y) ?? b.bottom;
    this.sound.play('splash', { volume: 0.4 });
    for (let i = 0; i < 8; i++) {
      const x = b.center.x + Phaser.Math.Between(-22, 22);
      const drop = this.add.circle(x, y, Phaser.Math.Between(3, 5), 0x6fb9ff).setStrokeStyle(1.5, 0x000000).setDepth(7);
      this.tweens.add({ targets: drop, x: x + Phaser.Math.Between(-30, 30), duration: 450 });
      this.tweens.add({ targets: drop, y: y - Phaser.Math.Between(20, 55), duration: 225, yoyo: true, ease: 'Quad.easeOut', onComplete: () => drop.destroy() });
    }
  }

  private useHook(toward: Point) {
    if (this.state !== 'playing' || (this.player.busy && !this.player.rope)) return;
    if (this.hook.use(toward.x, toward.y)) this.sound.play('hook', { volume: 0.5 });
  }

  private firstEnemy(line: Phaser.Geom.Line): Enemy | null {
    let best: Enemy | null = null;
    let bestDist = Infinity;
    for (const e of this.enemies.getChildren() as Enemy[]) {
      const d = Phaser.Math.Distance.Between(line.x1, line.y1, e.body.center.x, e.body.center.y);
      const box = new Phaser.Geom.Rectangle(e.body.x, e.body.y, e.body.width, e.body.height);
      if (!e.dead && d < bestDist && Phaser.Geom.Intersects.LineToRectangle(line, box)) [best, bestDist] = [e, d];
    }
    return best;
  }

  /** Where a log summoned at `to` goes (not farther than its range), and whether something is in the way. */
  private logSpot(to: Point) {
    const c = this.player.body.center;
    const offset = new Phaser.Math.Vector2(to.x - c.x, to.y - c.y).limit(LOG.range);
    const rect = new Phaser.Geom.Rectangle(c.x + offset.x - LOG.width / 2, c.y + offset.y - LOG.height / 2, LOG.width, LOG.height);

    // Nothing may end up inside the log: Arcade would let it pass through.
    const overlaps = (o: { x: number; y: number; width: number; height: number }) =>
      Phaser.Geom.Intersects.RectangleToRectangle(rect, new Phaser.Geom.Rectangle(o.x, o.y, o.width, o.height));
    const blocked = this.solids.some(overlaps) || overlaps(this.player.body) || (this.enemies.getChildren() as Enemy[]).some((e) => !e.dead && overlaps(e.body));
    return { rect, blocked };
  }

  /** Summons a log at a point in the world, if there is wood and room for it. */
  private summonLog(at: Point) {
    if (this.state !== 'playing' || this.player.busy) return;
    const { rect, blocked } = this.logSpot(at);
    if (this.wood === 0 || blocked) {
      this.sound.play('deny', { volume: 0.6 });
      const noWood = `No wood: ${isTouchMode() ? 'gnaw some at a bright tree' : 'hold R at a tree to gnaw some'}`;
      this.notice = { text: blocked ? 'No room for a log there' : noWood, until: this.time.now + 1200 };
      return;
    }
    this.wood--;
    const zone = this.add.zone(rect.centerX, rect.centerY, rect.width, rect.height);
    this.platforms.add(zone);
    this.solids.push(rect);
    this.logs.push(new LogPlatform(this, rect, zone));
    this.sound.play('poof', { volume: 0.7 });
  }

  private updateLogs(delta: number) {
    this.logs = this.logs.filter((log) => {
      if (!log.step(delta)) return true;
      this.solids.splice(this.solids.indexOf(log.rect), 1);
      for (const s of [...this.playerShurikens.getChildren(), ...this.enemyShurikens.getChildren()] as Shuriken[]) {
        if (s.isStuckIn(log.rect)) s.release();
      }
      this.sound.play('poof', { volume: 0.35, rate: 1.3 });
      return false;
    });
  }

  restartLevel() {
    this.scene.restart(this.start);
  }

  toTitle() {
    this.scene.stop('UI');
    this.scene.start('Title');
  }

  private resetPlayer() {
    this.player.placeFeetAt(this.spawn.x, this.spawn.y);
  }

  /** Where the player is, for bug reports (see src/report). */
  reportContext(): ReportContext {
    const c = this.player.body.center;
    const T = this.tileSize;
    const left = (this.enemies.getChildren() as Enemy[]).filter((e) => !e.dead).length;
    return {
      where: `${this.start.levelKey}, player at cell [${Math.floor(c.x / T)}, ${Math.floor(c.y / T)}], ${this.player.hp} hearts, ${left} enemies left, ${this.state}`,
      cellAt: cellMapper(this.cameras.main, T),
    };
  }

  /** What the HUD shows; read by UIScene every frame. */
  hudState() {
    const p = this.player;
    const b = p.body;
    return {
      hp: p.hp,
      wood: this.wood,
      enemiesLeft: (this.enemies.getChildren() as Enemy[]).filter((e) => !e.dead).length,
      state: this.state,
      debugLines: this.debugOn
        ? [
            `xvel ${b.velocity.x.toFixed(1)}  yvel ${b.velocity.y.toFixed(1)}`,
            `onGround ${p.onGround}  facing ${p.facingLeft ? 'left' : 'right'}`,
            `x ${Math.round(b.x)}  y ${Math.round(b.y)}  camera ${Math.round(this.cameras.main.scrollX)}`,
            `shurikens ${this.playerShurikens.countActive()} / enemy ${this.enemyShurikens.countActive()}  fps ${Math.round(this.game.loop.actualFps)}`,
          ]
        : null,
    };
  }

  // --- Combat -----------------------------------------------------------------------------------

  private setupCombat() {
    // Arcade may hand group-vs-sprite pairs to the callback in either order, so sort them by type.
    const pick = <T>(a: unknown, b: unknown, type: abstract new (...args: never[]) => T): T => (a instanceof type ? a : b) as T;

    this.physics.add.overlap(
      this.playerShurikens,
      this.enemies,
      (a, b) => {
        const s = pick(a, b, Shuriken);
        const enemy = pick(a, b, Enemy);
        if (enemy.tryBlock(s.body.velocity.x)) {
          s.release();
          this.sound.play('block', { volume: 0.5 });
          return;
        }
        const killed = enemy.hurt(s.x);
        s.release();
        this.sound.play('land', { volume: 0.6, rate: 1.8 });
        if (killed) this.onEnemyKilled();
      },
      (a, b) => pick(a, b, Shuriken).isFlying && !pick(a, b, Enemy).dead,
    );

    this.physics.add.overlap(
      this.player,
      this.enemyShurikens,
      (a, b) => {
        const s = pick(a, b, Shuriken);
        if (this.player.hurt(s.x)) this.onPlayerHit();
        s.release();
      },
      (a, b) => pick(a, b, Shuriken).isFlying && !this.player.invulnerable,
    );

    // Touching an enemy hurts too.
    this.physics.add.overlap(
      this.player,
      this.enemies,
      (a, b) => {
        if (this.player.hurt(pick(a, b, Enemy).body.center.x, ENEMY.contactDamage)) this.onPlayerHit();
      },
      (a, b) => !pick(a, b, Enemy).dead && !pick(a, b, Enemy).helpless && !this.player.invulnerable,
    );
  }

  private slash(towardX?: number) {
    if (this.state !== 'playing') return;
    if (this.player.startSlash(towardX)) this.sound.play('dash', { volume: 0.35, rate: 1.8 });
  }

  private dash() {
    if (this.state !== 'playing') return;
    // Dash toward the held direction: A/D or ←/→ and W/S or ↑/↓, diagonals included, or the touch stick.
    const k = this.keys;
    const x = (k.right.isDown || k.d.isDown ? 1 : 0) - (k.left.isDown || k.a.isDown ? 1 : 0) || touch.x;
    const y = (k.down.isDown || k.s.isDown ? 1 : 0) - (k.up.isDown || k.w.isDown ? 1 : 0) || touch.y;
    if (this.player.startDash(x, y)) this.sound.play('dash', { volume: 0.6 });
  }

  /**
   * Sword arc and dash body hit enemies (once per attack); the arc also knocks enemy shurikens
   * away. Walls block the sword: only what the beaver has a clear line to gets hit.
   */
  private resolveMeleeHits() {
    const p = this.player;
    if (p.attackId !== this.struckAttackId) {
      this.struck.clear();
      this.struckAttackId = p.attackId;
    }
    const arc = p.slashHitbox();
    const dashBox = p.dashing ? new Phaser.Geom.Rectangle(p.body.x, p.body.y, p.body.width, p.body.height) : null;
    if (!arc && !dashBox) return;

    for (const enemy of this.enemies.getChildren() as Enemy[]) {
      if (enemy.dead || this.struck.has(enemy)) continue;
      const b = enemy.body;
      const box = new Phaser.Geom.Rectangle(b.x, b.y, b.width, b.height);
      const bySword = !!arc && this.swordReaches(arc, box);
      const byDash = !bySword && !!dashBox && Phaser.Geom.Intersects.RectangleToRectangle(dashBox, box);
      if (!bySword && !byDash) continue;
      this.struck.add(enemy);
      // The sword knocks enemies away from you; a sideways dash knocks them back behind you, out of
      // your path (a straight up/down dash just knocks them away).
      const dashX = p.dashDirection.x;
      const fromX = bySword || dashX === 0 ? p.body.center.x : b.center.x + Math.sign(dashX);
      const killed = enemy.hurt(fromX, bySword ? SWORD.damage : DASH.damage);
      this.sound.play('land', { volume: 0.7, rate: 1.4 });
      if (killed) this.onEnemyKilled();
    }

    if (arc) {
      for (const s of this.enemyShurikens.getChildren() as Shuriken[]) {
        if (s.isFlying && arc.contains(s.x, s.y) && !this.solidBetween(p.body.center, s)) {
          s.release();
          this.sound.play('land', { volume: 0.5, rate: 2.4 });
        }
      }
    }
  }

  /** Enemy swords: hit the player once per slash, not through walls. */
  private resolveEnemySlashes() {
    const b = this.player.body;
    const box = new Phaser.Geom.Rectangle(b.x, b.y, b.width, b.height);
    for (const enemy of this.enemies.getChildren() as Enemy[]) {
      const arc = enemy.slashHitbox();
      if (!arc || !Phaser.Geom.Intersects.RectangleToRectangle(arc, box) || this.solidBetween(enemy.body.center, b.center)) continue;
      if (!this.player.hurt(enemy.body.center.x, ENEMY.sword.damage)) continue;
      enemy.markSlashHit();
      this.onPlayerHit();
    }
  }

  private onPlayerHit() {
    this.sound.play('land', { volume: 0.8, rate: 0.7 });
    this.cameras.main.shake(120, 0.006);
    if (this.player.dead) this.endRun('lost');
  }

  private onEnemyKilled() {
    this.sound.play('yoo', { volume: 0.4, rate: 1.6 });
    const remaining = (this.enemies.getChildren() as Enemy[]).filter((e) => !e.dead).length;
    if (remaining === 0) this.endRun('won');
  }

  private endRun(state: Exclude<State, 'playing'>) {
    if (this.state !== 'playing') return;
    this.state = state; // UIScene shows the end screen
    this.hideTouchControls();
  }

  private throwShuriken(target: Point) {
    const p = this.player;
    if (p.dead || p.slashing || p.dashing || this.time.now - this.lastThrowAt < SHURIKEN.cooldownMs) return;
    this.lastThrowAt = this.time.now;

    this.player.faceToward(target.x, SHURIKEN.faceThrowMs);
    const hand = this.player.handPosition(SHURIKEN.handOffset);
    this.spawnShuriken(this.playerShurikens, p.body.center, hand.x, hand.y, target.x, target.y)?.clearTint();
  }

  /**
   * Throws a shuriken from (fromX, fromY) toward (toX, toY). `origin` is the thrower's body centre:
   * if a platform lies between it and the far edge of the shuriken at its spawn point (thrower
   * standing against a wall), the shuriken sticks into that wall right away. Otherwise it would
   * spawn partly inside the wall, which Arcade treats as embedded and lets pass straight through.
   */
  private spawnShuriken(
    pool: Phaser.Physics.Arcade.Group,
    origin: Phaser.Types.Math.Vector2Like,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    speed?: number,
  ) {
    let s = pool.get() as Shuriken | null;
    if (!s) {
      // Pool exhausted: recycle a shuriken that is already stuck somewhere.
      const stuck = pool.getChildren().find((c) => !(c as Shuriken).isFlying) as Shuriken | undefined;
      if (!stuck) return null;
      stuck.release();
      s = pool.get() as Shuriken;
    }
    const dir = new Phaser.Math.Vector2(toX - fromX, toY - fromY).normalize();
    const radius = (s.width * SHURIKEN.scale) / 2;
    const hit = this.firstSolidHit(new Phaser.Geom.Line(origin.x, origin.y, fromX + dir.x * radius, fromY + dir.y * radius), origin);
    if (hit) {
      // Embed it right at the wall surface, keeping the throw direction.
      s.stickAt(hit.x - dir.x * radius, hit.y - dir.y * radius, dir.x, dir.y);
    } else {
      s.throwAt(fromX, fromY, toX, toY, speed);
    }
    return s;
  }

  /**
   * True if the sword arc touches `box` somewhere the beaver can actually reach: the arc is a
   * plain rectangle, so without this check it would hit enemies on the other side of a wall.
   * Samples the centre and corners of the overlap and needs a clear line to at least one.
   */
  private swordReaches(arc: Phaser.Geom.Rectangle, box: Phaser.Geom.Rectangle) {
    if (!Phaser.Geom.Intersects.RectangleToRectangle(arc, box)) return false;
    const o = Phaser.Geom.Rectangle.Intersection(arc, box);
    const inset = Math.min(2, o.width / 2, o.height / 2);
    const samples = [
      { x: o.centerX, y: o.centerY },
      { x: o.left + inset, y: o.top + inset },
      { x: o.right - inset, y: o.top + inset },
      { x: o.left + inset, y: o.bottom - inset },
      { x: o.right - inset, y: o.bottom - inset },
    ];
    const from = this.player.body.center;
    return samples.some((pt) => !this.solidBetween(from, pt));
  }

  /** True if a platform lies on the straight line between two points. */
  private solidBetween(a: Phaser.Types.Math.Vector2Like, b: Phaser.Types.Math.Vector2Like) {
    const line = new Phaser.Geom.Line(a.x, a.y, b.x, b.y);
    return this.solids.some((rect) => Phaser.Geom.Intersects.LineToRectangle(line, rect));
  }

  /** Nearest point where `line` enters a platform, measured from `from`, or null. */
  private firstSolidHit(line: Phaser.Geom.Line, from: Phaser.Types.Math.Vector2Like) {
    const hit = this.firstSolid(line, from);
    return hit && new Phaser.Math.Vector2(hit.x, hit.y);
  }

  /** The same, also telling which platform it was. Measured from the line's start by default. */
  private firstSolid(line: Phaser.Geom.Line, from: Phaser.Types.Math.Vector2Like = { x: line.x1, y: line.y1 }) {
    let best: { x: number; y: number; rect: Phaser.Geom.Rectangle } | null = null;
    let bestDist = Infinity;
    for (const rect of this.solids) {
      for (const pt of Phaser.Geom.Intersects.GetLineToRectangle(line, rect)) {
        const d = Phaser.Math.Distance.Between(from.x ?? 0, from.y ?? 0, pt.x, pt.y);
        if (d < bestDist) {
          bestDist = d;
          best = { x: pt.x, y: pt.y, rect };
        }
      }
    }
    return best;
  }

  // --- Cooldowns, layers & debug ---------------------------------------------------------------

  /** Small bars under the feet while dash (white) or sword (blue) is recharging. */
  private drawCooldowns() {
    const g = this.cooldownGfx.clear();
    const p = this.player;
    if (p.dead) return;
    const x = p.body.center.x - BAR.width / 2;
    let y = p.body.bottom + 5;
    const bars: [number, number][] = [[p.dashReadiness, BAR.dashColor], [p.slashReadiness, BAR.slashColor]];
    if (this.gnawing) bars.push([this.gnawing.progress, BAR.gnawColor]);
    for (const [ready, color] of bars) {
      if (ready < 1) {
        g.fillStyle(0x000000, 0.6).fillRect(x - 1, y - 1, BAR.width + 2, BAR.height + 2);
        g.fillStyle(color, 1).fillRect(x, y, BAR.width * ready, BAR.height);
        y += BAR.height + BAR.gap;
      }
    }
  }

  /**
   * Fell into a pit and out of the level: the beaver loses a heart and starts again at the spawn
   * point; enemies are simply gone.
   */
  private checkFallOut() {
    const bottom = this.physics.world.bounds.bottom;
    if (this.player.body.top > bottom && !this.player.dead) {
      if (this.player.fallOut()) this.onPlayerHit();
      else {
        this.player.placeFeetAt(this.spawn.x, this.spawn.y);
        this.cameras.main.flash(200, 0, 0, 0);
      }
    }
    for (const enemy of this.enemies.getChildren() as Enemy[]) {
      if (!enemy.dead && enemy.body.top > bottom && enemy.hurt(enemy.body.center.x, Infinity)) this.onEnemyKilled();
    }
  }

  private setDebug(on: boolean) {
    this.debugOn = on;
    this.debugGfx.setVisible(on).clear();
    const world = this.physics.world;
    world.drawDebug = on;
    if (!world.debugGraphic) world.createDebugGraphic();
    world.debugGraphic.setVisible(on).clear();
  }

  private drawDebug() {
    // Platform outlines, like the white rectangles the Java version drew.
    this.debugGfx.clear().lineStyle(1, 0xffffff, 0.8);
    for (const r of this.solids) this.debugGfx.strokeRectShape(r);
    const arc = this.player.slashHitbox();
    if (arc) this.debugGfx.lineStyle(2, 0xff3030).strokeRectShape(arc);
  }
}

/**
 * Maps a canvas/screenshot pixel to the level cell under it, as the camera is right now (the
 * camera is zoomed, so this goes through its world view).
 */
export function cellMapper(cam: Phaser.Cameras.Scene2D.Camera, tileSize: number) {
  const view = { scrollX: cam.scrollX, scrollY: cam.scrollY }; // frozen: the report is about this frame
  return (x: number, y: number): [number, number] => {
    const p = cam.getWorldPoint(x, y);
    const dx = cam.scrollX - view.scrollX;
    const dy = cam.scrollY - view.scrollY;
    return [Math.floor((p.x - dx) / tileSize), Math.floor((p.y - dy) / tileSize)];
  };
}
