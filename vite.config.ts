import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fullTitle, PUBLIC_PAGES, type PageInfo } from './src/config/pages';

/** Where the site lives. Vercel names the project's own domain at build time, so a new domain needs no change here. */
const SITE_URL = (
  process.env.VITE_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'https://layamaya.vercel.app')
).replace(/\/+$/, '');

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function headFor(page: PageInfo): string {
  const title = escapeHtml(fullTitle(page));
  const description = escapeHtml(page.description);
  const url = `${SITE_URL}${page.path}`;
  const image = `${SITE_URL}/preview.jpg`;
  return [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<link rel="canonical" href="${url}" />`,
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="Layamaya" />',
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    '<meta property="og:image:type" content="image/jpeg" />',
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:image:alt" content="Layamaya, music videos and audio tools in your browser" />',
    '<meta name="twitter:card" content="summary_large_image" />',
  ].join('\n    ');
}

/**
 * Link previews and most search engines read the HTML without running the app, so every public
 * page gets its own HTML file with its own title and description. Also writes the sitemap.
 */
function pageFiles(): Plugin {
  const marker = /<!-- page-head:.*?-->/;
  let outDir = 'dist';
  let building = false;
  return {
    name: 'page-files',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
      building = config.command === 'build';
    },
    transformIndexHtml: (html) => (building ? html : html.replace(marker, () => headFor(PUBLIC_PAGES[0]))),
    closeBundle() {
      if (!building) return;
      const shell = readFileSync(path.join(outDir, 'index.html'), 'utf8');
      if (!marker.test(shell)) throw new Error('index.html has lost its page-head comment.');
      for (const page of PUBLIC_PAGES) {
        const dir = path.join(outDir, page.path);
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, 'index.html'), shell.replace(marker, () => headFor(page)));
      }
      const urls = PUBLIC_PAGES.map((p) => `  <url><loc>${SITE_URL}${p.path}</loc></url>`).join('\n');
      writeFileSync(path.join(outDir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
      writeFileSync(path.join(outDir, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pageFiles()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // The AI runtime's files are served by the app itself, not by another website
      'ort-dist': path.resolve(__dirname, './node_modules/onnxruntime-web/dist'),
    },
  },
  server: {
    host: true,
    port: 5173,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  preview: {
    host: true,
    port: 4173,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  optimizeDeps: {
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'radix-vendor': [
            '@radix-ui/react-dialog',
            '@radix-ui/react-dropdown-menu',
            '@radix-ui/react-popover',
            '@radix-ui/react-select',
            '@radix-ui/react-slider',
            '@radix-ui/react-switch',
            '@radix-ui/react-tabs',
            '@radix-ui/react-tooltip',
          ],
          'three-vendor': ['three'],
          'storage-vendor': ['dexie', 'jszip', 'zod', 'zustand'],
          'mux-vendor': ['mp4-muxer', 'webm-muxer'],
          'motion-vendor': ['motion'],
        },
      },
    },
  },
});
