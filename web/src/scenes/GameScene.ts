import Phaser from 'phaser';
import { CLOUD_DRIFT, DASH, ENEMY, GAME_HEIGHT, GAME_WIDTH, PARALLAX, SHURIKEN, SWORD, TREES, VIEW_HEIGHT, VIEW_WIDTH, ZOOM, type EnemyKind } from '../config';
import { Enemy } from '../entities/Enemy';
import { Player, type PlayerInput } from '../entities/Player';
import { Shuriken } from '../entities/Shuriken';
import level1 from '../levels/level1.json';

type Layer = { sprite: Phaser.GameObjects.TileSprite; factor: number; drift: boolean };
type Platform = { x: number; y: number; width: number; height: number; hidden?: boolean };
type EnemySpawn = { kind: EnemyKind; x: number; y: number; patrol: [number, number] };
type Tree = { x: number; scale?: number; flip?: boolean };
export type State = 'playing' | 'lost' | 'won';

const GROUND_Y = 499; // top of the grass strip in the original bg3 art
const ENEMY_SHURIKEN_TINT = 0xff8080;
// With the camera zoomed, a screen-fixed (scrollFactor 0) object at this position fills the view.
const VIEW_X = GAME_WIDTH / 2 - VIEW_WIDTH / 2;
const VIEW_Y = GAME_HEIGHT / 2 - VIEW_HEIGHT / 2;
// Cooldown bars under the feet.
const BAR = { width: 44, height: 4, gap: 3, dashColor: 0xffffff, slashColor: 0x3fa9ff };

/**
 * Level 1: run and jump (M1), throw shurikens (M2), fight ninja beavers (M3), sword and dash (M4).
 * Enter resets the player (or restarts after winning/losing), Esc returns to the title screen,
 * backtick toggles the debug overlay. The HUD lives in UIScene.
 */
export class GameScene extends Phaser.Scene {
  private layers: Layer[] = [];
  private cloudOffset = 0;
  private player!: Player;
  private enemies!: Phaser.Physics.Arcade.Group;
  private playerShurikens!: Phaser.Physics.Arcade.Group;
  private enemyShurikens!: Phaser.Physics.Arcade.Group;
  private lastThrowAt = -Infinity;
  private state: State = 'playing';
  private keys!: Record<'left' | 'right' | 'a' | 'd' | 'space' | 'w' | 'up', Phaser.Input.Keyboard.Key>;
  // Enemies already hit by the current slash/dash (each attack hits an enemy at most once).
  private struck = new Set<Enemy>();
  private struckAttackId = -1;
  private cooldownGfx!: Phaser.GameObjects.Graphics;
  private frontTrees: Phaser.GameObjects.Image[] = [];
  private debugGfx!: Phaser.GameObjects.Graphics;
  private debugOn = false;

  constructor() {
    super('Game');
  }

