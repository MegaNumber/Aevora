# ADR-0002: API as a NestJS modular monolith

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

The domain map names eleven subsystems (Core, Trust, Evidence, Economy, Mission
Engine, Event Fabric, Realtime, Operator, plus auth/audit/tenancy). The worst
outcomes are a god-monolith (no boundaries) and premature microservices (network
complexity before traffic exists).

## Decision

Build **one NestJS application** (`apps/api`) where each subsystem is a module
with an explicit public surface (`AuthModule`, `OrgsModule`, `AgentsModule`,
`MissionsModule`, `LedgerModule`, `FabricModule`, `InternalModule`). Modules talk
through services and domain events, not by reaching into each other's internals.
Cross-cutting concerns (JWT guard, roles guard, tenancy checks) are global or
reusable services.

## Consequences

- NestJS DI, guards, and lifecycle hooks give the structure the domain map needs.
- The module boundary is the extraction seam: if a subsystem later needs to be a
  dedicated service, its module moves out.
- OpenAPI generation from decorators is available later for contract-first
  clients (see ADR-0004).
- NestJS is opinionated; that structure is precisely the payoff.

## Alternatives considered

- Fastify/Express + hand-rolled layering — more drift risk.
- Go/Rust services — excellent for the execution runtime later, slower to deliver
  the broad domain surface now.
- Python/FastAPI — splits the stack across languages for no gain.
