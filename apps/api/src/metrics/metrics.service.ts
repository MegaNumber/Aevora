import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { closeServer, startMetricsServer } from '@aevora/telemetry';
import type { Server } from 'node:http';
import { env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { dbUp, outboxPending, queueDepth, metrics } from './registry';

const QUEUE_NAMES = ['aevora-mission-execution'] as const;

/**
 * Owns the standalone Prometheus + health HTTP server (default :9464) and the
 * interval pollers for queue depth, outbox backlog, and DB connectivity.
 * Disabled in tests (METRICS_PORT not bound) so suites never fight over ports.
 */
@Injectable()
export class MetricsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MetricsService.name);
  private server: Server | null = null;
  private pollers: NodeJS.Timeout[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
  ) {}

  onModuleInit(): void {
    if (env.NODE_ENV === 'test') return;
    const handle = startMetricsServer({
      port: env.METRICS_PORT,
      metrics,
      health: async () => {
        const db = await this.prisma.$queryRaw`SELECT 1`.then(
          () => true,
          () => false,
        );
        return { status: db ? 'ok' : 'degraded', db: db ? 'up' : 'down' };
      },
    });
    this.server = handle.server;

    // DB connectivity gauge.
    this.pollers.push(
      setInterval(() => {
        void this.prisma
          .$queryRaw`SELECT 1`
          .then(() => dbUp.set(1))
          .catch(() => dbUp.set(0));
      }, 15_000),
    );

    // Queue depth (autoscaling signal for workers).
    this.pollers.push(
      setInterval(() => {
        void Promise.all(
          QUEUE_NAMES.map(async (name) => {
            const counts = await this.queue.getQueue(name).getJobCounts('waiting', 'active', 'delayed');
            queueDepth.set({ queue: name }, (counts.waiting ?? 0) + (counts.active ?? 0) + (counts.delayed ?? 0));
          }),
        ).catch(() => undefined);
      }, 10_000),
    );

    // Outbox backlog (stuck events = money/event risk).
    this.pollers.push(
      setInterval(() => {
        void this.prisma.outboxEvent
          .count({ where: { status: 'PENDING' } })
          .then((count) => outboxPending.set(count))
          .catch(() => undefined);
      }, 5_000),
    );
  }

  async onModuleDestroy(): Promise<void> {
    for (const timer of this.pollers) clearInterval(timer);
    this.pollers = [];
    if (this.server) await closeServer(this.server);
  }
}
