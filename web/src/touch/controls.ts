import Phaser from 'phaser';
import { TOUCH } from '../config';
import { offersFullscreen, toggleFullscreen } from '../ui/fullscreen';
import { el, overlayOpen } from '../ui/overlay';
import { ICONS } from './icons';
import { TOUCH_CSS } from './style';

/**
 * On-screen controls for phones and tablets: a stick under the left thumb, buttons around the
 * right one. They are HTML on top of the page rather than part of the canvas: that way they keep a
 * finger-sized format on every screen and can use the black bars beside the picture.
 *
 * GameScene shows them while it runs, reads `touch` every frame next to the keyboard, and gets
 * everything that happens once (dash, throw, …) through its handlers.
 */

type Vec = { x: number; y: number };
export type AimAction = 'throw' | 'hook' | 'log';
/** A button that needs a target. `drag`: which way it is dragged (at most 1 long), null for a tap. */
export type Aim = { action: AimAction; drag: Vec | null };

/** What the fingers are doing right now. */
export const touch = {
  x: 0, // the stick, 8 ways like the keys: -1, 0 or 1 each
  y: 0,
  jump: false,
  gnaw: false,
  aim: null as Aim | null, // for the preview while a finger is on the button
};

export type TouchHandlers = {
  slash(): void;
  dash(): void;
  /** An aim button goes down. Return true if that did it already; letting go then does nothing. */
  press(action: AimAction): boolean;
  /** An aim button was let go. */
  fire(aim: Aim): void;
  menu(): void;
};

// The buttons around the right thumb: jump in the corner, the others in rings around it. In layout
// units (see layout); angles in degrees, 0 is left of jump and 90 above it.
const CORNER = { x: 60, y: 58 };
const PLACES = {
  jump: { size: 84, ring: 0, angle: 0 },
  slash: { size: 64, ring: 94, angle: -4 },
  throw: { size: 64, ring: 94, angle: 43 },
  dash: { size: 64, ring: 94, angle: 90 },
  hook: { size: 56, ring: 147, angle: 19 },
  log: { size: 56, ring: 147, angle: 67 },
  gnaw: { size: 56, ring: 167, angle: 43 },
};
const GUARD_RADIUS = 185;
const PHONE_SIDE = 390; // px, the short side that the layout is made for
const SECTOR = Math.sin(Math.PI / 8); // splits the stick into 8 equal directions

// Starts with what the device has, then follows what the player uses.
let touchMode = window.matchMedia('(pointer: coarse)').matches;
let handlers: TouchHandlers | null = null;
let unit = 1; // px per layout unit
let shown = { wood: -1, roped: false, canGnaw: false };
const releases: (() => void)[] = [];

let root: HTMLElement;
let hookLabel: HTMLElement;
let woodCount: HTMLElement;
let logButton: HTMLElement;
let gnawButton: HTMLElement;

/** Is the player using touch (rather than keyboard and mouse)? Can change at any time. */
export function isTouchMode() {
  return touchMode;
}

/** Shows the controls while `scene` runs, if the player uses touch. Returns how to hide them earlier. */
export function showTouchControls(scene: Phaser.Scene, h: TouchHandlers): () => void {
  handlers = h;
  refresh();
  scene.events.on(Phaser.Scenes.Events.RESUME, layout); // the settings menu can change the size
  const hide = () => {
    scene.events.off(Phaser.Scenes.Events.RESUME, layout);
    scene.events.off(Phaser.Scenes.Events.SHUTDOWN, hide);
    handlers = null;
    refresh();
  };
  scene.events.on(Phaser.Scenes.Events.SHUTDOWN, hide);
  return hide;
}

/** Keeps the buttons in step with the game. Called every frame, so it only touches what changed. */
export function updateTouchControls(now: typeof shown) {
  if (now.wood !== shown.wood) {
    woodCount.textContent = String(now.wood);
    logButton.classList.toggle('tc-empty', now.wood === 0);
  }
  if (now.roped !== shown.roped) hookLabel.textContent = now.roped ? 'Pull in' : 'Hook';
  if (now.canGnaw !== shown.canGnaw) gnawButton.classList.toggle('tc-usable', now.canGnaw);
  shown = now;
}

