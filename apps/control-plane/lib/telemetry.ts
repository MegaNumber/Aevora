/**
 * Client telemetry (PROMPT 08) — route performance, API latency/failures,
 * realtime connection failures, and workflow failures, reported to the API's
 * `POST /telemetry/events` endpoint.
 *
 * Privacy boundary: the schema at the API is a strict allowlist
 * (kind/route/durationMs/status/error/timestamp). Tokens, passwords, bodies,
 * and payloads are structurally excluded here — never add them.
 */
import { getToken } from './api';
import type { ClientTelemetryEvent } from './types';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
const FLUSH_INTERVAL_MS = 10_000;
const FLUSH_THRESHOLD = 25;
const TRACEPARENT_KEY = 'aevora_traceparent';

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Session trace root — minted once per browser and carried on every API call
 * (and the realtime handshake) via the W3C `traceparent` header. The API adopts
 * it, the worker adopts the API's trace, so the PROMPT 08 gate holds:
 * Frontend → API → Backend → Event → Worker → Database all share one trace id.
 */
export function getTraceparent(): string {
  if (typeof window === 'undefined') return '';
  const existing = window.localStorage.getItem(TRACEPARENT_KEY);
  if (existing) return existing;
  const traceparent = `00-${randomHex(16)}-${randomHex(8)}-01`;
  window.localStorage.setItem(TRACEPARENT_KEY, traceparent);
  return traceparent;
}

let buffer: ClientTelemetryEvent[] = [];
let timer: ReturnType<typeof setInterval> | null = null;

function flush(): void {
  if (buffer.length === 0) return;
  const events = buffer;
  buffer = [];
  const token = getToken();
  if (!token) return; // no session — drop silently
  void fetch(`${API_URL}/telemetry/events`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ events }),
    keepalive: true,
  }).catch(() => undefined);
}

function push(event: ClientTelemetryEvent): void {
  buffer.push(event);
  if (buffer.length >= FLUSH_THRESHOLD) flush();
  if (!timer) {
    timer = setInterval(flush, FLUSH_INTERVAL_MS);
    timer.unref?.();
  }
}

export const telemetry = {
  api(path: string, durationMs: number, status: number | undefined, error?: string): void {
    push({ kind: 'api', route: path, durationMs, status, error, timestamp: new Date().toISOString() });
  },
  route(route: string, durationMs: number): void {
    push({ kind: 'route', route, durationMs, timestamp: new Date().toISOString() });
  },
  realtime(event: 'connected' | 'disconnected' | 'error', detail?: string): void {
    push({
      kind: 'realtime',
      route: event,
      error: detail ?? (event === 'connected' ? undefined : event),
      timestamp: new Date().toISOString(),
    });
  },
  workflow(name: string, error?: string): void {
    push({ kind: 'workflow', route: name, error, timestamp: new Date().toISOString() });
  },
};
