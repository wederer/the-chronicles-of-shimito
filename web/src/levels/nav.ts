import { isSolid, isWater, levelSize, type LevelData } from './format';

/** A stretch of columns an enemy can walk along, standing in `row`. */
export type Surface = { row: number; from: number; to: number };
/** A jump (or drop) from one surface to another, with the launch velocity that lands it. */
export type Link = { to: Surface; takeoffX: number; landingX: number; vx: number; vy: number };

export type NavLimits = { gravity: number; bodyWidth: number; bodyHeight: number; maxRise: number; maxDrop: number; maxReach: number; maxSpeedX: number };

/**
 * Where enemies can walk and which jumps connect those places. Every jump is simulated against
 * the tiles once, when the level loads, so enemies only try jumps that really work.
 */
export class Nav {
  readonly surfaces: Surface[] = [];
  private readonly links = new Map<Surface, Link[]>();

  constructor(
    private readonly level: LevelData,
    private readonly limits: NavLimits,
  ) {
    const { cols, rows } = levelSize(level);
    for (let row = 0; row < rows; row++) {
      let open: Surface | null = null;
      for (let c = 0; c <= cols; c++) {
        if (c < cols && this.standable(c, row)) {
          if (open) open.to = c;
          else this.surfaces.push((open = { row, from: c, to: c }));
        } else open = null;
      }
    }
    for (const a of this.surfaces) this.links.set(a, this.surfaces.flatMap((b) => (a === b ? [] : (this.findJump(a, b) ?? []))));
  }

  /** The surface someone with their feet at (x, y) stands on, or null. */
  surfaceAt(x: number, feetY: number): Surface | null {
    const T = this.level.tileSize;
    const row = Math.round(feetY / T) - 1;
    const col = Math.floor(x / T);
    return this.surfaces.find((s) => s.row === row && col >= s.from - 1 && col <= s.to + 1) ?? null;
  }

  /** The first surface at or below a point: where someone in the air is above. */
  surfaceBelow(x: number, y: number): Surface | null {
    const T = this.level.tileSize;
    const col = Math.floor(x / T);
    let best: Surface | null = null;
    for (const s of this.surfaces) {
      if (col >= s.from - 1 && col <= s.to + 1 && (s.row + 1) * T >= y - T / 2 && (!best || s.row < best.row)) best = s;
    }
    return best;
  }

  linksFrom(s: Surface) {
    return this.links.get(s) ?? [];
  }

  /** The first jump on the shortest way between two surfaces; null if there is none. */
  firstStep(from: Surface, to: Surface): Link | null {
    const seen = new Set([from]);
    let layer = this.linksFrom(from).map((link) => ({ link, first: link }));
    while (layer.length) {
      const next: typeof layer = [];
      for (const { link, first } of layer) {
        if (link.to === to) return first;
        if (seen.has(link.to)) continue;
        seen.add(link.to);
        for (const l of this.linksFrom(link.to)) next.push({ link: l, first });
      }
      layer = next;
    }
    return null;
  }

  /** World x range the body's centre may walk on this surface. */
  range(s: Surface): [number, number] {
    const T = this.level.tileSize;
    return [(s.from + 0.5) * T, (s.to + 0.5) * T];
  }

  private standable(c: number, r: number) {
    const T = this.level.tileSize;
    if (!isSolid(this.level, c, r + 1) || isWater(this.level, c, r)) return false;
    const { bodyWidth, bodyHeight } = this.limits;
    return this.free((c + 0.5) * T, (r + 1) * T, bodyWidth, bodyHeight);
  }

  /** No solid tile inside a body with its feet at (x, y). */
  private free(x: number, feetY: number, width: number, height: number) {
    const T = this.level.tileSize;
    for (let r = Math.floor((feetY - height) / T); r <= Math.floor((feetY - 1) / T); r++) {
      for (let c = Math.floor((x - width / 2) / T); c <= Math.floor((x + width / 2 - 1) / T); c++) {
        if (isSolid(this.level, c, r)) return false;
      }
    }
    return true;
  }

  /** The shortest workable jump from a to b. */
  private findJump(a: Surface, b: Surface): Link | null {
    const T = this.level.tileSize;
    const L = this.limits;
    const rise = (a.row - b.row) * T;
    if (rise > L.maxRise || -rise > L.maxDrop) return null;
    const reach = Math.floor(L.maxReach / T);
    if (b.from - a.to > reach || a.from - b.to > reach) return null;
    let best: Link | null = null;
    // Only spots near an edge of either surface matter: that is where the way up or down is.
    const near = (s: Surface, c: number) => Math.min(Math.abs(c - s.from), Math.abs(c - s.to)) <= 3;
    for (let t = Math.max(a.from, b.from - reach); t <= Math.min(a.to, b.to + reach); t++) {
      for (let l = Math.max(b.from, t - reach); l <= Math.min(b.to, t + reach); l++) {
        if (t === l || (!near(a, t) && !near(b, l))) continue;
        if (best && Math.abs(l - t) * T >= Math.abs(best.landingX - best.takeoffX)) continue;
        const link = this.jump((t + 0.5) * T, (a.row + 1) * T, (l + 0.5) * T, (b.row + 1) * T);
        if (link) best = { to: b, ...link };
      }
    }
    return best;
  }

  /** Launch velocity for a jump, if the body fits through the air all the way. */
  private jump(x0: number, y0: number, x1: number, y1: number) {
    const { gravity, bodyWidth, bodyHeight, maxSpeedX } = this.limits;
    const apex = Math.max(30, y0 - y1 + 30); // height above the takeoff
    const vy = Math.sqrt(2 * gravity * apex);
    const time = vy / gravity + Math.sqrt((2 * (apex + y1 - y0)) / gravity);
    const vx = (x1 - x0) / time;
    if (Math.abs(vx) > maxSpeedX) return null;
    for (let t = 0; t < time; t += 1 / 60) {
      if (!this.free(x0 + vx * t, y0 - vy * t + (gravity * t * t) / 2 - 2, bodyWidth, bodyHeight)) return null;
    }
    return { takeoffX: x0, landingX: x1, vx, vy };
  }
}
