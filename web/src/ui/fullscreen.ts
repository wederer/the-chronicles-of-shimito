import type Phaser from 'phaser';
import { el, holdGame, showPanel } from './overlay';

// Browsers on iPhones let only videos fill the screen. A page started from the home screen has no
// browser bars either, so that is what the button explains there.
const IPHONE = /iPhone|iPod/.test(navigator.userAgent);
const FROM_HOME_SCREEN = window.matchMedia('(display-mode: standalone)').matches;

/** Can a fullscreen button do anything here? */
export function offersFullscreen() {
  return document.fullscreenEnabled || (IPHONE && !FROM_HOME_SCREEN);
}

/** Hides the browser's bars, or shows them again. Browsers only allow it at the end of a tap or click. */
export async function toggleFullscreen(g: Phaser.Game) {
  if (!document.fullscreenEnabled) return explainHomeScreen(g);
  try {
    if (document.fullscreenElement) return await document.exitFullscreen();
    // The whole page rather than the canvas: the touch controls and dialogs are HTML beside it.
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    // Android then also turns the picture sideways. Not every browser has this, so neither do TypeScript's types.
    await (screen.orientation as ScreenOrientation & { lock?(to: string): Promise<void> }).lock?.('landscape');
  } catch {
    // Refused: the game works without it.
  }
}

function explainHomeScreen(g: Phaser.Game) {
  const resume = holdGame(g);
  if (!resume) return;
  const step = (text: string) => el('li', { textContent: text });
  const panel = el(
    'div',
    { className: 'rp-panel rp-menu' },
    el('h2', { textContent: 'Fullscreen on an iPhone' }),
    el('p', { textContent: 'Browsers on iPhones cannot do that for a web page, but the home screen can:' }),
    el('ol', {}, step('Open this page in Safari and tap Share (since iOS 26 behind the ••• button).'), step('Choose “Add to Home Screen”.'), step('Start the game with the new icon.')),
    el('button', { type: 'button', className: 'rp-btn rp-primary', textContent: 'OK', onclick: () => close() }),
  );
  const close = showPanel(panel, resume);
}
