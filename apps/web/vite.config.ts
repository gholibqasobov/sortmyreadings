import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, normalize } from 'node:path';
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
        `script-src 'self' 'wasm-unsafe-eval' ${inline.join(' ')}`,
        "style-src 'self' 'unsafe-inline'",
        "font-src 'self' data:",
        "img-src 'self' data: blob: https:",
        "media-src 'self' blob: https:",
        'frame-src https:',
        "worker-src 'self' blob:",
        "manifest-src 'self'",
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

/**
 * pdf.js needs its character maps, standard fonts and image decoders next to the app.
 * Served from node_modules in dev and copied into the build under /pdfjs/.
 */
function pdfjsAssets(): Plugin {
  const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  const dirs = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];
  const walk = (d: string): string[] =>
    readdirSync(join(root, d)).flatMap((f) =>
      statSync(join(root, d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)],
    );
  return {
    name: 'smr-pdfjs-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs/', (req, res, next) => {
        const rel = normalize(decodeURIComponent((req.url ?? '').split('?')[0]!)).replace(/^\/+/, '');
        const file = join(root, rel);
        if (!dirs.some((d) => rel.startsWith(d + '/')) || !existsSync(file)) return next();
        if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const d of dirs)
        for (const f of walk(d))
          this.emitFile({ type: 'asset', fileName: `pdfjs/${f}`, source: readFileSync(join(root, f)) });
    },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  base: process.env.BASE_PATH ?? (command === 'build' || isPreview ? '/sortmyreadings/' : '/'),
  plugins: [react(), tailwindcss(), csp(), pdfjsAssets()],
  server: { port: 5173 },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1600 },
}));
