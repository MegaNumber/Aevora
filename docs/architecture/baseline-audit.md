# Aevora — Baseline Architecture Audit

> **Phase:** PROMPT 01 — Repository Intelligence, Discovery and Baseline Audit
> **Date:** 2026-08-11
> **Status:** Greenfield — no existing code. This document establishes ground truth and proposes a target architecture for approval.
> **Machine toolchain verified on:** Windows (bash), see [Current Technology Stack](#current-technology-stack).

---

## 1. Executive Architecture Summary

**The repository at `C:\Users\navab\Desktop\Aevora` is empty.**

- No source code, configuration, build files, environment files, tests, documentation, or infrastructure definitions exist.
- No `.git` repository has been initialized.
- There is no runtime topology, no domain model, no API surface, no events, no persistence, no identity layer, and no deployment story to audit.

This is a **complete greenfield build**. The audit therefore cannot report on existing systems — it reports *absence* as ground truth, and proposes the target architecture the platform should be built toward. Nothing in this document was fabricated; sections describing current state state explicitly when a component does not exist.

**Target (for approval, not yet implemented):** a modular-monolith-first, event-driven, cloud-native **Agent Network platform** named **Aevora**, composed of domain modules (Core, Trust, Evidence, Economy, Mission Engine, Event Fabric, Realtime, Operator) behind a single well-factored API, fronted by an enterprise **Control Plane** web UI, packaged for Docker/Kubernetes/Helm with full observability and automated testing. The proposed repo layout is the one defined in the project brief:

```
aevora/
├── apps/
│   ├── control-plane/        # Web UI (Next.js)
│   └── api/                  # Backend API (NestJS modular monolith)
├── packages/                 # Shared TS packages: domain, contracts, events, config, ui
├── services/                 # Independently deployable services (realtime gateway, workers)
├── infrastructure/           # Docker, Helm charts, k8s manifests, observability config
├── deploy/                   # Environment overlays (dev/staging/prod)
├── docs/                     # Architecture, ADRs, runbooks
└── tests/                    # Cross-cutting E2E / contract tests
```

---

## 2. Current Technology Stack

| Layer | Present? | Details |
|---|---|---|
| Frontend framework | **None** | — |
| Backend framework | **None** | — |
| Package manager / lockfile | **None** | No `package.json`, no lockfiles |
| Database / migrations | **None** | — |
| Message broker / queues | **None** | — |
| AuthN / AuthZ | **None** | — |
| Docker / Compose / K8s / Helm | **None** | No files of any kind |
| CI/CD | **None** | — |
| Tests | **None** | — |
| Docs | **None** | This document is the first |

### Verified host toolchain (available to build with)

| Tool | Version | Notes |
|---|---|---|
| Node.js | v24.13.0 | Current LTS line; modern, fast, full `--experimental-strip-types` support |
| npm | 11.6.2 | Bundled with Node |
| pnpm | 11.20.0 | **Recommended** for the monorepo (fast, strict dependency isolation, content-addressed store) |
| yarn | 1.22.22 | Legacy v1; not recommended |
| Docker | 29.6.2 | Available locally for containerized dev + verification |
| Python | 3.12.10 | Available; not part of the recommended primary stack |
| uv | 0.11.19 | Available for Python tooling if ever needed |
| git | 2.53.0 | Installed; repo **not yet initialized** |
| kubectl | installed | Version flag unsupported by this build; usable for local k8s verification |
| helm | **NOT INSTALLED** | Required for the Helm deliverable — install or use containerized helm |
| terraform | **NOT INSTALLED** | Not required at this phase |

---

## 3. Current Runtime Topology

**None.** There is no running system, no processes, no services, no ports, no network boundaries. Nothing to reconstruct — nothing to misread from directory names, because there are no directories.

---

## 4. Domain Map

**None implemented.** None of the target domains exist as entities, value objects, state machines, persistence models, API representations, or events:

Agent · Identity · Capability · Trust · Reputation · Mission · Execution · Evidence · Evaluation · Economy · Escrow · Settlement · Dispute · Governance · Audit · Organization · Workspace · User · Role · Permission · Policy

The proposed domain ownership across the Aevora ecosystem is captured in [Recommended Target Architecture](#22-recommended-target-architecture) below.

---

## 5. API Map

**None.** No REST/gRPC/GraphQL surfaces, no OpenAPI documents, no protobuf definitions, no schema registries, no controllers, no routes.

---

## 6. Event Map

**None.** No event schemas, topics, streams, outbox tables, or message contracts exist.

---

## 7. Authentication Model

**None.** No identity provider, session handling, token issuance/validation, MFA, or SSO.

---

## 8. Authorization Model

**None.** No roles, permissions, policies, RBAC/ABAC/reBAC, tenancy isolation, or audit of authorizations.

---

## 9. Persistence Model

**None.** No databases, ORMs, migrations, repositories, or data-access layers.

---

## 10. Frontend Architecture

**None.** No framework, routing, state management, API client, design system, or component library exists. The Control Plane is entirely unbuilt; the frontend "evolution" question is moot — it must be created.

---

## 11. Infrastructure Architecture

**None.** No Dockerfiles, Compose files, Kubernetes manifests, Helm charts, Terraform, ingress/gateway config, secrets management, or observability stack.

---

## 12. Testing Architecture

**None.** No unit, integration, contract, E2E, security, performance, or accessibility tests exist. No coverage exists to measure.

---

## 13. Security Findings

> Greenfield: no code to audit. The following are the *baseline requirements* the platform must be built against — they become findings to verify in later audits, not findings about existing code.

- **Authentication:** OIDC/OAuth2 via a managed identity provider; short-lived access tokens + rotating refresh tokens; no secrets in the browser.
- **Authorization:** policy-driven (RBAC + tenant scoping); server-side enforcement on every route; deny-by-default.
- **Secrets:** never in the repo or image; injected via environment/secret mounts (Docker secrets, K8s Secrets, or a vault).
- **Network:** TLS everywhere, strict CORS, CSRF protection for cookie-based flows, security headers + CSP on the Control Plane.
- **Input/Output:** schema-validated inputs (Zod) at every API boundary; output encoding against XSS; upload size/type limits.
- **SSRF:** egress allow-listing for any outbound agent-execution traffic; no unfiltered URL fetching.
- **Dependencies:** automated vulnerability scanning (e.g., `pnpm audit`, OSV in CI).
- **Containers/K8s:** minimal base images, non-root users, read-only root filesystems, no privileged containers, least-privilege RBAC, network policies, image signing where feasible.
- **Economy:** escrow/ledger operations must be idempotent and audit-logged; disputes require an immutable evidence trail.

---

## 14. Performance Findings

**None** — nothing runs. Performance architecture is therefore a *design constraint*, not a finding:

- Realtime UI updates must not require full-page reloads or polling; use WebSocket/SSE with a bounded fan-out strategy.
- Event-driven decoupling (Event Fabric) must keep the write path fast and let consumers scale horizontally.
- API responses must be paginated, filtered server-side, and shaped to the UI's needs.
- Long-running agent/mission execution must never block API threads.

---

## 15. Technical Debt

**None** — a greenfield project starts at zero debt. The obligation is to *stay* at zero: ADRs for every major decision, contract-first APIs, generated clients, and no framework-agnostic drift between packages.

---

## 16. Architectural Risks (of the proposed direction)

| # | Risk | Mitigation |
|---|---|---|
| R1 | **Over-engineering** — building distributed services before there is traffic ("microservices for fashion"). | Start as a modular monolith in one deployable; extract services only on measured need. |
| R2 | **Domain sprawl** — 11 named subsystems tempt fragmented ownership and unclear boundaries. | Enforce module boundaries in code (NestJS modules per domain) with explicit public APIs and no cross-module imports of internals. |
| R3 | **Economy/Escrow correctness** — money-adjacent flows need idempotency, atomicity, and auditability. | Ledger entries as append-only events; idempotency keys on all settlement APIs; outbox pattern for cross-module consistency. |
| R4 | **Realtime scaling** — WebSocket fan-out becomes a bottleneck. | Isolate the realtime gateway as the *first* independently scaled service; use Redis pub/sub for horizontal fan-out. |
| R5 | **Stale contracts** — API/event schemas drift from code. | Contract-first: shared Zod schemas → OpenAPI generated from source → typed clients generated for the Control Plane. |
| R6 | **Security debt at inception** — authN/authZ bolted on later is painful. | Build identity + authorization scaffolding in the first implementation slice, not the last. |

---

## 17. Reusable Existing Components

**None.** There is no code, and therefore nothing to reuse. The closest thing to reusable assets is the naming/ecosystem structure defined in the project brief, which this audit adopts verbatim.

---

## 18. Components That Should Be Replaced

**N/A** — nothing exists to replace.

---

## 19. Missing Capabilities

All of the following are absent and must be built:

1. Monorepo tooling + TypeScript foundation
2. API application (modular monolith) covering all target domains
3. Control Plane web UI
4. Identity + authorization framework
5. Persistence layer + migrations
6. Event Fabric + outbox
7. Realtime gateway (WebSocket/SSE)
8. Worker/execution runtime for agents & missions
9. Economy ledger/escrow/settlement
10. Observability (logs, metrics, traces)
11. Docker/K8s/Helm packaging
12. CI/CD pipelines
13. Test suite (unit → contract → E2E)
14. Documentation (ADR log, runbooks)

---

## 20. Migration Risks

**N/A — greenfield.** There is no legacy system; migration risk is replaced by *commitment risk*: the cost of choosing the wrong foundation early. That is addressed by the ADRs in [Section 22](#22-recommended-target-architecture), each of which must be reviewed before implementation begins.

---

## 21. Verification Gate

| Check | Status |
|---|---|
| Repository structure inspected | ✅ — empty; `ls -la`, glob across `**/*` |
| Git repository state inspected | ✅ — not initialized |
| Runtime stack identified | ✅ — host toolchain verified (Node 24, pnpm 11, Docker 29, Python 3.12, git 2.53) |
| Domain model identified | ✅ — confirmed absent; target domains defined |
| API contracts identified | ✅ — confirmed absent |
| Persistence identified | ✅ — confirmed absent |
| Events identified | ✅ — confirmed absent |
| Frontend identified | ✅ — confirmed absent |
| Authentication identified | ✅ — confirmed absent |
| Authorization identified | ✅ — confirmed absent |
| Docker identified | ✅ — confirmed absent (tool available) |
| Kubernetes identified | ✅ — confirmed absent (kubectl available, helm missing) |
| CI/CD identified | ✅ — confirmed absent |
| Testing identified | ✅ — confirmed absent |
| Security baseline identified | ✅ — no code; baseline requirements documented |
| Information unavailable | ✅ — explicitly stated wherever applicable; nothing fabricated |

---

## 22. Recommended Target Architecture

> **Decision discipline (per Section 11 of the brief):** each entry states current state → problem → proposed state → reason → alternatives considered → trade-offs → migration impact.

### 22.1 Monorepo tooling — pnpm workspaces

- **Current state:** no repo, no tooling.
- **Problem:** a platform with 2 apps + N packages + M services needs one dependency graph, shared configs, and reproducible installs.
- **Proposed state:** pnpm workspaces monorepo (`pnpm-workspace.yaml`) with root `package.json` scripts orchestrating build/test/lint across `apps/*`, `packages/*`, `services/*`.
- **Reason:** pnpm 11.20.0 is already installed; strict node_modules isolation prevents phantom dependencies (a chronic monorepo bug); content-addressable store makes installs fast; single lockfile (`pnpm-lock.yaml`) for the whole repo.
- **Alternatives considered:** npm workspaces (works, but weaker isolation and slower installs), yarn v1 workspaces (legacy, not recommended), Turborepo/Nx as task runners on top of pnpm (could be added later; not needed at day one).
- **Trade-offs:** pnpm's stricter resolution occasionally surfaces undeclared dependencies that other tools tolerate — this is a feature, not a bug.
- **Migration impact:** none (greenfield). Switching from pnpm later would be a rewrite of install tooling only.

### 22.2 API — NestJS modular monolith (TypeScript)

- **Current state:** no backend.
- **Problem:** the platform has 11 named subsystems; the worst outcome is either a god-monolith or premature microservices.
- **Proposed state:** one NestJS application (`apps/api`) where each Aevora subsystem is a **module** with an explicit public interface: `CoreModule`, `AgentNetworkModule`, `MissionEngineModule`, `TrustModule`, `EvidenceModule`, `EconomyModule`, `OperatorModule`, plus cross-cutting `EventFabricModule`, `RealtimeModule`, `AuthModule`, `AuditModule`. NestJS gives DI, guards, interceptors, and a first-class event system (custom emitter backed by Redis Streams) that lets modules talk through events, not direct imports.
- **Reason:** NestJS enforces the modular structure the domain map needs; it is the mainstream, well-documented choice for large TypeScript backends; supports OpenAPI generation from decorators; testable via unit + `supertest` e2e harness.
- **Alternatives considered:** Fastify/Express + manual layering (less structure, more drift risk), Go or Rust services (excellent for the execution/worker runtime later, but slower to deliver the broad domain surface now), Python/FastAPI (available, but splits the stack across languages for no gain).
- **Trade-offs:** NestJS is opinionated and heavier than a bare framework; some teams dislike the magic. The structure it enforces is precisely the payoff here.
- **Migration impact:** none. If a future domain genuinely needs isolation, the module boundary is the extraction seam for a dedicated service.

### 22.3 Control Plane — Next.js (React, TypeScript) with a shared UI kit

- **Current state:** no frontend.
- **Problem:** the Control Plane must be an enterprise-grade operational UI with realtime updates, tables, forms, RBAC-aware navigation, and audit views — and it must never drift from API contracts.
- **Proposed state:** `apps/control-plane` as Next.js (App Router) with server components for shell/data pages, TanStack Query for client data fetching, Zustand (or React context) for minimal client state, and a shared `@aevora/ui` package (Radix primitives + Tailwind) for the design system. Realtime via the Realtime gateway (WebSocket) feeding query invalidation and live panels.
- **Reason:** Next.js is the ecosystem default for this class of app; SSG/SSR gives fast initial loads; generated typed API clients (from OpenAPI) keep the UI type-safe against the backend; a shared UI package keeps the system consistent as screens multiply.
- **Alternatives considered:** Vite SPA + React (fine, but you lose SSR and must hand-roll more), Vue/Svelte (viable but split the TypeScript ecosystem), server-rendered templates (insufficient for an interactive control plane).
- **Trade-offs:** Next.js adds server-runtime complexity; must be deployed as a Node process or static export — for a control plane (authed, dynamic), Node deployment is appropriate.
- **Migration impact:** none.

### 22.4 Persistence — PostgreSQL (primary) + Redis (fabric/realtime)

- **Current state:** no persistence.
- **Problem:** missions, evidence, ledgers, reputation, and governance all need relational integrity; events need a fast, durable, fan-out-able channel.
- **Proposed state:** PostgreSQL 16+ via Prisma or Drizzle (with migrations committed to the repo) for all domain data; append-only ledger tables with idempotency keys for the economy; Redis Streams as the Event Fabric backbone and Redis pub/sub for realtime fan-out. Local dev via Docker Compose; managed Postgres/Redis in production.
- **Reason:** relational integrity and transactional escrow/settlement are non-negotiable; Postgres is the strongest default; Redis Streams give consumer groups (exactly-once-ish processing with manual acks) which raw pub/sub cannot.
- **Alternatives considered:** Mongo (no — transactionality matters), Kafka (production-grade but heavy for day one; the Event Fabric abstraction should make Kafka a drop-in later), SQS/SNS (cloud-lock-in at day one).
- **Trade-offs:** Postgres + Redis means two datastores to operate; the payout is correct transactions and a real event backbone. **Provider selection (hosted vs self-managed) will be made with researched vendor comparison before integration.**
- **Migration impact:** none.

### 22.5 Identity & authorization — OIDC provider + policy layer

- **Current state:** no identity.
- **Problem:** authN/authZ bolted on late is the #1 source of rework in platforms like this.
- **Proposed state:** OIDC/OAuth2 with a managed or self-hosted provider (e.g., Keycloak for self-managed; a managed provider for speed) at the edge; backend validates JWT access tokens; an `AuthModule` maps tokens to `{ user, roles, tenant }`; route guards enforce RBAC + tenant scoping; a full audit log of every authorization decision.
- **Reason:** don't build a password store in 2026; OIDC is the interop standard; tenancy (organization/workspace) is a first-class concept from day one.
- **Alternatives considered:** hand-rolled JWT (never), sessions-only (harder to scale horizontally), AWS Cognito (fine if AWS is chosen — pending provider research).
- **Trade-offs:** an external IdP is another moving part; the payoff is standards-grade auth with SSO readiness. **Provider choice will follow a gravity-indexed comparison.**
- **Migration impact:** none.

### 22.6 Event Fabric — event-driven backbone with outbox

- **Current state:** no events.
- **Problem:** economy, evidence, trust, and missions must react to each other without tight coupling or lost updates.
- **Proposed state:** `EventFabricModule` publishes typed domain events (shared Zod-validated schemas in `@aevora/events`) through a **transactional outbox** (events written atomically with the DB change, relayed to Redis Streams by a relay worker). Consumer groups per domain for durable processing.
- **Reason:** the outbox is the only pattern that gives "publish exactly once in practice" without distributed transactions; typed schemas mean consumers and producers cannot silently drift.
- **Alternatives considered:** in-process event emitter only (fine for day one inside the monolith — this is the fallback), Kafka from day one (operational weight).
- **Trade-offs:** outbox adds a relay component and at-least-once semantics requiring idempotent consumers — acceptable and standard.
- **Migration impact:** none.

### 22.7 Realtime — dedicated gateway service

- **Current state:** no realtime.
- **Problem:** the Control Plane needs live mission/execution/ledger updates without hammering the API with polls.
- **Proposed state:** `services/realtime` — an independent WebSocket/SSE gateway (Node, e.g., `ws`/Socket.IO or uWebSockets) that subscribes to Redis pub/sub, authenticates connections against the IdP, and pushes scoped events to the Control Plane. This is deliberately the **first** component extracted from the monolith when scale demands it.
- **Reason:** isolation from the API's lifecycle; horizontal scaling of connections is a different axis than request scaling.
- **Alternatives considered:** realtime inside NestJS (start here if simpler; the module boundary makes extraction trivial), SSE-only (simpler but one-way).
- **Trade-offs:** an extra process to run; the payout is clean horizontal scaling and a stable UI channel.
- **Migration impact:** none.

### 22.8 Execution runtime — workers

- **Current state:** no execution.
- **Problem:** agents/missions run long, async workloads that must not block the API and must emit evidence.
- **Proposed state:** `services/workers` consuming mission/execution events from Redis Streams; each execution writes evidence, updates state machines, and emits `execution.completed` / `evidence.recorded` events. Idempotency keys everywhere; state machines (pending → running → succeeded/failed/cancelled → disputed) as explicit code.
- **Reason:** this is the natural extraction seam for a future dedicated runtime (e.g., Temporal or a K8s job-per-execution model) without touching the domain code.
- **Alternatives considered:** in-process `BullMQ` queues in the monolith (valid day-one fallback), Temporal (powerful but a big dependency early).
- **Trade-offs:** worker scale-out requires care with Redis consumer groups; standard.
- **Migration impact:** none.

### 22.9 Observability — OpenTelemetry + Prometheus/Grafana/Loki

- **Current state:** no observability.
- **Problem:** a distributed-ish platform with an economy can't be operated blind.
- **Proposed state:** OpenTelemetry SDK in every process (traces + metrics + structured logs); Prometheus scraping `/metrics`; Loki for logs; Grafana dashboards per subsystem; `traceId` correlation across API → fabric → workers → realtime.
- **Reason:** OTel is the vendor-neutral standard; structured logs from day one mean no log refactor later.
- **Alternatives considered:** vendor SDKs directly (lock-in), nothing (unacceptable for this class of system).
- **Trade-offs:** OTel adds dependency weight; it is the accepted cost of operating this platform.
- **Migration impact:** none.

### 22.10 Packaging & deployment — Docker + Helm, environment overlays

- **Current state:** no packaging.
- **Problem:** the brief mandates Docker, Kubernetes, Helm, horizontal scaling, and secure deploys.
- **Proposed state:** Dockerfiles per deployable (multi-stage, non-root, distroless where sensible); `infrastructure/helm` charts (`aevora-api`, `aevora-realtime`, `aevora-workers`, plus infra deps) with values overlays in `deploy/dev|staging|prod`; GitHub Actions CI (lint, typecheck, test, build, scan, helm lint) and CD (build + push image, helm upgrade) with environments and approval gates.
- **Reason:** Helm is the requested standard; overlays keep dev/staging/prod as values differences, not config drift.
- **Alternatives considered:** plain manifests (no templating), Terraform/Kustomize (terraform not installed; Kustomize is a fine alternative if preferred), Docker Compose for production (insufficient).
- **Trade-offs:** Helm adds a templating layer to learn; it's the deliverable asked for. **Note: `helm` CLI is not installed on this machine — a containerized helm or an install is required before chart authoring can be tested locally.**
- **Migration impact:** none.

### 22.11 Testing strategy — layered

- **Current state:** no tests.
- **Problem:** economy + trust + governance demand high confidence; the brief mandates automated testing.
- **Proposed state:** unit (Vitest) for domain logic and state machines; integration (`supertest` against a test Postgres + Redis in CI) for API and fabric; **contract tests** asserting OpenAPI + event-schema conformance (generated clients must typecheck against contracts); E2E (Playwright) for the Control Plane flows: login → create mission → observe execution → evidence → settlement; security tests (dependency scanning, header checks, authz-negative tests).
- **Reason:** each layer catches a different failure class; contract tests are the guardrail against drift between `apps/api`, `packages`, and `apps/control-plane`.
- **Alternatives considered:** only unit + e2e (misses contract drift), snapshot-only testing (brittle).
- **Trade-offs:** a layered suite takes time; it's the platform's insurance.
- **Migration impact:** none.

### 22.12 Service/provider selection discipline

Per operating rules, no third-party service (database hosting, IdP, observability backend, CI, object storage, SMS/email, payment rails) will be selected from memory. Each will be chosen via researched, indexed comparison with install guidance before integration, with the ADR recorded in `docs/architecture/adr/`.

---

## 23. Recommended Next Phase (PROMPT 02 — pending approval)

1. **Approve or amend** the target architecture (this document's Section 22).
2. **Scaffold the monorepo**: `git init`, pnpm workspaces, TypeScript strict config, lint/format, `packages/` skeletons (`@aevora/domain`, `@aevora/contracts`, `@aevora/events`, `@aevora/ui`), empty `apps/api` (NestJS), `apps/control-plane` (Next.js), Docker Compose for Postgres + Redis, and the first CI workflow.
3. **First vertical slice** (proves the whole spine end-to-end): identity → organization/workspace → agent registration with capabilities → mission creation → execution → evidence → basic trust/reputation → ledger entry — running locally via Docker Compose with the Control Plane showing it live.
4. **Begin the ADR log** with the decisions in Section 22.

> ⚠️ Per the brief's final rule, **no implementation has begun** in this phase. Nothing beyond this audit document has been created or modified.
