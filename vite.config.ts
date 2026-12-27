import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { VitePWA } from 'vite-plugin-pwa';
import { envCheckPlugin } from './vite-plugins/env-check';
import { seoPlugin, staticSeoPagePaths } from './vite-plugins/seo';
import { pdfjsAssetsPlugin } from './vite-plugins/pdfjs-assets';
// import clockEmbedPlugin from './vite-plugins/clock-embed'; // TODO: add esbuild to package.json
import path from 'path';
import { BRAND } from './src/config/brand';
import { pwaNavigateFallbackDenylist, rootLevelStaticPaths } from './src/config/staticSeoPages';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Interruptores de build lidos por plugins via process.env (ex.: VERTAL_NODE_SEO em vite-plugins/seo.ts):
  // também valem quando vêm do .env.production. Variável já definida no ambiente (painel do Workers Builds) manda.
  for (const key of ['VERTAL_NODE_SEO']) {
    if (process.env[key] === undefined && env[key] !== undefined) process.env[key] = env[key];
  }
  // Páginas de SEO em HTML estático na raiz (/crm-gratis, /monitoramento-de-mesas-restaurante…), da
  // mesma fonte que as grava no build: ficam fora do fallback do service worker (abaixo) e vão para o
  // app (NotFound) para quem ainda está com um service worker antigo.
  const staticSeoPaths = rootLevelStaticPaths(staticSeoPagePaths());
  const isDev = command === 'serve';
  const isProd = !isDev && mode === 'production';

  return {
    server: {
      host: '0.0.0.0',
      port: 8080,
      strictPort: false,
      cors: { origin: '*' },
      hmr: { overlay: true },
      proxy: {
        '/api': {
          target: env.VITE_API_URL || 'http://localhost:3000',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
          ws: true,
        },
      },
    },
    define: {
      __VERTAL_STATIC_SEO_PATHS__: JSON.stringify(staticSeoPaths),
    },
    preview: {
      port: 4173,
      strictPort: false,
    },
    plugins: [
      pdfjsAssetsPlugin(),
      envCheckPlugin(),
      seoPlugin(),
      react({ devTarget: 'es2020' }),
      // clockEmbedPlugin(), // TODO: enable after esbuild added
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'apple-touch-icon.png',
          'favicon.svg',
          'pwa-*.png',
          'og-image.png',
          'mask-icon.svg',
          'placeholders/*',
          'fonts/**/*.woff2',
          'game/**/*.webp',
        ],
        workbox: {
          // Um deploy novo precisa tomar o lugar do Service Worker antigo sem esperar
          // todas as abas fecharem; senão o index.html em cache continua mostrando a versão anterior.
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          // WEB_PUSH: avisos com o site fechado (public/push-sw.js; docs/PUSH-VERTAL-DEV.md). Sem a flag no servidor,
          // ninguém assina e o arquivo só fica parado.
          importScripts: ['push-sw.js'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: [
            'index.html',
            'assets/*.css',
            'js/*.js',
            'placeholders/*.svg',
          ],
          globIgnores: ['**/*.map', '**/vendor-tldraw-*.js'],
          // Navegações que NÃO devem cair no index.html do app (arquivos, páginas traduzidas, editores
          // WebAssembly, API do Worker e as páginas de SEO estáticas na raiz): src/config/staticSeoPages.ts.
          navigateFallbackDenylist: pwaNavigateFallbackDenylist(staticSeoPaths),
          runtimeCaching: [
            {
              // Toques do Vertal Clock: depois da primeira vez, tocam mesmo sem internet.
              urlPattern: /\/sounds\/clock\/[a-z0-9]+\.mp3$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'clock-sounds',
                expiration: { maxEntries: 40, maxAgeSeconds: 365 * 24 * 60 * 60 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: /^https:\/\/(api\.kubovibe\.dev|cdn\.jsdelivr\.net)\/.*/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'api-runtime',
                networkTimeoutSeconds: 5,
                expiration: { maxEntries: 50, maxAgeSeconds: 86400 },
              },
            },
            {
              urlPattern: /\.(?:js|css)$/,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'static-resources',
                expiration: { maxEntries: 60, maxAgeSeconds: 30 * 24 * 60 * 60 },
              },
            },
            {
              urlPattern: /\.(?:glb|gltf|webp|png|jpg|webm)$/,
              handler: 'CacheFirst',
              options: {
                cacheName: 'game-assets',
                expiration: { maxEntries: 200, maxAgeSeconds: 365 * 24 * 60 * 60 },
              },
            },
            {
              urlPattern: /\.(?:woff|woff2|ttf|otf)$/,
              handler: 'CacheFirst',
              options: {
                cacheName: 'fonts-cache',
                expiration: { maxEntries: 10, maxAgeSeconds: 365 * 24 * 60 * 60 },
              },
            },
            {
              urlPattern: ({ request }) => request.mode === 'navigate',
              handler: 'NetworkFirst',
              options: {
                cacheName: 'pages-cache',
                networkTimeoutSeconds: 3,
                expiration: { maxEntries: 30 },
              },
            },
          ],
        },
        manifest: {
          name: `${BRAND.appName} - AI-Powered Digital Creation`,
          short_name: BRAND.shortName,
          description: 'Create SaaS, dApps, Games & Metaverses with AI',
          theme_color: '#0a0c12',
          background_color: '#0a0c12',
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: '/',
          scope: '/',
          categories: ['productivity', 'games'],
          icons: [
            { src: 'pwa-any-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'pwa-any-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
      }),
    ].filter(Boolean),
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        '@components': path.resolve(__dirname, './src/components'),
        '@hooks': path.resolve(__dirname, './src/hooks'),
        '@types': path.resolve(__dirname, './src/types'),
        '@game': path.resolve(__dirname, './src/game'),
        '@game/engines': path.resolve(__dirname, './src/game/engines'),
        '@game/physics': path.resolve(__dirname, './src/game/physics'),
        '@game/rendering': path.resolve(__dirname, './src/game/rendering'),
      },
    },
    build: {
      target: 'es2020',
      outDir: 'dist',
      assetsDir: 'assets',
      assetsInlineLimit: 4096,
      cssCodeSplit: true,
      cssMinify: 'lightningcss',
      sourcemap: !isProd,
      minify: 'terser',
      terserOptions: {
        compress: {
          // Keep console.error / console.warn alive in production so the
          // runtime reporter can forward them and so on-call engineers see
          // them in the browser devtools on kubovibe.dev.
          pure_funcs: isProd ? ["console.log", "console.debug", "console.info", "console.trace"] : [],
          drop_debugger: isProd,
          passes: 2,
        },
        // NEVER enable `mangle.properties` here — it rewrites React's
        // `__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED` and breaks
        // ReactCurrentOwner in production (white screen).
        mangle: true,
      },
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom', 'react-router-dom'],
            'vendor-ui': [
              '@radix-ui/react-dialog',
              '@radix-ui/react-dropdown-menu',
              '@radix-ui/react-popover',
              '@radix-ui/react-tabs',
              '@radix-ui/react-tooltip',
            ],
            'vendor-three': ['three'],
            'vendor-babylon': ['@babylonjs/core'],
            'vendor-physics': ['cannon-es', 'p2', 'oimo'],
            'vendor-graphics': ['pixi.js', 'three-mesh-ui', 'gsap'],
            'vendor-web3': ['@supabase/supabase-js', '@tanstack/react-query'],
            'vendor-exports': ['jspdf', 'jszip', 'xlsx'],
            'vendor-framer': ['framer-motion'],
            'vendor-charts': ['recharts'],
            'vendor-icons': ['lucide-react'],
          },
          entryFileNames: 'js/[name]-[hash].js',
          chunkFileNames: 'js/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash].[ext]',
        },
      },
      chunkSizeWarningLimit: 1000,
      emptyOutDir: true,
      reportCompressedSize: true,
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-router-dom',
        '@supabase/supabase-js',
        'framer-motion',
      ],
      exclude: ['@capacitor/core'],
    },
  };
});
