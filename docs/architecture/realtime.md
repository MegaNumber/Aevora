# Aevora — Realtime Architecture

> **Phase:** PROMPT 02 — Realtime target. **Decision:** WebSocket (Socket.IO)
> as the transport (ADR-0008); SSE considered and rejected for the interactive
> control surface.

---

## 1. Pipeline

```
Domain change (API tx)
   │  writes OutboxEvent (same tx)
   ▼
FabricService relay ──► Redis Stream (aevora:events)   [durable event log]
FabricService publish ─► Redis pub/sub (aevora:realtime) [live fan-out]
                                │
                                ▼
                   Realtime Gateway (services/realtime)
                   Socket.IO + Redis adapter (multi-replica)
                                │
                                ▼
                   WebSocket (JWT-authed, org-scoped rooms)
                                │
                                ▼
                   Control Plane realtime client (RealtimeProvider)
                                │
                                ▼
                   TanStack Query invalidation → UI
```

Two channels, two jobs: the **stream** is the durable, replayable event log for
consumers; the **pub/sub channel** is the live, ephemeral fan-out for the UI.
The gateway bridges only the latter; durability lives in Redis streams and
Postgres.

## 2. Messages (see `docs/contracts/realtime.md`)

- `mission.created | started | completed | cancelled`
- `execution.started | progress | completed`
- `agent.registered | statusChanged | trustUpdated`
- `evaluation.submitted | approved | rejected`
- `dispute.raised | resolved`
- `policy.defined`
- (roadmap) `notification.*`, `system.health`

All messages carry `{ type, orgId, timestamp, payload }` plus optional
`missionId/executionId/agentId` for room routing and client dedup keys.

## 3. Authentication

- Gateway middleware verifies the JWT (same secret as the API) on the
  `auth.token` handshake.
- The `orgId` claim is mandatory: a token without an org is rejected — there is
  no anonymous or cross-tenant stream.
- The API and gateway share `JWT_SECRET` per environment; keys rotate together.

## 4. Authorization & subscription lifecycle

- Server-scoped rooms: socket joins `org:{orgId}` automatically at connect.
- Optional `mission:{missionId}` subscription is granted only when the socket's
  org owns the mission (server-side check, roadmap: explicit ack).
- Client lifecycle: `connect` → `connected{orgId}` → events → `disconnect`; the
  provider tears down the socket on logout and rebuilds it on login
  (token-reactive — implemented).

## 5. Reconnection & backoff

- Client: Socket.IO auto-reconnect with exponential backoff + jitter,
  `reconnectionAttempts: Infinity`; UI shows a live/offline pill so operators
  never mistake staleness for truth.
- Server: gateway instances are stateless (rooms via Redis adapter) — a client
  may land on any replica; backpressure is bounded by Socket.IO buffers and the
  pub/sub delivery is fire-and-forget by design (durability is the stream).

## 6. Deduplication & stale events

- Clients render a bounded ring buffer (≤120 events) keyed by `type +
  id/timestamp`; the same event delivered twice (reconnect replay) collapses.
- Events are snapshots, not deltas: the authoritative state always comes from
  TanStack Query refetch/invalidation, so a stale realtime event self-corrects
  on the next fetch. Query `staleTime`/`refetchInterval` provide the floor.

## 7. Cleanup

- Buffers are capped; the feed clears on logout.
- Server-side: sockets auto-leave rooms on disconnect; adapter flushes rooms on
  replica removal.
- Message TTL for the stream (roadmap: `XTRIM`/`MAXLEN ~` policy) so the log
  stays bounded; Postgres outbox remains the long-term audit trail.

## 8. Scalability

- Horizontal: N gateway replicas behind a load balancer (websocket stickiness
  optional — Redis adapter fans out correctly regardless).
- The gateway is deliberately the first extraction seam (§7 of
  target-architecture); it is already a standalone service.

## 9. Observability of realtime

- Connection gauges (`socket_connections`, per-org), message rates, and
  delivery lag exposed as Prometheus metrics (roadmap, ADR-0016).
- Every socket has a `correlationId` trace span connecting handshake → rooms →
  events.
