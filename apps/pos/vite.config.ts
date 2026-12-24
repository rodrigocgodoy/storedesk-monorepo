import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig(({ command, mode }) => {
  // Environment comes from the .env at the monorepo root.
  const env = loadEnv(mode, path.resolve(__dirname, '../../'), '')

  return {
    plugins: [
      tanstackRouter({
        target: 'react',
        autoCodeSplitting: true,
        // biome-ignore lint/suspicious/noExplicitAny: plugin type mismatch
      }) as any,
      react(),
      tailwindcss(),
      // Offline start (ADR 0004). Only the build has a service worker.
      VitePWA({
        registerType: 'prompt',
        // Registered by src/lib/service-worker.ts; the manifest is in public/.
        injectRegister: false,
        manifest: false,
        workbox: {
          // The app shell. No API answer is ever cached.
          globPatterns: ['**/*.{js,css,html,woff2,png,webmanifest}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/(api|auth)\//],
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              // Catalog photos already seen (they come from the file storage).
              urlPattern: ({ request, sameOrigin }) =>
                request.destination === 'image' && !sameOrigin,
              handler: 'CacheFirst',
              options: {
                cacheName: 'catalog-photos',
                cacheableResponse: { statuses: [0, 200] },
                expiration: {
                  maxEntries: 150,
                  maxAgeSeconds: 30 * 24 * 60 * 60,
                  purgeOnQuotaError: true,
                },
              },
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: { '@': path.resolve('.', './src') },
      dedupe: [
        'react',
        'react-dom',
        '@tanstack/react-query',
        '@tanstack/react-router',
      ],
    },
    envDir: '../../',
    // Only public variables reach the bundle: never the whole .env.
    define: {
      // True for `vite build` even when the root .env says development, which
      // turns `import.meta.env.PROD` off.
      __IS_BUILD__: JSON.stringify(command === 'build'),
      'process.env': Object.fromEntries(
        Object.entries(env).filter(([key]) => key.startsWith('VITE_')),
      ),
    },
    build: { outDir: './dist', emptyOutDir: true },
    server: {
      host: '0.0.0.0',
      port: env.POS_PORT ? Number(env.POS_PORT) : 5182,
      strictPort: true,
    },
  }
})
