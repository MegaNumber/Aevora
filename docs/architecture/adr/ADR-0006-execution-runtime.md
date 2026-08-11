# ADR-0006: Execution runtime — BullMQ workers

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

Agents/missions run long, asynchronous workloads that must never block API
threads. Execution produces evidence, updates state machines, and must survive
process restarts.

## Decision

Run **`services/workers`** — a BullMQ worker process consuming the
`aevora:mission-execution` queue:

- The API enqueues jobs with `missionId` as the jobId (addressable, so
  cancellation can remove a queued job), attempts/backoff configured.
- The worker simulates execution step-by-step, reporting progress to the API
  (`POST /internal/executions/:id/progress`) and publishing live progress events.
- On completion it POSTs the result (status, summary, evidence) to
  `POST /internal/executions/:id/complete`, guarded by the `x-internal-api-key`
  header. The API applies evidence (SHA-256 hashed), settlement/refund, trust
  deltas, and the outbox event — idempotently.
- Worker scale-out is a matter of more worker processes; concurrency and rate
  limits are env-tunable.

## Consequences

- The API stays thin on execution; workers own the runtime.
- The job payload contract lives in `@aevora/queue` so producer/consumer drift is
  a compile error.
- The worker boundary is the future extraction seam for a Temporal-style or
  K8s-job-per-execution model without touching domain code.

## Alternatives considered

- In-process BullMQ inside the monolith — valid day-one fallback, but couples
  runtime lifecycle to the API.
- Temporal — powerful, but a big dependency before the workload justifies it.
