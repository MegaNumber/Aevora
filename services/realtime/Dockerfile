# syntax=docker/dockerfile:1
# Aevora Realtime gateway — multi-stage, non-root, production deps only.
# Build context is the repository root.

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
RUN pnpm build:packages
RUN pnpm --filter @aevora/realtime build
RUN pnpm --filter @aevora/realtime deploy --prod /out

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=builder /out/ ./
USER node
EXPOSE 5000 9466
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5000/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
