import type Phaser from 'phaser';
import { REPORT } from '../config';
import { changeLines } from '../settings/store';
import { isTouchMode } from '../touch/controls';
import { download, el, holdGame, onHotkey, overlayOpen, showPanel } from '../ui/overlay';

/**
 * In-game "report a bug or idea": pauses the game, shows a screenshot to mark up (circles and
 * text), and opens a prefilled "new issue" page on GitHub. The game is a static site and cannot
 * create issues itself, so the player submits it there (needs a GitHub account). A GitHub link
 * cannot carry an image, so the marked-up screenshot is copied to the clipboard (or downloaded)
 * for the player to paste into the issue.
 *
 * Settings changed in the settings menu are listed in every issue; the kind "settings" is for
 * reporting just those.
 *
 * The kind is sent as a "[Bug]" / "[Idea]" / "[Settings]" title prefix; .github/workflows/label-issues.yml turns
 * that into a label (the `labels` link parameter only works for people allowed to set labels).
 */

type Shape = { type: 'ellipse'; x0: number; y0: number; x1: number; y1: number } | { type: 'text'; x: number; y: number; text: string };
type Kind = 'bug' | 'idea' | 'settings';
const KINDS: Record<Kind, { button: string; prefix: string; placeholder: string }> = {
  bug: { button: '🐞 Bug', prefix: 'Bug', placeholder: 'Short summary, e.g. "Shuriken flies through the wall"' },
  idea: { button: '💡 Idea', prefix: 'Idea', placeholder: 'Short summary, e.g. "Let the beaver swim"' },
  settings: { button: '🎛 Settings', prefix: 'Settings', placeholder: 'Short summary, e.g. "Faster hookshot feels better"' },
};
// GitHub refuses links longer than about 8 KB.
const MAX_URL = 7500;
/**
 * Where the report was made. `cellAt` maps a screenshot pixel to a level cell (when a level is on
 * screen), so the issue can say in text which cells the marks point at: tools that cannot open
 * the image (like the nightly Claude routine) still know where to look.
 */
export type ReportContext = { where: string; cellAt?: (x: number, y: number) => [number, number] };

const INK = '#ff2d2d';
const TEXT_PX = 34; // annotation text size in screenshot pixels

let game: Phaser.Game | null = null;
let describeContext: () => ReportContext = () => ({ where: '' });

/** Call once at startup: B (or F8) opens the report form from anywhere. */
export function installReporter(g: Phaser.Game, context: () => ReportContext) {
  game = g;
  describeContext = context;
  onHotkey(['KeyB', 'F8'], () => openReport());
}

/** Takes a screenshot of the current frame, pauses the game and shows the form. */
export function openReport(kind: Kind = 'bug') {
  if (!game || overlayOpen()) return;
  const g = game;
  const where = describeContext();
  g.renderer.snapshot((snap) => {
    const resume = holdGame(g);
    if (resume) showForm(snap as HTMLImageElement, where, kind, resume);
  });
}

// --- The form ---------------------------------------------------------------------------------------

