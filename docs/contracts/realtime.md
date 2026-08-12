# Realtime Message Contract

Live messages flow: **API/workers → Redis pub/sub (`aevora:realtime`) →
gateway → org-scoped socket rooms → Control Plane client → query invalidation.**

Contract: `realtimeMessageSchema` in `@aevora/events`.

## Message shape

```json
{
  "type": "execution.progress",
  "orgId": "5e9a…",
  "timestamp": "2026-08-11T14:23:30.100Z",
  "missionId": "cd9d…",
  "executionId": "ec30…",
  "agentId": null,
  "status": "RUNNING",
  "title": null,
  "version": 1,
  "payload": { "stepsCompleted": 2, "stepsTotal": 5, "progress": 40 }
}
```

`type` + `orgId` + `timestamp` are required; the rest are routing/display
hints. **Messages are snapshots for the UI — never the source of truth.** The
authoritative state is fetched from the API into the TanStack Query cache;
realtime merely invalidates the affected keys.

## Message types (implemented)

| type | produced by | drives |
|---|---|---|
| `mission.created` / `mission.started` / `mission.completed` / `mission.cancelled` | API | missions + agents + org invalidation |
| `execution.started` / `execution.progress` / `execution.completed` | workers | mission progress + live feed |
| `agent.registered` | API | agents invalidation |
| `agent.statusChanged` / `agent.trustUpdated` | API | agents invalidation |
| `evaluation.submitted` / `evaluation.approved` / `evaluation.rejected` | API | evaluations + mission invalidation |
| `dispute.raised` / `dispute.resolved` | API | disputes invalidation |
| `policy.defined` | API | policies invalidation |
| `notification.created` | API | notification inbox + unread badge (user-addressed) |

Roadmap: `system.health`.

## User-addressed messages

`notification.created` events carry a `userId` and are routed to the
recipient's private room (`user:{userId}`), not the org room — a notification
reaches exactly one user. The gateway falls back to org/global routing only
when `userId` is absent.

## Subscription authorization

- The gateway verifies the JWT at the handshake; `orgId` claim is mandatory.
- Every socket joins `org:{orgId}` server-side — a client cannot subscribe to
  another tenant's room (no client-supplied room names for org streams).
- Optional per-mission rooms (`mission:{missionId}`) are granted only after a
  server-side ownership check (roadmap: explicit ack event).

## Client behavior

- **Connect:** token-reactive provider connects on login, tears down on logout.
- **Reconnect:** Socket.IO auto-reconnect with exponential backoff + jitter;
  UI shows a live/offline pill.
- **Dedup:** clients render a bounded ring buffer (≤120 events) keyed by
  `type + id/timestamp`; duplicate deliveries collapse.
- **Stale events:** ignored by design — the cache refetch that follows any
  invalidation overwrites stale snapshots.
- **Cleanup:** buffers cap, feed clears on logout, sockets leave rooms on
  disconnect.
