import { Injectable } from '@nestjs/common';
import { TRUST_START } from '@aevora/domain';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FabricService } from '../fabric/fabric.service';
import { OrgsService } from '../orgs/orgs.service';
import { agentTrustAvg, agentsTotal } from '../metrics/registry';

@Injectable()
export class AgentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly fabric: FabricService,
    private readonly orgs: OrgsService,
  ) {}

  async registerAgent(
    userId: string,
    orgId: string,
    input: { name: string; description?: string; capabilities: string[]; publicKey?: string },
  ) {
    // Registering an agent mutates the org's agent pool: OWNER/ADMIN only.
    await this.orgs.assertRole(userId, orgId, ['OWNER', 'ADMIN']);

    const agent = await this.prisma.agent.create({
      data: {
        orgId,
        name: input.name,
        description: input.description ?? null,
        capabilities: input.capabilities,
        // Agent identity is a separate trust domain (PROMPT 05): the public
        // key is recorded for future agent authentication/attestation, but
        // registration never implies trust.
        publicKey: input.publicKey ?? null,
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
      outcome: 'success',
      payload: {
        name: agent.name,
        capabilities: agent.capabilities,
        hasPublicKey: Boolean(agent.publicKey),
      },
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
    const [agents, missionCounts, outcomeCounts] = await Promise.all([
      this.prisma.agent.findMany({
        where: { orgId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.mission.groupBy({
        by: ['agentId'],
        where: { orgId },
        _count: { _all: true },
      }),
      this.prisma.mission.groupBy({
        by: ['agentId', 'status'],
        where: { orgId },
        _count: { _all: true },
      }),
    ]);

    const byAgent = (agentId: string) => missionCounts.find((row) => row.agentId === agentId)?._count._all ?? 0;
    const outcomesOf = (agentId: string) => {
      const rows = outcomeCounts.filter((row) => row.agentId === agentId);
      return {
        succeeded: rows.find((row) => row.status === 'SUCCEEDED')?._count._all ?? 0,
        failed: rows.find((row) => row.status === 'FAILED')?._count._all ?? 0,
        cancelled: rows.find((row) => row.status === 'CANCELLED')?._count._all ?? 0,
      };
    };

    // Observability (PROMPT 08): keep the agent pool size + average trust for
    // the platform dashboards without a per-agent label (cardinality-safe).
    agentsTotal.set({ orgId }, agents.length);
    if (agents.length > 0) {
      const avg = agents.reduce((sum, agent) => sum + agent.trustScore, 0) / agents.length;
      agentTrustAvg.set({ orgId }, Number(avg.toFixed(2)));
    }

    return agents.map((agent) => {
      const outcomes = outcomesOf(agent.id);
      const total = outcomes.succeeded + outcomes.failed + outcomes.cancelled;
      // Confidence grows with evidence: 0 outcomes → 0, one outcome → 0.5, …
      const confidence = total === 0 ? 0 : total / (total + 1);
      return {
        ...agent,
        // Reputation is computed server-side from mission outcomes; the client
        // never supplies it (economy/trust authority lives on the backend).
        reputation: { score: agent.trustScore, outcomes, confidence },
        missionCount: byAgent(agent.id),
      };
    });
  }
}
