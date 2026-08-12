import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { DefinePolicyInput } from '@aevora/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FabricService } from '../fabric/fabric.service';
import { OrgsService } from '../orgs/orgs.service';
import { getCorrelationId } from '../common/correlation';

export const POLICY_KIND_SPEND_LIMIT = 'mission.spendLimit';

@Injectable()
export class PoliciesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly fabric: FabricService,
    private readonly orgs: OrgsService,
  ) {}

  /** Define or update a policy. Updates are versioned; old versions are kept. */
  async definePolicy(userId: string, orgId: string, input: DefinePolicyInput) {
    await this.orgs.assertRole(userId, orgId, ['OWNER', 'ADMIN']);

    // The outbox row is committed atomically with the policy change so the
    // event can never be lost between the domain write and publication.
    const result = await this.prisma.$transaction(async (tx) => {
      const rules = JSON.parse(JSON.stringify(input.rules)) as Prisma.InputJsonValue;
      const existing = await tx.policy.findUnique({
        where: { orgId_kind: { orgId, kind: input.kind } },
      });
      let policy;
      if (existing) {
        const nextVersion = existing.version + 1;
        policy = await tx.policy.update({
          where: { id: existing.id },
          data: { rules, version: nextVersion, enabled: input.enabled },
        });
        await tx.policyVersion.create({
          data: { policyId: existing.id, version: nextVersion, rules },
        });
      } else {
        policy = await tx.policy.create({
          data: { orgId, kind: input.kind, rules, enabled: input.enabled, version: 1 },
        });
        await tx.policyVersion.create({
          data: { policyId: policy.id, version: 1, rules },
        });
      }
      await tx.outboxEvent.create({
        data: {
          eventType: 'policy.defined',
          aggregateType: 'Policy',
          aggregateId: policy.id,
          actorId: userId,
          orgId,
          correlationId: getCorrelationId(),
          payload: { policyId: policy.id, orgId, kind: policy.kind, version: policy.version, enabled: policy.enabled },
        },
      });
      return policy;
    });

    await this.audit.record({
      eventType: 'policy.defined',
      aggregateType: 'Policy',
      aggregateId: result.id,
      actorId: userId,
      orgId,
      outcome: 'success',
      payload: { kind: result.kind, version: result.version, enabled: result.enabled },
    });
    await this.fabric.publishRealtime({
      type: 'policy.defined',
      orgId,
      kind: result.kind,
      version: result.version,
      status: result.enabled ? 'ENABLED' : 'DISABLED',
    });

    return result;
  }

  async listPolicies(userId: string, orgId: string) {
    await this.orgs.assertMembership(userId, orgId);
    return this.prisma.policy.findMany({ where: { orgId }, orderBy: { kind: 'asc' } });
  }

  async setEnabled(userId: string, orgId: string, kind: string, enabled: boolean) {
    await this.orgs.assertRole(userId, orgId, ['OWNER', 'ADMIN']);
    const policy = await this.prisma.policy.findUnique({
      where: { orgId_kind: { orgId, kind } },
    });
    if (!policy) throw new NotFoundException(`No policy of kind '${kind}'`);
    const updated = await this.prisma.policy.update({
      where: { id: policy.id },
      data: { enabled },
    });
    // A toggle is not a rules change, so it is not versioned — but it is an
    // authorization-relevant mutation and must be audited (PROMPT 05).
    await this.audit.record({
      eventType: `policy.${enabled ? 'enabled' : 'disabled'}`,
      aggregateType: 'Policy',
      aggregateId: policy.id,
      actorId: userId,
      orgId,
      outcome: 'success',
      payload: { kind, version: policy.version },
    });
    return updated;
  }

  /**
   * ABAC-style enforcement hook, called before money-moving operations.
   * Today: the organization escrow spend limit. Deny-by-default on violation.
   */
  async assertCanFundMission(orgId: string, escrowAmount: number): Promise<void> {
    const policy = await this.prisma.policy.findUnique({
      where: { orgId_kind: { orgId, kind: POLICY_KIND_SPEND_LIMIT } },
    });
    if (!policy || !policy.enabled) return;

    const rules = policy.rules as Record<string, unknown>;
    const maxEscrow = rules.maxEscrow;
    if (typeof maxEscrow === 'number' && escrowAmount > maxEscrow) {
      throw new ForbiddenException(
        `Escrow ${escrowAmount} exceeds the organization spend limit (${maxEscrow})`,
      );
    }
  }
}
