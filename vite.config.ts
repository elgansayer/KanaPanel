import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/** Serves OCR runtime code from KanaPanel's own origin in web and mobile builds. */
function localOcrRuntime(): Plugin {
  const runtimeFiles = [
    ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
    ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
    ['tesseract.js-core/tesseract-core-lstm.wasm', 'tesseract-core-lstm.wasm'],
    ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
    ['tesseract.js-core/tesseract-core-simd-lstm.wasm', 'tesseract-core-simd-lstm.wasm'],
    ['tesseract.js/LICENSE.md', 'tesseract.js.LICENSE'],
    ['tesseract.js-core/LICENSE', 'tesseract-core.LICENSE'],
  ];
  const resolveFile = (name: string) => path.resolve(__dirname, 'node_modules', name);
  return {
    name: 'local-ocr-runtime',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const asset = request.url?.split('?')[0]?.replace(/^\/+/, '');
        if (!asset?.startsWith('tesseract/')) return next();
        const file = runtimeFiles.find(([, outputName]) => `tesseract/${outputName}` === asset);
        if (!file) return next();
        response.setHeader('Content-Type', file[1].endsWith('.wasm') ? 'application/wasm' : 'text/javascript; charset=utf-8');
        response.end(fs.readFileSync(resolveFile(file[0])));
      });
    },
    generateBundle() {
      for (const [from, to] of runtimeFiles) {
        this.emitFile({ type: 'asset', fileName: `tesseract/${to}`, source: fs.readFileSync(resolveFile(from)) });
      }
    },
  };
}

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  return 'application/octet-stream';
}

const WEB_ONLY_SCREENS = new Set([
  'MangaGalleryView',
  'PipelineGuideView',
  'UploadPipelineModal',
  'ReportContentModal',
]);

/** Every browser that opens KanaPanel reads woff2, so the older copies of the fonts are left out. */
const woff2Only: Plugin = {
  name: 'woff2-only',
  enforce: 'pre',
  transform(code, id) {
    if (!id.includes('/@fontsource/') || !id.endsWith('.css')) return null;
    return code.replace(/,\s*url\([^)]*\.woff\)\s*format\((['"])woff\1\)/g, '');
  },
};

/**
 * Store edition (`vite build --mode mobile`): ships its own fonts, has no service worker, and
 * copies no public files, so no web data can reach the app bundle.
 */
function mobilePlugins(): Plugin[] {
  return [
    {
      // Web-only screens (publisher scraping, community gallery, card payments) are left out of the app.
      name: 'mobile-without-web-screens',
      enforce: 'pre',
      load(id) {
        if (/\/src\/website\/\w+\.ts$/.test(id)) return ''; // Its fonts alone would add 6 MB
        const name = /\/src\/components\/(\w+)\.tsx$/.exec(id)?.[1];
        return name && WEB_ONLY_SCREENS.has(name) ? `export const ${name} = () => null;` : null;
      },
    },
    {
      name: 'mobile-html',
      transformIndexHtml: {
        order: 'pre',
        handler: (html) => html
          .replace(/<link\b[^>]*?(?:apple-touch-icon|icon\.png)[^>]*>/g, '')
          .replace('/src/website/main.ts', '/src/native/main.ts'),
      },
    },
    {
      // Not part of the app: Capacitor opens it when the phone's web view is too old.
      name: 'mobile-update-page',
      generateBundle() {
        const fileName = 'update-webview.html';
        this.emitFile({ type: 'asset', fileName, source: fs.readFileSync(`src/native/${fileName}`, 'utf8') });
      },
    },
    {
      // The app includes KanaPanel's free comics, translated menus and third-party data notices.
      name: 'mobile-public-files',
      generateBundle() {
        for (const dir of ['gallery', 'menus', 'licenses']) {
          for (const file of fs.readdirSync(`public/${dir}`, { recursive: true, encoding: 'utf8' })) {
            const from = path.join('public', dir, file);
            if (fs.statSync(from).isFile()) this.emitFile({ type: 'asset', fileName: `${dir}/${file}`, source: fs.readFileSync(from) });
          }
        }
      },
    },
  ];
}

export default defineConfig(({ mode }) => {
  if (mode === 'mobile') {
    return {
      plugins: [react(), tailwindcss(), woff2Only, localOcrRuntime(), ...mobilePlugins()],
      publicDir: false,
      build: { outDir: 'dist-mobile', emptyOutDir: true },
      resolve: { alias: { '@': path.resolve(__dirname, '.') } },
    };
  }
  return {
    // Small parts of a font stay files of their own, because most readers need only a few of them
    build: { assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined) },
    plugins: [
      react(),
      tailwindcss(),
      woff2Only,
      localOcrRuntime(),
      VitePWA({
        registerType: 'autoUpdate',
        // Registered in src/utils/appUpdate.ts, which also tells the reader about a new version
        injectRegister: false,
        includeAssets: [
          'icon.png',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'KanaPanel — Accessible Comic and Manga Reader',
          short_name: 'KanaPanel',
          description:
            'Comic and manga reader for people with low vision and language learners. One panel at a time, with the words in large text, read aloud and translated into your language. AI reads the comics you add and can be wrong. Needs a Google sign-in, ages 18 and over.',
          theme_color: '#000000',
          background_color: '#000000',
          display: 'standalone',
          orientation: 'any',
          categories: ['education', 'books'],
          start_url: '/app',
          scope: '/app',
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
          // The plugin sets these only when it registers the worker itself. Without them a new version never starts
          skipWaiting: true,
          clientsClaim: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          // The landing page and the policy pages come from the server; only /app is the reader. The reader is
          // saved from /app, because the server answers /index.html with the landing page.
          directoryIndex: null,
          navigateFallback: '/app',
          navigateFallbackAllowlist: [/^\/(app(\/(comics|library|island|guide))?|admin)\/?(\?|$)/],
          manifestTransforms: [
            (entries) => ({
              manifest: entries.map((e) => (e.url === 'index.html' ? { ...e, url: '/app' } : e)),
              warnings: [],
            }),
          ],
          // One file that cannot be loaded stops the whole service worker, and /data needs a sign-in
          // Free comics, menus in other languages and parts of the fonts are saved when they are used, not all of them for every visitor
          globIgnores: ['**/node_modules/**/*', 'data/**', 'gallery/**', 'menus/**', 'assets/{biz-udpgothic,noto-sans-jp,jetbrains-mono}-*', 'play-store-feature-graphic.png'],
          globPatterns: ['**/*.{js,mjs,css,html,ico,png,svg,jpg,webp,json,woff,woff2,bcmap,pfb,ttf,wasm}', 'licenses/*.txt'],
          runtimeCaching: [
            {
              urlPattern: /\/menus\/.*/i,
              // A new version has new texts
              handler: 'NetworkFirst',
              options: {
                cacheName: 'menus-cache',
                networkTimeoutSeconds: 2,
                expiration: { maxEntries: 10 },
                cacheableResponse: { statuses: [200] },
              },
            },
            {
              urlPattern: /\/gallery\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'free-comics-cache',
                expiration: { maxEntries: 300 },
                cacheableResponse: { statuses: [200] },
              },
            },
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
              // A chapter is replaced by its readable version, which a kept copy would hide
              handler: 'NetworkFirst',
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
              urlPattern: /\/assets\/[\w-]+\.woff2$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'fonts-cache',
                expiration: { maxEntries: 300 },
                cacheableResponse: { statuses: [200] },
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
      // falling back to ./public/data/processed.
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
