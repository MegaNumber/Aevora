# Aevora — Contracts (PROMPT 03)

The contract layer is the **single source of truth**. Backend and frontend
consume it; nobody invents DTOs or event shapes.

## Where the contracts live

| Package | Contents |
|---|---|
| [`@aevora/domain`](../../packages/domain/src/index.ts) | Canonical enums, entity types, value objects, state machines, lifecycle maps |
| [`@aevora/contracts`](../../packages/contracts/src/index.ts) | Zod schemas for every API boundary: requests, responses, pagination, errors |
| [`@aevora/events`](../../packages/events/src/index.ts) | Event envelope + typed payload schemas + realtime message schemas |
| [`@aevora/queue`](../../packages/queue/src/index.ts) | BullMQ queue/job contracts (API ↔ workers) |

Rule: **the backend validates with these schemas; the frontend types itself with
`z.infer` of the same schemas.** Contract tests (in each package) lock this in.

## Documents

- [API conventions](api.md) — protocol, resources, pagination, filtering, auth, idempotency, correlation
- [Event conventions](events.md) — envelope, ownership, ordering, retries, dead-letter
- [Error contract](errors.md) — machine-readable error format and codes
- [Versioning & compatibility](versioning.md) — how every contract evolves
- [Realtime messages](realtime.md) — live channel messages and subscription authorization
- [State machines](state-machines.md) — authoritative lifecycle transitions

## Implementation status

- ✅ Implemented + smoke-verified: auth, orgs, agents, missions (simplified
  lifecycle), execution, evidence, ledger, outbox events, realtime progress,
  evaluation (submit/approve/reject), disputes (raise/resolve), governance
  policies (spend-limit ABAC enforcement), notifications (per-user inbox +
  realtime fan-out from mission outcomes and disputes).
- 📐 Contract-defined, not yet implemented: first-class capabilities,
  reputation history, full mission lifecycle (CREATED → … → COMPLETED).

The implemented mission/execution state machines are authoritative today; the
target lifecycle and its mapping to current states are in
[state-machines.md](state-machines.md).
