# ADR-0011: Relational schema strategy — Prisma migrations, versioned contracts

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

PostgreSQL is the system of record (ADR-0003). The database must evolve safely
while API DTOs and domain types evolve on their own cadence.

## Decision

- **Prisma** as the ORM with **committed migrations** (`prisma migrate`).
  Migrations are applied by a deploy job (`prisma migrate deploy`), never at app
  boot. The initial migration `20260811141149_init` is committed.
- **Ledger correctness:** money columns are `Decimal`; append-only entries with
  unique idempotency keys; escrow/settlement/refund written transactionally.
- **Contract evolution:** API DTOs (`@aevora/contracts`) and event schemas
  (`@aevora/events`) are versioned independently of the DB schema. Database
  changes that alter the API surface go through the contract package first.
- **Additive-first:** new columns are nullable or defaulted; backfills in the
  same migration; contract changes are additive until a major version bump.

## Consequences

- The DB schema, API, and events can migrate at different speeds without
  breaking the monolith.
- `prisma generate` is the only codegen; generated clients typecheck in CI.
- Rolling deploys stay safe because migrations run before rollout.

## Alternatives considered

- Drizzle — viable, but Prisma's migration workflow + existing schema wins.
- Raw SQL migrations without ORM — more control, more drift risk.
