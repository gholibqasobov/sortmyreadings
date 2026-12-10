import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Production-only Content-Security-Policy. The GitHub token lives in this page, so the page
 * may only talk to the services it actually needs — nothing else can receive data from it.
 */
function csp(): Plugin {
  return {
    name: 'smr-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
        (m) => `'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`,
      );
      const policy = [
        "default-src 'self'",
        `script-src 'self' ${inline.join(' ')}`,
        "style-src 'self' 'unsafe-inline'",
        "font-src 'self' data:",
        "img-src 'self' data: blob: https:",
        "media-src 'self' blob: https:",
        'frame-src https:',
        "worker-src 'self' blob:",
        [
          "connect-src 'self'",
          'https://api.github.com',
          'https://*.githubusercontent.com',
          'https://arxiv.org',
          'https://huggingface.co',
          'https://api.openalex.org',
          'https://api.crossref.org',
          'https://www.youtube.com',
          'https://*.github.io',
        ].join(' '),
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'none'",
      ].join('; ');
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
      );
    },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  base: process.env.BASE_PATH ?? (command === 'build' || isPreview ? '/sortmyreadings/' : '/'),
  plugins: [react(), tailwindcss(), csp()],
  server: { port: 5173 },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1600 },
}));
