import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private healthy = false;

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
      this.healthy = true;
      this.logger.log('Connected to PostgreSQL');
    } catch (error) {
      // Do not crash the boot: the health endpoint can report the DB as down
      // and the outbox relay will skip publishing until it recovers.
      this.healthy = false;
      this.logger.error(
        `PostgreSQL connection failed at boot (${(error as Error).message}). Retrying in background.`,
      );
      void this.retryConnect();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  isHealthy(): boolean {
    return this.healthy;
  }

  private async retryConnect(): Promise<void> {
    const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    while (!this.healthy) {
      await delay(3000);
      try {
        await this.$connect();
        this.healthy = true;
        this.logger.log('Reconnected to PostgreSQL');
      } catch {
        // keep retrying
      }
    }
  }
}
