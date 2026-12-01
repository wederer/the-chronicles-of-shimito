/**
 * Level file format (see web/LEVELS.md): plain JSON that people, the in-game editor and AI tools
 * all edit. The solid geometry is an ASCII tile grid, one string per row; everything else is a
 * short list of entities placed on grid cells.
 *
 * This module has no imports, so the Node scripts (scripts/levels.ts) and the Vite dev-server
 * plugin can use it directly, without Phaser.
 */

/** Tile characters. Anything that is not air or water is solid. */
export const TILES = {
  '.': 'air',
  '#': 'earth (grass on top where open)',
  '=': 'wooden planks',
  '~': 'water',
} as const;
export type TileChar = keyof typeof TILES;

export const ENEMY_KINDS = ['purple', 'black'] as const;
export const TREE_LAYERS = ['back', 'gnaw'] as const;

/** [column, row]: the cell an entity stands in. Its feet are on the bottom edge of that cell. */
export type Cell = [number, number];
export type EnemySpec = { id: string; kind: (typeof ENEMY_KINDS)[number]; at: Cell; patrol?: [number, number] };
export type TreeSpec = { at: Cell; layer: (typeof TREE_LAYERS)[number]; scale?: number; flip?: boolean };
export type LevelData = {
  name: string;
  tileSize: number;
  player: Cell;
  enemies: EnemySpec[];
  trees: TreeSpec[];
  tiles: string[];
};
export type Issue = { severity: 'error' | 'warning'; where: string; message: string };

const TOP_KEYS = ['name', 'tileSize', 'player', 'enemies', 'trees', 'tiles'] as const;
const ENEMY_KEYS = ['id', 'kind', 'at', 'patrol'] as const;
const TREE_KEYS = ['at', 'layer', 'scale', 'flip'] as const;

// --- Geometry helpers -----------------------------------------------------------------------------

export function levelSize(level: LevelData) {
  const rows = level.tiles.length;
  const cols = rows ? level.tiles[0].length : 0;
  return { cols, rows, width: cols * level.tileSize, height: rows * level.tileSize };
}

export function tileAt(level: LevelData, col: number, row: number): TileChar | null {
  const line = level.tiles[row];
  if (line === undefined || col < 0 || col >= line.length) return null;
  return line[col] as TileChar;
}

/** Solid tile? Cells outside the grid count as air. */
export function isSolid(level: LevelData, col: number, row: number) {
  const t = tileAt(level, col, row);
  return t !== null && t !== '.' && t !== '~';
}

export function isWater(level: LevelData, col: number, row: number) {
  return tileAt(level, col, row) === '~';
}

/** Bottom-centre of a cell in world pixels: where an entity standing in it has its feet. */
export function feetOf(level: LevelData, [col, row]: Cell) {
  return { x: (col + 0.5) * level.tileSize, y: (row + 1) * level.tileSize };
}

/**
 * The columns an entity standing in `cell` can walk along: air cells in that row with solid ground
 * below, without a gap or a wall in between.
 */
export function walkableRun(level: LevelData, [col, row]: Cell): [number, number] {
  const ok = (c: number) => tileAt(level, c, row) === '.' && isSolid(level, c, row + 1);
  let from = col;
  let to = col;
  while (ok(from - 1)) from--;
  while (ok(to + 1)) to++;
  return [from, to];
}

/** An enemy's patrol columns: the explicit range, or the whole walkable run it stands on. */
export function patrolOf(level: LevelData, enemy: EnemySpec): [number, number] {
  return enemy.patrol ?? walkableRun(level, enemy.at);
}

/**
 * Solid tiles merged into as few rectangles as possible (in tile units), for physics bodies and
 * line-of-sight checks: horizontal runs first, then identical runs in consecutive rows are joined.
 */
export function solidRects(level: LevelData) {
  return mergedRects(level, (ch) => ch !== '.' && ch !== '~');
}

/** Water tiles merged the same way. */
export function waterRects(level: LevelData) {
  return mergedRects(level, (ch) => ch === '~');
}

function mergedRects(level: LevelData, wanted: (ch: string) => boolean) {
  const rects: { col: number; row: number; cols: number; rows: number }[] = [];
  let open = new Map<string, (typeof rects)[number]>(); // "from:to" -> rect still growing downward
  level.tiles.forEach((line, row) => {
    const next = new Map<string, (typeof rects)[number]>();
    let c = 0;
    while (c < line.length) {
      if (!wanted(line[c])) {
        c++;
        continue;
      }
      const start = c;
      while (c < line.length && wanted(line[c])) c++;
      const key = `${start}:${c}`;
      const above = open.get(key);
      if (above) {
        above.rows++;
        next.set(key, above);
      } else {
        const rect = { col: start, row, cols: c - start, rows: 1 };
        rects.push(rect);
        next.set(key, rect);
      }
    }
    open = next;
  });
  return rects;
}