function showForm(snapshot: HTMLImageElement, where: ReportContext, startKind: Kind, onClose: () => void) {
  const settings = changeLines();
  let kind = startKind;
  let tool: 'circle' | 'text' = 'circle';
  let shapes: Shape[] = [];
  let draft: Shape | null = null;
  let step: 'compose' | 'copied' | 'done' = 'compose';

  // Screenshot canvas at full game resolution; CSS scales it to fit.
  const canvas = el('canvas', { className: 'rp-canvas', width: snapshot.naturalWidth || 1280, height: snapshot.naturalHeight || 720 });
  const ctx = canvas.getContext('2d')!;
  const redraw = () => {
    ctx.drawImage(snapshot, 0, 0, canvas.width, canvas.height);
    for (const s of draft ? [...shapes, draft] : shapes) drawShape(ctx, s);
  };

  const kinds = Object.keys(KINDS) as Kind[];
  const kindButtons = kinds.map((k) =>
    el('button', { type: 'button', className: 'rp-seg', textContent: KINDS[k].button, disabled: k === 'settings' && settings.length === 0, onclick: () => setKind(k) }),
  );
  const setKind = (k: Kind) => {
    kind = k;
    kindButtons.forEach((b, i) => b.classList.toggle('rp-on', kinds[i] === k));
    title.placeholder = KINDS[k].placeholder;
  };

  const attach = el('input', { type: 'checkbox', checked: startKind !== 'settings' });
  const toolButtons = {
    circle: el('button', { type: 'button', className: 'rp-tool rp-on', textContent: '◯ Circle', onclick: () => setTool('circle') }),
    text: el('button', { type: 'button', className: 'rp-tool', textContent: 'T Text', onclick: () => setTool('text') }),
  };
  const setTool = (t: typeof tool) => {
    tool = t;
    toolButtons.circle.classList.toggle('rp-on', t === 'circle');
    toolButtons.text.classList.toggle('rp-on', t === 'text');
    canvas.style.cursor = t === 'text' ? 'text' : 'crosshair';
  };
  const changed = () => {
    redraw();
    if (step === 'copied') setStep('compose'); // the copied picture is out of date
  };
  const undo = el('button', { type: 'button', className: 'rp-tool', textContent: '↶ Undo', onclick: () => (shapes.pop(), changed()) });
  const clear = el('button', { type: 'button', className: 'rp-tool', textContent: 'Clear', onclick: () => ((shapes = []), changed()) });
  const wrap = el('div', { className: 'rp-shot' }, canvas);
  const shotSection = el(
    'div',
    { className: 'rp-shot-section' },
    el('div', { className: 'rp-tools' }, toolButtons.circle, toolButtons.text, undo, clear, el('span', { className: 'rp-hint', textContent: 'Drag to circle something · pick Text and click to write' })),
    wrap,
  );
  attach.onchange = () => {
    shotSection.hidden = !attach.checked;
    setStep('compose');
  };

  const title = el('input', { className: 'rp-input', maxLength: REPORT.maxTitle, required: true });
  const description = el('textarea', {
    className: 'rp-input',
    rows: 4,
    maxLength: REPORT.maxDescription,
    placeholder: 'What happened, and what did you expect? Or describe your idea.',
  });
  const status = el('p', { className: 'rp-status' });
  status.setAttribute('aria-live', 'polite');
  const cancel = el('button', { type: 'button', className: 'rp-btn', textContent: 'Cancel', onclick: () => close() });
  const primary = el('button', { type: 'button', className: 'rp-btn rp-primary' });

  const setStep = (s: typeof step, message = '') => {
    step = s;
    status.textContent = message;
    primary.textContent = s === 'done' ? 'Close' : s === 'compose' && attach.checked ? 'Copy screenshot & continue' : 'Open GitHub issue';
    cancel.hidden = s === 'done';
  };

  primary.onclick = async () => {
    if (step === 'done') return close();
    if (!title.value.trim()) {
      title.classList.add('rp-invalid');
      title.focus();
      status.textContent = 'Please add a short title.';
      return;
    }
    if (step === 'compose' && attach.checked) {
      primary.disabled = true;
      const copied = await copyOrDownload(canvas);
      primary.disabled = false;
      setStep(
        'copied',
        copied
          ? '✓ Screenshot copied. On GitHub, click into the description and paste it (Cmd+V / Ctrl+V), then submit.'
          : 'Could not copy the screenshot, so it was downloaded instead. On GitHub, drag the file into the description, then submit.',
      );
      return;
    }
    const shot = attach.checked ? { shapes, width: canvas.width, height: canvas.height } : null;
    const link = (lines: string[]) => issueUrl(kind, title.value.trim(), description.value.trim(), shot, where, lines);
    let url = link(settings);
    if (url.length > MAX_URL) {
      // Too many settings for a link: they go into a file to drag into the issue.
      download(new Blob([settings.join('\n')], { type: 'text/plain' }), 'shimito-settings.txt');
      url = link([`(${settings.length} values: please drag the downloaded file shimito-settings.txt here)`]);
    }
    window.open(url, '_blank', 'noopener');
    setStep('done', 'Thanks! Finish and submit the issue in the GitHub tab. You need to be logged in to GitHub.');
  };
  title.oninput = () => title.classList.remove('rp-invalid');

  const panel = el(
    'div',
    { className: 'rp-panel' },
    el('h2', { textContent: 'Report a bug, an idea or settings' }),
    el('div', { className: 'rp-row' }, el('div', { className: 'rp-segs' }, ...kindButtons), el('label', { className: 'rp-check' }, attach, ' Attach screenshot')),
    shotSection,
    el('label', { className: 'rp-label', textContent: 'Title' }),
    title,
    el('label', { className: 'rp-label', textContent: 'Description' }),
    description,
    el('p', {
      className: 'rp-note',
      textContent: 'Opens a new issue on GitHub, where you submit it (you need a GitHub account). The game version, where you are in the game and your browser are added to the text.',
    }),
    ...(settings.length
      ? [el('details', { className: 'rp-note', open: startKind === 'settings' }, el('summary', { textContent: `Changed settings added to the issue (${settings.length})` }), el('pre', { textContent: settings.join('\n') }))]
      : []),
    status,
    el('div', { className: 'rp-actions' }, cancel, primary),
  );

  // Drawing: drag for an ellipse; with the text tool, click to place a text box.
  const toImage = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * canvas.width) / r.width, y: ((e.clientY - r.top) * canvas.height) / r.height };
  };
  canvas.onpointerdown = (e) => {
    const p = toImage(e);
    if (tool === 'text') {
      e.preventDefault(); // otherwise the click moves focus away and closes the new text box
      return placeText(p.x, p.y);
    }
    canvas.setPointerCapture(e.pointerId);
    draft = { type: 'ellipse', x0: p.x, y0: p.y, x1: p.x, y1: p.y };
  };
  canvas.onpointermove = (e) => {
    if (draft?.type !== 'ellipse') return;
    const p = toImage(e);
    draft.x1 = p.x;
    draft.y1 = p.y;
    redraw();
  };
  canvas.onpointerup = () => {
    if (draft?.type === 'ellipse' && Math.abs(draft.x1 - draft.x0) + Math.abs(draft.y1 - draft.y0) > 12) shapes.push(draft);
    draft = null;
    changed();
  };

  const placeText = (x: number, y: number) => {
    const scale = canvas.getBoundingClientRect().width / canvas.width;
    const input = el('input', { className: 'rp-text-input' });
    input.style.left = `${x * scale}px`;
    input.style.top = `${y * scale}px`;
    input.style.fontSize = `${Math.max(12, TEXT_PX * scale)}px`;
    let done = false;
    const commit = (keep: boolean) => {
      if (done) return;
      done = true;
      if (keep && input.value.trim()) shapes.push({ type: 'text', x, y, text: input.value.trim() });
      input.remove();
      changed();
    };
    input.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') commit(true);
      if (e.key === 'Escape') commit(false);
    };
    input.onblur = () => commit(true);
    wrap.append(input);
    input.focus();
  };

  shotSection.hidden = !attach.checked;
  setKind(startKind);
  setTool('circle');
  setStep('compose');
  redraw();
  const close = showPanel(panel, onClose);
  if (!isTouchMode()) title.focus(); // on phones the keyboard would cover the form
}

