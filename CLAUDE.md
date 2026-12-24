# CLAUDE.md

Storedesk: a point-of-sale app for small retailers (checkout, inventory, finance,
dashboard and AI), bootstrapped from boilerplate-monorepo. Use this file as the
repository guide.

## Guia do repositório

**Arquitetura (pnpm workspaces + Turborepo):**

- `apps/app` — Vite + React 19 + TanStack Router/Query. Roteamento file-based em
  `src/routes`: `_auth` (rotas públicas, ex. login) e `_app` (rotas protegidas,
  ex. dashboard). Consome hooks tipados de `@repo/api-client`.
- `apps/admin` — painel administrativo (app separado, porta 5181). Gestão de
  usuários e impersonação. Sem i18n: é ferramenta interna.
- `apps/api` — Fastify + Zod + Better Auth. Toda rota é tipada com Zod
  (`fastify-type-provider-zod`); o `@fastify/swagger` deriva o OpenAPI. Auth em
  `src/modules/better-auth`, rota de exemplo em `src/modules/me`.
- `packages/api-client` — Kubb lê `apps/api/openapi.yaml` e gera `models` + `hooks`.
- `packages/database` — Prisma + adapter-pg, só com modelos do Better Auth.
- `packages/ui` — primitivos shadcn + tokens neutros (OKLCH).
- `packages/utils` — `auth-client` (Better Auth React) e `api-url`.
- `packages/emails` — templates React Email + senders via Resend.
- `packages/jobs` — fila de jobs (BullMQ); handlers em `apps/api/src/jobs`.
- `packages/{biome-config,typescript-config}` — configs compartilhadas.

**Comandos chave:**

```bash
pnpm install
pnpm dep-up            # Postgres + Redis via docker
pnpm db:generate      # Prisma Client
pnpm db:migrate       # migrations (cria/atualiza tabelas)
pnpm openapi          # gera apps/api/openapi.yaml
pnpm api-client       # Kubb gera os hooks
pnpm dev              # api :3341 + app :5180 (admin :5181)
pnpm lint / pnpm lint:fix / pnpm build
```

**Portas locais (docker):** Postgres `35440`, Redis `36380`, MinIO (opcional,
fotos de produto) API `39000` e console `39001` (`minioadmin`/`minioadmin`);
`9000/9001` ficam de fora de propósito (outro projeto usa). Fotos do demo:

```bash
docker compose up -d minio minio-init   # cria o bucket `storedesk`
# no .env: descomente o bloco "Upload de arquivos" (aponta para 39000)
pnpm db:seed:demo                        # sobe as fotos de seed-assets/products/
```

`db:seed:demo` também cria 3 logins de demo (owner/manager/cashier `@trama-moda.test`,
só dev; recusa com `ENV=production`). Credenciais: `packages/database/prisma/README.md`.

Sem `S3_*` no `.env`, o seed pula as fotos (uma linha de log) e as rotas de
upload respondem 503. Convenção dos arquivos: `packages/database/prisma/seed-assets/products/SOURCES.md`.

**Antes de implementar:** leia o [`CONVENTIONS.md`](./CONVENTIONS.md) — ele define
como o código deve ser escrito (módulos, `operationId`, formulários, modais,
erros, nomes) e traz a lista de anti-padrões. Este arquivo é o mapa do repo; o
CONVENTIONS é o contrato.

**Slash commands** (`.claude/commands/`): `/new-module` (cria um módulo da API no
padrão) e `/kubb-sync` (regenera o contrato depois de mexer em rota).

**Language rule (Founder):** code, identifiers, comments, commits and docs are
written in English; UI text is pt-BR through `packages/i18n` (en and es stay
available). Commits follow Conventional Commits (`feat(scope): imperative
summary`). See `CONVENTIONS.md` §1.3.

**Regras importantes:**

- Ao mudar/adicionar rota na API, rode `pnpm openapi && pnpm api-client` para
  regenerar os hooks. Não edite `packages/api-client/gen/*` à mão.
- Ao mudar o schema do Better Auth (plugins/campos), rode `pnpm auth:generate`
  (atualiza `packages/database/prisma/schema.prisma`) e depois `pnpm db:migrate`.
- Cores e tokens da UI: `packages/ui/src/styles/globals.css`.
- Para adicionar Redis, MinIO/S3, email, plugins de auth: veja `UPGRADES.md`.

## Setup MCP

O `.mcp.json` declara três servers — `figma-desktop`, `context7` e `serena`.

Pré-requisitos por dev:

