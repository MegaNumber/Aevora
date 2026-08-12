# Aevora — Target Architecture

> **Phase:** PROMPT 02 — Target Architecture, Domain Boundaries and ADRs
> **Date:** 2026-08-11
> **Status:** Approved target; implementation proceeds in contract-first slices.
> **Companion docs:** [domain-model.md](domain-model.md) · [frontend.md](frontend.md) · [security.md](security.md) · [realtime.md](realtime.md) · [deployment.md](deployment.md) · [observability.md](observability.md) · ADRs in [`adr/`](adr/)

---

## 1. Architectural Principles

| # | Principle | Consequence |
|---|---|---|
| P1 | **Modular monolith first.** Strong module boundaries inside one deployable; extract services only on demonstrated need. | `apps/api` is a NestJS modular monolith. Module boundaries are the extraction seams. |
| P2 | **Contracts are the source of truth.** Domain types, API DTOs, and event schemas live in shared packages; backend and frontend consume them, never reinvent them. | `@aevora/domain`, `@aevora/contracts`, `@aevora/events`, `@aevora/queue`. |
| P3 | **Dependencies point toward stable domain boundaries.** No circular imports, no cross-module DB access, no domain logic in controllers. | Enforcement in code review + lint; documented per context in `domain-model.md`. |
| P4 | **Tenancy is a first-class architectural constraint.** Every action is scoped to an organization; every realtime channel is scoped to a tenant. | `assertMembership` in every org-scoped service; socket rooms per org. |
| P5 | **Money is event-sourced-ish and idempotent.** Ledger entries are append-only, idempotency-keyed, written transactionally with their domain change. | ESCROW/SETTLEMENT/REFUND keys; outbox writes in the same transaction. |
| P6 | **Events over coupling.** Modules react through typed domain events, not direct imports. | Transactional outbox → Redis stream; typed schemas in `@aevora/events`. |
| P7 | **Observable by default.** Structured logs, metrics, and trace correlation from day one. | OTel-compatible tracing; `traceId`/`correlationId` in every envelope. |
| P8 | **Secure by default.** Deny-by-default authz, server-side enforcement on every route, no secrets in the browser or repo. | See `security.md`. |

---

## 2. System Context

```
                         ┌──────────────────────────────┐
                         │        Control Plane         │
                         │  Next.js App Router (React)  │
                         │  Query · Query-cache         │
                         └──────────┬─────────┬─────────┘
                                    │ REST     │ WebSocket (JWT)
                                    ▼          ▼
                         ┌──────────────────────────────┐
                         │   API (NestJS monolith)      │  ──► PostgreSQL (Prisma)
                         │  api/v1 · internal           │  ──► Redis (streams, pub/sub,
                         └──────┬───────────┬───────────┘       queue via BullMQ)
                                │ outbox    │ realtime pub
                                ▼           ▼
                         ┌──────────┐  ┌───────────┐
                         │ Workers  │  │ Realtime  │──► WebSocket fan-out to UI
                         │ BullMQ   │  │ gateway   │
                         └──────────┘  └───────────┘
```

**Runtime topology (today):** one API process, one realtime gateway process, one
worker process, Postgres + Redis via Docker Compose. Every process is
horizontally scalable; the extraction seams are documented in §7.

---

## 3. Module Map (bounded contexts → NestJS modules)

| Bounded context | Module | Package (shared) | Status |
|---|---|---|---|
| Identity, AuthN/AuthZ | `AuthModule` | `@aevora/domain` | ✅ interim JWT; OIDC target (ADR-0014) |
| Organizations & Tenancy | `OrgsModule` | `@aevora/domain` · `@aevora/contracts` | ✅ |
| Agents & Capabilities | `AgentsModule` | `@aevora/domain` · `@aevora/contracts` | ✅ agents; capabilities modeled as string[] (roadmap: first-class) |
| Trust & Reputation | `AgentsModule` (trustScore) | `@aevora/domain` | ✅ score; full reputation model roadmap |
| Missions | `MissionsModule` | `@aevora/domain` · `@aevora/contracts` | ✅ simplified lifecycle; richer target in contracts |
| Execution | `MissionsModule` + `services/workers` | `@aevora/queue` · `@aevora/events` | ✅ |
| Evidence | `MissionsModule` (evidence table) | `@aevora/events` | ✅ in-DB JSON; artifact object storage roadmap (ADR-0013) |
| Evaluation | `EvaluationsModule` | `@aevora/domain` · `@aevora/contracts` | ✅ submit/approve/reject (gate before settlement in full lifecycle) |
| Economy / Escrow / Settlement | `LedgerModule` | `@aevora/domain` · `@aevora/contracts` | ✅ escrow + settlement + refund; disputes settled via `DisputesModule` |
| Disputes & Governance | `DisputesModule` + `GovernanceModule` | `@aevora/domain` · `@aevora/contracts` | ✅ disputes + versioned policies (ABAC spend-limit) |
| Audit | `AuditService` (CommonModule) | — | ✅ append-only audit log |
| Notifications | `NotificationsModule` | `@aevora/domain` · `@aevora/contracts` | ✅ per-user inbox + realtime fan-out from mission outcomes and disputes |
| Observability | — | — | 📐 designed in `observability.md` |
| Administration | Control Plane shell + authz | — | 📐 partial (roles in membership) |

Legend: ✅ implemented and verified · 📐 designed (contracts/docs exist), not yet implemented.

---

## 4. Dependency Rule

The rule set:

1. **Domain package (`@aevora/domain`) has zero dependencies.** It defines enums,
   entity types, and state machines only.
