import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  // Relative asset paths so the built site works from any folder on a web server.
  base: './',
  plugins: [preact()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    rollupOptions: {
      output: {
        // The written content (items, mobs, BARKER's lines) changes on a different schedule from the engine,
        // so it gets a file of its own: a balance patch does not make returning players download the lot again.
        manualChunks: (id: string) => (id.includes('/src/content/') ? 'content' : id.includes('node_modules') ? 'vendor' : undefined),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
