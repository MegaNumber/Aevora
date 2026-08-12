import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { MembershipRole } from '@aevora/domain';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { isUniqueConstraintError } from '../common/prisma-error';

export interface MembershipInfo {
  role: MembershipRole;
}

@Injectable()
export class OrgsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Core tenancy check: a user must be a member of the org to act inside it. */
  async assertMembership(userId: string, orgId: string): Promise<MembershipInfo> {
    const membership = await this.prisma.membership.findUnique({
      where: { userId_orgId: { userId, orgId } },
    });
    if (!membership) {
      throw new ForbiddenException('You do not have access to this organization');
    }
    return { role: membership.role };
  }

  /** RBAC check: membership plus a required role (PROMPT 05). */
  async assertRole(
    userId: string,
    orgId: string,
    roles: readonly MembershipRole[],
  ): Promise<MembershipInfo> {
    const membership = await this.assertMembership(userId, orgId);
    if (!roles.includes(membership.role)) {
      throw new ForbiddenException(
        `This action requires the ${roles.join(' or ')} role`,
      );
    }
    return membership;
  }

  async createOrganization(userId: string, input: { name: string; slug: string }) {
    const slug = input.slug.toLowerCase();
    const existing = await this.prisma.organization.findUnique({ where: { slug } });
    if (existing) {
      throw new ConflictException('An organization with this slug already exists');
    }

    let result: { org: { id: string; name: string; slug: string }; workspace: { id: string } };
    try {
      result = await this.prisma.$transaction(async (tx) => {
        const org = await tx.organization.create({ data: { name: input.name, slug } });
        await tx.membership.create({ data: { userId, orgId: org.id, role: 'OWNER' } });
        const workspace = await tx.workspace.create({
          data: { name: 'Default', slug: 'default', orgId: org.id },
        });
        return { org, workspace };
      });
    } catch (error) {
      // Concurrent create with the same slug — surface a clean 409.
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('An organization with this slug already exists');
      }
      throw error;
    }

    await this.audit.record({
      eventType: 'organization.created',
      aggregateType: 'Organization',
      aggregateId: result.org.id,
      actorId: userId,
      orgId: result.org.id,
      outcome: 'success',
      payload: { name: result.org.name, slug: result.org.slug },
    });
    return result;
  }

  async listOrganizations(userId: string) {
    const memberships = await this.prisma.membership.findMany({
      where: { userId },
      include: { org: true },
    });
    return memberships.map((membership) => membership.org);
  }

  async getOrganization(userId: string, orgId: string) {
    await this.assertMembership(userId, orgId);
    const org = await this.prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new NotFoundException('Organization not found');

    const [workspaceCount, agentCount, missionCount, ledgerRows] = await Promise.all([
      this.prisma.workspace.count({ where: { orgId } }),
      this.prisma.agent.count({ where: { orgId } }),
      this.prisma.mission.count({ where: { orgId } }),
      this.prisma.ledgerEntry.groupBy({
        by: ['kind'],
        where: { orgId, status: 'COMMITTED' },
        _sum: { amount: true },
      }),
    ]);

    const escrowBalance = ledgerRows.reduce((acc, row) => {
      const value = row._sum.amount?.toNumber() ?? 0;
      return acc + (row.kind === 'REFUND' ? -value : value);
    }, 0);

    return {
      ...org,
      workspaceCount,
      agentCount,
      missionCount,
      escrowBalance: escrowBalance.toFixed(2),
    };
  }

  async createWorkspace(userId: string, orgId: string, input: { name: string; slug: string }) {
    // Mutating org structure is an OWNER/ADMIN action.
    await this.assertRole(userId, orgId, ['OWNER', 'ADMIN']);
    const existing = await this.prisma.workspace.findUnique({
      where: { orgId_slug: { orgId, slug: input.slug } },
    });
    if (existing) {
      throw new ConflictException('A workspace with this slug already exists in the organization');
    }
    let workspace: { id: string; name: string; slug: string; orgId: string };
    try {
      workspace = await this.prisma.workspace.create({
        data: { orgId, name: input.name, slug: input.slug },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('A workspace with this slug already exists in the organization');
      }
      throw error;
    }
    await this.audit.record({
      eventType: 'workspace.created',
      aggregateType: 'Workspace',
      aggregateId: workspace.id,
      actorId: userId,
      orgId,
      outcome: 'success',
      payload: { name: workspace.name, slug: workspace.slug },
    });
    return workspace;
  }

  async listWorkspaces(userId: string, orgId: string) {
    await this.assertMembership(userId, orgId);
    return this.prisma.workspace.findMany({
      where: { orgId },
      orderBy: { id: 'asc' },
    });
  }
}
