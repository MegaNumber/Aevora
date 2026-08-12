# syntax=docker/dockerfile:1
# Aevora API — multi-stage, non-root, production dependencies only.
# Build context is the repository root.

# ── Builder: frozen lockfile install + workspace build ───────────────
FROM node:24-alpine AS builder
# Pin pnpm via npm (corepack is deprecated/absent in Node 24 images).
RUN npm install -g pnpm@11.20.0
WORKDIR /src
COPY . .
# Network settings live in the committed .npmrc (pnpm 11 ignores npm_config_*
# env vars for fetch timeouts). --trust-lockfile skips the per-build supply-chain
# re-verification: the committed lockfile is the trusted base. The pnpm store is
# a BuildKit cache mount so tarballs survive interrupted builds. This RUN layer
# is byte-identical across all service Dockerfiles — build one image and the
# other three reuse it.
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --trust-lockfile
# DATABASE_URL is required by prisma generate but never connects during build.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build pnpm --filter @aevora/api db:generate
RUN pnpm build:packages
RUN pnpm --filter @aevora/api build
# Deploy a self-contained production dependency tree for the api package.
# inject-workspace-packages=true (pnpm-workspace.yaml) makes the deploy copy
# the private @aevora/* packages into /out instead of leaving empty placeholders.
RUN pnpm --filter @aevora/api deploy --prod /out
# The generated Prisma client is build output, not package content, so `pnpm
# deploy` does not carry it into /out — the runtime would crash with
# MODULE_NOT_FOUND '.prisma/client/default'. Regenerate it inside the deploy
# tree: schema location determines the output path, so pointing --schema at
# /out/prisma/schema.prisma writes the client into /out's node_modules.
RUN cp -r /src/apps/api/prisma /out/prisma \
 && cd /src \
 && DATABASE_URL=postgresql://build:build@localhost:5432/build \
      pnpm --filter @aevora/api exec prisma generate --schema=/out/prisma/schema.prisma

# ── Runtime: minimal, non-root, no dev dependencies ──────────────────
FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
# pnpm deploy produced a self-contained package: /out = api package (dist
# included) + production-only node_modules.
COPY --from=builder /out/ ./
# Prisma schema/migrations are needed at deploy time by `prisma migrate deploy`
# (run by the dedicated migration job, not the app container).
COPY --from=builder /src/apps/api/prisma ./prisma
USER node
EXPOSE 4000 9464
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]

# ── Migrate: runs `prisma migrate deploy` before rollouts. Built from the
# builder (dev deps include the prisma CLI) — never used as the app runtime.
FROM builder AS migrate
WORKDIR /src
ENTRYPOINT ["pnpm", "--filter", "@aevora/api", "exec", "prisma", "migrate", "deploy"]
