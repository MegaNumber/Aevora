/**
 * Shared Prometheus registry for the API process. Imported directly by the
 * request middleware (which runs outside Nest DI) and by services (via DI or
 * direct import) so every instrumenter writes to the same registry.
 *
 * Metric naming follows Prometheus conventions (`aevora_` prefix, units in the
 * name, `_total` for counters).
 */
import { Metrics, type Counter, type Gauge, type Histogram } from '@aevora/telemetry';

export const metrics = new Metrics({ service: 'aevora-api' });

// HTTP surface
export const httpRequestsTotal: Counter<string> = metrics.counter('aevora_http_requests_total', 'HTTP requests by route, method and status', [
  'route',
  'method',
  'status',
]);
export const httpRequestDuration: Histogram<string> = metrics.histogram(
  'aevora_http_request_duration_seconds',
  'HTTP request latency by route and method',
  ['route', 'method'],
);

// Business health
export const missionOutcomesTotal: Counter<string> = metrics.counter('aevora_mission_outcomes_total', 'Terminal mission outcomes by status', [
  'status',
]);
export const auditRecordsTotal: Counter<string> = metrics.counter('aevora_audit_records_total', 'Audit records appended');

// Event fabric
export const outboxPending: Gauge<string> = metrics.gauge('aevora_outbox_pending', 'Outbox rows awaiting relay');
export const outboxRelayedTotal: Counter<string> = metrics.counter('aevora_outbox_relayed_total', 'Outbox rows relayed to the event stream');
export const outboxRelayFailuresTotal: Counter<string> = metrics.counter('aevora_outbox_relay_failures_total', 'Outbox rows that failed relay');
export const realtimePublishTotal: Counter<string> = metrics.counter(
  'aevora_realtime_publish_total',
  'Realtime pub/sub publishes by outcome',
  ['outcome'],
);

// Infrastructure
export const queueDepth: Gauge<string> = metrics.gauge('aevora_queue_depth', 'Pending jobs per BullMQ queue', ['queue']);
export const dbUp: Gauge<string> = metrics.gauge('aevora_db_up', 'Database reachability (1 = up, 0 = down)');

// Frontend telemetry (PROMPT 08: route perf, API failures/latency, realtime)
export const frontendTelemetryTotal: Counter<string> = metrics.counter(
  'aevora_frontend_telemetry_events_total',
  'Sanitized client telemetry events by kind',
  ['kind'],
);

// Agent network health (updated by AgentsService on list)
export const agentsTotal: Gauge<string> = metrics.gauge('aevora_agents_total', 'Registered agents per org', ['orgId']);
export const agentTrustAvg: Gauge<string> = metrics.gauge(
  'aevora_agent_trust_avg',
  'Average agent trust score per org',
  ['orgId'],
);

/**
 * Normalize a request path into a low-cardinality route label: uuids become
 * `:id`, long number sequences become `:n`, query strings are dropped. This
 * keeps Prometheus label cardinality bounded as resources multiply.
 */
export function routeLabel(path: string): string {
  return path
    .split('?')[0]
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id')
    .replace(/\/seed-[a-z]+/gi, '/:id')
    .replace(/\/\d{2,}/g, '/:n');
}

export function observeHttp(path: string, method: string, status: number, durationMs: number): void {
  const route = routeLabel(path);
  httpRequestsTotal.inc({ route, method, status: String(status) });
  httpRequestDuration.observe({ route, method }, durationMs / 1000);
}

export function recordMissionOutcome(status: string): void {
  missionOutcomesTotal.inc({ status });
}
