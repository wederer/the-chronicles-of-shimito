import type Phaser from 'phaser';
import { openReport } from '../report/report';
import { openSettings } from '../settings/menu';
import { el, holdGame, onceResumed, showPanel } from './overlay';

export type GameMenuActions = { reset(): void; restart(): void; title(): void };

/** Pauses the game and offers what the keyboard does with Enter, T, B and Esc, for touch players. */
export function openGameMenu(g: Phaser.Game, actions: GameMenuActions) {
  const resume = holdGame(g);
  if (!resume) return;
  const item = (label: string, action: () => void) =>
    el('button', {
      type: 'button',
      className: 'rp-item',
      textContent: label,
      onclick: () => {
        close();
        onceResumed(g, action);
      },
    });
  const panel = el(
    'div',
    { className: 'rp-panel rp-menu' },
    el('h2', { textContent: 'Paused' }),
    el('button', { type: 'button', className: 'rp-btn rp-primary', textContent: 'Continue', onclick: () => close() }),
    item('Restart level', actions.restart),
    item('Move the beaver to the start', actions.reset),
    item('Settings', openSettings),
    item('Report a bug or idea', () => openReport()),
    item('Title screen', actions.title),
  );
  const close = showPanel(panel, resume);
}
