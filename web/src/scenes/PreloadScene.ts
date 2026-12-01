import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';

const SPRITES = [
  'biber-walk1', 'biber-walk2', 'biber-walk3',
  'biber-sword1', 'biber-sword2', 'biber-sword3',
  'biber-slash1', 'biber-slash2', 'biber-slash3',
  'enemy1', 'enemy2', 'shuriken', 'tree',
  'dash1', 'dash2', 'dash3', 'dash4', 'dash5', 'dash6', 'dash7',
];
const BACKGROUNDS = ['level1-bg1', 'level1-bg2', 'level1-bg3', 'level1-bg4', 'level1-ground'];
const SOUNDS = ['jump', 'land', 'yoo', 'dash', 'clack', 'gnaw', 'poof', 'deny', 'hook', 'hookhit', 'splash', 'block'];

/** Loads every asset with a progress bar, then registers the animations. */
export class PreloadScene extends Phaser.Scene {
  constructor() {
    super('Preload');
  }

  preload() {
    const barW = 400;
    const x = (GAME_WIDTH - barW) / 2;
    const y = GAME_HEIGHT / 2;
    this.add.rectangle(x, y, barW, 16).setOrigin(0, 0.5).setStrokeStyle(2, 0xffffff);
    const bar = this.add.rectangle(x + 2, y, 0, 10, 0xff8c1a).setOrigin(0, 0.5);
    this.add.text(GAME_WIDTH / 2, y - 40, 'The Chronicles of Shimito', { fontSize: '24px' }).setOrigin(0.5);
    this.load.on('progress', (p: number) => (bar.width = (barW - 4) * p));

    this.load.setPath('assets');
    for (const key of SPRITES) this.load.image(key, `sprites/${key}.png`);
    for (const key of BACKGROUNDS) this.load.image(key, `bg/${key}.png`);
    for (const key of SOUNDS) this.load.audio(key, `audio/${key}.wav`);
  }

  create() {
    const frames = (...keys: string[]) => keys.map((key) => ({ key }));
    // Same 1-2-3-2 walk cycle as the original WalkCycleThread.
    this.anims.create({ key: 'biber-walk', frames: frames('biber-walk1', 'biber-walk2', 'biber-walk3', 'biber-walk2'), frameRate: 13, repeat: -1 });
    this.anims.create({ key: 'biber-sword-walk', frames: frames('biber-sword1', 'biber-sword2', 'biber-sword3', 'biber-sword2'), frameRate: 8, repeat: -1 });
    this.anims.create({ key: 'biber-slash', frames: frames('biber-slash1', 'biber-slash2', 'biber-slash3'), frameRate: 16 });
    this.anims.create({ key: 'biber-dash', frames: frames('dash1', 'dash2', 'dash3', 'dash4', 'dash5', 'dash6', 'dash7'), frameRate: 32 }); // 7 frames over the 220 ms dash

    this.scene.start('Title');
  }
}