/** Call once at startup. */
export function installTouchControls(game: Phaser.Game) {
  document.head.append(el('style', { textContent: TOUCH_CSS }));
  const menu = cornerButton('menu', 'Pause and menu', () => handlers?.menu());
  const fullscreen = cornerButton('fullscreen', 'Fullscreen', () => toggleFullscreen(game));
  fullscreen.hidden = !offersFullscreen();
  document.addEventListener('fullscreenchange', () => (fullscreen.innerHTML = document.fullscreenElement ? ICONS.leaveFullscreen : ICONS.fullscreen));
  const guard = el('div', { className: 'tc-guard' });
  place(guard, 0, 0, GUARD_RADIUS * 2);
  track(guard, { down: () => {} });

  const hook = aimButton('hook', 'Hook');
  hookLabel = hook.querySelector('.tc-label')!;
  logButton = aimButton('log', 'Log');
  woodCount = el('span', { className: 'tc-count' });
  logButton.append(woodCount);
  gnawButton = holdButton('gnaw', 'Gnaw');

  root = el(
    'div',
    { className: 'tc', hidden: true },
    el('p', { className: 'tc-turn', textContent: 'Tip: turn your phone sideways for a bigger picture.' }),
    stick(),
    guard,
    gnawButton,
    logButton,
    hook,
    aimButton('throw', 'Throw'),
    tapButton('dash', 'Dash'),
    tapButton('slash', 'Sword'),
    holdButton('jump', 'Jump'),
    el('div', { className: 'tc-corner' }, fullscreen, menu),
  );
  // Without this, browsers follow a touch with mouse events and gestures (double-tap zoom, the
  // magnifier). It also hides the touch from Phaser, which listens on the whole window.
  root.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  document.body.append(root);

  window.addEventListener('resize', layout);
  window.addEventListener('pointerdown', (e) => setTouchMode(e.pointerType !== 'mouse'), true);
  window.addEventListener('keydown', (e) => {
    // Only game keys: phones also send key events, for the volume buttons or while typing a report.
    if (!overlayOpen() && /^(Key|Arrow|Space|Shift|Enter)/.test(e.code)) setTouchMode(false);
  });
  // Nothing may stay pressed if a browser swallows the end of a touch: without any finger on the
  // screen everything is let go. A moment later, because the buttons handle the end first.
  let fingers = 0;
  const count = (e: TouchEvent) => {
    fingers = e.touches.length;
    if (fingers === 0) setTimeout(() => fingers === 0 && releaseAll());
  };
  window.addEventListener('touchstart', count);
  window.addEventListener('touchend', count);
  window.addEventListener('touchcancel', count);
  document.addEventListener('visibilitychange', releaseAll);
}

function setTouchMode(on: boolean) {
  if (on === touchMode) return;
  touchMode = on;
  refresh();
}

function refresh() {
  const show = touchMode && handlers !== null;
  if (show) layout();
  else releaseAll();
  root.hidden = !show;
}

/** Fits the size to the screen and to the settings menu. */
function layout() {
  const side = Math.min(window.innerWidth, window.innerHeight);
  unit = Math.min(1.35, Math.max(0.82, side / PHONE_SIDE)) * TOUCH.size;
  root.style.setProperty('--u', `${unit}px`);
  root.style.opacity = String(TOUCH.opacity);
}

function releaseAll() {
  for (const release of releases) release();
}

type Finger = { down(e: PointerEvent): void; move?(e: PointerEvent): void; up?(cancelled: boolean): void };

/**
 * Follows one finger from touching `node` until it lets go; browsers send a touch to the element
 * it started on, wherever it moves. `cancelled`: the touch was broken off, or the game was paused
 * meanwhile, so it should not do anything any more.
 */
function track(node: HTMLElement, on: Finger) {
  let finger: number | null = null;
  const end = (cancelled: boolean) => {
    if (finger === null) return;
    finger = null;
    node.classList.remove('tc-held');
    on.up?.(cancelled);
  };
  node.classList.add('tc-touchable');
  node.addEventListener('pointerdown', (e) => {
    if (finger !== null || e.pointerType === 'mouse') return;
    finger = e.pointerId;
    node.classList.add('tc-held');
    on.down(e);
  });
  node.addEventListener('pointermove', (e) => {
    if (e.pointerId === finger) on.move?.(e);
  });
  node.addEventListener('pointerup', (e) => {
    if (e.pointerId === finger) end(overlayOpen());
  });
  node.addEventListener('pointercancel', (e) => {
    if (e.pointerId === finger) end(true);
  });
  releases.push(() => end(true));
}

