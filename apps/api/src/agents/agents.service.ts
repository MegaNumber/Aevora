import { Injectable } from '@nestjs/common';
import { TRUST_START } from '@aevora/domain';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FabricService } from '../fabric/fabric.service';
import { OrgsService } from '../orgs/orgs.service';

@Injectable()
export class AgentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly fabric: FabricService,
    private readonly orgs: OrgsService,
  ) {}

  async registerAgent(userId: string, orgId: string, input: { name: string; description?: string; capabilities: string[] }) {
    await this.orgs.assertMembership(userId, orgId);

    const agent = await this.prisma.agent.create({
      data: {
        orgId,
        name: input.name,
        description: input.description ?? null,
        capabilities: input.capabilities,
        status: 'AVAILABLE',
        trustScore: TRUST_START,
      },
    });

    await this.audit.record({
      eventType: 'agent.registered',
      aggregateType: 'Agent',
      aggregateId: agent.id,
      actorId: userId,
      orgId,
      payload: { name: agent.name, capabilities: agent.capabilities },
    });
    await this.fabric.publishRealtime({
      type: 'agent.registered',
      orgId,
      agentId: agent.id,
      name: agent.name,
      capabilities: agent.capabilities,
      status: agent.status,
    });

    return agent;
  }

  async listAgents(userId: string, orgId: string) {
    await this.orgs.assertMembership(userId, orgId);
    const agents = await this.prisma.agent.findMany({
      where: { orgId },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { missions: true } } },
    });
    return agents.map(({ _count, ...agent }) => ({ ...agent, missionCount: _count.missions }));
  }
}
