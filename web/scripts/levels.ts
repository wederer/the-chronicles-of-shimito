/**
 * Level tools for the command line (Node 22.18+ / 24, which run TypeScript directly).
 *
 *   npm run levels check [key…]    validate; exit code 1 on errors
 *   npm run levels map <key>       print the grid with column/row numbers and entities
 *   npm run levels format [key…]   rewrite files in the canonical layout
 *   npm run levels render [key…]   draw a schematic PNG into level-previews/ (needs ImageMagick)
 *
 * Without keys, all levels in src/levels are used.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { feetOf, formatLevel, levelSize, patrolOf, textMap, validateLevel, type LevelData } from '../src/levels/format.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LEVEL_DIR = join(ROOT, 'src/levels');
const PREVIEW_DIR = join(ROOT, 'level-previews');

const [command, ...args] = process.argv.slice(2);
const keys = args.length ? args : readdirSync(LEVEL_DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));

function load(key: string) {
  const file = join(LEVEL_DIR, `${key}.json`);
  const text = readFileSync(file, 'utf8');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { file, text, level: null, issues: [{ severity: 'error' as const, where: 'file', message: `not valid JSON: ${(err as Error).message}` }] };
  }
  return { file, text, ...validateLevel(raw) };
}

let failed = false;
for (const key of keys) {
  const { file, text, level, issues } = load(key);
  if (command === 'check') {
    const canonical = level && formatLevel(level) === text;
    const errors = issues.filter((i) => i.severity === 'error').length;
    console.log(`${key}: ${errors ? 'ERRORS' : 'ok'}${level && !canonical ? ' (not in canonical layout: npm run levels format)' : ''}`);
    for (const i of issues) console.log(`  ${i.severity === 'error' ? '✖' : '⚠'} ${i.where}: ${i.message}`);
    if (errors) failed = true;
  } else if (!level) {
    console.log(`${key}: has errors, run \`npm run levels check\``);
    failed = true;
  } else if (command === 'map') {
    const { cols, rows } = levelSize(level);
    console.log(`${key}: "${level.name}", ${cols} x ${rows} tiles of ${level.tileSize} px`);
    console.log(textMap(level));
    console.log('\n# earth  = wood  ~ water  P player  p purple  b black  - patrol  t back tree  T gnawable tree');
    for (const e of level.enemies) console.log(`  ${e.kind === 'black' ? 'b' : 'p'} ${e.id} at [${e.at}] patrol [${patrolOf(level, e)}]${e.patrol ? '' : ' (auto)'}`);
  } else if (command === 'format') {
    const out = formatLevel(level);
    if (out !== text) writeFileSync(file, out);
    console.log(`${key}: ${out !== text ? 'reformatted' : 'already canonical'}`);
  } else if (command === 'render') {
    mkdirSync(PREVIEW_DIR, { recursive: true });
    const out = join(PREVIEW_DIR, `${key}.png`);
    render(level, out);
    console.log(`${key}: ${out}`);
  } else {
    console.log('usage: npm run levels check|map|format|render [key…]');
    process.exit(2);
  }
}
process.exit(failed ? 1 : 0);

/** Schematic picture of a level: tiles, characters as boxes, patrols, trees, grid numbers. */
function render(level: LevelData, out: string) {
  const T = level.tileSize;
  const { cols, rows, width, height } = levelSize(level);
  const draw: string[] = [];
  // Grid: faint every tile, stronger every 10 with numbers (same as the editor and `map`).
  draw.push('fill none stroke white');
  for (let c = 0; c <= cols; c++) draw.push(`stroke-opacity ${c % 10 ? 0.2 : 0.6} line ${c * T},0 ${c * T},${height}`);
  for (let r = 0; r <= rows; r++) draw.push(`stroke-opacity ${r % 10 ? 0.2 : 0.6} line 0,${r * T} ${width},${r * T}`);
  draw.push('stroke-opacity 1 stroke none');
  level.tiles.forEach((line, r) => {
    [...line].forEach((ch, c) => {
      if (ch === '.') return;
      const x = c * T;
      const y = r * T;
      draw.push(`fill ${ch === '~' ? '#3a8ee0a0' : ch === '=' ? '#b06a2a' : '#6b3a10'} rectangle ${x},${y} ${x + T - 1},${y + T - 1}`);
      if (ch === '#' && level.tiles[r - 1]?.[c] !== '#' && level.tiles[r - 1]?.[c] !== '=') draw.push(`fill #00a800 rectangle ${x},${y} ${x + T - 1},${y + 5}`);
    });
  });
  for (const t of level.trees) {
    const f = feetOf(level, t.at);
    const s = (t.scale ?? 1) * (t.layer === 'gnaw' ? 1 : 0.85);
    draw.push(`fill ${t.layer === 'gnaw' ? '#2e7d32c0' : '#1b5e2060'} circle ${f.x},${f.y - 170 * s} ${f.x + 70 * s},${f.y - 170 * s}`);
    draw.push(`fill #5d4037 rectangle ${f.x - 8},${f.y - 110 * s} ${f.x + 8},${f.y}`);
  }
  const box = (at: [number, number], w: number, h: number, color: string, label: string) => {
    const f = feetOf(level, at);
    draw.push(`fill ${color} stroke #000000 rectangle ${f.x - w / 2},${f.y - h} ${f.x + w / 2},${f.y} stroke none`);
    draw.push(`fill #ffffff text ${f.x - w / 2},${f.y - h - 6} '${label.replace(/'/g, '')}'`);
  };
  for (const e of level.enemies) {
    const [from, to] = patrolOf(level, e);
    const y = feetOf(level, e.at).y - 3;
    draw.push(`stroke ${e.patrol ? '#ffd34d' : '#bbbbbb'} stroke-width 3 line ${(from + 0.5) * T},${y} ${(to + 0.5) * T},${y} stroke-width 1 stroke none`);
    box(e.at, 46, 92, e.kind === 'black' ? '#222222' : '#8e44ad', e.id);
  }
  box(level.player, 50, 95, '#ff8c1a', 'player');
  for (let c = 0; c < cols; c += 10) draw.push(`fill #ffffff text ${c * T + 3},14 '${c}'`);
  for (let r = 10; r < rows; r += 10) draw.push(`fill #ffffff text 3,${r * T - 3} '${r}'`);

  const mvg = join(PREVIEW_DIR, '.draw.mvg');
  writeFileSync(mvg, draw.join('\n'));
  execFileSync('magick', ['-size', `${width}x${height}`, 'gradient:#6fa8dc-#cfe8ff', '-pointsize', '13', '-draw', `@${mvg}`, out]);
}