// --- Validation -------------------------------------------------------------------------------------

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isCell = (v: unknown): v is Cell => Array.isArray(v) && v.length === 2 && v.every(isInt);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Checks a parsed level file. Errors make it unusable; warnings point at things that are probably
 * mistakes (an enemy standing in the air, a patrol range crossing a wall). `level` is set when
 * there are no errors.
 */
export function validateLevel(raw: unknown): { level: LevelData | null; issues: Issue[] } {
  const issues: Issue[] = [];
  const error = (where: string, message: string) => issues.push({ severity: 'error', where, message });
  const warn = (where: string, message: string) => issues.push({ severity: 'warning', where, message });

  if (!isObj(raw)) {
    error('file', 'must be a JSON object');
    return { level: null, issues };
  }
  for (const key of Object.keys(raw)) {
    if (!(TOP_KEYS as readonly string[]).includes(key)) error(key, `unknown key (allowed: ${TOP_KEYS.join(', ')})`);
  }
  if (typeof raw.name !== 'string' || !raw.name) error('name', 'must be a non-empty string');
  if (!isInt(raw.tileSize) || raw.tileSize < 8 || raw.tileSize > 64) error('tileSize', 'must be a whole number from 8 to 64');

  // Tiles first: everything else is checked against the grid.
  const tiles = raw.tiles;
  let gridOk = false;
  if (!Array.isArray(tiles) || tiles.length === 0 || !tiles.every((t) => typeof t === 'string')) {
    error('tiles', 'must be a non-empty list of strings, one per row');
  } else {
    gridOk = true;
    const width = tiles[0].length;
    if (width === 0) {
      error('tiles', 'rows must not be empty');
      gridOk = false;
    }
    tiles.forEach((line: string, row) => {
      if (line.length !== width) {
        error(`tiles row ${row}`, `is ${line.length} wide, row 0 is ${width}; all rows must be equally wide`);
        gridOk = false;
      }
      const bad = [...line].findIndex((ch) => !(ch in TILES));
      if (bad >= 0) {
        error(`tiles row ${row}`, `unknown tile "${line[bad]}" at column ${bad} (allowed: ${Object.keys(TILES).join(' ')})`);
        gridOk = false;
      }
    });
  }
  if (!gridOk) return { level: null, issues };
  const grid = { tiles: tiles as string[], tileSize: 20 } as LevelData;
  const { cols, rows } = levelSize(grid);
  const inside = ([c, r]: Cell) => c >= 0 && c < cols && r >= 0 && r < rows;

  /** Shared checks for something standing in a cell. */
  const checkStanding = (where: string, cell: unknown, needsGround: boolean) => {
    if (!isCell(cell)) {
      error(where, 'must be [column, row] with whole numbers');
      return false;
    }
    if (!inside(cell)) {
      error(where, `[${cell}] is outside the ${cols}x${rows} grid`);
      return false;
    }
    if (isSolid(grid, cell[0], cell[1])) error(where, `[${cell}] is inside a solid tile`);
    else if (isWater(grid, cell[0], cell[1])) warn(where, `[${cell}] is in water`);
    else if (needsGround && !isSolid(grid, cell[0], cell[1] + 1)) warn(where, `[${cell}] has no ground below (falls on spawn)`);
    return true;
  };

  checkStanding('player', raw.player, true);

  if (!Array.isArray(raw.enemies)) error('enemies', 'must be a list');
  else {
    const ids = new Set<string>();
    raw.enemies.forEach((e: unknown, i) => {
      const where = `enemies[${i}]`;
      if (!isObj(e)) return error(where, 'must be an object');
      const label = typeof e.id === 'string' ? `enemy "${e.id}"` : where;
      for (const key of Object.keys(e)) {
        if (!(ENEMY_KEYS as readonly string[]).includes(key)) error(label, `unknown key "${key}" (allowed: ${ENEMY_KEYS.join(', ')})`);
      }
      if (typeof e.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(e.id)) error(label, 'id must be lowercase letters, digits and dashes');
      else if (ids.has(e.id)) error(label, 'id is used twice');
      else ids.add(e.id);
      if (!(ENEMY_KINDS as readonly unknown[]).includes(e.kind)) error(label, `kind must be one of ${ENEMY_KINDS.join(', ')}`);
      if (!checkStanding(`${label} at`, e.at, true)) return;
      if (e.patrol === undefined) return;
      const at = e.at as Cell;
      if (!isCell(e.patrol) || e.patrol[0] > e.patrol[1]) return error(`${label} patrol`, 'must be [fromColumn, toColumn] with from <= to');
      const [from, to] = e.patrol;
      if (at[0] < from || at[0] > to) error(`${label} patrol`, `[${from}, ${to}] does not include its own column ${at[0]}`);
      const [runFrom, runTo] = walkableRun(grid, at);
      if (from < runFrom || to > runTo) warn(`${label} patrol`, `[${from}, ${to}] leaves the walkable ground [${runFrom}, ${runTo}] (wall or gap)`);
    });
  }

  if (!Array.isArray(raw.trees)) error('trees', 'must be a list');
  else {
    raw.trees.forEach((t: unknown, i) => {
      const where = `trees[${i}]`;
      if (!isObj(t)) return error(where, 'must be an object');
      for (const key of Object.keys(t)) {
        if (!(TREE_KEYS as readonly string[]).includes(key)) error(where, `unknown key "${key}" (allowed: ${TREE_KEYS.join(', ')})`);
      }
      if (!(TREE_LAYERS as readonly unknown[]).includes(t.layer)) error(where, `layer must be one of ${TREE_LAYERS.join(', ')}`);
      if (t.scale !== undefined && (typeof t.scale !== 'number' || t.scale < 0.3 || t.scale > 3)) error(where, 'scale must be a number from 0.3 to 3');
      if (t.flip !== undefined && typeof t.flip !== 'boolean') error(where, 'flip must be true or false');
      checkStanding(`${where} at`, t.at, false);
    });
  }

  if (issues.some((i) => i.severity === 'error')) return { level: null, issues };
  return { level: raw as LevelData, issues };
}

