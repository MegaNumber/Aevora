import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import {
  createLogger,
  headerValue,
  makeTraceparent,
  startSpan,
  withTraceparent,
} from '@aevora/telemetry';
import { HttpExceptionFilter } from './http-exception.filter';
import { runWithCorrelation } from './correlation';
import { securityHeaders } from './security-headers';
import { observeHttp, routeLabel } from '../metrics/registry';

const logger = createLogger('aevora-api');

/**
 * Shared HTTP wiring for the Aevora API: global prefix, JSON body limits,
 * correlation + trace propagation, request metrics/logging, security headers,
 * and the error-contract filter. Used by main.ts (bootstrap) and the
 * integration suites so the app under test can never drift from the real app.
 */
export function configureApp(app: NestExpressApplication): void {
  app.setGlobalPrefix('api/v1');
  // Evidence payloads can legitimately reach ~1MB, so the JSON body limit is
  // raised above the contract's own evidence caps (256KB/item, 1MB total) —
  // otherwise the body parser would reject before our validation can.
  app.useBodyParser('json', { limit: '2mb' });
  app.useGlobalFilters(new HttpExceptionFilter());

  // Every request gets a correlation id (from the header or generated), echoed
  // in the response, and available to services/outbox/audit via ALS. The same
  // middleware adopts or mints a W3C traceparent, exposes the request span to
  // OTel (when configured), records HTTP metrics, and logs one line per request.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const header = req.headers['x-correlation-id'];
    const correlationId = typeof header === 'string' && header.length > 0 ? header : randomUUID();
    res.setHeader('x-correlation-id', correlationId);

    const traceparent =
      headerValue(req.headers, 'traceparent') ?? headerValue(req.headers, 'x-traceparent');
    const startedAt = Date.now();

    withTraceparent(traceparent, () => {
      runWithCorrelation(correlationId, () => {
        const span = startSpan(`HTTP ${req.method} ${routeLabel(req.originalUrl ?? req.url ?? '/')}`, {
          'http.method': req.method,
        });
        // This request's own span ids — not the parent's — for the header/log.
        const trace = span.spanContext();
        // Echo the adopted/generated trace so clients (and realtime) can continue it.
        res.setHeader('traceparent', makeTraceparent(trace));

        let ended = false;
        const endSpan = (error?: Error) => {
          if (ended) return;
          ended = true;
          span.end(error ? { status: 'error', error } : {});
        };

        res.once('finish', () => {
          const durationMs = Date.now() - startedAt;
          const status = res.statusCode;
          span.setAttribute('http.status_code', status);
          endSpan(status >= 500 ? new Error(`HTTP ${status}`) : undefined);
          const path = routeLabel(req.originalUrl ?? req.url ?? '/');
          // Probes poll every few seconds — keep them out of the metrics/logs.
          if (path !== '/api/v1/health') {
            observeHttp(req.originalUrl ?? req.url ?? '/', req.method, status, durationMs);
            logger.info('http.request', {
              method: req.method,
              path,
              status,
              durationMs,
              correlationId,
              traceId: trace.traceId,
              spanId: trace.spanId,
            });
          }
        });
        res.once('close', () => {
          if (!res.writableFinished) {
            endSpan(new Error('response aborted'));
          }
        });

        next();
      });
    });
  });
  app.use(securityHeaders);
}
