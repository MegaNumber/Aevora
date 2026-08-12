# Aevora — Alerting Reference

Rules live in `infrastructure/observability/prometheus/rules/alerts.yml` and
are evaluated by Prometheus; Alertmanager routes them. Every alert has a
threshold, severity, owner, and remediation — the table below is the human
reference. Rule files are versioned with the code, so alert changes ride
deploys (no config drift).

| Alert | Threshold | Severity | Owner | Remediation |
|---|---|---|---|---|
| `AevoraApi5xxRateHigh` | 5xx > 1% of requests per route over 5m | critical | platform | Inspect API logs via the route's `traceId`; check recent deploys, DB/Redis connectivity. |
| `AevoraApiP95LatencyHigh` | p95 latency > 2s per route over 10m | warning | platform | Profile the hot route; check queue depth, DB query plans, Redis latency. |
| `AevoraOutboxBacklog` | `aevora_outbox_pending` > 50 for 5m | critical | platform | Events drive settlement/trust. Check Redis and the relay loop; stalled events freeze money movement. |
| `AevoraOutboxRelayFailures` | > 10 relay failures in 10m | warning | platform | Inspect fabric logs for row-level XADD/claim errors. |
| `AevoraWorkerFailureRateHigh` | job failure rate > 25% over 10m | warning | execution | Check worker logs, internal API health, Redis; tune concurrency/limiter. |
| `AevoraQueueDepthHigh` | `aevora_worker_queue_depth` > 50 for 10m | warning | execution | Scale workers (HPA/KEDA on queue depth) or investigate a stuck consumer. |
| `AevoraDatabaseDown` | `aevora_db_up == 0` for 1m | critical | platform | Check Postgres health, pool saturation, credential rotation. |
| `AevoraRealtimeConnectionsZero` | 0 sockets for 15m | warning | platform | Check the Control Plane is online and clients reach the gateway. |
| `AevoraMissionFailureRateHigh` | mission FAILED > 50% of outcomes over 1h | warning | execution | Business-health signal; inspect worker logs, objectives, escrow policy limits. |

## Routing

- `critical` → page (PagerDuty/Opsgenie — wire the receiver in
  `alertmanager.yml`), `warning` → Slack/dashboard.
- Grouping: by `alertname` + `severity`; 4h repeat interval.

## Anti-noise rules

- Thresholds include a `for:` duration so blips don't page.
- Latency uses p95, not p99, to avoid single-slow-request noise.
- Mission failure rate requires sustained 30m observation.
- No alert fires on a single failed request; only sustained ratios/levels.

## Operational Runbook (PROMPT 08 gate)

A simulated failure is traced as:

1. **Frontend** — client telemetry (`aevora_frontend_telemetry_events_total`,
   `api` events with `route`/`status`/`durationMs`).
2. **API** — `http.request` log line with `correlationId` + `traceId`.
3. **Backend** — service logs and outbox/audit records carry the same ids.
4. **Event** — outbox rows stamp `correlationId`; relay failures surface in
   `aevora_outbox_relay_failures_total`.
5. **Worker** — job logs adopt the trace via `traceparent` in the job payload.
6. **Database** — `aevora_db_up` and audit writes complete the chain.

Grafana (provisioned): **Prometheus** (metrics), **Loki** (logs by
`trace_id`), **Tempo** (traces, linked to logs via
`tracesToLogs`).
