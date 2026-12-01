import Phaser from 'phaser';
import { ENEMY, ZOOM } from '../config';
import { BODY as ENEMY_BODY } from '../entities/Enemy';
import { BODY as PLAYER_BODY } from '../entities/Player';
import type { BodyBox } from '../entities/common';
import { getLevel, onLevelChanged, setLevel } from '../levels';
import {
  feetOf,
  formatLevel,
  isSolid,
  levelSize,
  patrolOf,
  tileAt,
  validateLevel,
  walkableRun,
  type Cell,
  type Issue,
  type LevelData,
  type TileChar,
} from '../levels/format';
import { LevelView } from '../levels/LevelView';
import { cellMapper, type GameStart } from './GameScene';
import type { ReportContext } from '../report/report';

export type EditorStart = { levelKey?: string; scrollX?: number; scrollY?: number; level?: LevelData; notice?: string };

type Place = 'player' | 'purple' | 'black' | 'back' | 'gnaw';
export const BRUSHES: { label: string; tile?: TileChar; place?: Place }[] = [
  { label: 'Earth', tile: '#' },
  { label: 'Wood', tile: '=' },
  { label: 'Erase', tile: '.' },
  { label: 'Water', tile: '~' },
  { label: 'Player', place: 'player' },
  { label: 'Purple', place: 'purple' },
  { label: 'Black', place: 'black' },
  { label: 'Tree', place: 'back' },
  { label: 'Gnaw tree', place: 'gnaw' },
];

type Target =
  | { kind: 'player' }
  | { kind: 'enemy'; index: number }
  | { kind: 'tree'; index: number }
  | { kind: 'patrol'; index: number; end: 0 | 1 };
type Drag =
  | { type: 'paint'; tile: TileChar; last: Cell }
  | { type: 'move'; target: Target }
  | { type: 'pan'; x: number; y: number; scrollX: number; scrollY: number };

/** Height of the HUD toolbar in canvas pixels; clicks there are not edits. */
export const HUD_BAR_HEIGHT = 84;
const PAN_SPEED = 700; // world px/s with WASD / arrows (x2.5 with Shift)
const SAVE_DELAY_MS = 300;
const CHARACTER_ROWS = 5; // characters are ~5 tiles tall: clicking any of those cells grabs them
const MIN_SIZE = { cols: 54, rows: 30 }; // one screen
const RESIZE_STEP = 5;
const COLORS = { grid: 0xffffff, patrol: 0xffd34d, autoPatrol: 0xbbbbbb, hover: 0xffffff, grab: 0xffd34d, erase: 0xff5050 };

// Kept across scene restarts (resizing, reloads) and between visits to the editor.
const history = new Map<string, { undo: string[]; redo: string[] }>();
let brushIndex = 0;
let showGrid = true;

/**
 * Level editor (dev builds, E in the game). Edits the level's JSON file directly: every change is
 * saved to src/levels/<key>.json through the dev server, and changes made to that file by hand or
 * by a tool show up here live. See web/LEVELS.md.
 */
export class EditorScene extends Phaser.Scene {
  private key = 'level1';
  private level!: LevelData;
  private view!: LevelView;
  private overlay!: Phaser.GameObjects.Graphics;
  private hoverGfx!: Phaser.GameObjects.Graphics;
  private entityObjs: Phaser.GameObjects.GameObject[] = [];
  private hover: Cell | null = null;
  private drag: Drag | null = null;
  private before: string | null = null; // level before the current mouse action, for undo
  private issues: Issue[] = [];
  private saveState: 'saved' | 'pending' | 'saving' | 'error' = 'saved';
  private saveError = '';
  private saveTimer?: Phaser.Time.TimerEvent;
  private savedText = '';
  private notice: { text: string; until: number } | null = null;
  private keys!: Record<'w' | 'a' | 's' | 'd' | 'up' | 'down' | 'left' | 'right' | 'shift', Phaser.Input.Keyboard.Key>;

