import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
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
