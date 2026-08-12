# syntax=docker/dockerfile:1
# Aevora Control Plane — stateless Next.js container (standalone output),
# non-root, no dev dependencies in the runtime image.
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
# Next standalone requires the workspace packages (ui/contracts) to be built
# so transpilePackages resolves their dist during `next build`.
RUN pnpm build:packages
RUN pnpm --filter @aevora/control-plane build

FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000
WORKDIR /app
# Standalone server + its minimal node_modules (no dev deps).
COPY --from=builder /src/apps/control-plane/.next/standalone ./
COPY --from=builder /src/apps/control-plane/.next/static ./apps/control-plane/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/control-plane/server.js"]