  create() {
    // The scene instance is reused on restart, so reset per-run state here.
    this.layers = [];
    this.frontTrees = [];
    this.struck.clear();
    this.struckAttackId = -1;
    this.lastThrowAt = -Infinity;
    this.state = 'playing';

    const { width, height } = level1;
    this.physics.world.setBounds(0, 0, width, height);
    this.cameras.main.setBounds(0, 0, width, height).setZoom(ZOOM);

    // Background layers: fixed to the screen, scrolled through tilePosition for parallax.
    this.add.image(VIEW_X, VIEW_Y, 'level1-bg1').setOrigin(0).setScrollFactor(0);
    this.addLayer('level1-bg2', PARALLAX.bg2, VIEW_HEIGHT);
    this.addLayer('level1-bg3', PARALLAX.bg3, GROUND_Y);
    this.addLayer('level1-bg4', PARALLAX.bg4, VIEW_HEIGHT, true);
    this.add.tileSprite(0, GROUND_Y, width, height - GROUND_Y, 'level1-ground').setOrigin(0);

    // Most trees stand behind everything, dimmed for depth.
    for (const t of level1.trees.back as Tree[]) this.addTree(t, GROUND_Y + 2).setTint(TREES.backTint);

    // Platforms: static bodies from the level JSON (same rectangle model as the Java Level).
    const platforms = this.physics.add.staticGroup();
    const platformGfx = this.add.graphics();
    for (const p of level1.platforms as Platform[]) {
      platforms.add(this.add.zone(p.x + p.width / 2, p.y + p.height / 2, p.width, p.height));
      if (!p.hidden) drawPlatform(platformGfx, p);
    }

    this.enemies = this.physics.add.group();
    for (const e of level1.enemies as EnemySpawn[]) {
      const enemy = new Enemy(this, e.kind, e.patrol);
      this.enemies.add(enemy);
      enemy.setup(e.x, e.y);
    }
    this.physics.add.collider(this.enemies, platforms);

    this.player = new Player(this, level1.playerStart.x, level1.playerStart.y);
    this.player.setCollideWorldBounds(true);
    this.physics.add.collider(this.player, platforms);

    // Shurikens: one pool per side, so friendly fire is impossible by construction.
    this.playerShurikens = this.physics.add.group({ classType: Shuriken, maxSize: SHURIKEN.maxActive });
    this.enemyShurikens = this.physics.add.group({ classType: Shuriken, maxSize: 20 });
    for (const pool of [this.playerShurikens, this.enemyShurikens]) {
      this.physics.add.collider(pool, platforms, (s) => (s as Shuriken).stick(), (s) => (s as Shuriken).isFlying);
    }
    this.setupCombat();

    this.input.mouse?.disableContextMenu(); // the right button swings the sword
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (pointer.leftButtonDown()) this.throwShuriken(pointer);
      else if (pointer.rightButtonDown()) this.slash(this.cameras.main.getWorldPoint(pointer.x, pointer.y).x);
    });

    // A few trees stand in front of the characters, their roots a little below the grass line.
    for (const t of level1.trees.front as Tree[]) {
      this.frontTrees.push(this.addTree(t, GROUND_Y + 14).setAlpha(TREES.frontAlpha).setDepth(5));
    }

    this.cooldownGfx = this.add.graphics().setDepth(6);
    this.debugGfx = this.add.graphics().setDepth(9);

    // Keep the beaver near the middle of the screen (the original locked it at screen x = 400).
    const cam = this.cameras.main;
    cam.startFollow(this.player, false, 0.15, 0.15);
    cam.fadeIn(300);
    cam.setDeadzone(60, VIEW_HEIGHT);

    this.scene.launch('UI'); // (re)starts the HUD on top of this scene

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys({ left: 'LEFT', right: 'RIGHT', a: 'A', d: 'D', space: 'SPACE', w: 'W', up: 'UP' }) as typeof this.keys;
    kb.on('keydown-ENTER', () => {
      if (this.state === 'playing') this.player.placeFeetAt(level1.playerStart.x, level1.playerStart.y);
      else this.scene.restart();
    });
    kb.on('keydown-ESC', () => {
      this.scene.stop('UI');
      this.scene.start('Title');
    });
    kb.on('keydown-BACKTICK', () => this.setDebug(!this.debugOn));
    kb.on('keydown-J', () => this.slash());
    kb.on('keydown-SHIFT', () => this.dash());

    this.setDebug(this.debugOn);
  }

  update(time: number, delta: number) {
    const k = this.keys;
    const input: PlayerInput = {
      left: k.left.isDown || k.a.isDown,
      right: k.right.isDown || k.d.isDown,
      jump: k.space.isDown || k.w.isDown || k.up.isDown,
    };
    const event = this.player.step(input, delta);
    if (event === 'jump') this.sound.play('jump', { volume: 0.5 });
    if (event === 'land') this.sound.play('land', { volume: 0.5 });
    this.resolveMeleeHits();

    const target = this.player.dead ? null : this.player.body.center;
    for (const enemy of this.enemies.getChildren() as Enemy[]) {
      const req = enemy.step(time, delta, target);
      if (req) {
        this.spawnShuriken(this.enemyShurikens, req.fromX, req.fromY, req.targetX, req.targetY, ENEMY.shurikenSpeed)?.setTint(ENEMY_SHURIKEN_TINT);
      }
    }

    const scrollX = this.cameras.main.scrollX;
    this.cloudOffset += CLOUD_DRIFT * (delta / 1000);
    for (const { sprite, factor, drift } of this.layers) {
      sprite.tilePositionX = scrollX * factor + (drift ? this.cloudOffset : 0);
    }

    this.drawCooldowns();
    this.fadeFrontTrees(delta);
    if (this.debugOn) this.drawDebug();
  }

  /** Foreground trees turn see-through while the beaver is behind one. */
  private fadeFrontTrees(deltaMs: number) {
    const c = this.player.body.center;
    for (const tree of this.frontTrees) {
      const target = tree.getBounds().contains(c.x, c.y) ? TREES.frontAlphaBehind : TREES.frontAlpha;
      tree.setAlpha(Phaser.Math.Linear(tree.alpha, target, Math.min(1, deltaMs / 80)));
    }
  }

  /** What the HUD shows; read by UIScene every frame. */
  hudState() {
    const p = this.player;
    const b = p.body;
    return {
      hp: p.hp,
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
      (a, b) => !pick(a, b, Enemy).dead && !this.player.invulnerable,
    );
  }

  private slash(towardX?: number) {
    if (this.state !== 'playing') return;
    if (this.player.startSlash(towardX)) this.sound.play('dash', { volume: 0.35, rate: 1.8 });
  }

  private dash() {
    if (this.state !== 'playing') return;
    const k = this.keys;
    const dir = (k.right.isDown || k.d.isDown ? 1 : 0) - (k.left.isDown || k.a.isDown ? 1 : 0);
    if (this.player.startDash(dir as -1 | 0 | 1)) this.sound.play('dash', { volume: 0.6 });
  }

  /** Sword arc and dash body hit enemies (once per attack); the arc also knocks enemy shurikens away. */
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
      const bySword = !!arc && Phaser.Geom.Intersects.RectangleToRectangle(arc, box);
      const byDash = !bySword && !!dashBox && Phaser.Geom.Intersects.RectangleToRectangle(dashBox, box);
      if (!bySword && !byDash) continue;
      this.struck.add(enemy);
      // The sword knocks enemies away from you; a dash knocks them back behind you, out of your path.
      const fromX = bySword ? p.body.center.x : b.center.x + p.dashDirection;
      const killed = enemy.hurt(fromX, bySword ? SWORD.damage : DASH.damage);
      this.sound.play('land', { volume: 0.7, rate: 1.4 });
      if (killed) this.onEnemyKilled();
    }

    if (arc) {
      for (const s of this.enemyShurikens.getChildren() as Shuriken[]) {
        if (s.isFlying && arc.contains(s.x, s.y)) {
          s.release();
          this.sound.play('land', { volume: 0.5, rate: 2.4 });
        }
      }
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
  }

  private throwShuriken(pointer: Phaser.Input.Pointer) {
    const p = this.player;
    if (p.dead || p.slashing || p.dashing || this.time.now - this.lastThrowAt < SHURIKEN.cooldownMs) return;
    this.lastThrowAt = this.time.now;

    // Convert at click time: the camera may have moved since the pointer last moved.
    const target = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    this.player.faceToward(target.x, SHURIKEN.faceThrowMs);
    const hand = this.player.handPosition(SHURIKEN.handOffset);
    this.spawnShuriken(this.playerShurikens, hand.x, hand.y, target.x, target.y)?.clearTint();
  }

  private spawnShuriken(pool: Phaser.Physics.Arcade.Group, fromX: number, fromY: number, toX: number, toY: number, speed?: number) {
    let s = pool.get() as Shuriken | null;
    if (!s) {
      // Pool exhausted: recycle a shuriken that is already stuck somewhere.
      const stuck = pool.getChildren().find((c) => !(c as Shuriken).isFlying) as Shuriken | undefined;
      if (!stuck) return null;
      stuck.release();
      s = pool.get() as Shuriken;
    }
    s.throwAt(fromX, fromY, toX, toY, speed);
    return s;
  }

  // --- Cooldowns, layers & debug ---------------------------------------------------------------

  /** Small bars under the feet while dash (white) or sword (blue) is recharging. */
  private drawCooldowns() {
    const g = this.cooldownGfx.clear();
    const p = this.player;
    if (p.dead) return;
    const x = p.body.center.x - BAR.width / 2;
    let y = p.body.bottom + 5;
    for (const [ready, color] of [[p.dashReadiness, BAR.dashColor], [p.slashReadiness, BAR.slashColor]] as const) {
      if (ready < 1) {
        g.fillStyle(0x000000, 0.6).fillRect(x - 1, y - 1, BAR.width + 2, BAR.height + 2);
        g.fillStyle(color, 1).fillRect(x, y, BAR.width * ready, BAR.height);
        y += BAR.height + BAR.gap;
      }
    }
  }

  private addTree(t: Tree, baseY: number) {
    return this.add
      .image(t.x, baseY, 'tree')
      .setOrigin(0.5, 1)
      .setScale(t.scale ?? 1)
      .setFlipX(!!t.flip);
  }

  private addLayer(key: string, factor: number, height: number, drift = false) {
    const sprite = this.add.tileSprite(VIEW_X, VIEW_Y, VIEW_WIDTH, height, key).setOrigin(0).setScrollFactor(0);
    this.layers.push({ sprite, factor, drift });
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
    for (const p of level1.platforms) this.debugGfx.strokeRect(p.x, p.y, p.width, p.height);
    const arc = this.player.slashHitbox();
    if (arc) this.debugGfx.lineStyle(2, 0xff3030).strokeRectShape(arc);
  }
}

/** Grass-topped earth block in the style of the level art (black outline, green top). */
function drawPlatform(g: Phaser.GameObjects.Graphics, p: Platform) {
  const grass = Math.min(6, p.height / 3);
  g.fillStyle(0x6b3a10).fillRect(p.x, p.y, p.width, p.height);
  g.fillStyle(0x00a800).fillRect(p.x, p.y, p.width, grass);
  g.lineStyle(3, 0x000000).strokeRect(p.x, p.y, p.width, p.height);
  g.lineStyle(2, 0x000000).lineBetween(p.x, p.y + grass, p.x + p.width, p.y + grass);
}
