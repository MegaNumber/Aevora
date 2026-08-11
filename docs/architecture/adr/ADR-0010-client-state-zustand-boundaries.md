# ADR-0010: Client state — Zustand boundaries

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

Some UI truth is not server data and not URL state: open modals, ephemeral
filters, selection, realtime connection flags. It needs to be shareable across
components without prop-drilling.

## Decision

- **Zustand for client/UI state only** (roadmap adoption; interim uses local
  state which is fine at current scale).
- Boundaries: no API data in stores; nothing shareable/bookmarkable in stores
  (that belongs in URL params); no form state in stores (React Hook Form owns
  forms).

## Consequences

- A single, small store shape per concern; zero server-state duplication.
- Keeps the "realtime invalidates the cache, cache renders the UI" invariant
  clean.

## Alternatives considered

- Redux — heavier ceremony for the same job.
- Context for everything — re-render churn and no devtools ergonomics.