// --- Formatting -------------------------------------------------------------------------------------

/**
 * Canonical text of a level: fixed key order, one entity per line, one tile row per line. The
 * editor and the save endpoint always write this, so diffs stay small and readable.
 */
export function formatLevel(level: LevelData): string {
  const inline = (obj: Record<string, unknown>, keys: readonly string[]) =>
    '{ ' +
    keys
      .filter((k) => obj[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}: ${Array.isArray(obj[k]) ? `[${(obj[k] as unknown[]).join(', ')}]` : JSON.stringify(obj[k])}`)
      .join(', ') +
    ' }';
  const list = (items: string[]) => (items.length ? `[\n    ${items.join(',\n    ')}\n  ]` : '[]');
  return [
    '{',
    `  "name": ${JSON.stringify(level.name)},`,
    `  "tileSize": ${level.tileSize},`,
    `  "player": [${level.player.join(', ')}],`,
    `  "enemies": ${list(level.enemies.map((e) => inline(e, ENEMY_KEYS)))},`,
    `  "trees": ${list(level.trees.map((t) => inline(t, TREE_KEYS)))},`,
    `  "tiles": ${list(level.tiles.map((t) => JSON.stringify(t)))}`,
    '}',
    '',
  ].join('\n');
}

// --- Text map -----------------------------------------------------------------------------------------

/**
 * The grid with column/row numbers and the entities drawn in, for reading a level in a terminal:
 * P player, p purple ninja, b black ninja, - patrol range, t back tree, T gnawable tree.
 */
export function textMap(level: LevelData): string {
  const { cols } = levelSize(level);
  const grid = level.tiles.map((line) => [...line]);
  const put = ([c, r]: Cell, ch: string) => {
    if (grid[r]?.[c] !== undefined) grid[r][c] = ch;
  };
  for (const e of level.enemies) {
    const [from, to] = patrolOf(level, e);
    for (let c = from; c <= to; c++) if (grid[e.at[1]]?.[c] === '.') grid[e.at[1]][c] = '-';
  }
  for (const t of level.trees) put(t.at, t.layer === 'gnaw' ? 'T' : 't');
  for (const e of level.enemies) put(e.at, e.kind === 'black' ? 'b' : 'p');
  put(level.player, 'P');

  const pad = '     ';
  const tens = [...Array(cols)].map((_, c) => (c % 10 === 0 ? String(Math.floor(c / 10) % 10) : ' ')).join('');
  const ones = [...Array(cols)].map((_, c) => String(c % 10)).join('');
  return [pad + tens, pad + ones, ...grid.map((line, r) => `${String(r).padStart(3)}  ${line.join('')}`)].join('\n');
}
