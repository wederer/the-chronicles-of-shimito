import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { formatLevel, validateLevel } from './src/levels/format';

const LEVEL_DIR = fileURLToPath(new URL('./src/levels', import.meta.url));

/**
 * Level files: the dev server accepts saves from the in-game editor (PUT /__levels/<key>, written
 * to src/levels/<key>.json in canonical format), and a build fails if any level has errors.
 */
function levels(): Plugin {
  return {
    name: 'shimito-levels',
    configureServer(server) {
      server.middlewares.use('/__levels/', (req, res, next) => {
        if (req.method !== 'PUT') return next();
        const reply = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };
        const key = (req.url ?? '').replace(/^\//, '');
        const file = join(LEVEL_DIR, `${key}.json`);
        if (!/^[a-z0-9-]+$/.test(key) || !existsSync(file)) return reply(404, { error: `no level file ${key}.json` });
        let text = '';
        req.setEncoding('utf8');
        req.on('data', (chunk: string) => (text += chunk));
        req.on('end', () => {
          let raw: unknown;
          try {
            raw = JSON.parse(text);
          } catch {
            return reply(400, { error: 'not valid JSON' });
          }
          const { level, issues } = validateLevel(raw);
          if (!level) return reply(400, { error: 'level has errors', issues });
          const out = formatLevel(level);
          if (readFileSync(file, 'utf8') !== out) writeFileSync(file, out);
          reply(200, { ok: true, issues });
        });
      });
    },
    buildStart() {
      for (const name of readdirSync(LEVEL_DIR).filter((f) => f.endsWith('.json'))) {
        const { level, issues } = validateLevel(JSON.parse(readFileSync(join(LEVEL_DIR, name), 'utf8')));
        for (const i of issues) this.warn(`${name}: ${i.severity}: ${i.where}: ${i.message}`);
        if (!level) this.error(`${name} has errors; run \`npm run levels -- check\``);
      }
    },
  };
}

/** Short commit hash for the report button's "Game info", or "unknown" outside a git checkout. */
function gitVersion() {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

export default defineConfig({
  // Relative base so the build works from any sub-path (GitHub Pages, itch.io).
  base: './',
  plugins: [levels()],
  define: {
    __APP_VERSION__: JSON.stringify(gitVersion()),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
  build: {
    chunkSizeWarningLimit: 1600, // Phaser alone is ~1.2 MB unminified
  },
});
