# Aevora — Observability Architecture

> **Phase:** PROMPT 08 — Implemented. **Stack:** OpenTelemetry-compatible trace
> context + OTLP export, Prometheus metrics, structured JSON logs (Loki),
> Grafana dashboards, Prometheus alerting (ADR-0016). All configuration lives
> under `infrastructure/observability/`; alerts are documented in
> [alerts.md](alerts.md).

---

## 1. The three pillars + audit

| Pillar | Backend | Frontend |
|---|---|---|
| Logs | Structured JSON to stdout → Loki (promtail) | `POST /telemetry/events` (sanitized) + console |
| Metrics | Prometheus scrape from dedicated ports: API `:9464`, workers `:9465`, realtime `:9466` | Client events → `aevora_frontend_telemetry_events_total` |
| Traces | OTel SDK (W3C traceparent) → OTLP collector → Tempo | `traceparent` echoed by the API; client continues correlation |
| Audit events | `AuditLog` table (append-only, now with `outcome`) | — |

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

## 4. Metrics (implemented)

| Metric | Source | Why |
|---|---|---|
| `aevora_http_requests_total{route,method,status}` | API middleware | SLO error budget |
| `aevora_http_request_duration_seconds{route,method}` | API middleware | latency SLOs |
| `aevora_mission_outcomes_total{status}` | API (completion/cancel) | business health |
| `aevora_worker_job_duration_seconds` / `aevora_worker_jobs_total` | workers | runtime efficiency |
| `aevora_outbox_pending` + relay counters | API poller + fabric relay | lag = stuck events |
| `aevora_realtime_socket_connections` / `_messages_delivered_total` | realtime | capacity planning |
| `aevora_worker_queue_depth` | workers + API pollers | autoscaling signal |
| `aevora_db_up` | API health + poller | database health |
| `aevora_agents_total` / `aevora_agent_trust_avg` | API agents list | agent network health |
| `aevora_audit_records_total` | audit service | compliance activity |
| `aevora_frontend_telemetry_events_total{kind}` | `/telemetry/events` | frontend health |

## 5. Audit events (business observability)

`AuditLog` records who did what, to which aggregate, in which org, with
outcome + correlation. It is the source for compliance views and dispute
resolution (immutable, append-only). Roadmap: expose
`GET /organizations/:orgId/audit` in the Control Plane.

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

## 9. Tooling layout (implemented)

```
Browser ──(x-correlation-id / traceparent + /telemetry/events)──► API
API / workers / realtime  ──OTLP──► otel-collector ──► Tempo (traces)
API :9464 / workers :9465 / realtime :9466 ──scrape──► Prometheus
                                                    ├─ rules ─► Alertmanager
                                                    └─ datasource ─► Grafana
stdout (structured JSON) ──promtail──► Loki ──► Grafana
```

Local dev: `docker compose --profile observability up -d` brings the whole
stack (collector, Prometheus, Alertmanager, Loki, Tempo, Promtail, Grafana on
:3001). Dashboards and alert rules are provisioned from
`infrastructure/observability/`.
