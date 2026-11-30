import type Phaser from 'phaser';
import { REPORT } from '../config';
import { REPORT_CSS } from './style';

/**
 * In-game "report a bug or idea": pauses the game, shows a screenshot to mark up (circles and
 * text), and opens a prefilled "new issue" page on GitHub. The game is a static site and cannot
 * create issues itself, so the player submits it there (needs a GitHub account). A GitHub link
 * cannot carry an image, so the marked-up screenshot is copied to the clipboard (or downloaded)
 * for the player to paste into the issue.
 *
 * Bug/idea is sent as a "[Bug]" / "[Idea]" title prefix; .github/workflows/label-issues.yml turns
 * that into a label (the `labels` link parameter only works for people allowed to set labels).
 */

type Shape = { type: 'ellipse'; x0: number; y0: number; x1: number; y1: number } | { type: 'text'; x: number; y: number; text: string };
type Kind = 'bug' | 'idea';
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
let isOpen = false;

/** Call once at startup: B (or F8) opens the report form from anywhere. */
export function installReporter(g: Phaser.Game, context: () => ReportContext) {
  game = g;
  describeContext = context;
  window.addEventListener('keydown', (e) => {
    if (isOpen || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (e.code === 'KeyB' || e.code === 'F8') {
      e.preventDefault();
      openReport();
    }
  });
}

/** Takes a screenshot of the current frame, pauses the game and shows the form. */
export function openReport() {
  if (!game || isOpen) return;
  isOpen = true;
  const g = game;
  const where = describeContext();
  g.renderer.snapshot((snap) => {
    const resume = pauseGame(g);
    showForm(snap as HTMLImageElement, where, () => {
      resume();
      isOpen = false;
    });
  });
}

/** Pauses every running scene and hands the keyboard to the page. Returns the undo. */
function pauseGame(g: Phaser.Game) {
  const scenes = g.scene.getScenes(true);
  for (const s of scenes) s.scene.pause();
  if (g.input.keyboard) g.input.keyboard.enabled = false;
  return () => {
    if (g.input.keyboard) g.input.keyboard.enabled = true;
    for (const s of scenes) {
      s.input.keyboard?.resetKeys(); // keys pressed while the form was open must not stick
      s.scene.resume();
    }
  };
}

// --- The form ---------------------------------------------------------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {}, ...children: (Node | string)[]) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
}

function showForm(snapshot: HTMLImageElement, where: ReportContext, onClose: () => void) {
  if (!document.getElementById('rp-style')) document.head.append(el('style', { id: 'rp-style', textContent: REPORT_CSS }));

  let kind: Kind = 'bug';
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

  const kindButtons = (['bug', 'idea'] as const).map((k) =>
    el('button', { type: 'button', className: 'rp-seg', textContent: k === 'bug' ? '🐞 Bug' : '💡 Idea', onclick: () => setKind(k) }),
  );
  const setKind = (k: Kind) => {
    kind = k;
    kindButtons.forEach((b, i) => b.classList.toggle('rp-on', (i === 0) === (k === 'bug')));
    title.placeholder = k === 'bug' ? 'Short summary, e.g. "Shuriken flies through the wall"' : 'Short summary, e.g. "Let the beaver swim"';
  };

  const attach = el('input', { type: 'checkbox', checked: true });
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
    window.open(issueUrl(kind, title.value.trim(), description.value.trim(), attach.checked ? { shapes, width: canvas.width, height: canvas.height } : null, where), '_blank', 'noopener');
    setStep('done', 'Thanks! Finish and submit the issue in the GitHub tab. You need to be logged in to GitHub.');
  };
  title.oninput = () => title.classList.remove('rp-invalid');

  const panel = el(
    'div',
    { className: 'rp-panel' },
    el('h2', { textContent: 'Report a bug or idea' }),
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
    status,
    el('div', { className: 'rp-actions' }, cancel, primary),
  );
  const root = el('div', { className: 'rp-backdrop' }, panel);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');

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

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  const close = () => {
    root.remove();
    window.removeEventListener('keydown', onKey);
    onClose();
  };
  window.addEventListener('keydown', onKey);

  setKind('bug');
  setTool('circle');
  setStep('compose');
  redraw();
  document.body.append(root);
  title.focus();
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
    const url = URL.createObjectURL(await blob);
    el('a', { href: url, download: `shimito-report-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.png` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return false;
  }
}

/** The prefilled "new issue" link. Only title and body: those work for every GitHub user. */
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

function issueUrl(kind: Kind, title: string, description: string, shot: { shapes: Shape[]; width: number; height: number } | null, ctx: ReportContext) {
  const withScreenshot = shot !== null;
  const version = `${__APP_VERSION__} (built ${__BUILD_DATE__}${import.meta.env.DEV ? ', dev server with local changes' : ''})`;
  const body = [
    description || '_No description._',
    '',
    ...(withScreenshot ? ['**Screenshot:** <!-- paste the screenshot here: Cmd+V / Ctrl+V -->', '', ''] : []),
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
  const params = new URLSearchParams({ title: `[${kind === 'bug' ? 'Bug' : 'Idea'}] ${title}`, body });
  return `https://github.com/${REPORT.repo}/issues/new?${params}`;
}
