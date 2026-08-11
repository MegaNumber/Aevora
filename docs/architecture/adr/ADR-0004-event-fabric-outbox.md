# ADR-0004: Event Fabric — transactional outbox + typed schemas

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

Economy, evidence, trust, and missions must react to each other without tight
coupling or lost updates. Publishing events outside the database transaction that
produces them risks exactly-once violations and inconsistent state.

## Decision

- Every domain event has a **Zod schema in `@aevora/events`**; producers validate
  before publishing, consumers validate on receipt (`parseEvent`). Drift is a
  compile error.
- The API writes an `OutboxEvent` row **in the same transaction** as the domain
  change (transactional outbox). `FabricService` relays PENDING rows to the Redis
  stream (`aevora:events`) on an interval and marks them PUBLISHED.
- Live UI updates use a separate Redis pub/sub channel (`aevora:realtime`),
  consumed by the realtime gateway.
- Consumers are written idempotently (worker completion is guarded by execution
  status checks; ledger writes are idempotency-keyed).

## Consequences

- "Publish exactly once in practice" without distributed transactions.
- At-least-once semantics are absorbed by idempotent consumers — standard and
  acceptable.
- The relay adds one moving part, but the outbox row is the source of truth for
  what happened and when (also an audit trail).

## Alternatives considered

- In-process event emitter only — fine for day one, but this outbox is the same
  shape the platform will need in production.
- Kafka as the primary fabric at day one — operational weight; the abstraction
  keeps it a drop-in.
