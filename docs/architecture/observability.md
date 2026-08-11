# Aevora — Observability Architecture

> **Phase:** PROMPT 02 — Observability target. **Decision:** OpenTelemetry-compatible
> instrumentation; Prometheus metrics, structured logs (Loki), Grafana
> dashboards (ADR-0016).

---

## 1. The three pillars + audit

| Pillar | Backend | Frontend |
|---|---|---|
| Logs | Structured JSON to stdout → Loki | Console + Web Vitals to analytics (roadmap) |
| Metrics | Prometheus `/metrics` (OTel SDK) | RUM metrics (roadmap) |
| Traces | OTel SDK → OTLP collector → Tempo/Jaeger | Traces for realtime + data fetches (roadmap) |
| Audit events | `AuditLog` table (business truth) | — |

## 2. Correlation model

- **`traceId`** spans every request: API → outbox relay → workers → realtime
  delivery (OTel context propagation via headers + event envelopes).
- **`correlationId`** rides request headers (`x-correlation-id`), is echoed in
  every API error response, and is stamped on outbox events (see
  `docs/contracts/events.md`). Client generates one per user action; it binds a
  UI click to the backend spans and the resulting domain events.
- **`causationId`** links a consumer's output events back to the input event
  that caused them — the event-log equivalent of parent spans.

## 3. Logging

- Structured JSON (NestJS custom logger or pino): `{ ts, level, msg, traceId,
  service, ...fields }`.
- Never log secrets, tokens, or evidence payloads; PII minimized.
- Audit is separate from logs (business append-only table, §5).

## 4. Metrics (initial set)

| Metric | Source | Why |
|---|---|---|
| `http_requests_total{route,status}` | API | SLO error budget |
| `http_request_duration_seconds` | API | latency SLOs |
| `mission_outcomes_total{status}` | API | business health |
| `mission_execution_duration_seconds` | workers | runtime efficiency |
| `outbox_pending` | API fabric relay | lag = stuck events |
| `stream_lag` (redis) | relay vs stream | consumer health |
| `socket_connections` | realtime | capacity planning |
| `queue_depth` | workers (BullMQ) | autoscaling signal |

## 5. Audit events (business observability)

`AuditLog` records who did what, to which aggregate, in which org. It is the
source for compliance views and dispute resolution (immutable, append-only).
Roadmap: expose `GET /organizations/:orgId/audit` in the Control Plane.

## 6. Alerting

- Prometheus Alertmanager rules: high error rate (5xx ≥ 1% over 5m), p95
  latency breach, outbox backlog, worker failure rate, disk/CPU saturation.
- Pager paths: critical → page; warning → dashboard/slack.

## 7. Dashboards

- **Platform overview:** requests, errors, latency, SLO burn.
- **Mission flow:** created → running → succeeded/failed funnel; escrow balance;
  settlement lag.
- **Realtime:** connections, msg/s, delivery lag.
- **Economy:** ledger volume by kind, refund rate, dispute rate (roadmap).

## 8. Frontend telemetry

- Web Vitals (LCP, INP, CLS) reported to the metrics backend.
- Real-time connection state (`live/offline` pill already in the UI) logged as
  an event; reconnect churn surfaced as a metric.

## 9. Tooling layout

```
API / workers / realtime  ──OTel SDK──►  OTLP collector
                                                ├──► Prometheus (metrics)
                                                ├──► Loki (logs)
                                                └──► Tempo/Jaeger (traces)
                                                       └──► Grafana
```

Local dev: optional collector via `docker-compose` overlay; CI publishes
coverage and lint results to the dashboard (roadmap).
