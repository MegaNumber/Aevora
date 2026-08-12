/**
 * Structured logger — one JSON object per line, shared by API, workers, and
 * realtime so Loki (or any log pipeline) parses them uniformly.
 *
 * Fields: `ts` (ISO), `level`, `msg`, `service`, `traceId`, `spanId`, plus
 * arbitrary caller fields. Secrets policy: callers must never pass tokens,
 * passwords, or evidence payloads as fields — audit events carry the business
 * truth, logs carry operations.
 */
import { getTraceContext } from './trace';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LoggerOptions {
  service: string;
  /** `json` (default in production) emits one JSON object per line. */
  format?: 'json' | 'pretty';
}

interface LogFields {
  [key: string]: unknown;
}

class StructuredLogger {
  private readonly service: string;
  private readonly format: 'json' | 'pretty';

  constructor(options: LoggerOptions) {
    this.service = options.service;
    const defaultFormat = process.env.NODE_ENV === 'production' ? 'json' : 'pretty';
    this.format = options.format ?? (process.env.LOG_FORMAT as 'json' | 'pretty' | undefined) ?? defaultFormat;
  }

  debug(msg: string, fields: LogFields = {}): void {
    this.write('debug', msg, fields);
  }
  info(msg: string, fields: LogFields = {}): void {
    this.write('info', msg, fields);
  }
  warn(msg: string, fields: LogFields = {}): void {
    this.write('warn', msg, fields);
  }
  error(msg: string, fields: LogFields = {}): void {
    this.write('error', msg, fields);
  }

  child(scope: string): StructuredLogger {
    return new StructuredLogger({ service: `${this.service}:${scope}`, format: this.format });
  }

  private write(level: LogLevel, msg: string, fields: LogFields): void {
    const { traceId, spanId } = getTraceContext();
    const record = {
      ts: new Date().toISOString(),
      level,
      msg,
      service: this.service,
      traceId,
      spanId,
      ...fields,
    };
    if (this.format === 'pretty') {
      const fieldText = Object.keys(fields).length > 0 ? ` ${JSON.stringify(fields)}` : '';
      console[level === 'debug' ? 'log' : level](`[${record.service}] ${level.toUpperCase()} ${msg}${fieldText}`);
    } else {
      console[level === 'debug' ? 'log' : level](JSON.stringify(record));
    }
  }
}

export function createLogger(service: string): StructuredLogger {
  return new StructuredLogger({ service });
}

export type { StructuredLogger };
