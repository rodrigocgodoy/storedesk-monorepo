import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from 'dotenv'
import { z } from 'zod'
import { parseEnv } from './parse.js'

/**
 * Ambiente do **servidor** (API e worker). Validado no import — se faltar
 * variável ou o tipo estiver errado, o processo não sobe.
 *
 * Separado de `./client` de propósito: o bundle do browser não pode nem
 * enxergar este schema, senão exigiria `DATABASE_URL` no front e arrastaria
 * `dotenv` (e `node:path`) para dentro do Vite.
 */

// Carrega o .env da raiz do monorepo. `dotenv` não sobrescreve o que já existe
// em `process.env`, então variável injetada pelo orquestrador continua vencendo.
config({
  path: path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../.env',
  ),
  // Em produção as variáveis vêm do orquestrador, não de um arquivo: o log
  // "injected env (0) from …/.env" só confundiria quem lê o boot do container.
  quiet: process.env.NODE_ENV === 'production',
})

/** Lista separada por vírgula → array de strings limpas. */
const csv = z
  .string()
  .default('')
  .transform(v =>
    v
      .split(',')
      .map(item => item.trim())
      .filter(Boolean),
  )

/** `"true" | "1" | "yes" | "on"` → boolean. */
const bool = (fallback: 'true' | 'false') =>
  z
    .string()
    .default(fallback)
    .transform(v => ['true', '1', 'yes', 'on'].includes(v.toLowerCase()))

