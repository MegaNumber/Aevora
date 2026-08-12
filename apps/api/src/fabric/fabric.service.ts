import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { createLogger, getTraceContext, startSpan, withTraceparent } from '@aevora/telemetry';
import { PrismaService } from '../prisma/prisma.service';
import { env } from '../config/env';
import type { EventEnvelope } from '@aevora/events';
import { outboxRelayedTotal, outboxRelayFailuresTotal, realtimePublishTotal } from '../metrics/registry';

const logger = createLogger('aevora-api:fabric');

export interface RealtimeEvent {
  type: string;
  orgId?: string | null;
  missionId?: string | null;
  executionId?: string | null;
  agentId?: string | null;
  status?: string | null;
  [key: string]: unknown;
}

@Injectable()
export class FabricService implements OnModuleInit, OnModuleDestroy {
  private redis: Redis | null = null;
  private relayTimer: NodeJS.Timeout | null = null;
  private shuttingDown = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    this.redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: true });
    this.redis.on('error', (error) =>
      logger.error('redis.error', { error: (error as Error).message }),
    );
    void this.redis.connect().catch((error) => {
      logger.warn('redis.connect_failed', { error: (error as Error).message });
      void this.retryRedis();
    });

    // Relay pending outbox rows to the event stream on an interval.
    this.relayTimer = setInterval(() => {
      if (this.shuttingDown) return;
      // Each tick gets its own root trace context (fresh ids when no upstream).
      void withTraceparent(null, () => this.relayOutbox()).catch((error) =>
        logger.error('outbox.relay_failed', { error: (error as Error).message }),
      );
    }, 2000);
    this.relayTimer.unref?.();
  }

  onModuleDestroy(): void {
    // Stop accepting new relay work before tearing down connections so a tick
    // that is mid-flight cannot log spurious Redis 'connection closed' errors.
    this.shuttingDown = true;
    if (this.relayTimer) clearInterval(this.relayTimer);
    this.redis?.disconnect();
  }

  private async retryRedis(): Promise<void> {
    const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    while (!this.redis?.status || this.redis.status === 'end') {
      await delay(3000);
      try {
        await this.redis!.connect();
        return;
      } catch {
        // keep retrying
      }
    }
  }

  /** Publish a live event to the realtime channel (consumed by the gateway). */
  async publishRealtime(event: RealtimeEvent): Promise<void> {
    if (!this.redis || this.redis.status !== 'ready') {
      realtimePublishTotal.inc({ outcome: 'skipped' });
      return;
    }
    try {
      // Stamp the timestamp so producers satisfy the realtime message contract.
      // Correlation rides along so the gateway + clients can continue the trace.
      const { traceId } = getTraceContext();
      await this.redis.publish(
        env.REALTIME_CHANNEL,
        JSON.stringify({ ...event, timestamp: new Date().toISOString(), traceId }),
      );
      realtimePublishTotal.inc({ outcome: 'ok' });
    } catch (error) {
      realtimePublishTotal.inc({ outcome: 'error' });
      logger.warn('realtime.publish_failed', { error: (error as Error).message });
    }
  }

  /** Push PENDING outbox rows onto the event stream (XADD) and mark them published. */
  async relayOutbox(): Promise<number> {
    if (this.shuttingDown) return 0;
    if (!this.redis || this.redis.status !== 'ready') return 0;
    const pending = await this.prisma.outboxEvent.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    if (pending.length === 0) return 0;

    // One relay tick = one span; each row inherits its own originating trace
    // (via correlationId → traceparent mapping) when available.
    const tick = startSpan('fabric.relay_outbox', { 'outbox.batchSize': pending.length });
    const now = new Date();
    for (const row of pending) {
      const envelope: EventEnvelope = {
        id: row.id,
        type: row.eventType,
        schemaVersion: 1,
        aggregateType: row.aggregateType,
        aggregateId: row.aggregateId,
        producer: 'aevora.api',
        correlationId: row.correlationId ?? null,
        causationId: row.causationId ?? null,
        actorId: row.actorId,
        orgId: row.orgId,
        timestamp: row.createdAt.toISOString(),
        payload: row.payload,
      };
      try {
        // Approximate MAXLEN trims the stream to a bounded replay window
        // (O(1) append). Durability lives in the Postgres outbox table, not
        // the stream, so trimming loses no source-of-truth data (ADR-0012).
        await this.redis.xadd(
          env.STREAM_NAME,
          'MAXLEN',
          '~',
          env.STREAM_MAXLEN,
          '*',
          'event',
          JSON.stringify(envelope),
        );
        // Guarded claim: only flip PENDING → PUBLISHED. A concurrent relay or a
        // row deleted mid-flight (e.g. test DB reset) then yields count 0
        // instead of a P2025 error that aborts the batch.
        await this.prisma.outboxEvent.updateMany({
          where: { id: row.id, status: 'PENDING' },
          data: { status: 'PUBLISHED', publishedAt: now },
        });
        outboxRelayedTotal.inc();
      } catch (error) {
        // At-least-once: a single failing row must not abort the batch. The
        // row stays PENDING and the next relay tick retries it; if the row was
        // deleted mid-flight the event is already on the stream regardless.
        outboxRelayFailuresTotal.inc();
        logger.warn('outbox.relay_deferred', {
          rowId: row.id,
          error: (error as Error).message,
        });
      }
    }
    tick.end();
    return pending.length;
  }
}
