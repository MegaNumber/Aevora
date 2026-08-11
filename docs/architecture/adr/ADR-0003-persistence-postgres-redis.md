# ADR-0003: PostgreSQL (domain data) + Redis (fabric/realtime)

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

Missions, evidence, ledgers, reputation, and governance need relational integrity
and transactions (escrow/settlement correctness is non-negotiable). Events and
realtime fan-out need a fast, durable, horizontally scalable channel.

## Decision

- **PostgreSQL 16+** via **Prisma** for all domain data. Escrow/settlement writes
  are transactional, and ledger entries are append-only with idempotency keys
  (`escrow:{missionId}`, `settlement:{missionId}`, `refund:{missionId}`).
- **Redis** for the Event Fabric (streams for the outbox relay, pub/sub for
  realtime fan-out) and as the BullMQ backend for the execution queue.
- Local development via `docker-compose.yml`; a managed Postgres/Redis pair in
  production (provider chosen via gravity-indexed comparison before integration).

## Consequences

- Two datastores to operate; the payout is correct transactions and a real event
  backbone.
- Redis Streams give consumer groups with manual acks — the Event Fabric
  abstraction keeps Kafka a drop-in replacement later.
- Decimal amounts are stored as Prisma `Decimal` (stringified at the boundary) —
  no float drift on money.

## Alternatives considered

- MongoDB — no (transactionality matters here).
- Kafka at day one — operational weight without the traffic to justify it.
- SQS/SNS — cloud lock-in before provider research.
