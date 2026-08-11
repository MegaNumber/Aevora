import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';
import { env } from '../config/env';
import type { EventEnvelope } from '@aevora/events';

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
  private readonly logger = new Logger(FabricService.name);
  private redis: Redis | null = null;
  private relayTimer: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    this.redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: true });
    this.redis.on('error', (error) =>
      this.logger.error(`Redis error: ${(error as Error).message}`),
    );
    void this.redis.connect().catch((error) => {
      this.logger.warn(`Redis connection failed (${(error as Error).message}) — retrying in background`);
      void this.retryRedis();
    });

    // Relay pending outbox rows to the event stream on an interval.
    this.relayTimer = setInterval(() => {
      void this.relayOutbox().catch((error) =>
        this.logger.error(`Outbox relay failed: ${(error as Error).message}`),
      );
    }, 2000);
    this.relayTimer.unref?.();
  }

  onModuleDestroy(): void {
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
    if (!this.redis || this.redis.status !== 'ready') return;
    try {
      // Stamp the timestamp so producers satisfy the realtime message contract.
      await this.redis.publish(
        env.REALTIME_CHANNEL,
        JSON.stringify({ ...event, timestamp: new Date().toISOString() }),
      );
    } catch (error) {
      this.logger.error(`Realtime publish failed: ${(error as Error).message}`);
    }
  }

  /** Push PENDING outbox rows onto the event stream (XADD) and mark them published. */
  async relayOutbox(): Promise<number> {
    if (!this.redis || this.redis.status !== 'ready') return 0;
    const pending = await this.prisma.outboxEvent.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    if (pending.length === 0) return 0;

    const now = new Date();
    for (const row of pending) {
      const envelope: EventEnvelope = {
        id: row.id,
        type: row.eventType,
        schemaVersion: 1,
        aggregateType: row.aggregateType,
        aggregateId: row.aggregateId,
        producer: 'aevora.api',
        correlationId: null,
        causationId: null,
        actorId: row.actorId,
        orgId: row.orgId,
        timestamp: row.createdAt.toISOString(),
        payload: row.payload,
      };
      await this.redis.xadd(env.STREAM_NAME, '*', 'event', JSON.stringify(envelope));
      await this.prisma.outboxEvent.update({
        where: { id: row.id },
        data: { status: 'PUBLISHED', publishedAt: now },
      });
    }
    return pending.length;
  }
}
