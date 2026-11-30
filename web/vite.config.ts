import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build works from any sub-path (GitHub Pages, itch.io).
  base: './',
  build: {
    chunkSizeWarningLimit: 1600, // Phaser alone is ~1.2 MB unminified
  },
});