  constructor() {
    super('Editor');
  }

  create(data: EditorStart) {
    this.key = data.levelKey ?? 'level1';
    const disk = getLevel(this.key).level;
    this.level = data.level ?? disk;
    this.savedText = formatLevel(disk);
    this.entityObjs = [];
    this.hover = null;
    this.drag = null;
    this.before = null;
    this.saveState = 'saved';
    this.saveTimer = undefined;
    this.notice = data.notice ? { text: data.notice, until: this.time.now + 2500 } : null;

    const { width, height } = levelSize(this.level);
    const cam = this.cameras.main.setZoom(ZOOM).setBounds(0, 0, width, height);
    cam.setScroll(data.scrollX ?? 0, data.scrollY ?? 0);

    this.view = new LevelView(this, this.level);
    this.overlay = this.add.graphics().setDepth(20);
    this.hoverGfx = this.add.graphics().setDepth(21);
    this.refresh(false);
    if (data.level) this.scheduleSave(); // came from a resize or undo: that version still needs saving

    this.input.mouse?.disableContextMenu();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.pointerDown(p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.pointerMove(p));
    this.input.on('pointerup', () => this.pointerUp());
    this.input.on('pointerupoutside', () => this.pointerUp());
    this.input.on('wheel', (_p: unknown, _o: unknown, dx: number, dy: number) => {
      cam.scrollX += (dx + dy) / ZOOM;
    });

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys({ w: 'W', a: 'A', s: 'S', d: 'D', up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', shift: 'SHIFT' }) as typeof this.keys;
    kb.on('keydown', (e: KeyboardEvent) => this.onKey(e));

    // Someone changed the file on disk (by hand, by a tool): take that version, keep it undoable.
    const off = onLevelChanged((key) => {
      if (key !== this.key) return;
      const fresh = getLevel(key).level;
      const text = formatLevel(fresh);
      if (text === this.savedText) return;
      this.savedText = text;
      this.pushUndo(JSON.stringify(this.level));
      this.replaceLevel(fresh, 'Level file changed on disk: reloaded');
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);

    this.scene.launch('EditorHUD');
  }

  update(_time: number, delta: number) {
    const k = this.keys;
    const speed = (PAN_SPEED * (k.shift.isDown ? 2.5 : 1) * delta) / 1000;
    const cam = this.cameras.main;
    cam.scrollX += ((k.d.isDown || k.right.isDown ? 1 : 0) - (k.a.isDown || k.left.isDown ? 1 : 0)) * speed;
    cam.scrollY += ((k.s.isDown || k.down.isDown ? 1 : 0) - (k.w.isDown || k.up.isDown ? 1 : 0)) * speed;
    this.view.update(cam.scrollX, delta);
  }

  // --- Public API for the HUD ---------------------------------------------------------------------

  get brush() {
    return brushIndex;
  }

  setBrush(i: number) {
    if (BRUSHES[i]) brushIndex = i;
    this.drawHover();
  }

  hudState() {
    const { cols, rows } = levelSize(this.level);
    return {
      key: this.key,
      name: this.level.name,
      size: `${cols} x ${rows}`,
      hover: this.hover,
      hoverInfo: this.hover ? this.describe(this.hover) : '',
      save: this.saveState === 'error' ? `not saved: ${this.saveError}` : { saved: 'saved', pending: 'saving…', saving: 'saving…' }[this.saveState],
      saveOk: this.saveState !== 'error',
      issues: this.issues,
      canUndo: (history.get(this.key)?.undo.length ?? 0) > 0,
      notice: this.notice && this.time.now < this.notice.until ? this.notice.text : null,
    };
  }

  /** Where the editor is, for bug reports (see src/report). */
  reportContext(): ReportContext {
    return { where: `level editor, ${this.key}`, cellAt: cellMapper(this.cameras.main, this.level.tileSize) };
  }

  /** Grows (positive) or shrinks the level: columns at the right edge, rows at the top. */
  resize(dCols: number, dRows: number) {
    const { cols, rows } = levelSize(this.level);
    const newCols = Math.max(MIN_SIZE.cols, cols + dCols);
    const newRows = Math.max(MIN_SIZE.rows, rows + dRows);
    if (newCols === cols && newRows === rows) return;
    const before = JSON.stringify(this.level);
    const lv = structuredClone(this.level);
    const shift = newRows - rows; // rows are added or removed at the top
    lv.tiles = lv.tiles.map((line) => (newCols > cols ? line + '.'.repeat(newCols - cols) : line.slice(0, newCols)));
    if (shift > 0) lv.tiles.unshift(...Array.from({ length: shift }, () => '.'.repeat(newCols)));
    else lv.tiles.splice(0, -shift);
    const inside = ([c, r]: Cell) => c >= 0 && c < newCols && r >= 0 && r < newRows;
    const move = (cell: Cell): Cell => [cell[0], cell[1] + shift];
    lv.player = move(lv.player);
    lv.player = [Math.min(lv.player[0], newCols - 1), Math.max(0, lv.player[1])];
    lv.enemies = lv.enemies.map((e) => ({ ...e, at: move(e.at) })).filter((e) => inside(e.at));
    for (const e of lv.enemies) if (e.patrol) e.patrol = [e.patrol[0], Math.min(e.patrol[1], newCols - 1)];
    lv.trees = lv.trees.map((t) => ({ ...t, at: move(t.at) })).filter((t) => inside(t.at));
    this.pushUndo(before);
    this.replaceLevel(lv);
  }

  // --- Mouse ----------------------------------------------------------------------------------------

  private cellAt(p: Phaser.Input.Pointer): Cell {
    const w = this.cameras.main.getWorldPoint(p.x, p.y);
    const T = this.level.tileSize;
    return [Math.floor(w.x / T), Math.floor(w.y / T)];
  }

  private pointerDown(p: Phaser.Input.Pointer) {
    if (p.y < HUD_BAR_HEIGHT) return; // the toolbar handles its own clicks
    const cell = this.cellAt(p);
    this.hover = cell;
    const cam = this.cameras.main;
    if (p.middleButtonDown()) {
      this.drag = { type: 'pan', x: p.x, y: p.y, scrollX: cam.scrollX, scrollY: cam.scrollY };
      return;
    }
    this.before = JSON.stringify(this.level);
    const hit = this.hitAt(cell);

    if (p.rightButtonDown()) {
      if (hit) this.remove(hit);
      else this.startPaint('.', cell);
      return;
    }
    if (hit) {
      this.drag = { type: 'move', target: hit };
      return;
    }
    const brush = BRUSHES[brushIndex];
    if (brush.tile) this.startPaint(brush.tile, cell);
    else if (brush.place) this.place(brush.place, cell);
  }

  private pointerMove(p: Phaser.Input.Pointer) {
    const cell = this.cellAt(p);
    const moved = !this.hover || cell[0] !== this.hover[0] || cell[1] !== this.hover[1];
    this.hover = cell;
    const d = this.drag;
    if (d?.type === 'pan') {
      const cam = this.cameras.main;
      cam.setScroll(d.scrollX - (p.x - d.x) / ZOOM, d.scrollY - (p.y - d.y) / ZOOM);
    } else if (d?.type === 'paint' && moved) {
      let changed = false;
      for (const c of lineCells(d.last, cell)) changed = this.paintCell(c, d.tile) || changed;
      d.last = cell;
      if (changed) this.refresh(true);
    } else if (d?.type === 'move' && moved) {
      if (this.moveTo(d.target, cell)) this.refresh(false);
    }
    if (moved) this.drawHover();
  }

  private pointerUp() {
    if (!this.drag) return;
    this.drag = null;
    if (this.before !== null && this.before !== JSON.stringify(this.level)) {
      this.pushUndo(this.before);
      this.scheduleSave();
    }
    this.before = null;
    this.drawHover();
  }

  private startPaint(tile: TileChar, cell: Cell) {
    this.drag = { type: 'paint', tile, last: cell };
    if (this.paintCell(cell, tile)) this.refresh(true);
  }

  /** What is under the cursor: patrol ends first, then characters, then trees. */
  private hitAt([c, r]: Cell): Target | null {
    const lv = this.level;
    for (let i = 0; i < lv.enemies.length; i++) {
      const e = lv.enemies[i];
      const [from, to] = patrolOf(lv, e);
      if (r === e.at[1] && c !== e.at[0] && (c === from || c === to)) return { kind: 'patrol', index: i, end: c === from ? 0 : 1 };
    }
    const onCharacter = (at: Cell) => c === at[0] && r <= at[1] && r > at[1] - CHARACTER_ROWS;
    if (onCharacter(lv.player)) return { kind: 'player' };
    const e = lv.enemies.findIndex((en) => onCharacter(en.at));
    if (e >= 0) return { kind: 'enemy', index: e };
    const t = lv.trees.findIndex((tr) => tr.at[0] === c && tr.at[1] === r);
    if (t >= 0) return { kind: 'tree', index: t };
    return null;
  }

  // --- Edits ------------------------------------------------------------------------------------------

  /** Sets one tile. Never paints over the cell a character or tree stands in. */
  private paintCell([c, r]: Cell, tile: TileChar) {
    const current = tileAt(this.level, c, r);
    if (current === null || current === tile) return false;
    if (tile !== '.' && this.standsAt([c, r])) return false;
    const line = this.level.tiles[r];
    this.level.tiles[r] = line.slice(0, c) + tile + line.slice(c + 1);
    return true;
  }

  private standsAt([c, r]: Cell) {
    const lv = this.level;
    const same = (at: Cell) => at[0] === c && at[1] === r;
    return same(lv.player) || lv.enemies.some((e) => same(e.at)) || lv.trees.some((t) => same(t.at));
  }

  /** A free cell inside the grid that an entity may stand in. */
  private free(cell: Cell) {
    return tileAt(this.level, cell[0], cell[1]) !== null && !isSolid(this.level, cell[0], cell[1]);
  }

  private place(what: Place, cell: Cell) {
    if (!this.free(cell)) return;
    const lv = this.level;
    if (what === 'player') {
      lv.player = cell;
      this.drag = { type: 'move', target: { kind: 'player' } };
    } else if (what === 'purple' || what === 'black') {
      let n = 1;
      while (lv.enemies.some((e) => e.id === `${what}-${n}`)) n++;
      lv.enemies.push({ id: `${what}-${n}`, kind: what, at: cell });
      this.drag = { type: 'move', target: { kind: 'enemy', index: lv.enemies.length - 1 } };
    } else {
      lv.trees.push({ at: cell, layer: what, scale: 1 });
      this.drag = { type: 'move', target: { kind: 'tree', index: lv.trees.length - 1 } };
    }
    this.refresh(false);
  }

  private moveTo(target: Target, cell: Cell): boolean {
    const lv = this.level;
    if (target.kind === 'patrol') {
      const e = lv.enemies[target.index];
      const [from, to] = patrolOf(lv, e);
      const { cols } = levelSize(lv);
      const c = Phaser.Math.Clamp(cell[0], 0, cols - 1);
      e.patrol = target.end === 0 ? [Math.min(c, e.at[0]), to] : [from, Math.max(c, e.at[0])];
      return true;
    }
    if (!this.free(cell) || this.standsAt(cell)) return false;
    if (target.kind === 'player') lv.player = cell;
    else if (target.kind === 'tree') lv.trees[target.index].at = cell;
    else {
      const e = lv.enemies[target.index];
      const dc = cell[0] - e.at[0];
      e.at = cell;
      // An explicit patrol range moves along, cut to the ground it now stands on.
      if (e.patrol) {
        const [runFrom, runTo] = walkableRun(lv, cell);
        const from = Math.max(e.patrol[0] + dc, runFrom);
        const to = Math.min(e.patrol[1] + dc, runTo);
        e.patrol = from <= cell[0] && cell[0] <= to ? [from, to] : undefined;
        if (!e.patrol) delete e.patrol;
      }
    }
    return true;
  }

  private remove(target: Target) {
    const lv = this.level;
    if (target.kind === 'enemy') lv.enemies.splice(target.index, 1);
    else if (target.kind === 'tree') lv.trees.splice(target.index, 1);
    else if (target.kind === 'patrol') delete lv.enemies[target.index].patrol; // back to automatic
    else return; // the player start can only be moved
    this.refresh(false);
    this.pushUndo(this.before!);
    this.before = null;
    this.scheduleSave();
  }

  /** Applies a key-triggered edit to whatever is under the cursor. */
  private editHovered(edit: (target: Target) => boolean) {
    if (!this.hover) return;
    const target = this.hitAt(this.hover);
    if (!target) return;
    const before = JSON.stringify(this.level);
    if (!edit(target)) return;
    this.pushUndo(before);
    this.refresh(false);
    this.scheduleSave();
  }

  // --- Keys -----------------------------------------------------------------------------------------

  private onKey(e: KeyboardEvent) {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod && e.code === 'KeyY') {
      e.preventDefault();
      this.redo();
      return;
    }
    if (mod || e.altKey) return;
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit) return this.setBrush(Number(digit[1]) - 1);
    switch (e.code) {
      case 'KeyG':
        showGrid = !showGrid;
        this.drawOverlay();
        return;
      case 'KeyR': // patrol back to automatic
        return this.editHovered((t) => {
          if (t.kind !== 'enemy' && t.kind !== 'patrol') return false;
          delete this.level.enemies[t.index].patrol;
          return true;
        });
      case 'KeyF': // flip a tree or swap its layer
        return this.editHovered((t) => {
          if (t.kind !== 'tree') return false;
          const tree = this.level.trees[t.index];
          if (e.shiftKey) tree.layer = tree.layer === 'back' ? 'gnaw' : 'back';
          else if (tree.flip) delete tree.flip;
          else tree.flip = true;
          return true;
        });
      case 'KeyE':
        return this.play();
      case 'KeyP':
        return this.play(this.hover ?? undefined);
    }
    if (e.key === '+') this.resize(RESIZE_STEP, 0);
    if (e.key === '-') this.resize(-RESIZE_STEP, 0);
  }

  /** Back to the game, from the level's player start or from a given cell. */
  play(from?: Cell) {
    this.flushSave();
    this.scene.stop('EditorHUD');
    const spawn = from && this.free(from) ? feetOf(this.level, from) : undefined;
    this.scene.start('Game', { levelKey: this.key, spawn } satisfies GameStart);
  }

  // --- Undo -------------------------------------------------------------------------------------------

  private hist() {
    let h = history.get(this.key);
    if (!h) history.set(this.key, (h = { undo: [], redo: [] }));
    return h;
  }

  private pushUndo(before: string) {
    const h = this.hist();
    h.undo.push(before);
    if (h.undo.length > 200) h.undo.shift();
    h.redo.length = 0;
  }

  undo() {
    const h = this.hist();
    const prev = h.undo.pop();
    if (!prev) return;
    h.redo.push(JSON.stringify(this.level));
    this.replaceLevel(JSON.parse(prev));
  }

  redo() {
    const h = this.hist();
    const next = h.redo.pop();
    if (!next) return;
    h.undo.push(JSON.stringify(this.level));
    this.replaceLevel(JSON.parse(next));
  }

  /** Replaces the whole level (undo, redo, resize, reload from disk). */
  private replaceLevel(level: LevelData, notice?: string) {
    const a = levelSize(this.level);
    const b = levelSize(level);
    if (a.cols !== b.cols || a.rows !== b.rows) {
      // The tile texture and camera bounds depend on the size: rebuild the scene.
      this.flushSave(false);
      const cam = this.cameras.main;
      this.scene.restart({ levelKey: this.key, scrollX: cam.scrollX, scrollY: cam.scrollY, level, notice } satisfies EditorStart);
      return;
    }
    this.level = level;
    if (notice) this.notice = { text: notice, until: this.time.now + 2500 };
    this.view.redrawTiles(level);
    this.refresh(false);
    this.scheduleSave();
  }

  // --- Saving -----------------------------------------------------------------------------------------

  private scheduleSave() {
    this.saveState = 'pending';
    this.saveTimer?.remove();
    this.saveTimer = this.time.delayedCall(SAVE_DELAY_MS, () => this.save());
  }

  /** Saves now if a save is waiting (before leaving the editor). */
  private flushSave(onlyIfPending = true) {
    if (onlyIfPending && !this.saveTimer) return;
    this.saveTimer?.remove();
    void this.save();
  }

  private async save() {
    this.saveTimer = undefined;
    const { level } = validateLevel(this.level);
    if (!level) {
      this.saveState = 'error';
      this.saveError = 'the level has errors';
      return;
    }
    const text = formatLevel(level);
    if (text === this.savedText) {
      this.saveState = 'saved';
      return;
    }
    setLevel(this.key, level); // the game uses it right away, even before the file is written
    this.savedText = text;
    this.saveState = 'saving';
    try {
      const res = await fetch(`/__levels/${this.key}`, { method: 'PUT', body: text });
      if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error ?? res.statusText);
      if (this.saveState === 'saving') this.saveState = 'saved';
    } catch (err) {
      this.saveState = 'error';
      this.saveError = err instanceof Error ? err.message : String(err);
    }
  }

