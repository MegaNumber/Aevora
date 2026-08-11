# ADR-0005: Realtime — dedicated gateway service

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

The Control Plane needs live mission/execution/ledger updates without polling the
API. WebSocket fan-out is a different scaling axis than request handling, and
must not be coupled to the API's lifecycle.

## Decision

Run **`services/realtime`** — a standalone Socket.IO gateway:

- Authenticates every connection by verifying the JWT issued by the API
  (`jose`), then scopes the socket to `org:{orgId}` (and optional
  `mission:{missionId}` rooms) so tenants only see their own events.
- Uses the **Redis adapter** (`@socket.io/redis-adapter`) so multiple gateway
  instances share state and any instance can fan out — horizontal scaling is a
  deployment change, not a code change.
- Subscribes to the `aevora:realtime` pub/sub channel: the API publishes once;
  every gateway relays to its local sockets.

## Consequences

- An extra process to run locally and in production.
- The gateway is deliberately the first component extracted from the monolith;
  its module boundary in the API makes that extraction trivial.
- SSE-only would be simpler but one-way; the socket also enables control-plane
  push for future features (audit tails, dispute live views).

## Alternatives considered

- Realtime inside NestJS — fine to start, but extraction later is more work.
- SSE-only — simpler, but no bidirectional channel.