2. **Contracts (`@aevora/contracts`) and Events (`@aevora/events`) may depend on
   `@aevora/domain`** (enums) and `zod`, and on nothing else.
3. **Apps and services depend on packages; packages never depend on apps.**
4. **Modules within `apps/api` depend on services, not each other's internals.**
   Cross-module needs go through public service methods or events.
5. **Persistence is encapsulated.** Only a module's service touches its own
   tables; another module never queries another module's tables directly.
6. **Controllers are thin.** Validation via contract schemas; business rules in
   services; state transitions validated by domain state machines.

Enforcement: eslint import rules (roadmap), code review checklist, and the
contract tests in `packages/contracts` + `packages/events`.

---

## 5. Cross-cutting Architecture Summaries

| Concern | Decision | Where |
|---|---|---|
| API protocol | REST/JSON under `/api/v1`, OpenAPI generated from Nest decorators | `docs/contracts/api.md` · ADR-0007 |
| Typed clients | Generated from OpenAPI (roadmap); today `z.infer` types from `@aevora/contracts` | ADR-0007 |
| Errors | Machine-readable error contract with code, message, fieldErrors, correlationId, retryable | `docs/contracts/errors.md` |
| Events | Typed envelope (id, type, schemaVersion, aggregate, timestamps, producer, correlationId, causationId) via outbox → Redis stream | `docs/contracts/events.md` · ADR-0012 |
| Realtime | WebSocket (Socket.IO) gateway, JWT auth, org-scoped rooms, Redis pub/sub fan-out | `docs/architecture/realtime.md` · ADR-0008 |
| AuthN | Interim: JWT (HS256) + scrypt in-repo. Target: OIDC/OAuth2 provider (Clerk managed / Keycloak self-hosted) | ADR-0014 |
| AuthZ | Membership-scoped tenancy (RBAC roles OWNER/ADMIN/MEMBER); ABAC policy layer (spend-limit enforcement) | `docs/architecture/security.md` |
| Persistence | PostgreSQL via Prisma (migrations committed), append-only ledger, outbox table | ADR-0011 · ADR-0003 |
| Object storage | S3-compatible (MinIO dev → Cloudflare R2 prod) for evidence artifacts | ADR-0013 |
| Observability | OTel traces/metrics, structured logs, Prometheus/Grafana/Loki | `docs/architecture/observability.md` · ADR-0016 |
| Deployment | Docker multi-stage → GH Actions CI → Helm charts on K8s, HPA/PDB/NetworkPolicies | `docs/architecture/deployment.md` · ADR-0015 |

---

## 6. Migration Strategy (from today's slice)

The implemented slice is a legitimate subset, not a throwaway:

1. **Contracts land before code** — the richer mission lifecycle, evaluation,
   dispute, and reputation contracts were defined in `@aevora/domain` and
   `docs/contracts/` before the code caught up. Evaluation, disputes, and
   governance policies, and notifications are now implemented; the full
   mission lifecycle, reputation history, and first-class capabilities remain
   contract-first roadmap.
2. **Auth migration:** keep the internal JWT+scrypt flow as the fallback local
   path while adding OIDC front-door (Clerk/Keycloak). Map IdP tokens to the
   existing `{ sub, email, orgId, role }` claims so guards change once.
3. **Mission lifecycle:** evolve `PENDING/RUNNING/SUCCEEDED/FAILED/CANCELLED`
   into the full lifecycle (CREATED → NEGOTIATING → ACCEPTED → FUNDED →
   EXECUTING → EVALUATING → SETTLING → COMPLETED) by extending the state
   machine with backward-compatible states; old rows map onto the new
   initial/final states.
4. **Evidence:** keep JSON payloads in Postgres; add S3 object references
   (`s3://bucket/key`) for artifacts without schema breakage.
5. **Events:** enrich the envelope (schemaVersion, producer, correlationId,
   causationId) — additive fields, consumers ignore what they don't need.

---

## 7. Extraction Seams

| Seam | Trigger for extraction | How |
|---|---|---|
| Realtime gateway | >1 gateway replica or connection load | Already a separate service (`services/realtime`); add K8s Deployment + HPA |
| Workers/execution runtime | sustained long-running loads | Already a separate service (`services/workers`); later Temporal or job-per-execution |
| Economy/ledger | audit/compliance isolation | Extract `EconomyModule` + its tables behind its own service + API |
| Evidence/artifact store | large binaries | Extract behind S3-compatible storage abstraction (ADR-0013) |
| Notification service | cross-platform push needs | New service consuming `notifications.*` events |

The monolith's module boundary is always the unit of extraction; no module today
imports another module's internals.

---

## 8. Architecture Gate

This architecture is accepted because:

- ✅ Every bounded context has a boundary (ownership/entities/events/API) — `domain-model.md`
- ✅ Important dependencies are understood and documented — §4
- ✅ API ownership is defined (REST, versioned, contract-first) — ADR-0007
- ✅ Event ownership is defined (per-context events, shared envelope) — ADR-0012
- ✅ Frontend/backend contracts align (shared packages, no invented DTOs) — `frontend.md`
- ✅ AuthN/AuthZ explicit (interim + target) — `security.md`, ADR-0014
- ✅ Realtime explicit (transport, authz, lifecycle) — `realtime.md`, ADR-0008
- ✅ Observability explicit (OTel, correlation, dashboards) — `observability.md`
- ✅ Deployment explicit (Docker → CI → Helm/K8s) — `deployment.md`
- ✅ Migration strategy explicit — §6

**Rule going forward:** major features are implemented only after their
contracts (domain + API + events) land in the shared packages and their docs.
