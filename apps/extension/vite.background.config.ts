import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/** The background script, as one self-contained file (a service worker in Chrome, an event page in Firefox). */
export default defineConfig({
  resolve: { alias: { '@web': fileURLToPath(new URL('../web/src', import.meta.url)) } },
  define: { 'process.env.NODE_ENV': '"production"' },
  publicDir: false,
  build: {
    outDir: 'dist/build',
    emptyOutDir: false,
    target: 'es2022',
    lib: {
      entry: fileURLToPath(new URL('src/background.ts', import.meta.url)),
      formats: ['iife'],
      name: 'smrBackground',
      fileName: () => 'background.js',
    },
  },
});
