import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import net from 'node:net'
import process from 'node:process'

/**
 * Sobe um Postgres, um Redis e um MinIO **efêmeros**, aplica as migrations, roda o
 * comando recebido com `TEST_DATABASE_URL`/`TEST_REDIS_URL` apontando pra eles
 * e derruba tudo no fim — mesmo se o comando falhar ou você der Ctrl+C.
 *
 * ```bash
 * pnpm test:db                       # a suíte inteira, integração incluída
 * pnpm tsx scripts/test-db.ts pnpm --filter @repo/api test
 * ```
 *
 * O teardown é o ponto do script: sem ele, um container órfão sobrevive à
 * suíte e o teste seguinte herda dados do anterior — o modo mais chato de
 * flakiness, porque só aparece na segunda execução.
 */

const COMPOSE_FILE = 'docker-compose.test.yml'
const SERVICES = ['postgres-test', 'redis-test', 'minio-test']

/**
 * Cada execução tem o próprio projeto do compose (`-p`) e portas livres, então
 * duas worktrees (ou duas execuções) rodam a suíte ao mesmo tempo sem se
 * esbarrar: sem `container_name` fixo, sem porta fixa. O nome leva um hash do
 * diretório (legível em `docker ps`) e o pid (isolamento entre execuções da
 * mesma worktree). `TEST_DB_PORT`/`TEST_REDIS_PORT`/`TEST_S3_PORT` ainda
 * fixam uma porta, se você precisar.
 */
const PROJECT = `storedesk-test-${createHash('sha1')
  .update(process.cwd())
  .digest('hex')
  .slice(0, 8)}-${process.pid}`

/** Pede ao SO uma porta TCP livre. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo
      server.close(() => resolve(port))
    })
  })
}

let PORT = ''
let REDIS_PORT = ''
let S3_PORT = ''
let DATABASE_URL = ''
let REDIS_URL = ''
let S3_ENDPOINT = ''

async function pickPorts(): Promise<void> {
  PORT = process.env.TEST_DB_PORT ?? String(await freePort())
  REDIS_PORT = process.env.TEST_REDIS_PORT ?? String(await freePort())
  S3_PORT = process.env.TEST_S3_PORT ?? String(await freePort())
  DATABASE_URL = `postgresql://postgres:postgres@localhost:${PORT}/storedesk_test?schema=public`
  REDIS_URL = `redis://localhost:${REDIS_PORT}`
  S3_ENDPOINT = `http://localhost:${S3_PORT}`
}

/** Roda um comando herdando stdio; devolve o exit code. */
function run(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv = {},
): number {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    env: { ...process.env, ...env },
    shell: false,
  })
  if (result.error) {
    console.error(`[test-db] falha ao executar "${command}":`, result.error)
    return 1
  }
  return result.status ?? 1
}

const compose = (...args: string[]) =>
  run('docker', ['compose', '-p', PROJECT, '-f', COMPOSE_FILE, ...args], {
    TEST_DB_PORT: PORT,
    TEST_REDIS_PORT: REDIS_PORT,
    TEST_S3_PORT: S3_PORT,
  })

function up(): void {
  console.info(
    `[test-db] subindo Postgres (localhost:${PORT}), Redis (localhost:${REDIS_PORT}) e MinIO (localhost:${S3_PORT})…`,
  )
  // `--wait` só retorna quando os healthchecks passam: sem isso, o migrate
  // deploy corre antes do Postgres aceitar conexão.
  if (compose('up', '-d', '--wait', ...SERVICES) !== 0) {
    throw new Error(
      '[test-db] não consegui subir os serviços de teste. O Docker está rodando?',
    )
  }

  console.info('[test-db] aplicando migrations…')
  const migrated = run(
    'pnpm',
    ['--filter', '@repo/database', 'exec', 'prisma', 'migrate', 'deploy'],
    { DATABASE_URL },
  )
  if (migrated !== 0) throw new Error('[test-db] migrate deploy falhou')
}

function down(): void {
  console.info('[test-db] derrubando os serviços de teste…')
  // `-v` remove volumes anônimos; o tmpfs já morre com o container, mas isso
  // mantém o comando correto caso alguém troque o tmpfs por um volume.
  compose('down', '-v', '--remove-orphans')
}

const [command, ...args] = process.argv.slice(2)

if (!command) {
  console.error('[test-db] uso: tsx scripts/test-db.ts <comando> [args...]')
  process.exit(1)
}

// Ctrl+C durante a suíte também precisa derrubar o container.
let tornDown = false
const teardownOnce = () => {
  if (tornDown) return
  tornDown = true
  down()
}
process.on('SIGINT', () => {
  teardownOnce()
  process.exit(130)
})
process.on('SIGTERM', () => {
  teardownOnce()
  process.exit(143)
})

async function main(): Promise<number> {
  let exitCode = 1
  try {
    await pickPorts()
    console.info(`[test-db] projeto do compose: ${PROJECT}`)
    up()
    exitCode = run(command as string, args, {
      TEST_DATABASE_URL: DATABASE_URL,
      DATABASE_URL,
      TEST_REDIS_URL: REDIS_URL,
      TEST_S3_ENDPOINT: S3_ENDPOINT,
    })
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    exitCode = 1
  } finally {
    teardownOnce()
  }
  return exitCode
}

main().then(code => process.exit(code))