  // --- Drawing ----------------------------------------------------------------------------------------

  /** Re-validates and redraws after an edit; `tiles` also redraws the tile grid. */
  private refresh(tiles: boolean) {
    if (tiles) this.view.redrawTiles(this.level);
    this.issues = validateLevel(this.level).issues;
    this.view.rebuildTrees(this.level);
    this.rebuildCharacters();
    this.drawOverlay();
    this.drawHover();
  }

  private rebuildCharacters() {
    for (const o of this.entityObjs) o.destroy();
    this.entityObjs = [];
    const lv = this.level;
    const sprite = (texture: string, box: BodyBox, flip: boolean, at: Cell) => {
      const feet = feetOf(lv, at);
      const img = this.add.image(0, 0, texture).setOrigin(0).setFlipX(flip).setDepth(1);
      const offsetX = flip ? img.width - box.offsetX - box.width : box.offsetX;
      img.setPosition(feet.x - offsetX - box.width / 2, feet.y - box.offsetY - box.height);
      this.entityObjs.push(img);
      return feet;
    };
    const label = (x: number, y: number, text: string, color = '#ffffff') => {
      const t = this.add
        .text(x, y, text, { fontSize: '11px', color, backgroundColor: '#000000aa', padding: { x: 3, y: 1 } })
        .setOrigin(0.5, 1)
        .setResolution(2)
        .setDepth(22);
      this.entityObjs.push(t);
    };
    const p = sprite('biber-walk2', PLAYER_BODY, false, lv.player);
    label(p.x, p.y - PLAYER_BODY.height - 6, 'start', '#ffd34d');
    for (const e of lv.enemies) {
      const f = sprite(ENEMY.kinds[e.kind].texture, ENEMY_BODY, true, e.at);
      label(f.x, f.y - ENEMY_BODY.height - 6, e.id);
    }
  }

