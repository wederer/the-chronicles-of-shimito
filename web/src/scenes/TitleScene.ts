import Phaser from 'phaser';
import { CLOUD_DRIFT, GAME_HEIGHT, GAME_WIDTH, PARALLAX, TREES, ZOOM } from '../config';
import { ShishiOdoshi } from '../decor/ShishiOdoshi';
import { openReport } from '../report/report';
import { openSettings } from '../settings/menu';

// The title is laid out in canvas pixels (1280x720) so the text stays crisp; the 600 px tall
// level art is scaled by ZOOM to fill the height, exactly as the game camera does.
const S = ZOOM;
const GROUND_Y = 499 * S;
const PAN_SPEED = 40; // world px/s the background scrolls behind the title
const SHISHI_X = 1150; // where the shishi-odoshi starts; it scrolls with the ground and wraps around

const CONTROLS = [
  ['A / D', 'move'],
  ['Space', 'jump (hold for higher)'],
  ['Left click', 'throw shuriken'],
  ['Right click / J', 'sword'],
  ['Shift', 'dash (toward WASD / arrows)'],
  ['R / Q / F', 'gnaw / log / hook'],
];

/** Title screen: slowly scrolling level art, the two beavers, controls, and "press to start". */
export class TitleScene extends Phaser.Scene {
  private layers: { sprite: Phaser.GameObjects.TileSprite; factor: number; drift: boolean }[] = [];
  private trees: { img: Phaser.GameObjects.Image; x: number }[] = [];
  private shishi!: ShishiOdoshi;
  private scroll = 0;
  private starting = false;

  constructor() {
    super('Title');
  }

