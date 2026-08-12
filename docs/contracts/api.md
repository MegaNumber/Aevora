# API Conventions

Base URL (dev): `http://localhost:4000/api/v1` — versioned by URL prefix.

## Protocol

- REST/JSON over HTTP(S). Request and response bodies are `application/json`.
- This document and `@aevora/contracts` (Zod schemas) are the authoritative
  API contract. There is no generated OpenAPI artifact; request/response
  shapes are validated against the shared contract package at runtime.
- Stable resource identifiers: `id` (uuid/string) is opaque and stable; never
  reuses DB implementation details.

## Resources

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/auth/register` | public | create account |
| POST | `/auth/login` | public | returns `{ accessToken, user }` |
| GET | `/auth/me` | bearer | current principal + org/role (claims cache) |
| POST | `/organizations` | bearer | creates org + OWNER membership + default workspace |
| GET | `/organizations` | bearer | my orgs |
| GET | `/organizations/:orgId` | bearer + membership | detail + counts + escrow balance |
| POST/GET | `/organizations/:orgId/workspaces` | bearer + membership | |
| POST/GET | `/organizations/:orgId/agents` | bearer + membership | |
| POST/GET | `/organizations/:orgId/missions` | bearer + membership | |
| GET | `/missions/:missionId` | bearer + membership | detail incl. execution, evidence, ledger |
| POST | `/missions/:missionId/cancel` | bearer + membership | PENDING only |
| GET | `/organizations/:orgId/ledger` | bearer + membership | append-only money movements |
| POST/GET | `/organizations/:orgId/evaluations` | bearer + membership | score a SUCCEEDED mission (0–100); one per evaluator per mission |
| GET | `/evaluations/:evaluationId` | bearer + membership | detail |
| POST | `/evaluations/:evaluationId/approve` | bearer + OWNER/ADMIN | moderation: SUBMITTED → APPROVED |
| POST | `/evaluations/:evaluationId/reject` | bearer + OWNER/ADMIN | moderation: SUBMITTED → REJECTED |
| POST/GET | `/organizations/:orgId/disputes` | bearer + membership | raise dispute against terminal missions / list |
| GET | `/disputes/:disputeId` | bearer + membership | detail incl. captured evidence refs |
| POST | `/disputes/:disputeId/resolve` | bearer + OWNER/ADMIN | body `{ status: RESOLVED|REJECTED, decision }` — final + audited |
| POST/GET | `/organizations/:orgId/policies` | bearer + membership | define (versioned) / list governance policies |
| POST | `/organizations/:orgId/policies/:kind/enabled` | bearer + OWNER/ADMIN | body `{ enabled }` — toggle enforcement |
| GET | `/notifications` | bearer | my notifications, paged; `?unreadOnly=true` |
| GET | `/notifications/unread-count` | bearer | unread count for the badge |
| POST | `/notifications/read` | bearer | body `{ ids }` — mark selected as read (caller-scoped only) |
| POST | `/notifications/read-all` | bearer | mark all of my notifications as read |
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
- Mission creation accepts an `Idempotency-Key` header; a duplicate key returns
  the original mission instead of creating a second one (unique per org).
- One evaluation per evaluator per mission (DB unique) — duplicates are
  rejected with `CONFLICT`, not silently overwritten.

## Governance & dispute lifecycle

- Policies are versioned (`PolicyVersion` history kept on every update) and
  audited; enforcement is server-side, deny-by-default (the org spend limit is
  checked before escrow commits). Only OWNER/ADMIN may define or toggle them.
- Disputes may only be raised against terminal missions (SUCCEEDED/FAILED);
  evidence ids are captured immutably at raise time. Resolution follows the
  `OPEN → RESOLVED/REJECTED` state machine, is final, and is audit-logged with
  the written decision.

## Correlation

- Clients SHOULD send `x-correlation-id` (uuid). The API echoes it in every
  error response and stamps it on audit log entries and outbox events
  (`AuditLog.correlationId`, `OutboxEvent.correlationId`).
- When absent, the API generates one; it is always returned in errors.

## Response shapes

- Success: the DTO directly (schemas in `@aevora/contracts`).
- Failure: the [error contract](errors.md) — always an object with
  `error.code`, `error.message`, `error.correlationId`, `error.retryable`.
