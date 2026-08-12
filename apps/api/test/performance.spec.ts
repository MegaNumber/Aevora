/**
 * PROMPT 10 — performance characterization (integration, real Postgres).
 *
 * These tests seed meaningful volumes and assert *bounded* behavior: response
 * times scale sanely, pagination caps the payload, concurrent writes stay
 * consistent, and high-frequency events do not accumulate unboundedly. They
 * are not micro-benchmarks — they are guardrails against O(n) regressions in
 * the API hot paths (list endpoints must not load the whole table).
 */
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/auth/auth.service';
import { configureApp } from '../src/common/app-setup';

const random = randomUUID().slice(0, 8);
// Generous absolute ceilings for a dev laptop against a containerized Postgres.
const LIST_BUDGET_MS = 1500;

describe('PROMPT 10 performance', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let auth: AuthService;
  let httpServer: ReturnType<NestExpressApplication['getHttpServer']>;

  let orgId: string;
  let workspaceId: string;
  let tokenOwner: string;

  const authz = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function resetDatabase(): Promise<void> {
    await prisma.$transaction([
      prisma.dispute.deleteMany(),
      prisma.evaluation.deleteMany(),
      prisma.policyVersion.deleteMany(),
      prisma.policy.deleteMany(),
      prisma.ledgerEntry.deleteMany(),
      prisma.evidence.deleteMany(),
      prisma.notification.deleteMany(),
      prisma.outboxEvent.deleteMany(),
      prisma.auditLog.deleteMany(),
      prisma.mission.deleteMany(),
      prisma.agent.deleteMany(),
      prisma.workspace.deleteMany(),
      prisma.membership.deleteMany(),
      prisma.organization.deleteMany(),
      prisma.user.deleteMany(),
    ]);
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    httpServer = app.getHttpServer();
    prisma = app.get(PrismaService);
    auth = app.get(AuthService);

    await resetDatabase();

    const owner = await prisma.user.create({ data: { email: `perf-owner-${random}@aevora.dev`, name: 'O', passwordHash: 'n/a' } });
    const org = await prisma.organization.create({ data: { name: 'Perf', slug: `perf-${random}` } });
    orgId = org.id;
    const ws = await prisma.workspace.create({ data: { orgId, name: 'W', slug: 'w' } });
    workspaceId = ws.id;
    await prisma.membership.create({ data: { userId: owner.id, orgId, role: 'OWNER' } });
    tokenOwner = await auth.signToken({ sub: owner.id, email: owner.email, orgId, role: 'OWNER' });

    // Seed 400 agents and 600 missions (mix of statuses) so list endpoints see
    // a realistic dataset and per-row query cost is measurable.
    await prisma.agent.createMany({
      data: Array.from({ length: 400 }, (_, i) => ({
        orgId,
        name: `Agent ${i}`,
        capabilities: ['research', 'writing'],
        trustScore: (i % 100),
        status: 'AVAILABLE',
      })),
    });
    const agents = await prisma.agent.findMany({ where: { orgId }, select: { id: true } });
    await prisma.mission.createMany({
      data: Array.from({ length: 600 }, (_, i) => ({
        orgId,
        workspaceId,
        agentId: agents[i % agents.length].id,
        title: `Mission ${i}`,
        objective: 'perf objective',
        escrowAmount: '10.00',
        status: i % 3 === 0 ? 'SUCCEEDED' : i % 3 === 1 ? 'FAILED' : 'PENDING',
      })),
    });
    await prisma.ledgerEntry.createMany({
      data: Array.from({ length: 600 }, (_, i) => ({
        orgId,
        missionId: null,
        kind: 'ESCROW',
        amount: '10.00',
        idempotencyKey: `perf:${i}`,
        status: 'COMMITTED',
      })),
    });
  }, 120000);

  afterAll(async () => {
    await resetDatabase();
    await app.close();
  });

  describe('list endpoints under volume', () => {
    it('missions list stays fast with 600 rows and returns bounded pages', async () => {
      const started = Date.now();
      const res = await request(httpServer)
        .get(`/api/v1/organizations/${orgId}/missions?page=1&pageSize=50`)
        .set(authz(tokenOwner));
      const duration = Date.now() - started;

      expect(res.status).toBe(200);
      expect(res.body.total).toBe(600);
      expect(res.body.items.length).toBe(50);
      expect(duration).toBeLessThan(LIST_BUDGET_MS);
    });

    it('deep pagination does not degrade into a full-table scan', async () => {
      const started = Date.now();
      const res = await request(httpServer)
        .get(`/api/v1/organizations/${orgId}/missions?page=12&pageSize=50`)
        .set(authz(tokenOwner));
      const duration = Date.now() - started;

      expect(res.status).toBe(200);
      expect(res.body.items.length).toBe(50);
      expect(duration).toBeLessThan(LIST_BUDGET_MS);
    });

    it('status-filtered lists respect the index', async () => {
      const started = Date.now();
      const res = await request(httpServer)
        .get(`/api/v1/organizations/${orgId}/missions?page=1&pageSize=50&status=SUCCEEDED`)
        .set(authz(tokenOwner));
      const duration = Date.now() - started;

      expect(res.status).toBe(200);
      expect(res.body.items.every((m: { status: string }) => m.status === 'SUCCEEDED')).toBe(true);
      expect(duration).toBeLessThan(LIST_BUDGET_MS);
    });

    it('agents list with 400 agents returns reputation per agent without blowing the budget', async () => {
      const started = Date.now();
      const res = await request(httpServer)
        .get(`/api/v1/organizations/${orgId}/agents`)
        .set(authz(tokenOwner));
      const duration = Date.now() - started;

      expect(res.status).toBe(200);
      expect(res.body.length).toBe(400);
      expect(res.body[0]).toHaveProperty('reputation');
      // 400 agents × per-agent outcome computation must stay well under budget.
      expect(duration).toBeLessThan(LIST_BUDGET_MS);
    });

    it('ledger list paginates the 600-row ledger', async () => {
      const started = Date.now();
      const res = await request(httpServer)
        .get(`/api/v1/organizations/${orgId}/ledger?page=1&pageSize=50`)
        .set(authz(tokenOwner));
      const duration = Date.now() - started;

      expect(res.status).toBe(200);
      expect(res.body.total).toBe(600);
      expect(res.body.items.length).toBe(50);
      expect(duration).toBeLessThan(LIST_BUDGET_MS);
    });
  });

  describe('concurrency', () => {
    it('40 concurrent mission creates (distinct agents) all succeed and stay consistent', async () => {
      const agents = await prisma.agent.findMany({ where: { orgId, status: 'AVAILABLE' }, take: 40, select: { id: true } });
      const started = Date.now();
      const responses = await Promise.all(
        agents.map((agent, i) =>
          request(httpServer)
            .post(`/api/v1/organizations/${orgId}/missions`)
            .set(authz(tokenOwner))
            .send({
              workspaceId,
              agentId: agent.id,
              title: `Concurrent ${i}`,
              objective: 'perf',
              escrowAmount: 5,
            }),
        ),
      );
      const duration = Date.now() - started;

      expect(responses.every((r) => r.status === 201)).toBe(true);
      // Every created mission has escrow committed atomically.
      const ids = responses.map((r) => r.body.id as string);
      const escrow = await prisma.ledgerEntry.count({ where: { kind: 'ESCROW', missionId: { in: ids } } });
      expect(escrow).toBe(40);
      // Bulk create of 40 transactional missions is expected to take a few
      // seconds on a dev machine — the guardrail is against pathological slowness.
      expect(duration).toBeLessThan(30000);
    });

    it('concurrent reads of the same org stay correct under load', async () => {
      const reads = await Promise.all(
        Array.from({ length: 30 }, () =>
          request(httpServer)
            .get(`/api/v1/organizations/${orgId}/missions?page=1&pageSize=10`)
            .set(authz(tokenOwner)),
        ),
      );
      expect(reads.every((r) => r.status === 200)).toBe(true);
      expect(new Set(reads.map((r) => r.body.total))).toEqual(new Set([640])); // 600 + 40 concurrent
    });
  });

  describe('event volume', () => {
    it('bulk realtime event publication (fabric) does not block API responses', async () => {
      // The fabric publish path is fire-and-forget; this exercises the outbox
      // write path with many rows and confirms the API stays responsive.
      const burstAgents = await prisma.agent.findMany({
        where: { orgId, status: 'AVAILABLE' },
        take: 50,
        select: { id: true },
      });
      expect(burstAgents.length).toBe(50);

      const started = Date.now();
      const writes = await Promise.all(
        burstAgents.map((agent, i) =>
          request(httpServer)
            .post(`/api/v1/organizations/${orgId}/missions`)
            .set(authz(tokenOwner))
            .send({
              workspaceId,
              agentId: agent.id,
              title: `Event burst ${i}`,
              objective: 'burst',
              escrowAmount: 1,
            }),
        ),
      );
      const duration = Date.now() - started;
      expect(writes.every((r) => r.status === 201)).toBe(true);
      expect(duration).toBeLessThan(30000);
    });
  });
});
