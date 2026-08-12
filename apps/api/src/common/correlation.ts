import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

interface CorrelationContext {
  correlationId: string;
}

const storage = new AsyncLocalStorage<CorrelationContext>();

/** Run a handler inside the correlation context (stamped by the middleware). */
export function runWithCorrelation<T>(correlationId: string, fn: () => T): T {
  return storage.run({ correlationId }, fn);
}

/** Correlation id of the current request, or 'unknown' outside a request. */
export function getCorrelationId(): string {
  return storage.getStore()?.correlationId ?? 'unknown';
}

/** Resolve a correlation id from a request header, generating one when absent. */
export function resolveCorrelationId(headerValue: string | string[] | undefined): string {
  return typeof headerValue === 'string' && headerValue.length > 0
    ? headerValue
    : randomUUID();
}
