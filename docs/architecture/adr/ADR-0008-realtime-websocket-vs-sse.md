# ADR-0008: Realtime transport — WebSocket (Socket.IO) over SSE

- **Status:** Accepted
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

The Control Plane needs live mission/execution/ledger updates and (roadmap)
bidirectional control (e.g., pause an execution, acknowledge a dispute). SSE is
simpler but unidirectional; raw WebSocket is low-level.

## Decision

- **WebSocket via Socket.IO** on the dedicated realtime gateway. Rationale:
  bidirectional channel, built-in reconnection/backoff/rooms, Redis adapter for
  horizontal fan-out, and a proven client.
- Authentication by JWT at the handshake; org-scoped rooms enforced server-side.
- SSE remains available as a fallback surface for read-only event tails if a
  client cannot use WebSockets (roadmap), served by the same gateway.

## Consequences

- One extra protocol to operate, but the interactive control surface justifies it.
- The Redis adapter makes multi-replica fan-out a deployment concern, not a code
  change (already in place).

## Alternatives considered

- SSE-only — simpler, but one-way; no bidirectional control path.
- Raw `ws` — full control but re-implements rooms, reconnection, and auth glue.
