import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import {
  MISSION_EXECUTION_JOB,
  QUEUES,
  defaultJobOptions,
  type MissionExecutionJobData,
} from '@aevora/queue';
import { TRUST_DELTA_FAILURE, TRUST_DELTA_SUCCESS, applyTrustDelta, idempotencyKey } from '@aevora/domain';
import type {
  CreateMissionInput,
  InternalExecutionCompleteInput,
  InternalExecutionProgressInput,
  MissionQuery,
} from '@aevora/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FabricService } from '../fabric/fabric.service';
import { QueueService } from '../queue/queue.service';
import { OrgsService } from '../orgs/orgs.service';
import { isUniqueConstraintError } from '../common/prisma-error';

const DEFAULT_STEPS = [
  'Analyze the mission objective',
  'Design the execution plan',
  'Execute primary work',
  'Verify outputs and gather evidence',
  'Compile the final report',
];

function truncate(value: string, length: number): string {
  return value.length > length ? `${value.slice(0, length)}…` : value;
}

@Injectable()
export class MissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly fabric: FabricService,
    private readonly queue: QueueService,
    private readonly orgs: OrgsService,
  ) {}

  async createMission(userId: string, orgId: string, input: CreateMissionInput) {
    await this.orgs.assertMembership(userId, orgId);

    const agent = await this.prisma.agent.findFirst({ where: { id: input.agentId, orgId } });
    if (!agent) throw new NotFoundException('Agent not found in this organization');
    if (agent.status !== 'AVAILABLE') {
      throw new ConflictException(`Agent is ${agent.status.toLowerCase()} and cannot accept missions`);
    }

    const workspace = await this.prisma.workspace.findFirst({
      where: { id: input.workspaceId, orgId },
    });
    if (!workspace) throw new NotFoundException('Workspace not found in this organization');

    const escrowAmount = input.escrowAmount.toFixed(2);
    const steps = [truncate(input.objective, 90), ...DEFAULT_STEPS.slice(1)];

    const { mission, execution } = await this.prisma.$transaction(async (tx) => {
      const created = await tx.mission.create({
        data: {
          orgId,
          workspaceId: workspace.id,
          title: input.title,
          objective: input.objective,
          agentId: agent.id,
          escrowAmount,
          status: 'PENDING',
        },
      });
      const exec = await tx.execution.create({ data: { missionId: created.id } });

      // Escrow funds are committed atomically with the mission — no mission
      // exists without a matching escrow entry.
      await tx.ledgerEntry.create({
        data: {
          orgId,
          missionId: created.id,
          kind: 'ESCROW',
          amount: escrowAmount,
          idempotencyKey: idempotencyKey('ESCROW', created.id),
          status: 'COMMITTED',
        },
      });
      await tx.agent.update({ where: { id: agent.id }, data: { status: 'BUSY' } });

      // Transactional outbox: the event is persisted with the domain change,
      // then relayed to the event stream by FabricService.
      await tx.outboxEvent.create({
        data: {
          eventType: 'mission.created',
          aggregateType: 'Mission',
          aggregateId: created.id,
          actorId: userId,
          orgId,
          payload: {
            missionId: created.id,
            orgId,
            workspaceId: workspace.id,
            agentId: agent.id,
            title: input.title,
            objective: input.objective,
            escrowAmount,
          },
        },
      });
      return { mission: created, execution: exec };
    });

    await this.audit.record({
      eventType: 'mission.created',
      aggregateType: 'Mission',
      aggregateId: mission.id,
      actorId: userId,
      orgId,
      payload: { title: input.title, escrowAmount },
    });
    await this.fabric.publishRealtime({
      type: 'mission.created',
      orgId,
      missionId: mission.id,
      agentId: agent.id,
      title: input.title,
      status: 'PENDING',
      escrowAmount,
    });

    // Enqueue the execution. Using missionId as the BullMQ jobId makes the job
    // addressable so cancellation can remove it before the worker picks it up.
    const executionQueue = this.queue.getQueue<MissionExecutionJobData>(QUEUES.MISSION_EXECUTION);
    await executionQueue.add(
      MISSION_EXECUTION_JOB,
      {
        missionId: mission.id,
        executionId: execution.id,
        orgId,
        agentId: agent.id,
        title: input.title,
        objective: input.objective,
        steps,
      },
      { ...defaultJobOptions, jobId: mission.id },
    );

    return {
      id: mission.id,
      title: mission.title,
      status: mission.status,
      escrowAmount: String(mission.escrowAmount),
      executionId: execution.id,
    };
  }

  async listMissions(userId: string, orgId: string, query: MissionQuery) {
    await this.orgs.assertMembership(userId, orgId);
    const where: Prisma.MissionWhereInput = {
      orgId,
      ...(query.status ? { status: query.status } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.mission.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          agent: { select: { name: true, trustScore: true, status: true } },
          workspace: { select: { name: true, slug: true } },
          execution: true,
        },
      }),
      this.prisma.mission.count({ where }),
    ]);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async getMission(userId: string, missionId: string) {
    const mission = await this.prisma.mission.findUnique({
      where: { id: missionId },
      include: {
        agent: { select: { name: true, trustScore: true, status: true } },
        workspace: { select: { name: true, slug: true } },
        execution: true,
        evidence: { orderBy: { createdAt: 'asc' } },
        ledger: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!mission) throw new NotFoundException('Mission not found');
    await this.orgs.assertMembership(userId, mission.orgId);
    return mission;
  }

  async cancelMission(userId: string, missionId: string) {
    const mission = await this.prisma.mission.findUnique({ where: { id: missionId } });
    if (!mission) throw new NotFoundException('Mission not found');
    await this.orgs.assertMembership(userId, mission.orgId);
    if (mission.status !== 'PENDING') {
      throw new ConflictException(`Only pending missions can be cancelled (current: ${mission.status})`);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.mission.update({
        where: { id: missionId },
        data: { status: 'CANCELLED', completedAt: new Date() },
      });
      await tx.execution.update({
        where: { missionId },
        data: { status: 'FAILED', completedAt: new Date() },
      });
      const escrow = await tx.ledgerEntry.findUnique({
        where: { idempotencyKey: idempotencyKey('ESCROW', missionId) },
      });
      await tx.ledgerEntry.create({
        data: {
          orgId: mission.orgId,
          missionId,
          kind: 'REFUND',
          amount: escrow?.amount?.toString() ?? '0.00',
          idempotencyKey: idempotencyKey('REFUND', missionId),
          status: 'COMMITTED',
        },
      });
      await tx.agent.update({ where: { id: mission.agentId }, data: { status: 'AVAILABLE' } });
      await tx.outboxEvent.create({
        data: {
          eventType: 'mission.cancelled',
          aggregateType: 'Mission',
          aggregateId: missionId,
          actorId: userId,
          orgId: mission.orgId,
          payload: { missionId, orgId: mission.orgId },
        },
      });
    });

    // Pull the queued job so a worker never executes a cancelled mission.
    const executionQueue = this.queue.getQueue<MissionExecutionJobData>(QUEUES.MISSION_EXECUTION);
    await executionQueue.remove(missionId).catch(() => undefined);

    await this.audit.record({
      eventType: 'mission.cancelled',
      aggregateType: 'Mission',
      aggregateId: missionId,
      actorId: userId,
      orgId: mission.orgId,
    });
    await this.fabric.publishRealtime({
      type: 'mission.cancelled',
      orgId: mission.orgId,
      missionId,
      status: 'CANCELLED',
    });
    return { ok: true, missionId, status: 'CANCELLED' };
  }

  /** Internal: worker reports progress; also flips PENDING → RUNNING on first report. Atomic. */
  async updateProgress(executionId: string, body: InternalExecutionProgressInput) {
    const execution = await this.prisma.execution.findUnique({
      where: { id: executionId },
      include: { mission: true },
    });
    if (!execution) throw new NotFoundException('Execution not found');
    const mission = execution.mission;

    const now = new Date();
    // updateMany with a status predicate makes the PENDING → RUNNING claim atomic:
    // exactly one concurrent caller wins, so only one mission.started is emitted.
    const started = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.mission.updateMany({
        where: { id: mission.id, status: 'PENDING' },
        data: { status: 'RUNNING', startedAt: now },
      });
      if (claim.count === 1) {
        await tx.execution.update({
          where: { id: executionId },
          data: { status: 'RUNNING', startedAt: now, stepsTotal: body.stepsTotal },
        });
        await tx.outboxEvent.create({
          data: {
            eventType: 'mission.started',
            aggregateType: 'Mission',
            aggregateId: mission.id,
            orgId: mission.orgId,
            payload: { missionId: mission.id, orgId: mission.orgId },
          },
        });
        return true;
      }
      await tx.execution.update({
        where: { id: executionId },
        data: {
          stepsTotal: body.stepsTotal,
          stepsCompleted: Math.max(body.stepsCompleted, execution.stepsCompleted),
        },
      });
      return false;
    });

    if (started) {
      await this.fabric.publishRealtime({
        type: 'mission.started',
        orgId: mission.orgId,
        missionId: mission.id,
        status: 'RUNNING',
      });
    }
    return { ok: true, executionId, stepsTotal: body.stepsTotal, stepsCompleted: body.stepsCompleted };
  }

  /**
   * Internal: worker reports final result — applies evidence, settlement, and
   * trust. Idempotent and race-safe: conditional updates ensure a cancelled
   * mission never settles and a duplicate completion never double-pays.
   */
  async completeExecution(executionId: string, input: InternalExecutionCompleteInput) {
    const execution = await this.prisma.execution.findUnique({
      where: { id: executionId },
      include: { mission: true },
    });
    if (!execution) throw new NotFoundException('Execution not found');
    const mission = execution.mission;

    // Fast-path idempotency: an already-terminal execution reports once.
    if (execution.status === 'SUCCEEDED' || execution.status === 'FAILED') {
      return { ok: true, missionId: mission.id, status: mission.status, duplicate: true };
    }
    // A cancelled mission must never settle — refunds were already issued.
    if (mission.status === 'CANCELLED') {
      return { ok: true, missionId: mission.id, status: 'CANCELLED', ignored: true };
    }

    const finalMission = input.status === 'SUCCEEDED' ? 'SUCCEEDED' : 'FAILED';

    try {
      // The transaction is authoritative. The execution/mission claims are
      // conditional updates: if a concurrent cancel flipped the mission first,
      // the claims return 0 rows and the whole transaction rolls back.
      const outcome = await this.prisma.$transaction(async (tx) => {
        const now = new Date();

        const executionClaim = await tx.execution.updateMany({
          where: { id: executionId, status: { in: ['QUEUED', 'RUNNING'] } },
          data: {
            status: input.status,
            stepsTotal: input.stepsTotal,
            stepsCompleted: input.stepsCompleted,
            completedAt: now,
          },
        });
        if (executionClaim.count === 0) return 'stale-execution' as const;

        const missionClaim = await tx.mission.updateMany({
          where: { id: mission.id, status: { in: ['PENDING', 'RUNNING'] } },
          data: {
            status: finalMission,
            resultSummary: input.resultSummary ?? null,
            completedAt: now,
          },
        });
        if (missionClaim.count === 0) return 'cancelled' as const;

        // Immutable evidence with content hashes. Payloads are normalized to
        // JSON so non-serializable values (undefined) can never reach the DB.
        for (const item of input.evidence) {
          const safePayload = JSON.parse(JSON.stringify(item.payload)) as Prisma.InputJsonValue;
          const hash = createHash('sha256').update(JSON.stringify(safePayload)).digest('hex');
          await tx.evidence.create({
            data: { executionId, missionId: mission.id, kind: item.kind, payload: safePayload, hash },
          });
        }

        // Settlement: success pays the escrow to the agent; failure refunds the org.
        const escrow = await tx.ledgerEntry.findUnique({
          where: { idempotencyKey: idempotencyKey('ESCROW', mission.id) },
        });
        const escrowAmount = escrow?.amount?.toString() ?? '0.00';
        const settleKind = input.status === 'SUCCEEDED' ? 'SETTLEMENT' : 'REFUND';
        await tx.ledgerEntry.create({
          data: {
            orgId: mission.orgId,
            missionId: mission.id,
            kind: settleKind,
            amount: escrowAmount,
            idempotencyKey: idempotencyKey(settleKind, mission.id),
            status: 'COMMITTED',
          },
        });

        // Trust moves with outcomes; the agent returns to the pool.
        const agent = await tx.agent.findUniqueOrThrow({ where: { id: mission.agentId } });
        const delta = input.status === 'SUCCEEDED' ? TRUST_DELTA_SUCCESS : TRUST_DELTA_FAILURE;
        await tx.agent.update({
          where: { id: agent.id },
          data: { trustScore: applyTrustDelta(agent.trustScore, delta), status: 'AVAILABLE' },
        });

        await tx.outboxEvent.create({
          data: {
            eventType: finalMission === 'SUCCEEDED' ? 'mission.succeeded' : 'mission.failed',
            aggregateType: 'Mission',
            aggregateId: mission.id,
            orgId: mission.orgId,
            payload: {
              missionId: mission.id,
              orgId: mission.orgId,
              resultSummary: input.resultSummary ?? null,
            },
          },
        });
        return 'applied' as const;
      });

      if (outcome === 'stale-execution') {
        return { ok: true, missionId: mission.id, status: mission.status, duplicate: true };
      }
      if (outcome === 'cancelled') {
        return { ok: true, missionId: mission.id, status: 'CANCELLED', ignored: true };
      }
    } catch (error) {
      // A concurrent duplicate completion hit the unique idempotency key —
      // treat it as the already-applied case rather than erroring the worker.
      if (isUniqueConstraintError(error)) {
        return { ok: true, missionId: mission.id, status: mission.status, duplicate: true };
      }
      throw error;
    }

    await this.audit.record({
      eventType: `mission.${finalMission.toLowerCase()}`,
      aggregateType: 'Mission',
      aggregateId: mission.id,
      orgId: mission.orgId,
      payload: { resultSummary: input.resultSummary ?? null, evidenceCount: input.evidence.length },
    });
    await this.fabric.publishRealtime({
      type: 'mission.completed',
      orgId: mission.orgId,
      missionId: mission.id,
      status: finalMission,
      resultSummary: input.resultSummary,
      evidenceCount: input.evidence.length,
    });

    return { ok: true, missionId: mission.id, status: finalMission };
  }
}
