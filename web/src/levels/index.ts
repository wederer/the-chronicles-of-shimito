import { formatLevel, validateLevel, type Issue, type LevelData } from './format';
import level1 from './level1.json';

/**
 * All levels by key (the file name). To add a level: create `<key>.json`, import it here, add it
 * to RAW and to the `import.meta.hot.accept` list below.
 */
const RAW: Record<string, unknown> = { level1 };
export const LEVEL_KEYS = Object.keys(RAW);

const lastGood = new Map<string, LevelData>();
const listeners = new Set<(key: string) => void>();

/**
 * The level as currently on disk. If the file has errors (a typo while editing it by hand), this
 * returns the last version that loaded, plus the issues, so the game keeps running.
 */
export function getLevel(key: string): { level: LevelData; issues: Issue[] } {
  const { level, issues } = validateLevel(RAW[key]);
  if (level) {
    lastGood.set(key, level);
    return { level: structuredClone(level), issues };
  }
  const fallback = lastGood.get(key);
  if (!fallback) throw new Error(`Level "${key}" is invalid:\n${issues.map((i) => `${i.where}: ${i.message}`).join('\n')}`);
  for (const i of issues) (i.severity === 'error' ? console.error : console.warn)(`[level ${key}] ${i.where}: ${i.message}`);
  return { level: structuredClone(fallback), issues };
}

// Texts the editor saved recently. Their file-watcher echoes can arrive after a newer save, so
// they are recognised and ignored instead of rolling the level back.
const ownSaves = new Map<string, string[]>();

/**
 * The editor saved a level: use it right away, without waiting for the file watcher. When the
 * same content then arrives from disk, nobody is notified.
 */
export function setLevel(key: string, level: LevelData) {
  RAW[key] = structuredClone(level);
  const recent = ownSaves.get(key) ?? [];
  recent.push(formatLevel(level));
  ownSaves.set(key, recent.slice(-20));
}

/** Called with the level key whenever a level file changes on disk (dev server only). */
export function onLevelChanged(fn: (key: string) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Canonical text of a raw level, to tell real changes from re-saves of the same content. */
function textOf(raw: unknown) {
  const { level } = validateLevel(raw);
  return level ? formatLevel(level) : JSON.stringify(raw);
}

// When a level file changes on disk (edited by hand, by the editor, or by a tool), Vite sends the
// new JSON here instead of reloading the page; the running scene rebuilds the level.
if (import.meta.hot) {
  const hotKeys = ['level1']; // same order as the paths below (Vite needs literal paths)
  import.meta.hot.accept(['./level1.json'], (mods) => {
    mods.forEach((mod, i) => {
      const key = hotKeys[i];
      if (!mod) return;
      const text = textOf(mod.default);
      if (text === textOf(RAW[key]) || ownSaves.get(key)?.includes(text)) return;
      RAW[key] = mod.default;
      for (const fn of listeners) fn(key);
    });
  });
}