export const serverEnvSchema = z.object({
  ENV: z
    .enum(['development', 'production', 'test', 'staging'])
    .default('development'),
  API_LOG_LEVEL: z
    .enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal'])
    .default('info'),
  COOKIE_SECRET: z.string(),
  BETTER_AUTH_SECRET: z.string(),
  BETTER_AUTH_URL: z.string(),
  APP_URL: z.string(),
  // URL do painel administrativo (app separado). Precisa entrar no
  // `trustedOrigins` do Better Auth **e** no CORS: são duas barreiras
  // diferentes, e passar só numa dá 403 "Invalid origin" no login.
  ADMIN_URL: z.string().default('http://localhost:5181'),
  // Point of sale app (apps/pos). Same two barriers as ADMIN_URL.
  POS_URL: z.string().default('http://localhost:5182'),
  PORT: z.coerce.number().default(3341),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string(),
  // Origens autorizadas no CORS, separadas por vírgula. Vazio = só o APP_URL.
  // Nunca use `*`: com `credentials: true` o browser recusaria, e refletir a
  // origem da requisição (o antigo `origin: true`) é ainda pior — libera
  // qualquer site a fazer requisição autenticada com o cookie do usuário.
  CORS_ORIGINS: csv,
  // Teto global do rate limit (req/min por IP) nas rotas da API. As rotas de
  // autenticação têm limites próprios (do Better Auth) e o webhook é isento —
  // ver `apps/api/src/plugin.ts`.
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  // Requests carrying a session cookie, per address per minute (a shop shares one address).
  RATE_LIMIT_SESSION_MAX: z.coerce.number().int().positive().default(1500),
  // Public demo mode (the hosted portfolio demo). One switch that: disables
  // sign-up and store creation, resets and re-seeds the demo store on a
  // schedule, lowers the request limits, and lets the login screens offer
  // "enter as owner / cashier" buttons (GET /demo/config). Never turn it on
  // for a real store: the reset wipes every table.
  DEMO_MODE: bool('false'),
  // `true` only when the API runs behind a reverse proxy that writes
  // `X-Forwarded-For` (Traefik/Caddy). Then the client address for the rate
  // limit and the demo caps is read from that header. Default `false`: the
  // header is ignored, so a client cannot forge its address on a direct API.
  TRUST_PROXY: bool('false'),
  // Cron (server time, UTC) of the demo reset. Default: every day at 07:00 UTC.
  DEMO_RESET_CRON: z.string().default('0 7 * * *'),
  // Google OAuth — opcionais (deixe vazio para usar só email/senha)
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  // E-mail transacional (Resend) — opcional. Vazio = e-mails são logados no
  // console (dev) em vez de enviados. Ver UPGRADES.md.
  RESEND_API_KEY: z.string().default(''),
  EMAIL_FROM: z.string().default('Storedesk <onboarding@resend.dev>'),
  // AbacatePay — opcionais (deixe vazio para desabilitar pagamentos).
  // ABACATEPAY_WEBHOOK_SECRET é o valor que você define no painel e que chega
  // como query param `?webhookSecret=...` nas chamadas de webhook.
  ABACATEPAY_API_KEY: z.string().default(''),
  ABACATEPAY_WEBHOOK_SECRET: z.string().default(''),
  // Chave usada para validar o header `X-Webhook-Signature` (HMAC-SHA256).
  // Vazio = usa a chave pública padrão do AbacatePay embutida no código.
  ABACATEPAY_WEBHOOK_PUBLIC_KEY: z.string().default(''),
  // Liga o bloqueio de features por plano (guard `requireActivePlan` no server
  // e o layout `_paid` no front). `false` = nada é bloqueado (no-op).
  REQUIRE_ACTIVE_PLAN: bool('false'),
  // Jobs em background (BullMQ) — opcional. Vazio = jobs rodam inline (dev),
  // sem fila. Preencha para ativar a fila/worker/agendador. Ver UPGRADES.md.
  REDIS_URL: z.string().default(''),
  // Sobe o worker de jobs junto da API (in-process). `false` = só enfileira;
  // rode `pnpm worker` num processo separado para processar. Ver UPGRADES.md.
  JOBS_IN_PROCESS: bool('true'),
  // Teto de tempo do shutdown gracioso do worker: quanto ele espera o job em
  // andamento terminar antes de ser morto à força. Precisa ser maior que o job
  // mais lento que você tolera perder no meio. Ajuste ao seu orquestrador —
  // Kubernetes mata em 30s por padrão (`terminationGracePeriodSeconds`).
  JOBS_SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  // Observabilidade (Sentry) — opcional. Vazio = desligado (no-op): nada é
  // enviado. Preencha o DSN para capturar erros e traces. Ver UPGRADES.md.
  SENTRY_DSN: z.string().default(''),
  // Ambiente reportado ao Sentry; vazio = usa ENV.
  SENTRY_ENVIRONMENT: z.string().default(''),
  // Release tracking: liga cada erro à versão que o produziu. Injete o SHA do
  // commit no deploy (`SENTRY_RELEASE=$(git rev-parse HEAD)`). Vazio = todos os
  // erros caem numa release só, e some a informação de qual deploy quebrou.
  SENTRY_RELEASE: z.string().default(''),
  // Amostragem de traces (0..1). 0 = sem performance/tracing (só erros).
  SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0),
  // Upload de arquivos (S3/MinIO) — opcional. Sem `S3_BUCKET`+credenciais, as
  // rotas de upload respondem 503. `S3_ENDPOINT` vazio = AWS S3; preencha para
  // MinIO/R2. `S3_PUBLIC_URL` é a base pública dos objetos. Ver UPGRADES.md.
  S3_ENDPOINT: z.string().default(''),
  S3_ACCESS_KEY: z.string().default(''),
  S3_SECRET_KEY: z.string().default(''),
  S3_BUCKET: z.string().default(''),
  S3_REGION: z.string().default('auto'),
  S3_PUBLIC_URL: z.string().default(''),

  // AI (Storedesk) — optional. Without `ANTHROPIC_API_KEY` the AI stays off with
  // a clear message and the rest of the system works as usual. The model per
  // feature comes from here (default: Haiku 5.5). See docs/architecture/ai.md.
  ANTHROPIC_API_KEY: z.string().default(''),
  AI_MODEL_CHAT: z.string().default('claude-haiku-5-5'),
  AI_MODEL_EXTRACTION: z.string().default('claude-haiku-5-5'),
  AI_MODEL_SUMMARY: z.string().default('claude-haiku-5-5'),
  AI_MODEL_RESTOCK: z.string().default('claude-haiku-5-5'),
  // Monthly spend cap per store (US$). The plan can set a lower one.
  AI_STORE_MONTHLY_BUDGET_USD: z.coerce.number().positive().default(2),
  // Public demo: demo store, daily cap (US$) and free questions per visitor.
  AI_DEMO_ORG_ID: z.string().default(''),
  AI_DEMO_DAILY_BUDGET_USD: z.coerce.number().positive().default(0.25),
  AI_DEMO_FREE_QUESTIONS: z.coerce.number().int().min(0).default(5),
  // Tamanho máximo de upload de avatar (bytes). Default 2 MB.
  AVATAR_MAX_BYTES: z.coerce.number().int().positive().default(2_097_152),
  // Foto de produto/variação (owner/manager). Limite aplicado na policy do POST pré-assinado.
  PRODUCT_IMAGE_MAX_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(5_242_880),
  // Barcode suggestion from public product bases (Open Food Facts). Off by
  // default: the endpoint answers 503 until a deployment turns it on.
  BARCODE_LOOKUP_ENABLED: bool('false'),
  // Sent to the public base so it can reach whoever runs the app. Keep it
  // generic or set it to an app-owned contact; never a personal name or e-mail.
  BARCODE_LOOKUP_USER_AGENT: z
    .string()
    .default('Storedesk/1.0 (barcode-lookup)'),
  BARCODE_LOOKUP_BASE_URL: z
    .string()
    .default('https://world.openfoodfacts.org'),
  BARCODE_LOOKUP_TIMEOUT_MS: z.coerce.number().int().positive().default(4000),
  // Cache lifetime of a found product (days) and of a miss (hours).
  BARCODE_LOOKUP_HIT_TTL_DAYS: z.coerce.number().int().positive().default(30),
  BARCODE_LOOKUP_MISS_TTL_HOURS: z.coerce.number().int().positive().default(24),
  // Per-store ceiling (lookups that reach the provider or the cache) per minute.
  BARCODE_LOOKUP_STORE_LIMIT_PER_MIN: z.coerce
    .number()
    .int()
    .positive()
    .default(30),
  // Outbound ceiling to the public base per minute (Open Food Facts allows
  // 15 product reads/min per IP; stay below it).
  BARCODE_LOOKUP_OUTBOUND_LIMIT_PER_MIN: z.coerce
    .number()
    .int()
    .positive()
    .default(12),
})

