import { resolve } from 'node:path'
import { reactConfig } from '@repo/vitest-config/react'
import { defineConfig, mergeConfig } from 'vitest/config'

export default mergeConfig(
  reactConfig,
  defineConfig({
    resolve: {
      alias: { '@': resolve(__dirname, 'src') },
    },
    test: {
      setupFiles: ['./test/setup-idb.ts'],
      // Under `pnpm test:db` every package runs at once; give slow dialogs room.
      testTimeout: 20_000,
      env: {
        VITE_API_URL: 'http://localhost:3341',
      },
    },
  }),
)