/** The stick appears wherever the thumb lands in its area. */
function stick() {
  const knob = el('div', { className: 'tc-knob' });
  const base = el('div', { className: 'tc-stick' }, knob);
  const area = el('div', { className: 'tc-stick-area' }, base);
  let centre: Vec = { x: 0, y: 0 };
  let origin: Vec = { x: 0, y: 0 }; // the area's corner

  const move = (e: PointerEvent) => {
    const radius = TOUCH.stickRadius * unit;
    let x = e.clientX - centre.x;
    let y = e.clientY - centre.y;
    const length = Math.hypot(x, y);
    if (length > radius) {
      // The stick follows a thumb that goes further, so that turning around stays a short way.
      const excess = 1 - radius / length;
      centre = { x: centre.x + x * excess, y: centre.y + y * excess };
      x -= x * excess;
      y -= y * excess;
    }
    base.style.left = `${centre.x - origin.x}px`;
    base.style.top = `${centre.y - origin.y}px`;
    knob.style.transform = `translate(${x}px, ${y}px)`;

    const tilt = Math.min(length, radius);
    const direction = (part: number) => (tilt > TOUCH.deadZone * radius && Math.abs(part) > tilt * SECTOR ? Math.sign(part) : 0);
    touch.x = direction(x);
    touch.y = direction(y);
  };
  track(area, {
    down(e) {
      const box = area.getBoundingClientRect();
      origin = { x: box.left, y: box.top };
      centre = { x: e.clientX, y: e.clientY };
      move(e);
    },
    move,
    up() {
      touch.x = 0;
      touch.y = 0;
      base.style.left = '';
      base.style.top = '';
      knob.style.transform = '';
    },
  });
  return area;
}

function place(node: HTMLElement, ring: number, angle: number, size: number) {
  const a = (angle * Math.PI) / 180;
  const u = (n: number) => `calc(${n.toFixed(1)} * var(--u))`;
  node.style.right = u(CORNER.x + ring * Math.cos(a) - size / 2);
  node.style.bottom = u(CORNER.y + ring * Math.sin(a) - size / 2);
  node.style.width = u(size);
  node.style.height = u(size);
}

function button(name: keyof typeof PLACES, label: string) {
  const node = el('button', { type: 'button', className: `tc-btn tc-${name}`, tabIndex: -1, innerHTML: ICONS[name] });
  node.append(el('span', { className: 'tc-label', textContent: label }));
  place(node, PLACES[name].ring, PLACES[name].angle, PLACES[name].size);
  return node;
}

/** A small one at the top right. */
function cornerButton(name: 'menu' | 'fullscreen', label: string, action: () => void) {
  const node = el('button', { type: 'button', className: `tc-btn tc-${name}`, tabIndex: -1, innerHTML: ICONS[name], ariaLabel: label });
  track(node, { down: () => {} });
  node.addEventListener('touchend', action); // the event at which every browser allows fullscreen
  return node;
}

/** Acts right when it is touched. */
function tapButton(name: 'slash' | 'dash', label: string) {
  const node = button(name, label);
  track(node, { down: () => handlers?.[name]() });
  return node;
}

/** Is on for as long as it is held. */
function holdButton(name: 'jump' | 'gnaw', label: string) {
  const node = button(name, label);
  track(node, { down: () => (touch[name] = true), up: () => (touch[name] = false) });
  return node;
}

/**
 * Acts when it is let go: a tap lets the game pick the target, dragging away from the button aims.
 * Dragging back onto it changes one's mind.
 */
function aimButton(action: AimAction, label: string) {
  const node = button(action, label);
  const icon = node.querySelector('svg')!;
  let start: Vec = { x: 0, y: 0 };
  let aim: Aim | null = null;
  let dragged = false;
  let done = false;

  track(node, {
    down(e) {
      start = { x: e.clientX, y: e.clientY };
      dragged = false;
      done = !handlers || handlers.press(action);
      aim = touch.aim = done ? null : { action, drag: null };
    },
    move(e) {
      if (done) return;
      const x = e.clientX - start.x;
      const y = e.clientY - start.y;
      const length = Math.hypot(x, y);
      const outside = length > TOUCH.aimDeadZone * unit;
      dragged ||= outside;
      if (!dragged) return;
      const full = Math.max(length, TOUCH.aimDrag * unit);
      const drag = { x: x / full, y: y / full };
      aim = touch.aim = outside ? { action, drag } : null;
      icon.style.transform = `translate(${drag.x * 25}%, ${drag.y * 25}%)`;
    },
    up(cancelled) {
      icon.style.transform = '';
      touch.aim = null;
      if (aim && !cancelled) handlers?.fire(aim);
      aim = null;
    },
  });
  return node;
}
