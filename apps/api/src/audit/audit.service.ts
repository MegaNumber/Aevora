import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { getCorrelationId } from '../common/correlation';
import { auditRecordsTotal } from '../metrics/registry';

export interface AuditInput {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  actorId?: string | null;
  orgId?: string | null;
  /** Override the current request's correlation id (rarely needed). */
  correlationId?: string;
  /** Outcome of the action (PROMPT 08): 'success' | 'failure' | custom. */
  outcome?: string;
  payload?: unknown;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Record an audit log entry. Best-effort by design: audit writes must never
   * take down the request that produced them, so failures are logged only.
   * Audit history is append-only — rows are never updated or deleted.
   */
  async record(input: AuditInput): Promise<void> {
    try {
      const payload = input.payload
        ? (JSON.parse(JSON.stringify(input.payload)) as Prisma.InputJsonValue)
        : undefined;
      await this.prisma.auditLog.create({
        data: {
          eventType: input.eventType,
          aggregateType: input.aggregateType,
          aggregateId: input.aggregateId,
          actorId: input.actorId ?? null,
          orgId: input.orgId ?? null,
          correlationId: input.correlationId ?? getCorrelationId(),
          outcome: input.outcome ?? null,
          payload,
        },
      });
      auditRecordsTotal.inc();
    } catch (error) {
      this.logger.error(
        `Failed to record audit entry ${input.eventType}@${input.aggregateId}: ${(error as Error).message}`,
      );
    }
  }
}