1. **Figma Desktop** rodando com Dev Mode MCP ligado (`Preferences → Enable local MCP server`) — serve em `http://127.0.0.1:3845`.
2. **`uvx`** instalado pra Serena: `curl -LsSf https://astral.sh/uv/install.sh | sh`.
3. **API key do Context7** exportada no shell antes de abrir o Claude Code:
   ```sh
   export CONTEXT7_API_KEY="ctx7sk-xxxxxxxx"
   ```
   A chave vive em `~/.zshrc` (ou equivalente), nunca no repo.

No primeiro start após clonar, o Claude Code pede aprovação do trust dialog pros 3 servers.

<!-- autoskills:start -->

Skills disponíveis em `.claude/skills` (resumo). Veja os arquivos completos.

## Accessibility (a11y)

Auditar e melhorar acessibilidade web seguindo WCAG 2.2. "improve accessibility", "a11y audit", "WCAG", "screen reader", "keyboard navigation".

- `.claude/skills/accessibility/SKILL.md`

## Better Auth Integration Guide

Configurar Better Auth server/client, adapters de banco, sessões, plugins e env vars. Use quando mencionarem Better Auth, auth.ts, ou auth com email/senha, OAuth ou plugins.

- `.claude/skills/better-auth-best-practices/SKILL.md`

## Email & Password (Better Auth)

Verificação de email, reset de senha, políticas de senha e hashing no Better Auth.

- `.claude/skills/email-and-password-best-practices/SKILL.md`

## Organization (Better Auth)

Multi-tenant, membros/convites, roles e permissões, teams e RBAC com o plugin organization.

- `.claude/skills/organization-best-practices/SKILL.md`

## Two-Factor Authentication (Better Auth)

TOTP, OTP por email/SMS, backup codes, trusted devices e fluxo de 2FA.

- `.claude/skills/two-factor-authentication-best-practices/SKILL.md`

## Frontend Design

Interfaces front-end de alta qualidade. Use ao construir componentes, páginas, dashboards, layouts HTML/CSS ou estilizar UI.

- `.claude/skills/frontend-design/SKILL.md`

## Node.js Backend Patterns

Serviços Node.js de produção com Express/Fastify: middleware, error handling, auth, banco e design de API.

- `.claude/skills/nodejs-backend-patterns/SKILL.md`

## Node.js Best Practices

Princípios de Node.js: escolha de framework, async, segurança e arquitetura.

- `.claude/skills/nodejs-best-practices/SKILL.md`

## Prisma CLI Reference

Comandos do Prisma CLI. "prisma init/generate/migrate/db/studio".

- `.claude/skills/prisma-cli/SKILL.md`

## Prisma Client API Reference

API do Prisma Client: queries, filtros, operadores. "findMany", "create", "$transaction".

- `.claude/skills/prisma-client-api/SKILL.md`

## Prisma Database Setup

Configurar Prisma com diferentes providers (PostgreSQL, MySQL, SQLite, MongoDB).

- `.claude/skills/prisma-database-setup/SKILL.md`

## Prisma Postgres

Setup e operações do Prisma Postgres (Console, create-db CLI, Management API).

- `.claude/skills/prisma-postgres/SKILL.md`

## SEO Optimization

Otimização para busca. "improve SEO", "meta tags", "structured data", "sitemap".

- `.claude/skills/seo/SKILL.md`

## shadcn/ui

Gerenciar componentes shadcn — adicionar, buscar, corrigir, estilizar, compor. Para projetos com `components.json`.

- `.claude/skills/shadcn/SKILL.md`

## Tailwind CSS Patterns

Padrões utility-first do Tailwind: responsivo, layout, flexbox, grid, spacing, tipografia, cores.

- `.claude/skills/tailwind-css-patterns/SKILL.md`

## Tailwind v4 + shadcn/ui Production Stack

Setup Tailwind v4 + shadcn/ui + Vite + React. `@theme inline`, CSS variables, dark mode, `components.json`, gotchas do v4.

- `.claude/skills/tailwind-v4-shadcn/SKILL.md`

## Turborepo

Build system do monorepo: `turbo.json`, pipelines, `dependsOn`, cache, `--filter`, `--affected`, env vars, internal packages.

- `.claude/skills/turborepo/SKILL.md`

## TypeScript Advanced Types

Generics, conditional types, mapped types, template literals e utility types.

- `.claude/skills/typescript-advanced-types/SKILL.md`

## React Composition Patterns

Composição em React: compound components, lifting state, evitar proliferação de props booleanas.

- `.claude/skills/vercel-composition-patterns/SKILL.md`

## Vercel React Best Practices

Performance de React/Next.js da Vercel Engineering. Use ao escrever/revisar/refatorar React.

- `.claude/skills/vercel-react-best-practices/SKILL.md`

## Vite

Configuração do Vite, plugin API, SSR e migração Vite 8 Rolldown.

- `.claude/skills/vite/SKILL.md`

<!-- autoskills:end -->