  private drawOverlay() {
    const g = this.overlay.clear();
    const lv = this.level;
    const T = lv.tileSize;
    const { cols, rows, width, height } = levelSize(lv);
    if (showGrid) {
      // Faint lines every tile, stronger every 10 (matching the column/row numbers of `levels map`).
      for (let c = 0; c <= cols; c++) {
        g.lineStyle(1, COLORS.grid, c % 10 === 0 ? 0.35 : 0.1).lineBetween(c * T, 0, c * T, height);
      }
      for (let r = 0; r <= rows; r++) {
        g.lineStyle(1, COLORS.grid, r % 10 === 0 ? 0.35 : 0.1).lineBetween(0, r * T, width, r * T);
      }
    }
    for (const e of lv.enemies) {
      const [from, to] = patrolOf(lv, e);
      const color = e.patrol ? COLORS.patrol : COLORS.autoPatrol;
      const y = feetOf(lv, e.at).y - 3;
      g.lineStyle(2, color, 0.9).lineBetween((from + 0.5) * T, y, (to + 0.5) * T, y);
      g.fillStyle(color, 1);
      for (const c of [from, to]) g.fillRect((c + 0.5) * T - 3, y - 8, 6, 11);
    }
    for (const t of lv.trees) {
      const f = feetOf(lv, t.at);
      g.fillStyle(t.layer === 'gnaw' ? 0xff9a3c : 0x5fd35f, 1).lineStyle(2, 0x000000, 1);
      g.fillCircle(f.x, f.y - T / 2, 5).strokeCircle(f.x, f.y - T / 2, 5);
    }
  }

