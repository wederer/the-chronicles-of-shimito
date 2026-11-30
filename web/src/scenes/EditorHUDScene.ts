import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import { BRUSHES, HUD_BAR_HEIGHT, type EditorScene } from './EditorScene';

const HELP =
  'Left: paint / place, drag things to move · Right: erase / delete · Middle-drag, wheel, WASD: scroll (Shift: faster)\n' +
  'Ctrl/Cmd+Z undo, +Shift redo · G grid · R auto patrol · F flip tree, Shift+F front/back · +/− width · E play · P play from cursor · B report';

/** Editor toolbar and status, drawn at native resolution over the zoomed EditorScene. */
export class EditorHUDScene extends Phaser.Scene {
  private title!: Phaser.GameObjects.Text;
  private status!: Phaser.GameObjects.Text;
  private brushButtons: Phaser.GameObjects.Text[] = [];
  private issuesText!: Phaser.GameObjects.Text;
  private hoverText!: Phaser.GameObjects.Text;
  private noticeText!: Phaser.GameObjects.Text;

  constructor() {
    super('EditorHUD');
  }

  private get editor() {
    return this.scene.get('Editor') as EditorScene;
  }

  create() {
    this.brushButtons = [];
    this.add.rectangle(0, 0, GAME_WIDTH, HUD_BAR_HEIGHT, 0x000000, 0.72).setOrigin(0);
    this.title = this.add.text(14, 10, '', { fontSize: '20px', color: '#ff8c1a', fontStyle: 'bold' });
    this.status = this.add.text(GAME_WIDTH - 14, 12, '', { fontSize: '17px' }).setOrigin(1, 0);

    let x = 14;
    BRUSHES.forEach((b, i) => {
      const t = this.button(x, 46, `${i + 1} ${b.label}`, () => this.editor.setBrush(i));
      this.brushButtons.push(t);
      x += t.width + 6;
    });

    // Right side: level size and play.
    const right: [string, () => void][] = [
      ['▶ Play', () => this.editor.play()],
      ['Height +', () => this.editor.resize(0, 5)],
      ['Height −', () => this.editor.resize(0, -5)],
      ['Width +', () => this.editor.resize(5, 0)],
      ['Width −', () => this.editor.resize(-5, 0)],
    ];
    let rx = GAME_WIDTH - 14;
    for (const [label, action] of right) {
      const t = this.button(rx, 46, label, action).setOrigin(1, 0);
      rx -= t.width + 6;
    }

    this.issuesText = this.add.text(GAME_WIDTH - 14, HUD_BAR_HEIGHT + 8, '', { fontSize: '15px', align: 'right', backgroundColor: '#000000aa', padding: { x: 6, y: 4 } }).setOrigin(1, 0);
    this.hoverText = this.add.text(14, GAME_HEIGHT - 62, '', { fontSize: '16px', color: '#ffffff', backgroundColor: '#000000aa', padding: { x: 6, y: 3 } }).setOrigin(0, 1);
    this.add
      .text(14, GAME_HEIGHT - 8, HELP, { fontSize: '14px', color: '#ffffff', backgroundColor: '#000000aa', padding: { x: 6, y: 4 }, lineSpacing: 2 })
      .setOrigin(0, 1);
    this.noticeText = this.add
      .text(GAME_WIDTH / 2, HUD_BAR_HEIGHT + 40, '', { fontSize: '22px', color: '#ffd34d', fontStyle: 'bold' })
      .setOrigin(0.5, 0)
      .setStroke('#000', 5);
  }

  update() {
    const editor = this.editor;
    if (!editor.sys.isActive()) return;
    const s = editor.hudState();
    this.title.setText(`LEVEL EDITOR · ${s.name} (${s.key}.json) · ${s.size} tiles`);
    this.status.setText(s.save).setColor(s.saveOk ? (s.save === 'saved' ? '#7dff7d' : '#ffffff') : '#ff6b6b');
    this.brushButtons.forEach((b, i) => b.setBackgroundColor(i === editor.brush ? '#ff8c1a' : '#333333').setColor(i === editor.brush ? '#000000' : '#ffffff'));
    const errors = s.issues.filter((i) => i.severity === 'error').length;
    const shown = s.issues.slice(0, 6).map((i) => `${i.severity === 'error' ? '✖' : '⚠'} ${i.where}: ${i.message}`);
    if (s.issues.length > shown.length) shown.push(`… and ${s.issues.length - shown.length} more (npm run levels -- check)`);
    this.issuesText
      .setText(shown)
      .setColor(errors ? '#ff8080' : '#ffd34d')
      .setVisible(shown.length > 0);
    this.hoverText.setText(s.hoverInfo).setVisible(!!s.hoverInfo);
    this.noticeText.setText(s.notice ?? '');
  }

  private button(x: number, y: number, label: string, action: () => void) {
    return this.add
      .text(x, y, label, { fontSize: '16px', color: '#ffffff', backgroundColor: '#333333', padding: { x: 7, y: 5 } })
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', action);
  }
}
