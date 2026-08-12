import { PrismaClient } from '@prisma/client';
import { randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';

const prisma = new PrismaClient();
const scrypt = promisify(scryptCallback);

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
}

async function main(): Promise<void> {
  const email = 'demo@aevora.dev';
  const password = 'demo1234';

  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, name: 'Demo Operator', passwordHash: await hashPassword(password) },
  });

  const org = await prisma.organization.upsert({
    where: { slug: 'aevora-demo' },
    update: {},
    create: { name: 'Aevora Demo', slug: 'aevora-demo' },
  });

  await prisma.membership.upsert({
    where: { userId_orgId: { userId: user.id, orgId: org.id } },
    update: { role: 'OWNER' },
    create: { userId: user.id, orgId: org.id, role: 'OWNER' },
  });

  const workspace = await prisma.workspace.upsert({
    where: { orgId_slug: { orgId: org.id, slug: 'default' } },
    update: {},
    create: { name: 'Default', slug: 'default', orgId: org.id },
  });

  const agents = [
    {
      name: 'Atlas',
      description: 'General research and intelligence synthesis agent.',
      capabilities: ['research', 'analysis', 'summarization'],
      trustScore: 72,
    },
    {
      name: 'Forge',
      description: 'Engineering and implementation agent.',
      capabilities: ['engineering', 'code', 'review'],
      trustScore: 64,
    },
    {
      name: 'Meridian',
      description: 'Data analytics and reporting agent.',
      capabilities: ['analytics', 'reporting', 'visualization'],
      trustScore: 58,
    },
  ];

  const createdAgents = [];
  for (const agent of agents) {
    const created = await prisma.agent.upsert({
      where: { id: `seed-${agent.name.toLowerCase()}` },
      update: {},
      create: {
        id: `seed-${agent.name.toLowerCase()}`,
        orgId: org.id,
        name: agent.name,
        description: agent.description,
        capabilities: agent.capabilities,
        status: 'AVAILABLE',
        trustScore: agent.trustScore,
      },
    });
    createdAgents.push(created);
  }

  if ((await prisma.mission.count({ where: { orgId: org.id } })) === 0) {
    const sample = [
      {
        title: 'Competitive landscape brief',
        objective: 'Research the top five competitors in the agentic infrastructure space and produce a comparison brief.',
        agent: createdAgents[0],
        escrowAmount: '250.00',
      },
      {
        title: 'API client refactor',
        objective: 'Refactor the public API client to use the new typed contracts and add integration tests.',
        agent: createdAgents[1],
        escrowAmount: '400.00',
      },
    ];
    for (const mission of sample) {
      const created = await prisma.mission.create({
        data: {
          orgId: org.id,
          workspaceId: workspace.id,
          title: mission.title,
          objective: mission.objective,
          agentId: mission.agent.id,
          escrowAmount: mission.escrowAmount,
          status: 'SUCCEEDED',
          startedAt: new Date(Date.now() - 3_600_000),
          completedAt: new Date(),
          resultSummary: 'Completed successfully. Full report attached as evidence.',
        },
      });
      await prisma.execution.create({
        data: {
          missionId: created.id,
          status: 'SUCCEEDED',
          stepsTotal: 5,
          stepsCompleted: 5,
          startedAt: new Date(Date.now() - 3_600_000),
          completedAt: new Date(),
        },
      });
      await prisma.ledgerEntry.create({
        data: {
          orgId: org.id,
          missionId: created.id,
          kind: 'ESCROW',
          amount: mission.escrowAmount,
          idempotencyKey: `escrow:${created.id}`,
          status: 'COMMITTED',
        },
      });
      await prisma.ledgerEntry.create({
        data: {
          orgId: org.id,
          missionId: created.id,
          kind: 'SETTLEMENT',
          amount: mission.escrowAmount,
          idempotencyKey: `settlement:${created.id}`,
          status: 'COMMITTED',
        },
      });
      await prisma.notification.create({
        data: {
          userId: user.id,
          orgId: org.id,
          type: 'mission.succeeded',
          payload: { missionId: created.id, title: mission.title, escrowAmount: mission.escrowAmount },
          readAt: new Date(),
        },
      });
    }
  }

  console.log('──────────────────────────────────────────────');
  console.log('Seed complete. Demo credentials:');
  console.log(`  email:    ${email}`);
  console.log(`  password: ${password}`);
  console.log(`  org:      ${org.slug} (workspace: ${workspace.slug})`);
  console.log(`  agents:   ${createdAgents.map((agent) => agent.name).join(', ')}`);
  console.log('──────────────────────────────────────────────');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
