import { paramsIn, SETTINGS, type Group, type Param } from './schema';

// Only changed values are stored, in this browser only.
const KEY = 'shimito-settings';

export function isChanged(p: Param) {
  return p.get() !== p.fallback;
}

/** Sets a value, kept inside the allowed range and free of rounding noise. */
export function setParam(p: Param, value: number) {
  if (!Number.isFinite(value)) return;
  p.set(Number(Math.min(p.max, Math.max(p.min, value)).toFixed(3)));
}

/** Changed params with the path of menu titles that leads to them. */
export function changes(group: Group = SETTINGS, path: string[] = []): { param: Param; path: string }[] {
  return [
    ...(group.params ?? []).filter(isChanged).map((param) => ({ param, path: [...path, param.label].join(' › ') })),
    ...(group.groups ?? []).flatMap((g) => changes(g, [...path, g.title])),
  ];
}

/** One line per changed value, for issues. */
export function changeLines() {
  return changes().map(({ param: p, path }) => `${p.id}: ${p.fallback} -> ${p.get()} ${p.unit} (${path})`);
}

export function saveSettings() {
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(changes().map(({ param }) => [param.id, param.get()]))));
  } catch {
    // Private window or blocked storage: the values then only last until the page is closed.
  }
}

/** Call before the game starts. Unknown or broken entries are ignored. */
export function loadSettings() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    for (const p of paramsIn(SETTINGS)) {
      const v = stored[p.id];
      if (typeof v === 'number') setParam(p, v);
    }
  } catch {
    // See above.
  }
}
