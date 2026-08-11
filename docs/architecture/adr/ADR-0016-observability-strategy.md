# ADR-0016: Observability strategy — OpenTelemetry + Prometheus/Grafana/Loki

- **Status:** Accepted (roadmap adoption; logging conventions live today)
- **Date:** 2026-08-11
- **Decision makers:** Aevora platform team

## Context

A distributed-ish platform with an economy cannot be operated blind. The choice
of telemetry standard determines lock-in, tooling, and cross-process
correlation.

## Decision

- **OpenTelemetry SDK** in every process (API, workers, realtime) exporting
  traces + metrics to an OTLP collector; **Prometheus** scrapes `/metrics`,
  **Loki** stores structured JSON logs, **Grafana** renders dashboards.
- **Correlation:** `traceId` propagated via headers and event envelopes;
  `correlationId` echoed in API errors and stamped on outbox events;
  `causationId` links consumer output events to their input events.
- **Business truth is separate from telemetry:** the append-only `AuditLog`
  table is the compliance/dispute source; logs are operational.
- Logging conventions (structured, no secrets, service + trace fields) apply
  from today; the OTel SDK instrumentation is the roadmap adoption step.

## Consequences

- Vendor-neutral; swapping backends is a collector config change.
- Cross-process debugging from UI click → API span → worker span → event.
- Operational weight (collector + 3 backends); justified for this class of system.

## Alternatives considered

- Vendor SDKs directly — lock-in.
- Logs-only — cannot debug cross-process latency or SLO burn.
- No observability — unacceptable for an economy platform.
