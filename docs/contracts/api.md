# API Conventions

Base URL (dev): `http://localhost:4000/api/v1` — versioned by URL prefix.

## Protocol

- REST/JSON over HTTP(S). Request and response bodies are `application/json`.
- **OpenAPI** is generated from source (NestJS decorators) — it is derived
  output, never hand-maintained. `@aevora/contracts` is the authoritative type
  source.
- Stable resource identifiers: `id` (uuid/string) is opaque and stable; never
  reuses DB implementation details.

## Resources

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/auth/register` | public | create account |
| POST | `/auth/login` | public | returns `{ accessToken, user }` |
| GET | `/auth/me` | bearer | current principal + org/role |
| POST | `/organizations` | bearer | creates org + OWNER membership + default workspace |
| GET | `/organizations` | bearer | my orgs |
| GET | `/organizations/:orgId` | bearer + membership | detail + counts + escrow balance |
| POST/GET | `/organizations/:orgId/workspaces` | bearer + membership | |
| POST/GET | `/organizations/:orgId/agents` | bearer + membership | |
| POST/GET | `/organizations/:orgId/missions` | bearer + membership | |
| GET | `/missions/:missionId` | bearer + membership | detail incl. execution, evidence, ledger |
| POST | `/missions/:missionId/cancel` | bearer + membership | PENDING only |
| GET | `/organizations/:orgId/ledger` | bearer + membership | append-only money movements |
| POST | `/internal/executions/:id/progress` | `x-internal-api-key` | workers only |
| POST | `/internal/executions/:id/complete` | `x-internal-api-key` | workers only |
| GET | `/health` | public | liveness + db state |

## Pagination, filtering, sorting

- **Pagination:** `?page=1&pageSize=25` (pageSize ≤ 100). Response:
  `{ items, total, page, pageSize }` (contract: `pagedSchema`).
- **Filtering:** equality filters as query params where meaningful
  (e.g. `?status=RUNNING` on missions). Values validated by the same Zod
  schemas as bodies.
- **Sorting:** explicit params where offered (e.g. `sort=createdAt&order=desc`,
  roadmap). Server-side only — clients never sort full datasets.

## Authentication

- Bearer token: `Authorization: Bearer <accessToken>`.
- Claims: `{ sub, email, orgId, role }`. The `orgId`/`role` claim is a cache of
  the primary membership; the API re-verifies membership on every org-scoped
  action (`assertMembership`).
- Public routes are explicitly marked (`@Public()`); everything else is
  deny-by-default via the global JWT guard.
- Machine-to-machine: internal endpoints require `x-internal-api-key` and are
  exempt from JWT auth by design.

## Authorization

- Tenancy: every org-scoped route verifies the caller is a member of that org.
- Roles: OWNER / ADMIN / MEMBER (`MembershipRole`); route-level `@Roles(...)` is
  enforced by the global `RolesGuard`.
- Resource checks: mission/agent/ledger reads verify org ownership before
  returning data.

## Idempotency

- Money-affecting writes are idempotency-keyed server-side:
  `escrow:{missionId}`, `settlement:{missionId}`, `refund:{missionId}` (unique
  constraint) — retries cannot double-pay.
- Worker completion is idempotent: terminal executions return `duplicate: true`
  and no-op; conditional updates make it race-safe against cancellation.
- Roadmap: clients may pass `Idempotency-Key` headers on POSTs for
  create-resource retries.

## Correlation

- Clients SHOULD send `x-correlation-id` (uuid). The API echoes it in every
  error response and (roadmap) stamps it on outbox events.
- When absent, the API generates one; it is always returned in errors.

## Response shapes

- Success: the DTO directly (schemas in `@aevora/contracts`).
- Failure: the [error contract](errors.md) — always an object with
  `error.code`, `error.message`, `error.correlationId`, `error.retryable`.