function drawShape(ctx: CanvasRenderingContext2D, s: Shape) {
  ctx.save();
  ctx.lineJoin = 'round';
  if (s.type === 'ellipse') {
    const cx = (s.x0 + s.x1) / 2;
    const cy = (s.y0 + s.y1) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, Math.abs(s.x1 - s.x0) / 2), Math.max(1, Math.abs(s.y1 - s.y0) / 2), 0, 0, Math.PI * 2);
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke(); // white halo keeps the red visible on dark and busy backgrounds
    ctx.lineWidth = 5;
    ctx.strokeStyle = INK;
    ctx.stroke();
  } else {
    ctx.font = `bold ${TEXT_PX}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#ffffff';
    ctx.strokeText(s.text, s.x, s.y);
    ctx.fillStyle = INK;
    ctx.fillText(s.text, s.x, s.y);
  }
  ctx.restore();
}

/** Copies the marked-up screenshot to the clipboard; falls back to downloading it. */
async function copyOrDownload(canvas: HTMLCanvasElement): Promise<boolean> {
  const blob = new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/png'));
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('no clipboard');
    // Passing the promise keeps the click's permission in Safari while the PNG is encoded.
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    download(await blob, `shimito-report-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.png`);
    return false;
  }
}

/** "Game info" lines that put the screenshot and its marks on the level grid. */
function markLines(shot: { shapes: Shape[]; width: number; height: number }, cellAt: NonNullable<ReportContext['cellAt']>) {
  const range = (x0: number, y0: number, x1: number, y1: number) => {
    const [c0, r0] = cellAt(Math.min(x0, x1), Math.min(y0, y1));
    const [c1, r1] = cellAt(Math.max(x0, x1), Math.max(y0, y1));
    const span = (a: number, b: number) => (a === b ? `${a}` : `${a}–${b}`);
    return `[${span(c0, c1)}, ${span(r0, r1)}]`;
  };
  const lines = [`- Screenshot shows level cells ${range(0, 0, shot.width - 1, shot.height - 1)}`];
  const marks = shot.shapes.map((s) => (s.type === 'ellipse' ? `ellipse around ${range(s.x0, s.y0, s.x1, s.y1)}` : `note "${s.text}" at [${cellAt(s.x, s.y).join(', ')}]`));
  if (marks.length) lines.push(`- Marked on the screenshot (level cells, as in \`npm run levels map\`): ${marks.join('; ')}`);
  return lines;
}

/** The prefilled "new issue" link. Only title and body: those work for every GitHub user. */
function issueUrl(kind: Kind, title: string, description: string, shot: { shapes: Shape[]; width: number; height: number } | null, ctx: ReportContext, settings: string[]) {
  const withScreenshot = shot !== null;
  const version = `${__APP_VERSION__} (built ${__BUILD_DATE__}${import.meta.env.DEV ? ', dev server with local changes' : ''})`;
  const body = [
    description || '_No description._',
    '',
    ...(withScreenshot ? ['**Screenshot:** <!-- paste the screenshot here: Cmd+V / Ctrl+V -->', '', ''] : []),
    ...(settings.length ? ['**Changed settings** (name in config.ts: default -> new):', '```', ...settings, '```', ''] : []),
    '<details><summary>Game info</summary>',
    '',
    `- Version: ${version}`,
    `- Where: ${ctx.where}`,
    ...(shot && ctx.cellAt ? markLines(shot, ctx.cellAt) : []),
    `- Browser: ${navigator.userAgent}`,
    `- Window: ${window.innerWidth}×${window.innerHeight}`,
    '</details>',
    '',
    '_Reported with the in-game report button._',
  ].join('\n');
  const params = new URLSearchParams({ title: `[${KINDS[kind].prefix}] ${title}`, body });
  return `https://github.com/${REPORT.repo}/issues/new?${params}`;
}
