# ADR-0007: API protocol — REST/JSON with OpenAPI generation

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

The platform exposes a broad, CRUD-plus-commands domain surface to the Control
Plane. The protocol choice must give typed clients, machine-readable
documentation, and evolution safety.

## Decision

- **REST/JSON under `/api/v1`** with NestJS controllers (already implemented).
- **OpenAPI generated from source** (NestJS swagger decorators) as the machine
  contract; the shared Zod schemas in `@aevora/contracts` remain the
  authoritative type source — OpenAPI is derived, not duplicated.
- **Typed clients** generated from OpenAPI for the Control Plane (roadmap);
  until then the UI consumes `z.infer` types from `@aevora/contracts`, which is
  the same contract, same validation.
- **Versioning:** URL-prefix major versions (`/api/v1`); breaking changes only
  under a new prefix; additive changes are backward-compatible.

## Consequences

- Interoperable with any HTTP tooling; debuggable with curl (the smoke test
  does exactly this).
- One source of truth: schemas live in `@aevora/contracts`; OpenAPI is
  generated output, never hand-maintained.
- REST covers the domain well; command-shaped operations map to POST resources.

## Alternatives considered

- GraphQL — no (over-fetching control is unnecessary; adds client complexity).
- gRPC — no (browser transport friction; no benefit for this surface).
