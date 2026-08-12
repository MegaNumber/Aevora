# ADR-0012: Event broker — Redis Streams first, Kafka-compatible abstraction

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

Domain events must be durable, replayable, and consumable by multiple
subscribers (workers, notifications, audit views) without coupling producers
to consumers.

## Decision

- **Redis Streams** (`aevora:events`) as the broker, fed by the transactional
  outbox relay (`FabricService`) — already implemented and smoke-verified.
- The **outbox table is the source of truth** for what happened; the stream is a
  projection for consumers. `XADD` after commit; `XACK` consumer groups for
  durable processing (roadmap).
- Producers publish typed envelopes (`@aevora/events`); consumers validate with
  `parseEvent` — drift is a compile error.
- **Kafka remains a drop-in:** the envelope is broker-agnostic; the relay is the
  only Kafka-touching component if we swap.

## Consequences

- Exactly-once-ish publishing via outbox; at-least-once semantics absorbed by
  idempotent consumers.
- One extra relay component, but it doubles as a consistency audit trail.
- Redis is already in the stack — no new broker to operate at day one.

## Amendment (2026-08-12): bounded stream retention

- The stream is a **bounded replay window**, not a durable store: the relay
  XADDs with approximate `MAXLEN` (`STREAM_MAXLEN`, default 10,000), keeping
  the append O(1) and capping Redis memory. The outbox table remains the
  durable source of truth for replay; consumers that need full history read
  from Postgres, not the stream.

## Alternatives considered

- Kafka at day one — operational weight before the traffic justifies it.
- Pub/sub only — no durability/replay; cannot be the event log.
- NATS — viable but adds a new datastore without the ecosystem weight of Kafka.
