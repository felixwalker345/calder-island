/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Served from https://felixwalker345.github.io/island-evolution/ on GitHub Pages.
  base: '/island-evolution/',
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    globals: true,
    // Several tests run a whole game-year of the simulation (3-5 s locally);
    // the GitHub runner is slower, so the 5 s default is too tight.
    testTimeout: 30_000,
  },
});
