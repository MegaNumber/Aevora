import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { assertEvaluationTransition, DomainError } from '@aevora/domain';
import type { SubmitEvaluationInput } from '@aevora/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FabricService } from '../fabric/fabric.service';
import { OrgsService } from '../orgs/orgs.service';
import { getCorrelationId } from '../common/correlation';
import { isUniqueConstraintError } from '../common/prisma-error';

@Injectable()
export class EvaluationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly fabric: FabricService,
    private readonly orgs: OrgsService,
  ) {}

  async submitEvaluation(userId: string, orgId: string, input: SubmitEvaluationInput) {
    await this.orgs.assertMembership(userId, orgId);
    const mission = await this.prisma.mission.findFirst({
      where: { id: input.missionId, orgId },
    });
    if (!mission) throw new NotFoundException('Mission not found in this organization');
    // The evaluation gate sits between execution and settlement: only a
    // completed-success mission can be evaluated.
    if (mission.status !== 'SUCCEEDED') {
      throw new ConflictException(
        `Missions in state ${mission.status} cannot be evaluated (only SUCCEEDED)`,
      );
    }

    let evaluation: { id: string };
    try {
      // Transactional outbox: the evaluation and its event commit together, so
      // the event can never be lost between the domain write and publication
      // (same pattern as disputes/policies/missions).
      evaluation = await this.prisma.$transaction(async (tx) => {
        const created = await tx.evaluation.create({
          data: {
            missionId: mission.id,
            evaluatorId: userId,
            score: input.score,
            rubricId: input.rubricId ?? null,
            status: 'SUBMITTED',
          },
        });
        await tx.outboxEvent.create({
          data: {
            eventType: 'evaluation.submitted',
            aggregateType: 'Evaluation',
            aggregateId: created.id,
            actorId: userId,
            orgId,
            correlationId: getCorrelationId(),
            payload: {
              evaluationId: created.id,
              missionId: mission.id,
              orgId,
              evaluatorId: userId,
              score: input.score,
            },
          },
        });
        return created;
      });
    } catch (error) {
      // One evaluation per evaluator per mission (DB unique constraint).
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('You have already evaluated this mission');
      }
      throw error;
    }

    await this.audit.record({
      eventType: 'evaluation.submitted',
      aggregateType: 'Evaluation',
      aggregateId: evaluation.id,
      actorId: userId,
      orgId,
      outcome: 'success',
      payload: { missionId: mission.id, score: input.score },
    });
    await this.fabric.publishRealtime({
      type: 'evaluation.submitted',
      orgId,
      evaluationId: evaluation.id,
      missionId: mission.id,
      status: 'SUBMITTED',
    });

    return evaluation;
  }

  async listEvaluations(userId: string, orgId: string) {
    await this.orgs.assertMembership(userId, orgId);
    return this.prisma.evaluation.findMany({
      where: { mission: { orgId } },
      orderBy: { submittedAt: 'desc' },
      include: { mission: { select: { id: true, title: true } } },
    });
  }

  async getEvaluation(userId: string, evaluationId: string) {
    const evaluation = await this.prisma.evaluation.findUnique({
      where: { id: evaluationId },
      include: { mission: { select: { id: true, title: true, orgId: true } } },
    });
    if (!evaluation) throw new NotFoundException('Evaluation not found');
    await this.orgs.assertMembership(userId, evaluation.mission.orgId);
    return evaluation;
  }

  /** OWNER/ADMIN moderation: APPROVED or REJECTED from SUBMITTED. */
  async decideEvaluation(
    userId: string,
    evaluationId: string,
    decision: 'APPROVED' | 'REJECTED',
  ) {
    const evaluation = await this.prisma.evaluation.findUnique({
      where: { id: evaluationId },
      include: { mission: { select: { orgId: true } } },
    });
    if (!evaluation) throw new NotFoundException('Evaluation not found');
    await this.orgs.assertRole(userId, evaluation.mission.orgId, ['OWNER', 'ADMIN']);

    try {
      assertEvaluationTransition(evaluation.status, decision);
    } catch (error) {
      if (error instanceof DomainError) {
        throw new ConflictException(error.message);
      }
      throw error;
    }

    const updated = await this.prisma.evaluation.update({
      where: { id: evaluationId },
      data: { status: decision },
    });

    await this.audit.record({
      eventType: `evaluation.${decision.toLowerCase()}`,
      aggregateType: 'Evaluation',
      aggregateId: evaluationId,
      actorId: userId,
      orgId: evaluation.mission.orgId,
      outcome: decision,
      payload: { missionId: evaluation.missionId },
    });
    await this.fabric.publishRealtime({
      type: `evaluation.${decision.toLowerCase()}`,
      orgId: evaluation.mission.orgId,
      evaluationId,
      missionId: evaluation.missionId,
      status: decision,
    });

    return updated;
  }
}
