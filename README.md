# Aevora

Secure, scalable, cloud-native **Agent Network** platform: missions, trust,
evidence, and settlement — operated from an enterprise Control Plane with
realtime updates.

![Version](https://img.shields.io/badge/version-0.1.0-blue)
![CI](https://github.com/MegaNumber/Aevora/actions/workflows/ci.yml/badge.svg)
![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)

## Architecture

```
apps/
├── control-plane/        Next.js (App Router) UI — dashboard, agents, missions, ledger
└── api/                  NestJS modular monolith (auth, orgs, agents, missions, ledger,
                          event fabric, internal worker API) on /api/v1
packages/
├── domain/               Framework-free enums, types, and state machines
├── contracts/            Zod schemas for every API boundary (single source of truth)
├── events/               Typed domain event schemas + envelope
├── queue/                BullMQ queue/job contracts shared by API and workers
└── ui/                   Design system (source-consumed by the Control Plane)
services/
├── realtime/             Socket.IO gateway (Redis adapter, JWT auth, org rooms)
└── workers/              BullMQ execution runtime (progress, evidence, results)
infra: docker-compose.yml (Postgres 16 + Redis 7), GitHub Actions CI, ADR log in docs/
```

**Flow:** create mission → escrow locked (transactional) → job enqueued → worker
reports progress → evidence recorded (hashed) → settlement/refund + trust delta →
outbox event relayed to the event stream → realtime push to the Control Plane.

## Quickstart

Prerequisites: Node 24, pnpm 11, Docker.

```bash
# 1. Start infrastructure
docker compose up -d

# 2. Install dependencies
pnpm install

# 3. Configure env (values are dev-friendly, already provided)
cp apps/api/.env.example apps/api/.env

# 4. Generate the Prisma client, create the schema, and seed demo data
pnpm db:generate
pnpm db:migrate        # creates the initial migration + applies it
pnpm db:seed           # demo@aevora.dev / demo1234, org "aevora-demo", 3 agents

# 5. Run everything (API :4000, realtime :5000, workers, Control Plane :3000)
pnpm dev
```

Open **http://localhost:3000** and sign in with `demo@aevora.dev` / `demo1234`,
or register a new account and create your own organization.

## Verification

```bash
pnpm typecheck   # strict TS across all workspaces
pnpm lint        # eslint (flat config)
pnpm test        # vitest (domain state machines, contracts, auth, env)
pnpm build       # all packages, services, API, and Control Plane
pnpm smoke       # end-to-end API loop (needs the stack running, see below)
```

## Observability (PROMPT 08)

Every process emits structured JSON logs carrying `traceId`/`spanId` (W3C
`traceparent`) plus `correlationId`, exposes Prometheus metrics on a dedicated
port (API `:9464`, workers `:9465`, realtime `:9466`), and can export OTel
traces via `OTEL_EXPORTER_OTLP_ENDPOINT`. The Control Plane reports route/API/
realtime telemetry to `POST /api/v1/telemetry/events` (sanitized).

```bash
docker compose --profile observability up -d   # collector, Prometheus, Alertmanager, Loki, Tempo, Promtail, Grafana
# Grafana on http://localhost:3001 (admin/admin) — dashboards provisioned under Aevora/
```

Alert rules (thresholds/severity/owner/remediation): `docs/architecture/alerts.md`.

## Containers & Kubernetes (PROMPT 09)

Multi-stage, non-root Dockerfiles for all workloads (`apps/*/Dockerfile`,
`services/*/Dockerfile`); `docker compose --profile app up -d` runs the whole
stack containerized. Helm charts live in `infrastructure/helm/` with
dev/staging/prod overlays in `deploy/`. CI builds + scans images and validates
Helm manifests; `cd.yml` renders and (when cluster credentials are configured)
applies them.

## Running the stack

With Docker up and migrations/seed applied, start the three processes in
separate terminals:

```bash
pnpm dev:api       # NestJS API on :4000
pnpm dev:realtime  # Socket.IO gateway on :5000
pnpm dev:workers   # BullMQ execution workers
pnpm dev:cp        # Control Plane on :3000 (open http://localhost:3000)
```

`pnpm dev` runs all four at once. Then `pnpm smoke` exercises the full loop:
login → mission with escrow → worker execution → evidence → settlement → event stream.

## Key invariants

- **Tenancy:** every org-scoped action verifies membership server-side; realtime
  sockets are room-scoped by org.
- **Money:** ledger entries are append-only and idempotency-keyed; escrow is
  committed in the same transaction as the mission.
- **Events:** transactional outbox → Redis stream; typed schemas in
  `@aevora/events` prevent producer/consumer drift.
- **Idempotency:** worker completion is guarded by execution state; cancelled
  missions never settle.

See `docs/architecture/` for the baseline audit and the ADR log.

## Versioning & releases

Aevora follows **Semantic Versioning** (`MAJOR.MINOR.PATCH`) with
[Conventional Commits](https://www.conventionalcommits.org). Releases are
created by tagging `main` with a `v`-prefixed semver tag (e.g. `v0.1.0`) and
publishing a GitHub Release from that tag.

- **Tags:** annotated, `v<semver>` format — `git tag -a v0.1.0 -m "Aevora v0.1.0"`.
- **Commit messages:** `feat:`, `fix:`, `docs:`, `test:`, `chore:`, `refactor:`,
  with an optional scope — e.g. `feat(api): enforce org scoping`.
- **Breaking changes:** bump the MAJOR version and add a `BREAKING CHANGE:`
  trailer to the commit body so it surfaces in release notes.
- **Pre-1.0 (`0.x`):** MINOR bumps may carry breaking changes; PATCH stays
  backward-compatible.
- **Keeping in sync:** `main` is the integration branch. Before pushing, pull
  the latest from GitHub with `git pull --rebase origin main` so the remote
  copy is always current — after each push the repository is fully in sync
  with `origin/main`.

## License

Not yet published. See `docs/` for architecture, contracts, and the ADR log.
