import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  return 'application/octet-stream';
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'KanaPanel — Accessible Japanese Manga Reader',
          short_name: 'KanaPanel',
          description:
            'Accessible vertical Japanese manga and PDF reader with spaced kana dialogue, high-contrast themes, and vocabulary study tools.',
          theme_color: '#000000',
          background_color: '#000000',
          display: 'standalone',
          orientation: 'portrait-primary',
          categories: ['education', 'books'],
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallbackDenylist: [
            /^\/__\/auth/,
            /^\/__\/firebase/,
            /^\/api\//,
            /^\/\.well-known\//,
            /^\/privacy\/?$/,
            /^\/terms\/?$/,
            /^\/account-deletion\/?$/,
          ],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,webp,json,woff,woff2}'],
          runtimeCaching: [
            {
              urlPattern: /\/data\/(processed|scraped|uploads)\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'manga-data-cache',
                expiration: {
                  maxEntries: 700,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/api\/gigaviewer\/page.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'manga-descrambled-pages',
                expiration: {
                  maxEntries: 400,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/api\/gigaviewer\/episode.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'manga-episodes-cache',
                expiration: {
                  maxEntries: 120,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/api\/bootstrap.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'manga-bootstrap-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Serve locally processed pipeline output from ./data/processed if present,
      // falling back cleanly to bundled ./public/data/processed sample chapters.
      {
        name: 'serve-local-processed-data',
        configureServer(server) {
          const baseDir = path.resolve(__dirname, 'data/processed');
          server.middlewares.use('/data/processed', (req, res, next) => {
            if (!req.url) return next();
            let cleanRel = '';
            try {
              cleanRel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
            } catch {
              res.statusCode = 400;
              res.end('Bad Request');
              return;
            }
            if (!cleanRel || cleanRel.includes('\0')) return next();
            const localDiskPath = path.resolve(baseDir, cleanRel);
            if (!localDiskPath.startsWith(baseDir + path.sep)) {
              res.statusCode = 403;
              res.end('Forbidden');
              return;
            }
            if (fs.existsSync(localDiskPath) && fs.statSync(localDiskPath).isFile()) {
              res.setHeader('Content-Type', getContentType(localDiskPath));
              res.setHeader('X-Content-Type-Options', 'nosniff');
              fs.createReadStream(localDiskPath).pipe(res);
              return;
            }
            next();
          });
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