  create() {
    this.layers = [];
    this.trees = [];
    this.scroll = 0;
    this.starting = false;

    this.add.image(0, 0, 'level1-bg1').setOrigin(0).setScale(S);
    const layer = (key: string, factor: number, height: number, drift = false) => {
      const sprite = this.add.tileSprite(0, 0, GAME_WIDTH, height, key).setOrigin(0).setTileScale(S);
      this.layers.push({ sprite, factor, drift });
    };
    layer('level1-bg2', PARALLAX.bg2, GAME_HEIGHT);
    layer('level1-bg3', PARALLAX.bg3, GROUND_Y);
    layer('level1-bg4', PARALLAX.bg4, GAME_HEIGHT, true);
    const ground = this.add.tileSprite(0, GROUND_Y, GAME_WIDTH, GAME_HEIGHT - GROUND_Y, 'level1-ground').setOrigin(0).setTileScale(S);
    this.layers.push({ sprite: ground, factor: 1, drift: false });

    // A row of background trees scrolling with the ground.
    for (const [x, scale, flip] of [[60, 1, false], [330, 0.9, true], [560, 1.1, false], [800, 0.95, true], [1040, 1.05, false], [1260, 0.9, true]] as const) {
      this.addTree(x, scale, flip, 2).setTint(TREES.backTint);
    }

    // The most important feature: a shishi-odoshi, clacking now and then (behind the characters).
    this.shishi = new ShishiOdoshi(this, SHISHI_X, GROUND_Y + 2, () => {
      const onScreen = this.shishi.x > -60 && this.shishi.x < GAME_WIDTH + 60;
      if (onScreen && !this.sound.locked) this.sound.play('clack', { volume: 0.5 });
    }).setScale(S);

    // The hero walks in place while the world scrolls; the purple ninja waits on the right.
    this.add.sprite(250, GROUND_Y - 68 * S + 2, 'biber-walk1').setScale(S).play('biber-walk');
    const enemy = this.add.sprite(1010, GROUND_Y - 55 * S + 2, 'enemy1').setScale(S).setFlipX(true);
    this.tweens.add({ targets: enemy, angle: { from: -4, to: 4 }, duration: 500, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

    this.add
      .text(GAME_WIDTH / 2, 120, 'The Chronicles\nof Shimito', { fontSize: '76px', fontStyle: 'bold', color: '#ff8c1a', align: 'center', lineSpacing: -8 })
      .setOrigin(0.5)
      .setStroke('#000', 10)
      .setShadow(4, 4, '#000', 0, true, true);
    this.add
      .text(GAME_WIDTH / 2, 215, 'a beaver ninja adventure', { fontSize: '26px', color: '#ffffff', fontStyle: 'italic' })
      .setOrigin(0.5)
      .setStroke('#000', 5);

    // Controls card.
    const rowH = 28;
    const cardW = 430;
    const cardX = GAME_WIDTH / 2 - cardW / 2;
    const cardY = 262;
    this.add.rectangle(cardX, cardY, cardW, 30 + CONTROLS.length * rowH, 0x000000, 0.55).setOrigin(0).setStrokeStyle(2, 0xffffff, 0.6);
    CONTROLS.forEach(([key, action], i) => {
      const y = cardY + 16 + i * rowH;
      this.add.text(cardX + 205, y, key, { fontSize: '19px', color: '#ffd34d', fontStyle: 'bold' }).setOrigin(1, 0);
      this.add.text(cardX + 222, y, action, { fontSize: '19px', color: '#ffffff' });
    });

    const prompt = this.add
      .text(GAME_WIDTH / 2, 485, 'Click or press Enter to start', { fontSize: '32px', color: '#ffffff', fontStyle: 'bold' })
      .setOrigin(0.5)
      .setStroke('#000', 6);
    this.tweens.add({ targets: prompt, alpha: 0.25, duration: 650, yoyo: true, repeat: -1 });

    this.add
      .text(GAME_WIDTH - 10, GAME_HEIGHT - 8, 'web prototype of a 2011 Java game', { fontSize: '14px', color: '#ffffffaa' })
      .setOrigin(1, 1);

    this.input.keyboard!.once('keydown-ENTER', () => this.start());
    this.input.keyboard!.once('keydown-SPACE', () => this.start());
    // Report and settings buttons, bottom left. Clicks on them must not also start the game.
    const button = (x: number, label: string, action: () => void) => {
      const t = this.add
        .text(x, GAME_HEIGHT - 10, label, { fontSize: '16px', color: '#ffffff', backgroundColor: '#000000aa', padding: { x: 8, y: 5 } })
        .setOrigin(0, 1)
        .setInteractive({ useHandCursor: true })
        .on('pointerover', () => t.setColor('#ffd34d'))
        .on('pointerout', () => t.setColor('#ffffff'))
        .on('pointerdown', action);
      return t;
    };
    const report = button(12, '⚑ Report a bug or idea (B)', () => openReport());
    button(report.x + report.width + 10, '⚙ Settings (T)', openSettings);
    this.input.on('pointerdown', (_p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      if (over.length === 0) this.start();
    });
    this.cameras.main.fadeIn(300);
  }

  update(_time: number, delta: number) {
    this.scroll += PAN_SPEED * (delta / 1000);
    for (const { sprite, factor, drift } of this.layers) {
      // tilePosition is in texture pixels, which the tile scale enlarges on screen.
      sprite.tilePositionX = this.scroll * factor + (drift ? (this.scroll / PAN_SPEED) * CLOUD_DRIFT : 0);
    }
    // Trees move with the ground and wrap around.
    const span = GAME_WIDTH + 200;
    for (const t of this.trees) {
      t.img.x = Phaser.Math.Wrap(t.x - this.scroll * S, -100, span - 100);
    }
    this.shishi.x = Phaser.Math.Wrap(SHISHI_X - this.scroll * S, -180, GAME_WIDTH + 180);
    this.shishi.step(delta);
  }

  private addTree(x: number, scale: number, flip: boolean, sink: number) {
    const img = this.add.image(x, GROUND_Y + sink, 'tree').setOrigin(0.5, 1).setScale(scale * S).setFlipX(flip);
    this.trees.push({ img, x });
    return img;
  }

  private start() {
    if (this.starting) return;
    this.starting = true;
    // The click/keypress that got us here also unlocks browser audio; wait for that if needed.
    const yoo = () => this.sound.play('yoo', { volume: 0.6 });
    if (this.sound.locked) this.sound.once(Phaser.Sound.Events.UNLOCKED, yoo);
    else yoo();
    this.cameras.main.fadeOut(300, 0, 0, 0);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => this.scene.start('Game'));
  }
}
