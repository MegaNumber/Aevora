/**
 * OTel-compatible trace context.
 *
 * Every process (API, workers, realtime) propagates a W3C `traceparent`
 * (`00-<traceId>-<spanId>-<flags>`). Trace ids are minted at the edge
 * (browser/API) and ride request headers, queue job payloads, and event
 * envelopes so a single failure can be followed end-to-end.
 *
 * Log correlation: each execution context (an HTTP request, a worker job, a
 * relay tick) runs inside `runWithTrace(...)`, so every structured log line
 * carries the same `traceId`/`spanId`. `startSpan()` additionally creates real
 * OpenTelemetry spans when `initTracing()` registered a provider — in no-op
 * mode it returns a harmless handle so the same code runs everywhere.
 */
import {
  context,
  propagation,
  SpanStatusCode,
  trace as otelTrace,
  type Attributes,
  type Span,
  type Tracer,
} from '@opentelemetry/api';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { isSpanContextValid } from '@opentelemetry/api';

const TRACE_VERSION = '00';
const TRACE_ID_BYTES = 16;
const SPAN_ID_BYTES = 8;

export interface TraceIds {
  traceId: string;
  spanId: string;
  traceparent: string;
}

export interface TraceSpan {
  traceId: string;
  spanId: string;
}

interface TraceStore {
  ids: TraceSpan;
}

const storage = new AsyncLocalStorage<TraceStore>();
let tracer: Tracer = otelTrace.getTracer('aevora', '0.1.0');
let initialized = false;

function randomHex(bytes: number): string {
  return randomBytes(bytes).toString('hex');
}

/** Parse a W3C traceparent header into trace/span ids, or null when malformed. */
export function parseTraceparent(header: string | undefined | null): TraceSpan | null {
  if (!header) return null;
  const parts = header.trim().split('-');
  if (parts.length !== 4 || parts[0] !== TRACE_VERSION) return null;
  const [, traceId, spanId] = parts;
  if (!/^[0-9a-f]{32}$/.test(traceId)) return null;
  if (!/^[0-9a-f]{16}$/.test(spanId)) return null;
  return { traceId, spanId };
}

export function makeTraceparent(ids: TraceSpan): string {
  return `${TRACE_VERSION}-${ids.traceId}-${ids.spanId}-01`;
}

export function newTraceIds(): TraceIds {
  const ids: TraceSpan = {
    traceId: randomHex(TRACE_ID_BYTES),
    spanId: randomHex(SPAN_ID_BYTES),
  };
  return { ...ids, traceparent: makeTraceparent(ids) };
}

/**
 * Initialize the OpenTelemetry tracer provider. Call once per process, at
 * startup, before any request is handled. No-op unless an OTLP endpoint is
 * configured.
 */
export function initTracing(options: { serviceName: string; otlpEndpoint?: string }): void {
  if (initialized) return;
  initialized = true;
  if (!options.otlpEndpoint) return;

  const provider = new NodeTracerProvider({
    // OTel 2.x: resource is built via resourceFromAttributes(), and span
    // processors are passed in the constructor (addSpanProcessor was removed).
    resource: resourceFromAttributes({ 'service.name': options.serviceName }),
    spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url: `${options.otlpEndpoint}/v1/traces` }))],
  });
  provider.register();
  tracer = provider.getTracer(options.serviceName, '0.1.0');
}

/** Run `fn` with the given trace ids visible to getTraceContext(). */
export function runWithTrace<T>(trace: TraceSpan | null | undefined, fn: () => T): T {
  const ids = trace ?? { traceId: 'unknown', spanId: 'unknown' };
  return storage.run({ ids }, fn);
}

/**
 * Run `fn` inside an OTel root context built from an incoming `traceparent`
 * (when the provider is registered). This is how the API, relay, and workers
 * adopt an upstream trace so their spans become children of the originating
 * request. The ALS store is set too, so log correlation works even without an
 * OTel backend.
 */
export function withTraceparent<T>(traceparent: string | null | undefined, fn: () => T): T {
  const parsed = parseTraceparent(traceparent);
  const rootContext = propagation.extract(context.active(), { traceparent: traceparent ?? undefined });
  return context.with(rootContext, () =>
    storage.run({ ids: parsed ?? newTraceIds() }, fn),
  );
}

/**
 * Trace ids of the current execution context (for log correlation). Prefers
 * the active OpenTelemetry span (valid when a provider is registered and the
 * caller runs inside `withTraceparent`/request context); falls back to the ALS
 * store, then to `unknown`.
 */
export function getTraceContext(): TraceSpan {
  const activeSpan = otelTrace.getSpan(context.active());
  const spanContext = activeSpan?.spanContext();
  if (spanContext && isSpanContextValid(spanContext)) {
    return { traceId: spanContext.traceId, spanId: spanContext.spanId };
  }
  return storage.getStore()?.ids ?? { traceId: 'unknown', spanId: 'unknown' };
}

export interface SpanHandle {
  spanId: string;
  /**
   * The real span's trace/span ids (OTel span context when a provider is
   * registered, else the ambient context ids). Use this — not getTraceContext()
   * — for headers/log lines that must name THIS span.
   */
  spanContext(): TraceSpan;
  /** End the span; optionally record an error/status. */
  end(attrs?: { status?: 'ok' | 'error'; error?: unknown }): void;
  /** Attach a key/value to the live span. */
  setAttribute(key: string, value: Attributes[string] | undefined): void;
}

/**
 * Start a named span. Callers must call `end()` when the work finishes. When
 * no OTel provider is registered this is a lightweight no-op (the span ids
 * come from the ambient trace context so correlation still works).
 */
export function startSpan(name: string, attributes: Attributes = {}): SpanHandle {
  const otelSpan: Span = tracer.startSpan(name, { attributes });
  // The ambient trace (adopted from an upstream traceparent or minted by the
  // edge). The span itself gets its OWN id — the response header must name this
  // span, not the parent's, or downstream hops can't attribute the child.
  const ambient = storage.getStore()?.ids ?? { traceId: 'unknown', spanId: 'unknown' };
  const handle: SpanHandle = {
    spanId: randomHex(SPAN_ID_BYTES),
    spanContext: () => ({ traceId: ambient.traceId, spanId: handle.spanId }),
    end: () => undefined,
    setAttribute: () => undefined,
  };
  handle.setAttribute = (key, value) => {
    if (value !== undefined) otelSpan.setAttribute(key, value);
  };
  handle.spanContext = () => {
    const sc = otelSpan.spanContext();
    if (isSpanContextValid(sc)) return { traceId: sc.traceId, spanId: sc.spanId };
    // No provider: trace stays continuous (ambient traceId) but this span has
    // its own spanId — correct parent/child semantics without an OTel backend.
    return { traceId: ambient.traceId, spanId: handle.spanId };
  };
  handle.end = ({ status, error } = {}) => {
    if (error instanceof Error) {
      otelSpan.recordException(error);
      otelSpan.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
    } else if (status === 'error') {
      otelSpan.setStatus({ code: SpanStatusCode.ERROR });
    }
    otelSpan.end();
  };
  return handle;
}

/** Read a (possibly multi-valued) header from a plain header bag. */
export function headerValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const value = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

export { context, propagation };
