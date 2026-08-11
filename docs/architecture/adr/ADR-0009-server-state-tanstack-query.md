# ADR-0009: Server state — TanStack Query

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

The Control Plane reads a large, changing domain surface (missions, agents,
ledger) and must stay consistent with realtime events without duplicating state.

## Decision

- **TanStack Query owns all server state.** Fetch hooks live in `lib/queries.ts`;
  mutations invalidate affected query keys; realtime events trigger
  invalidation via `useLiveInvalidation`.
- Rule: server data never enters Zustand (see ADR-0010).

## Consequences

- Caching, deduplication, retries, and background refetch come free.
- Query keys are the single identity of a dataset; invalidation is precise.
- Realtime integration is a cache concern, not a component concern.

## Alternatives considered

- Global store for everything (Redux/Zustand-as-store) — mixes server and UI
  state, causes cache invalidation bugs.
- Hand-rolled fetching hooks — re-implements retry/caching/realtime wiring.
