import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { assertDisputeTransition, DomainError } from '@aevora/domain';
import type { CreateDisputeInput, ResolveDisputeInput } from '@aevora/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FabricService } from '../fabric/fabric.service';
import { OrgsService } from '../orgs/orgs.service';
import { NotificationsService } from '../notifications/notifications.service';
import { getCorrelationId } from '../common/correlation';

@Injectable()
export class DisputesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly fabric: FabricService,
    private readonly orgs: OrgsService,
    private readonly notifications: NotificationsService,
  ) {}

  async raiseDispute(userId: string, orgId: string, input: CreateDisputeInput) {
    await this.orgs.assertMembership(userId, orgId);
    const mission = await this.prisma.mission.findFirst({
      where: { id: input.missionId, orgId },
      include: { evidence: { select: { id: true } } },
    });
    if (!mission) throw new NotFoundException('Mission not found in this organization');
    // Disputes apply to completed outcomes (failed or succeeded), not to
    // missions that are still running or already refunded by cancellation.
    if (mission.status !== 'SUCCEEDED' && mission.status !== 'FAILED') {
      throw new ConflictException(`Missions in state ${mission.status} cannot be disputed`);
    }

    // The outbox row commits atomically with the dispute so the event can
    // never be lost between the domain write and publication. The OWNER/ADMIN
    // decision-makers are notified in the same transaction.
    let notified: string[] = [];
    const dispute = await this.prisma.$transaction(async (tx) => {
      const created = await tx.dispute.create({
        data: {
          missionId: mission.id,
          orgId,
          raisedBy: userId,
          reason: input.reason,
          status: 'OPEN',
          evidenceIds: mission.evidence.map((evidence) => evidence.id),
        },
      });
      await tx.outboxEvent.create({
        data: {
          eventType: 'dispute.raised',
          aggregateType: 'Dispute',
          aggregateId: created.id,
          actorId: userId,
          orgId,
          correlationId: getCorrelationId(),
          payload: { disputeId: created.id, missionId: mission.id, orgId, raisedBy: userId, reason: input.reason },
        },
      });
      notified = await this.notifications.fanOutToRoles(
        orgId,
        ['OWNER', 'ADMIN'],
        'dispute.raised',
        { disputeId: created.id, missionId: mission.id, reason: input.reason },
        tx,
      );
      return created;
    });

    await this.audit.record({
      eventType: 'dispute.raised',
      aggregateType: 'Dispute',
      aggregateId: dispute.id,
      actorId: userId,
      orgId,
      outcome: 'success',
      payload: { missionId: mission.id, reason: input.reason },
    });
    await this.fabric.publishRealtime({
      type: 'dispute.raised',
      orgId,
      disputeId: dispute.id,
      missionId: mission.id,
      status: dispute.status,
    });
    await this.notifications.publish(orgId, 'dispute.raised', notified);

    return dispute;
  }

  async listDisputes(userId: string, orgId: string) {
    await this.orgs.assertMembership(userId, orgId);
    return this.prisma.dispute.findMany({
      where: { orgId },
      orderBy: { createdAt: 'desc' },
      include: { mission: { select: { id: true, title: true } } },
    });
  }

  async getDispute(userId: string, disputeId: string) {
    const dispute = await this.prisma.dispute.findUnique({
      where: { id: disputeId },
      include: { mission: { select: { id: true, title: true } } },
    });
    if (!dispute) throw new NotFoundException('Dispute not found');
    await this.orgs.assertMembership(userId, dispute.orgId);
    return dispute;
  }

  async resolveDispute(userId: string, disputeId: string, input: ResolveDisputeInput) {
    const dispute = await this.prisma.dispute.findUnique({ where: { id: disputeId } });
    if (!dispute) throw new NotFoundException('Dispute not found');
    await this.orgs.assertRole(userId, dispute.orgId, ['OWNER', 'ADMIN']);

    try {
      assertDisputeTransition(dispute.status, input.status);
    } catch (error) {
      if (error instanceof DomainError) {
        throw new ConflictException(error.message);
      }
      throw error;
    }

    // Transactional outbox: the resolution and its event commit together.
    const resolved = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.dispute.update({
        where: { id: disputeId },
        data: { status: input.status, decision: input.decision, resolvedAt: new Date() },
      });
      await tx.outboxEvent.create({
        data: {
          eventType: 'dispute.resolved',
          aggregateType: 'Dispute',
          aggregateId: dispute.id,
          actorId: userId,
          orgId: dispute.orgId,
          correlationId: getCorrelationId(),
          payload: { disputeId: dispute.id, missionId: dispute.missionId, orgId: dispute.orgId, status: input.status, decision: input.decision },
        },
      });
      return updated;
    });

    await this.audit.record({
      eventType: 'dispute.resolved',
      aggregateType: 'Dispute',
      aggregateId: dispute.id,
      actorId: userId,
      orgId: dispute.orgId,
      outcome: input.status,
      payload: { missionId: dispute.missionId, status: input.status },
    });
    await this.fabric.publishRealtime({
      type: 'dispute.resolved',
      orgId: dispute.orgId,
      disputeId: dispute.id,
      missionId: dispute.missionId,
      status: resolved.status,
    });

    return resolved;
  }
}
