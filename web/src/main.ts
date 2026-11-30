import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, PHYSICS } from './config';
import { BootScene } from './scenes/BootScene';
import { PreloadScene } from './scenes/PreloadScene';
import { GameScene } from './scenes/GameScene';
import { TitleScene } from './scenes/TitleScene';
import { UIScene } from './scenes/UIScene';
import { EditorScene } from './scenes/EditorScene';
import { EditorHUDScene } from './scenes/EditorHUDScene';
import { installReporter } from './report/report';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  backgroundColor: '#0b0d1a',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  physics: {
    default: 'arcade',
    arcade: { gravity: { x: 0, y: PHYSICS.gravity }, fps: PHYSICS.fps, debug: false },
  },
  scene: [BootScene, PreloadScene, TitleScene, GameScene, UIScene, EditorScene, EditorHUDScene],
});

// B or F8 anywhere (and a button on the title screen) opens the bug/idea report form. The text
// says where in the game the report was made.
installReporter(game, () => {
  const scenes = game.scene;
  if (scenes.isActive('Game')) return (scenes.getScene('Game') as GameScene).reportContext();
  if (scenes.isActive('Editor')) return (scenes.getScene('Editor') as EditorScene).reportContext();
  if (scenes.isActive('Title')) return { where: 'title screen' };
  return { where: scenes.getScenes(true).map((s) => s.sys.settings.key).join(', ') || 'loading' };
});

// Handy for poking at the running game from the browser console during development.
if (import.meta.env.DEV) (window as unknown as { game: Phaser.Game }).game = game;
