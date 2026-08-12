/**
 * NestJS LoggerService adapter over @aevora/telemetry's structured logger.
 * Every Nest log line becomes JSON `{ ts, level, msg, service, traceId,
 * spanId, ... }` in production, so Loki parses API logs uniformly with
 * workers/realtime.
 */
import { createLogger, type StructuredLogger } from '@aevora/telemetry';

export class JsonLogger implements Pick<typeof import('@nestjs/common').Logger, 'log' | 'error' | 'warn' | 'debug' | 'verbose'> {
  private readonly logger: StructuredLogger;

  constructor(service = 'aevora-api') {
    this.logger = createLogger(service);
  }

  log(message: unknown, context?: string): void {
    this.logger.info(this.render(message), this.scope(context));
  }
  error(message: unknown, stackOrContext?: unknown, context?: string): void {
    const ctx = typeof stackOrContext === 'string' ? stackOrContext : context;
    const stack = typeof stackOrContext === 'string' ? undefined : stackOrContext;
    this.logger.error(this.render(message), { ...this.scope(ctx), ...(stack ? { stack: String(stack) } : {}) });
  }
  warn(message: unknown, context?: string): void {
    this.logger.warn(this.render(message), this.scope(context));
  }
  debug(message: unknown, context?: string): void {
    this.logger.debug(this.render(message), this.scope(context));
  }
  verbose(message: unknown, context?: string): void {
    this.logger.debug(this.render(message), this.scope(context));
  }

  private render(message: unknown): string {
    return typeof message === 'string' ? message : JSON.stringify(message);
  }

  private scope(context?: string): { context?: string } {
    return context ? { context } : {};
  }
}
