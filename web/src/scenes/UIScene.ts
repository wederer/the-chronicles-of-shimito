import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, PLAYER } from '../config';
import { isTouchMode } from '../touch/controls';
import type { GameScene } from './GameScene';

/**
 * HUD drawn over the game at native resolution (the game camera is zoomed, which would blur
 * text). Runs in parallel with GameScene, which launches it, and reads its state every frame.
 */
export class UIScene extends Phaser.Scene {
  private hearts: Phaser.GameObjects.Text[] = [];
  private enemyCount!: Phaser.GameObjects.Text;
  private debugText!: Phaser.GameObjects.Text;
  private noticeText!: Phaser.GameObjects.Text;
  private keyHelp!: Phaser.GameObjects.Text;
  private shownEnd: string | null = null;

  constructor() {
    super('UI');
  }

  create() {
    this.hearts = [];
    this.shownEnd = null;
    for (let i = 0; i < PLAYER.maxHp; i++) {
      this.hearts.push(this.add.text(18 + i * 36, 12, '♥', { fontSize: '36px', color: '#e8323c' }).setStroke('#000', 5));
    }
    this.enemyCount = this.add.text(20, 58, '', { fontSize: '18px', color: '#ffffff' }).setShadow(1, 1, '#000', 2);
    this.keyHelp = this.add
      .text(GAME_WIDTH / 2, GAME_HEIGHT - 12, `A/D move · Space jump · Click throw · Right-click/J sword · Shift+dir dash\nR gnaw tree · Q summon log · F hook, F again reel in, Space let go\nEnter reset · Esc title · \` debug · B report · T settings${import.meta.env.DEV ? ' · E editor' : ''}`, {
        fontSize: '16px',
        color: '#ffffff',
        align: 'center',
      })
      .setOrigin(0.5, 1)
      .setShadow(1, 1, '#000', 2);
    this.debugText = this.add
      .text(16, 88, '', { fontFamily: 'monospace', fontSize: '15px', color: '#ffffff', backgroundColor: '#00000088', padding: { x: 6, y: 4 } })
      .setVisible(false);
    this.noticeText = this.add.text(GAME_WIDTH / 2, 70, '', { fontSize: '22px', color: '#ffd34d', fontStyle: 'bold' }).setOrigin(0.5, 0).setStroke('#000', 5);
  }

  update() {
    const game = this.scene.get('Game') as GameScene;
    if (!game.sys.isActive()) return;
    const hud = game.hudState();
    this.hearts.forEach((h, i) => h.setColor(i < hud.hp ? '#e8323c' : '#3a3a3a'));
    this.enemyCount.setText(`Ninja beavers left: ${hud.enemiesLeft}   Wood: ${hud.wood}`);
    // Phones show the picture at about half size: larger text there.
    const onTouch = isTouchMode();
    this.keyHelp.setVisible(!onTouch);
    this.enemyCount.setFontSize(onTouch ? 26 : 18);
    this.noticeText.setFontSize(onTouch ? 32 : 22);
    this.debugText.setVisible(hud.debugLines !== null).setText(hud.debugLines ?? []);
    this.noticeText.setText(game.notice && game.time.now < game.notice.until ? game.notice.text : '');
    if (hud.state !== 'playing' && this.shownEnd !== hud.state) {
      this.shownEnd = hud.state;
      this.time.delayedCall(hud.state === 'won' ? 600 : 900, () => this.showEnd(hud.state === 'won'));
    }
  }

  private showEnd(won: boolean) {
    const [title, color] = won ? ['Level clear!', '#ffd34d'] : ['You were defeated', '#ff6b6b'];
    this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x000000, 0.55).setOrigin(0);
    this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2 - 24, title, { fontSize: '56px', color, fontStyle: 'bold' }).setOrigin(0.5).setStroke('#000', 7);
    if (!isTouchMode()) {
      this.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2 + 40, 'Enter: play again  ·  Esc: title screen', { fontSize: '22px', color: '#ffffff' }).setOrigin(0.5);
      return;
    }
    const game = this.scene.get('Game') as GameScene;
    const button = (x: number, label: string, action: () => void) =>
      this.add
        .text(x, GAME_HEIGHT / 2 + 85, label, { fontSize: '34px', fontStyle: 'bold', color: '#ffffff', backgroundColor: '#2c2f40', padding: { x: 28, y: 24 } })
        .setOrigin(0.5)
        .setInteractive()
        .on('pointerup', action);
    button(GAME_WIDTH / 2 - 180, 'Play again', () => game.restartLevel());
    button(GAME_WIDTH / 2 + 180, 'Title screen', () => game.toTitle());
  }
}
