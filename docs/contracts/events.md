# Event Conventions

All domain events flow through the Event Fabric: transactional outbox → Redis
stream (`aevora:events`) → consumers (workers, realtime gateway, roadmap:
notifications, audit views). Live UI updates use a separate pub/sub channel
(see [realtime.md](realtime.md)).

## Envelope

Contract: `eventEnvelopeSchema` in `@aevora/events`.

```json
{
  "id": "9f3c…",                  // event id (uuid)
  "type": "mission.created",
  "schemaVersion": 1,             // envelope version (additive)
  "aggregateType": "Mission",
  "aggregateId": "cd9d…",
  "producer": "aevora.api",       // emitting component
  "correlationId": null,          // from x-correlation-id; stamped on outbox rows and audit entries
  "causationId": null,            // id of the event that caused this one
  "actorId": "c8f6…",             // acting principal, if any
  "orgId": "5e9a…",               // tenant scope
  "timestamp": "2026-08-11T14:23:28.259Z",
  "payload": { … }                // validated by eventSchemas[type]
}
```

## Event types (implemented)

`organization.created` · `agent.registered` · `agent.statusChanged` ·
`agent.trustUpdated` · `mission.created` · `mission.started` ·
`mission.succeeded` · `mission.failed` · `mission.cancelled` ·
`execution.queued` · `execution.started` · `execution.progress` ·
`execution.completed` · `evidence.recorded` · `ledger.recorded`

Every payload has a Zod schema in `eventSchemas`; producers validate before
publishing, consumers validate on receipt (`parseEvent`).

## Ownership

- **Mission/execution/evidence/ledger/agent events** are produced by the owning
  module's service within its own transaction (outbox row written atomically).
- **Worker-originated events** (`execution.*`) are produced by the workers
  service; the API remains authoritative for state (workers POST results back).
- A context consumes events for its own purposes; it never writes another
  context's tables.

## Ordering, retries, dead-letter

- **Ordering:** per-aggregate ordering is preserved for events written in one
  transaction (same outbox write). Cross-aggregate ordering is not guaranteed;
  consumers must be state-agnostic across aggregates.
- **Delivery:** at-least-once. Consumers are idempotent (mission completion
  guarded by execution status; ledger writes idempotency-keyed).
- **Retries:** consumers retry with backoff (BullMQ attempts/backoff for jobs).
- **Dead-letter:** failed jobs land in the BullMQ failed set (retention
  configured) — the dead-letter story is operational, and the outbox table is
  always the durable source for replay.

## Schema evolution

See [versioning.md](versioning.md): payloads evolve additively; breaking changes
introduce a new event type (`.v2`), never mutate an existing type.
