/**
 * Prometheus metrics — one shared registry per process, exposed on a dedicated
 * `/metrics` port (API 9464, workers 9465, realtime 9466) so Prometheus scrapes
 * without touching authenticated surfaces. The same HTTP server also serves
 * `/health` for processes that have no other HTTP surface (workers).
 */
import { createServer, type Server } from 'node:http';
import { Counter, Gauge, Histogram, Registry } from 'prom-client';

export class Metrics {
  readonly registry = new Registry();

  constructor(private readonly defaultLabels: Record<string, string> = {}) {
    this.registry.setDefaultLabels(defaultLabels);
  }

  counter(name: string, help: string, labels: string[] = []): Counter<string> {
    return new Counter({ name, help, labelNames: labels, registers: [this.registry] });
  }

  gauge(name: string, help: string, labels: string[] = []): Gauge<string> {
    return new Gauge({ name, help, labelNames: labels, registers: [this.registry] });
  }

  histogram(name: string, help: string, labels: string[] = [], buckets?: number[]): Histogram<string> {
    return new Histogram({
      name,
      help,
      labelNames: labels,
      buckets: buckets ?? [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [this.registry],
    });
  }

  /** Prometheus text exposition format (for tests or custom servers). */
  async render(): Promise<string> {
    return this.registry.metrics();
  }

  /** Snapshot metric names for introspection/tests. */
  async names(): Promise<string[]> {
    const metrics = await this.registry.getMetricsAsJSON();
    return metrics.map((m) => m.name);
  }
}

export interface MetricsServerOptions {
  port: number;
  /** Health callback returning a status string; defaults to 'ok'. */
  health?: () => Promise<{ status: string; [key: string]: unknown }> | { status: string; [key: string]: unknown };
  metrics: Metrics;
}

export interface HealthHandle {
  server: Server;
  /** Set the current health status (e.g. flipped by connectivity checks). */
  setStatus(status: string): void;
}

/** Start a tiny HTTP server exposing `/metrics` (Prometheus) and `/health`. */
export function startMetricsServer(options: MetricsServerOptions): HealthHandle {
  let status = 'ok';
  const server = createServer(async (req, res) => {
    const url = req.url ?? '/';
    try {
      if (url === '/metrics' || url === '/metrics/') {
        const body = await options.metrics.render();
        res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' });
        res.end(body);
        return;
      }
      if (url === '/health' || url === '/health/') {
        const body = options.health ? await options.health() : { status };
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ...body, uptime: process.uptime() }));
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    } catch (error) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: (error as Error).message }));
    }
  });

  server.listen(options.port, () => {
    console.log(`[telemetry] metrics+health on :${options.port}`);
  });
  server.on('error', (error) => {
    console.error(`[telemetry] metrics server error: ${(error as Error).message}`);
  });

  return {
    server,
    setStatus: (next) => {
      status = next;
    },
  };
}

export function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}
