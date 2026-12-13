/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Served from https://felixwalker345.github.io/calder-island/ on GitHub Pages.
  // A relative base works under any repo name, so the site keeps working
  // while the repo is renamed (and after any future rename).
  base: './',
  plugins: [react()],
  // The whole game is one ~530 kB script (~175 kB gzipped): fine for a single-page game,
  // so raise Vite's 500 kB warning rather than split it.
  build: { chunkSizeWarningLimit: 800 },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    globals: true,
    // Several tests run a whole game-year of the simulation (3-5 s locally);
    // the GitHub runner is slower, so the 5 s default is too tight.
    testTimeout: 30_000,
  },
});
