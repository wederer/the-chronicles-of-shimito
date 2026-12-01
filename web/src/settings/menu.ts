import type Phaser from 'phaser';
import { openReport } from '../report/report';
import { el, holdGame, onHotkey, showPanel } from '../ui/overlay';
import { paramsIn, SETTINGS, type Group, type Param } from './schema';
import { changes, isChanged, saveSettings, setParam } from './store';

/**
 * The settings menu: pauses the game and shows the tuning values in tiers (Hookshot › Shooting ›
 * Distance). Changes apply right away, are remembered in this browser, and can be reported as a
 * GitHub issue through the report form.
 */

let game: Phaser.Game | null = null;
let restartLevel: () => void = () => {};
let path: Group[] = [SETTINGS]; // stays where it was, to try a value and come straight back

/** Call once at startup. `restart` restarts the level, if one is running. */
export function installSettings(g: Phaser.Game, restart: () => void) {
  game = g;
  restartLevel = restart;
  onHotkey(['KeyT'], openSettings);
}

export function openSettings() {
  const resume = game && holdGame(game);
  if (!resume) return;

  const crumbs = el('div', { className: 'rp-crumbs' });
  const list = el('div', { className: 'rp-list' });
  const status = el('p', { className: 'rp-status' });
  const reset = el('button', { type: 'button', className: 'rp-btn' });
  const report = el('button', { type: 'button', className: 'rp-btn' });
  const restart = el('button', { type: 'button', className: 'rp-btn', textContent: 'Restart level' });
  const play = el('button', { type: 'button', className: 'rp-btn rp-primary', textContent: 'Back to the game (T)' });
  const panel = el(
    'div',
    { className: 'rp-panel rp-settings' },
    el('h2', { textContent: 'Settings' }),
    crumbs,
    list,
    status,
    el('div', { className: 'rp-actions' }, reset, report, restart, play),
  );

  const here = () => path[path.length - 1];
  const go = (to: Group[]) => {
    path = to;
    render();
  };

  /** Everything that depends on the current values. */
  const updateState = () => {
    const all = changes();
    const inHere = paramsIn(here()).filter(isChanged).length;
    const what = path.length === 1 ? 'all' : 'this page';
    reset.textContent = inHere ? `Reset ${what} (${inHere})` : `Reset ${what}`;
    reset.disabled = inHere === 0;
    report.textContent = `Report changed values (${all.length})`;
    report.disabled = all.length === 0;
    status.textContent = all.some(({ param }) => param.restart) ? 'Values marked ↻ take effect when the level restarts.' : '';
  };

  const groupButton = (g: Group) => {
    const n = paramsIn(g).filter(isChanged).length;
    return el(
      'button',
      { type: 'button', className: 'rp-item', onclick: () => go([...path, g]) },
      el('span', { textContent: g.title }),
      el('span', { className: 'rp-hint', textContent: `${n ? `${n} changed  ` : ''}›` }),
    );
  };

  const paramRow = (p: Param) => {
    const name = el('span', { className: 'rp-name', textContent: p.label + (p.restart ? ' ↻' : '') });
    const range = { min: String(p.min), max: String(p.max), step: String(p.step) };
    const slider = el('input', { type: 'range', ...range });
    const number = el('input', { type: 'number', className: 'rp-input rp-number', ...range });
    const undo = el('button', { type: 'button', className: 'rp-tool', textContent: '↶', title: `Back to ${p.fallback}` });
    slider.setAttribute('aria-label', p.label);
    number.setAttribute('aria-label', p.label);
    undo.setAttribute('aria-label', `Reset ${p.label}`);
    const row = el('div', { className: 'rp-param' }, name, slider, number, el('span', { className: 'rp-hint rp-unit', textContent: p.unit }), undo);
    const show = (typing = false) => {
      slider.value = String(p.get());
      if (!typing) number.value = String(p.get());
      row.classList.toggle('rp-changed', isChanged(p));
      undo.style.visibility = isChanged(p) ? 'visible' : 'hidden';
    };
    const change = (v: number, typing = false) => {
      setParam(p, v);
      saveSettings();
      show(typing);
      updateState();
    };
    slider.oninput = () => change(slider.valueAsNumber);
    // While typing, a value outside the range is not applied yet; leaving the field corrects it.
    number.oninput = () => number.valueAsNumber >= p.min && number.valueAsNumber <= p.max && change(number.valueAsNumber, true);
    number.onchange = () => (Number.isFinite(number.valueAsNumber) ? change(number.valueAsNumber) : show());
    undo.onclick = () => change(p.fallback);
    show();
    return row;
  };

  const render = () => {
    crumbs.replaceChildren(
      ...path.flatMap((g, i) => {
        const b = el('button', { type: 'button', className: 'rp-crumb', textContent: g.title, disabled: i === path.length - 1, onclick: () => go(path.slice(0, i + 1)) });
        return i ? [' › ', b] : [b];
      }),
    );
    list.replaceChildren(...(here().groups ?? []).map(groupButton), ...(here().params ?? []).map(paramRow));
    list.scrollTop = 0;
    updateState();
  };

  reset.onclick = () => {
    for (const p of paramsIn(here())) p.set(p.fallback);
    saveSettings();
    render();
  };
  const closePanel = showPanel(panel, () => {
    window.removeEventListener('keydown', onKey);
    resume();
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.code !== 'KeyT' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    closePanel();
  };
  window.addEventListener('keydown', onKey);
  play.onclick = closePanel;
  // Phaser resumes the scenes with the next frame; only then can they restart or pause again.
  const closeThen = (action: () => void) => {
    closePanel();
    game!.events.once('poststep', action);
  };
  restart.onclick = () => closeThen(restartLevel);
  report.onclick = () => closeThen(() => openReport('settings'));
  render();
}
