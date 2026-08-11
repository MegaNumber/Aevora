# ADR-0001: pnpm workspaces monorepo

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

The platform is composed of two applications (API, Control Plane), several shared
packages (domain, contracts, events, queue, ui), and independently deployable
services (realtime gateway, workers). All of them share a TypeScript toolchain,
lint/format rules, and a dependency graph. Without a monorepo the alternatives are
multiple standalone repos (drift, duplicated tooling) or a single flat project
(no module boundaries, phantom dependencies).

## Decision

Use **pnpm workspaces** (`pnpm-workspace.yaml`) as the monorepo tool with a single
root `package.json` orchestrating `build` / `typecheck` / `test` / `lint` across
`apps/*`, `packages/*`, and `services/*`.

## Consequences

- Strict dependency isolation catches undeclared/phantom dependencies at install
  time — a feature, not a bug.
- One lockfile (`pnpm-lock.yaml`) makes installs reproducible (`--frozen-lockfile`
  in CI).
- Workspace packages are consumed via `workspace:*` ranges; `@aevora/ui` is
  source-consumed (`exports: ./src/index.ts`) so the Control Plane styles it with
  its own Tailwind build.
- Turborepo/Nx can be layered on later if task caching is needed; not required at
  this scale.

## Alternatives considered

- npm workspaces — weaker isolation, slower installs.
- yarn v1 workspaces — legacy, not recommended.
