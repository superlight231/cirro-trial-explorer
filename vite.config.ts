/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // Relative asset paths let the same build run from any folder, e.g. a GitHub Pages project path.
  base: './',
  plugins: [react()],
  test: {
    projects: [
      { test: { name: 'pipeline', include: ['pipeline/**/*.test.ts'], environment: 'node' } },
      {
        extends: true,
        test: { name: 'app', include: ['src/**/*.test.{ts,tsx}'], environment: 'jsdom', setupFiles: ['./src/test/setup.ts'] },
      },
    ],
  },
})
