import Phaser from 'phaser';
import { CLOUD_DRIFT, GAME_HEIGHT, GAME_WIDTH, PARALLAX, TREES, VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import { feetOf, isSolid, levelSize, tileAt, waterRects, type LevelData } from './format';

// With the camera zoomed, a screen-fixed (scrollFactor 0) object at this position fills the view.
export const VIEW_X = GAME_WIDTH / 2 - VIEW_WIDTH / 2;
export const VIEW_Y = GAME_HEIGHT / 2 - VIEW_HEIGHT / 2;
const MOUNTAINS_HEIGHT = 499; // bg3 ends where the original art had its grass line

const COLORS = {
  outline: '#000000',
  grass: '#00a800',
  earthTop: [0x52, 0x2c, 0x00],
  earthBottom: [0x80, 0x42, 0x02],
  wood: '#b06a2a',
  woodLight: '#d08c4c',
  woodDark: '#6e3f17',
};
const EARTH_GRADIENT_PX = 80; // earth gets lighter over this depth below its surface, like bg3's ground
const MAX_TEXTURE = 8192;
/** Draw order; characters and effects use depth 0 and up. */
export const DEPTH = { sky: -10, backTrees: -4, gnawTrees: -3, tiles: -2, water: 3 };

/**
 * Everything a level looks like, shared by the game and the editor: parallax backgrounds, trees,
 * and the tile grid drawn into one canvas texture in the style of the original art (black outline,
 * green grass on open tops, brown earth getting lighter with depth).
 */
export class LevelView {
  /** Trees the beaver can gnaw on, with the ground they stand on. */
  readonly gnawTrees: { img: Phaser.GameObjects.Image; groundY: number }[] = [];
  private readonly backTrees: Phaser.GameObjects.Image[] = [];
  private readonly layers: { sprite: Phaser.GameObjects.TileSprite; factor: number; drift: boolean }[] = [];
  private readonly texture: Phaser.Textures.CanvasTexture;
  private readonly res: number; // canvas pixels per world pixel (2 keeps edges crisp when zoomed)
  private readonly water: Phaser.GameObjects.Graphics;
  private pools: { x: number; y: number; w: number; h: number; open: boolean }[] = [];
  private waveMs = 0;
  private cloudOffset = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private level: LevelData,
  ) {
    scene.add.image(VIEW_X, VIEW_Y, 'level1-bg1').setOrigin(0).setScrollFactor(0).setDepth(DEPTH.sky);
    this.addLayer('level1-bg2', PARALLAX.bg2, VIEW_HEIGHT);
    this.addLayer('level1-bg3', PARALLAX.bg3, MOUNTAINS_HEIGHT);
    this.addLayer('level1-bg4', PARALLAX.bg4, VIEW_HEIGHT, true);

    this.buildTrees('back');

    const { width, height } = levelSize(level);
    // Whole canvas pixels per tile: otherwise faint seams show between the tiles.
    const T = level.tileSize;
    this.res = Math.max(1, Math.floor(T * Math.min(2, MAX_TEXTURE / width, MAX_TEXTURE / height))) / T;
    const key = `tiles-${scene.sys.settings.key}`;
    if (scene.textures.exists(key)) scene.textures.remove(key);
    this.texture = scene.textures.createCanvas(key, Math.ceil(width * this.res), Math.ceil(height * this.res))!;
    scene.add.image(0, 0, key).setOrigin(0).setScale(1 / this.res).setDepth(DEPTH.tiles);
    this.water = scene.add.graphics().setDepth(DEPTH.water);
    this.redrawTiles();

    this.buildTrees('gnaw');
  }

  /** Scrolls the parallax layers to match the camera; drifts the clouds. */
  update(scrollX: number, deltaMs: number) {
    this.cloudOffset += CLOUD_DRIFT * (deltaMs / 1000);
    for (const { sprite, factor, drift } of this.layers) {
      sprite.tilePositionX = scrollX * factor + (drift ? this.cloudOffset : 0);
    }
    this.drawWater(deltaMs);
  }

  /** Water lies over the characters, see-through, with a moving outlined surface. */
  private drawWater(deltaMs: number) {
    if (this.pools.length === 0) return;
    this.waveMs += deltaMs;
    const view = this.scene.cameras.main.worldView;
    const g = this.water.clear();
    for (const p of this.pools) {
      const from = Math.max(p.x, view.x - 10);
      const to = Math.min(p.x + p.w, view.right + 10);
      if (from >= to) continue;
      if (!p.open) {
        g.fillStyle(0x2f86e0, 0.55).fillRect(p.x, p.y, p.w, p.h);
        continue;
      }
      const wave = (x: number) => p.y + 5 + Math.sin(x * 0.045 + this.waveMs * 0.003) * 2.5;
      const top: Phaser.Math.Vector2[] = [];
      for (let x = from; x < to; x += 8) top.push(new Phaser.Math.Vector2(x, wave(x)));
      top.push(new Phaser.Math.Vector2(to, wave(to)));
      const bottom = p.y + p.h;
      g.fillStyle(0x2f86e0, 0.55).fillPoints([...top, new Phaser.Math.Vector2(to, bottom), new Phaser.Math.Vector2(from, bottom)], true);
      g.lineStyle(4, 0x000000).strokePoints(top, false);
      g.lineStyle(2, 0xbfe3ff).strokePoints(top.map((v) => new Phaser.Math.Vector2(v.x, v.y + 3)), false);
    }
  }

  /** Redraws the whole tile grid (cheap enough to call on every editor stroke). */
  redrawTiles(level = this.level) {
    this.level = level;
    const ctx = this.texture.context;
    const T = level.tileSize;
    ctx.setTransform(this.res, 0, 0, this.res, 0, 0);
    ctx.clearRect(0, 0, this.texture.width, this.texture.height);
    const { cols, rows } = levelSize(level);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const t = tileAt(level, c, r);
        if (t === '#') this.drawEarth(ctx, c, r, T);
        else if (t === '=') this.drawWood(ctx, c, r, T);
      }
    }
    this.texture.refresh();
    this.water.clear();
    this.pools = waterRects(level).map((r) => ({
      x: r.col * T,
      y: r.row * T,
      w: r.cols * T,
      h: r.rows * T,
      open: tileAt(level, r.col, r.row - 1) !== '~', // has a surface
    }));
  }

  /** Rebuilds all trees after the editor changed them. */
  rebuildTrees(level: LevelData) {
    this.level = level;
    for (const t of [...this.backTrees, ...this.gnawTrees.map((g) => g.img)]) t.destroy();
    this.backTrees.length = 0;
    this.gnawTrees.length = 0;
    this.buildTrees('back');
    this.buildTrees('gnaw');
  }

  private buildTrees(layer: 'back' | 'gnaw') {
    for (const t of this.level.trees) {
      if (t.layer !== layer) continue;
      const feet = feetOf(this.level, t.at);
      // Roots a little below the surface.
      const img = this.scene.add
        .image(feet.x, feet.y + 2, 'tree')
        .setOrigin(0.5, 1)
        .setScale(t.scale ?? 1)
        .setFlipX(!!t.flip);
      if (layer === 'back') {
        img.setTint(TREES.backTint).setDepth(DEPTH.backTrees);
        this.backTrees.push(img);
      } else {
        img.setDepth(DEPTH.gnawTrees);
        this.gnawTrees.push({ img, groundY: feet.y });
      }
    }
  }

  private addLayer(key: string, factor: number, height: number, drift = false) {
    const sprite = this.scene.add.tileSprite(VIEW_X, VIEW_Y, VIEW_WIDTH, height, key).setOrigin(0).setScrollFactor(0).setDepth(DEPTH.sky);
    this.layers.push({ sprite, factor, drift });
  }

  /** Solid for outline purposes: the left, right and bottom level edges count as solid. */
  private closed(c: number, r: number) {
    const { cols, rows } = levelSize(this.level);
    if (c < 0 || c >= cols || r >= rows) return true;
    return isSolid(this.level, c, r);
  }

  private drawEarth(ctx: CanvasRenderingContext2D, c: number, r: number, T: number) {
    const x = c * T;
    const y = r * T;
    // How deep below the open surface this tile is, for the light-with-depth gradient.
    let depth = 0;
    while (r - depth - 1 >= 0 && isSolid(this.level, c, r - depth - 1)) depth++;
    const shade = (px: number) => {
      const k = Math.min(1, px / EARTH_GRADIENT_PX);
      const [a, b] = [COLORS.earthTop, COLORS.earthBottom];
      return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(',')})`;
    };
    const g = ctx.createLinearGradient(0, y, 0, y + T);
    g.addColorStop(0, shade(depth * T));
    g.addColorStop(1, shade(depth * T + T));
    ctx.fillStyle = g;
    ctx.fillRect(x, y, T, T);

    ctx.fillStyle = COLORS.outline;
    const above = tileAt(this.level, c, r - 1);
    if (above === '~') ctx.fillRect(x, y, T, 2); // a pool floor: no grass
    else if (!isSolid(this.level, c, r - 1)) {
      const grass = Math.round(T * 0.3);
      ctx.fillRect(x, y, T, 2);
      ctx.fillStyle = COLORS.grass;
      ctx.fillRect(x, y + 2, T, grass);
      ctx.fillStyle = COLORS.outline;
      ctx.fillRect(x, y + 2 + grass, T, 1.5);
    }
    this.outline(ctx, c, r, T, false);
  }

  private drawWood(ctx: CanvasRenderingContext2D, c: number, r: number, T: number) {
    const x = c * T;
    const y = r * T;
    ctx.fillStyle = COLORS.wood;
    ctx.fillRect(x, y, T, T);
    ctx.fillStyle = COLORS.woodLight;
    ctx.fillRect(x, y + 2, T, 2);
    ctx.fillRect(x, y + T / 2 + 2, T, 2);
    // Two boards per tile, seams offset like brickwork.
    ctx.fillStyle = COLORS.woodDark;
    ctx.fillRect(x, y + T / 2 - 1, T, 2);
    const seam = c % 2 === 0 ? 0.3 : 0.75;
    ctx.fillRect(x + T * seam, y, 2, T / 2);
    ctx.fillRect(x + T * ((seam + 0.5) % 1), y + T / 2, 2, T / 2);
    this.outline(ctx, c, r, T, true);
  }

  /** Black outline on every side that borders air. */
  private outline(ctx: CanvasRenderingContext2D, c: number, r: number, T: number, top: boolean) {
    const x = c * T;
    const y = r * T;
    const w = 2;
    ctx.fillStyle = COLORS.outline;
    if (top && !isSolid(this.level, c, r - 1)) ctx.fillRect(x, y, T, w);
    if (!this.closed(c, r + 1)) ctx.fillRect(x, y + T - w, T, w);
    if (!this.closed(c - 1, r)) ctx.fillRect(x, y, w, T);
    if (!this.closed(c + 1, r)) ctx.fillRect(x + T - w, y, w, T);
  }
}
