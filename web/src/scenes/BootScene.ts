import Phaser from 'phaser';

/** Minimal first scene: anything the loading screen itself needs would go here. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create() {
    this.scene.start('Preload');
  }
}
