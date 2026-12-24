# syntax=docker/dockerfile:1
#
# Image of the point-of-sale app (Vite + React PWA): static files behind nginx.
#
#   docker build -f apps/pos/Dockerfile -t storedesk-pos \
#     --build-arg VITE_API_URL=https://api.example.com .
#
# Build context = monorepo root.
#
# `VITE_*` variables are baked into the bundle at BUILD time. Pointing the
# cash register at another API needs a rebuild. Only `VITE_*` names may reach
# the bundle (the CI step `check-bundle-leak` enforces it): a secret never gets
# that prefix.

FROM node:24-alpine AS base
RUN corepack enable
WORKDIR /app
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

# ── Prune ────────────────────────────────────────────────────────────────────
# Includes @repo/api because its `openapi.yaml` feeds Kubb, which generates the
# hooks the app imports (`packages/api-client/gen` is gitignored).
FROM base AS pruner
COPY . .
RUN pnpm dlx turbo@2.7.6 prune @repo/pos @repo/api --docker

# ── Dependencies ─────────────────────────────────────────────────────────────
FROM base AS deps
COPY --from=pruner /app/out/json/ .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ── Build ────────────────────────────────────────────────────────────────────
FROM deps AS builder
COPY --from=pruner /app/out/full/ .

# Development defaults; override with --build-arg for a real deploy.
ARG VITE_API_URL=http://localhost:3341
ARG VITE_APP_URL=http://localhost:5180
ENV VITE_API_URL=$VITE_API_URL \
    VITE_APP_URL=$VITE_APP_URL

# `prisma generate` runs in the @repo/database build (a dependency of the
# api-client); it does not connect to a database at build time.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build

# Production build: NODE_ENV is set on this step only, so the dependency install
# above still gets the dev tools the build needs.
RUN NODE_ENV=production pnpm build --filter=@repo/pos

# ── Runtime: nginx ───────────────────────────────────────────────────────────
# The build output is static HTML/CSS/JS, so no Node at runtime: nginx alpine
# serves it in about 50 MB and handles caching, gzip and the SPA fallback.
FROM nginx:1.27-alpine AS app

COPY apps/pos/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/pos/dist /usr/share/nginx/html

# Source maps must not be served: publishing them hands the original source to
# any visitor.
RUN find /usr/share/nginx/html -name '*.map' -delete

# Non-root: the official image ships the `nginx` user. Its write paths must
# belong to it, and it cannot bind a privileged port, hence 8080.
RUN touch /var/run/nginx.pid \
    && chown -R nginx:nginx /var/run/nginx.pid /var/cache/nginx /usr/share/nginx/html
USER nginx

EXPOSE 8080

# `wget` ships with the alpine nginx image (busybox): nothing extra to install.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:8080/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