  private drawHover() {
    const g = this.hoverGfx.clear();
    if (!this.hover || this.drag?.type === 'pan') return;
    const T = this.level.tileSize;
    const [c, r] = this.hover;
    if (tileAt(this.level, c, r) === null) return;
    const hit = this.drag?.type === 'move' ? null : this.hitAt(this.hover);
    const brush = BRUSHES[brushIndex];
    const color = hit ? COLORS.grab : brush.tile === '.' ? COLORS.erase : COLORS.hover;
    g.lineStyle(2, color, 1).strokeRect(c * T, r * T, T, T);
    if (!hit && brush.tile && brush.tile !== '.') g.fillStyle({ '=': 0xb06a2a, '~': 0x2f86e0, '#': 0x00a800 }[brush.tile], 0.5).fillRect(c * T, r * T, T, T);
  }

  /** One line about the hovered cell, for the HUD. */
  private describe(cell: Cell) {
    const lv = this.level;
    const t = tileAt(lv, cell[0], cell[1]);
    if (t === null) return `cell ${cell[0]}, ${cell[1]} (outside)`;
    const hit = this.hitAt(cell);
    let what = isSolid(lv, cell[0], cell[1]) ? (t === '#' ? 'earth' : 'wood') : t === '~' ? 'water' : 'air';
    if (hit?.kind === 'player') what = 'player start';
    if (hit?.kind === 'enemy' || hit?.kind === 'patrol') {
      const e = lv.enemies[hit.index];
      const [from, to] = patrolOf(lv, e);
      what = `${e.kind} ninja "${e.id}", patrol ${from}–${to}${e.patrol ? '' : ' (auto)'}`;
    }
    if (hit?.kind === 'tree') {
      const tree = lv.trees[hit.index];
      what = `${tree.layer} tree, scale ${tree.scale ?? 1}${tree.flip ? ', flipped' : ''}`;
    }
    return `cell ${cell[0]}, ${cell[1]} · ${what}`;
  }
}

/** Grid cells on the straight line from a to b (Bresenham), so fast strokes leave no gaps. */
function lineCells([x0, y0]: Cell, [x1, y1]: Cell): Cell[] {
  const cells: Cell[] = [];
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    cells.push([x0, y0]);
    if (x0 === x1 && y0 === y1) return cells;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}
