import { resolve } from 'node:path'
import { nodeConfig } from '@repo/vitest-config/node'
import { defineConfig, mergeConfig } from 'vitest/config'

// Banco de teste opcional: com `TEST_DATABASE_URL` setado (CI, `pnpm test:db`
// ou export manual), os testes de integração (`*.int.test.ts`) rodam contra
// ele; senão se auto-pulam (`describe.skipIf`) e o `DATABASE_URL` fake nunca é
// consultado. Ver TESTING.md.
const testDbUrl = process.env.TEST_DATABASE_URL
// Redis de teste: liga os testes de fila real (`*.queue.int.test.ts`).
const testRedisUrl = process.env.TEST_REDIS_URL
// S3 de teste (MinIO): liga o teste de upload real de fotos.
const testS3Endpoint = process.env.TEST_S3_ENDPOINT

export default mergeConfig(
  nodeConfig,
  defineConfig({
    // Resolve o alias `@/*` (mesmo do tsconfig) para o Vitest.
    resolve: {
      alias: { '@': resolve(__dirname, 'src') },
    },
    test: {
      // Com banco de teste, roda os arquivos em série: eles compartilham o
      // mesmo Postgres e o `resetDb()` (TRUNCATE) de um arquivo não pode apagar
      // os dados de outro no meio do teste. Sem banco (só unitários), mantém o
      // paralelismo.
      fileParallelism: !testDbUrl && !testRedisUrl && !testS3Endpoint,
      // Integration tests drive a real database: on a loaded machine one
      // scenario can pass 5 s without anything being wrong (same as app/pos).
      testTimeout: 20_000,
      // Env hermético: não depende do .env real. A API não conecta no banco ao
      // subir (Pool é lazy); só rotas que consultam o DB precisariam dele.
      env: {
        ENV: 'test',
        COOKIE_SECRET: 'test-cookie-secret',
        BETTER_AUTH_SECRET: 'test-better-auth-secret',
        BETTER_AUTH_URL: 'http://localhost:3341',
        APP_URL: 'http://localhost:5180',
        DATABASE_URL: testDbUrl || 'postgresql://test:test@localhost:5432/test',
        // packages/env loads the root .env without overriding what is already
        // set; pinning REDIS_URL keeps a local .env with Redis from leaking into
        // the suite (queue tests use TEST_REDIS_URL instead).
        // The global per-IP limit (100/min) would trip on long suites that
        // drive many requests from one address.
        RATE_LIMIT_MAX: '100000',
        REDIS_URL: '',
        // Same for storage: a local .env with S3 must not switch uploads on for
        // tests that expect the 503 path (the real-upload test sets its own).
        S3_ENDPOINT: '',
        S3_ACCESS_KEY: '',
        S3_SECRET_KEY: '',
        S3_BUCKET: '',
        S3_PUBLIC_URL: '',
        // Repassados para os testes decidirem rodar (integração) ou pular.
        TEST_DATABASE_URL: testDbUrl || '',
        TEST_REDIS_URL: testRedisUrl || '',
        TEST_S3_ENDPOINT: testS3Endpoint || '',
      },
    },
  }),
)
