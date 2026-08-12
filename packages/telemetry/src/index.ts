export {
  createLogger,
  type LogLevel,
  type LoggerOptions,
  type StructuredLogger,
} from './logger';
export {
  Metrics,
  startMetricsServer,
  closeServer,
  type MetricsServerOptions,
  type HealthHandle,
} from './metrics';
// Re-exported so consumers can annotate metric handles without depending on
// prom-client's module path resolution.
export type { Counter, Gauge, Histogram } from 'prom-client';
export {
  initTracing,
  runWithTrace,
  withTraceparent,
  getTraceContext,
  startSpan,
  parseTraceparent,
  makeTraceparent,
  newTraceIds,
  headerValue,
  context,
  propagation,
  type TraceIds,
  type TraceSpan,
  type SpanHandle,
} from './trace';
