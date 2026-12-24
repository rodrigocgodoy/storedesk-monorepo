#!/usr/bin/env node
/**
 * Fails when a built front-end bundle (app, admin, pos) contains the name of a
 * server variable, or the value of a secret one.
 *
 *   pnpm build && node scripts/check-bundle-leak.mjs
 *
 * Why: a Vite `define` that copied the whole `.env` into the bundle once leaked
 * server settings to every visitor. Only `VITE_*` variables may reach a bundle.
 *
 * Names come from `packages/env/src/server.ts` (every upper-case key of the
 * server schema, `VITE_*` excluded; names without an underscore such as `ENV`
 * or `PORT` are skipped, they are common words). Values come from the process
 * environment and the root `.env`, for names that look like secrets.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const bundles = ['apps/app/dist', 'apps/admin/dist', 'apps/pos/dist']
const SECRET_NAME =
  /(SECRET|PASSWORD|TOKEN|API_KEY|ACCESS_KEY|DATABASE_URL|REDIS_URL|DSN)/
const MIN_SECRET_LENGTH = 12

function serverNames() {
  const source = readFileSync(
    path.join(root, 'packages/env/src/server.ts'),
    'utf8',
  )
  const names = new Set()
  for (const match of source.matchAll(/^ {2}([A-Z][A-Z0-9_]*):/gm)) {
    const name = match[1]
    if (!name.startsWith('VITE_') && name.includes('_')) names.add(name)
  }
  return [...names]
}

function parseDotenv(file) {
  const out = {}
  if (!existsSync(file)) return out
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*)\s*$/)
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  return out
}

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) yield* walk(full)
    else if (/\.(js|mjs|css|html|json|webmanifest|map)$/.test(entry)) yield full
  }
}

const names = serverNames()
const env = { ...parseDotenv(path.join(root, '.env')), ...process.env }
const secrets = names
  .filter(n => SECRET_NAME.test(n))
  .map(n => [n, env[n]])
  .filter(([, v]) => typeof v === 'string' && v.length >= MIN_SECRET_LENGTH)

// A name only counts when it is used as a variable reference: a quoted string
// ("NAME") or a property access (env.NAME). Bare words in comments, regex
// sources or client constants with the same name are not leaks.
const nameRegex = new RegExp(
  `(?:["'\`]|\\.)(${names.join('|')})(?:["'\`])|(?:env|process\\.env)\\.(${names.join('|')})(?![A-Z0-9_])`,
)
const problems = []
let files = 0

for (const rel of bundles) {
  const dir = path.join(root, rel)
  if (!existsSync(dir)) {
    problems.push(`${rel}: not built (run \`pnpm build\` first)`)
    continue
  }
  for (const file of walk(dir)) {
    files += 1
    const text = readFileSync(file, 'utf8')
    const hit = file.endsWith('.map') ? null : text.match(nameRegex)
    if (hit)
      problems.push(
        `${path.relative(root, file)}: server variable name ${hit[1] ?? hit[2]}`,
      )
    for (const [name, value] of secrets) {
      if (text.includes(value)) {
        problems.push(`${path.relative(root, file)}: value of ${name}`)
      }
    }
  }
}

if (problems.length > 0) {
  console.error('Server configuration found in a front-end bundle:')
  for (const p of problems) console.error(`  - ${p}`)
  console.error(
    'Only VITE_* variables may reach a bundle. Check `define` in vite.config.ts.',
  )
  process.exit(1)
}
console.info(
  `check-bundle-leak: ${files} files in ${bundles.length} bundles, ${names.length} server names and ${secrets.length} secret values checked, no leak`,
)