export type ServerEnv = z.infer<typeof serverEnvSchema>

const parsed = parseEnv(serverEnvSchema, process.env, {
  scope: 'API/worker',
  hint: 'Confira o .env na raiz do monorepo — `cp .env.example .env` lista todas com explicação.',
})

/**
 * Dependências de terceiros leem `NODE_ENV`, não o nosso `ENV`.
 *
 * O caso concreto que motivou esta checagem: o rate limit do Better Auth é
 * ligado por `enabled: isProduction`, e `isProduction` vem de
 * `NODE_ENV === 'production'`. Subir com `ENV=production` e esquecer o
 * `NODE_ENV` deixa a proteção de força bruta no login **silenciosamente
 * desligada** — sem erro, sem log, sem sintoma até alguém abusar.
 *
 * Barato demais para virar incidente: falha no boot.
 */
if (parsed.ENV === 'production' && process.env.NODE_ENV !== 'production') {
  throw new Error(
    [
      '',
      'ENV=production mas NODE_ENV não é "production" ' +
        `(valor atual: ${process.env.NODE_ENV ?? 'não definido'}).`,
      '',
      '  Bibliotecas de terceiros decidem o modo por NODE_ENV. Em especial, o',
      '  rate limit do Better Auth (3 tentativas de login por 10s) só liga com',
      '  NODE_ENV=production — sem ele, o login fica sem proteção de força bruta.',
      '',
      '  Defina NODE_ENV=production no ambiente de produção.',
      '',
    ].join('\n'),
  )
}

export const env: ServerEnv = parsed
