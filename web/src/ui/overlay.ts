import type Phaser from 'phaser';
import { OVERLAY_CSS } from './style';

/** Shared by the HTML overlays on top of the game: the report form and the settings menu. */

let isOpen = false;

/** Only one overlay at a time; their hotkeys check this. */
export function overlayOpen() {
  return isOpen;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {}, ...children: (Node | string)[]) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
}

/** Calls `open` when one of the keys is pressed, unless an overlay is open or someone is typing. */
export function onHotkey(codes: string[], open: () => void) {
  window.addEventListener('keydown', (e) => {
    if (isOpen || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const target = e.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (!codes.includes(e.code)) return;
    e.preventDefault();
    open();
  });
}

/** Pauses the game until the returned function is called. Returns null if an overlay is open. */
export function holdGame(g: Phaser.Game): (() => void) | null {
  if (isOpen) return null;
  isOpen = true;
  const scenes = g.scene.getScenes(true);
  for (const s of scenes) s.scene.pause();
  if (g.input.keyboard) g.input.keyboard.enabled = false; // keys go to the page
  return () => {
    isOpen = false;
    if (g.input.keyboard) g.input.keyboard.enabled = true;
    for (const s of scenes) {
      s.input.keyboard?.resetKeys(); // keys pressed while the overlay was open must not stick
      s.scene.resume();
    }
  };
}

/** Shows a dialog panel; Escape closes it. Returns the function that closes it. */
export function showPanel(panel: HTMLElement, onClose: () => void) {
  if (!document.getElementById('rp-style')) document.head.append(el('style', { id: 'rp-style', textContent: OVERLAY_CSS }));
  const root = el('div', { className: 'rp-backdrop' }, panel);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  const close = () => {
    root.remove();
    window.removeEventListener('keydown', onKey);
    onClose();
  };
  window.addEventListener('keydown', onKey);
  document.body.append(root);
  return close;
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
