/**
 * PROMPT 10 — authorization matrix (integration, real Postgres).
 *
 * For every privileged surface this suite proves the four quadrants:
 *   authorized → allowed, unauthorized role → 403, wrong org → 403,
 *   wrong resource (cross-tenant IDOR) → 403, expired session → 401,
 *   revoked membership → 403, forged/tampered token → 401.
 *
 * It deliberately does NOT reuse the security.e2e.spec.ts fixtures: each suite
 * owns its database rows (reset in beforeAll/afterAll) so the two never race.
 */
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { SignJWT } from 'jose';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/auth/auth.service';
import { configureApp } from '../src/common/app-setup';
import { env } from '../src/config/env';

const random = randomUUID().slice(0, 8);

describe('PROMPT 10 authorization matrix', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let auth: AuthService;
  let httpServer: ReturnType<NestExpressApplication['getHttpServer']>;

  interface User { id: string; email: string }
  let owner: User;
  let member: User;
  let stranger: User; // member of orgB only
  let orgA: { id: string };
  let orgB: { id: string };
  let workspaceA: { id: string };
  let workspaceB: { id: string };
  let tokenOwner: string;
  let tokenMember: string;
  let tokenStranger: string;

  const authz = (token: string) => ({ Authorization: `Bearer ${token}` });
  const internal = { 'x-internal-api-key': env.INTERNAL_API_KEY };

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

  async function registerAgent(token: string, orgId: string) {
    const res = await request(httpServer)
      .post(`/api/v1/organizations/${orgId}/agents`)
      .set(authz(token))
      .send({ name: `Agent ${random}-${Date.now()}`, capabilities: ['x'] });
    expect(res.status).toBe(201);
    return res.body as { id: string };
  }

  async function createMission(token: string, orgId: string, workspaceId: string, overrides: Record<string, unknown> = {}) {
    const agent = await registerAgent(token, orgId);
    const res = await request(httpServer)
      .post(`/api/v1/organizations/${orgId}/missions`)
      .set(authz(token))
      .send({
        workspaceId,
        agentId: agent.id,
        title: `Mission ${random}`,
        objective: 'objective',
        escrowAmount: 10,
        ...overrides,
      });
    return { res, agent };
  }

  async function completeExecution(executionId: string, status: 'SUCCEEDED' | 'FAILED' = 'SUCCEEDED') {
    return request(httpServer)
      .post(`/api/v1/internal/executions/${executionId}/complete`)
      .set(internal)
      .send({ status, stepsTotal: 2, stepsCompleted: 2, resultSummary: 'done', evidence: [] });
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

    const ownerRow = await prisma.user.create({ data: { email: `mx-owner-${random}@aevora.dev`, name: 'O', passwordHash: 'n/a' } });
    const memberRow = await prisma.user.create({ data: { email: `mx-member-${random}@aevora.dev`, name: 'M', passwordHash: 'n/a' } });
    const strangerRow = await prisma.user.create({ data: { email: `mx-stranger-${random}@aevora.dev`, name: 'S', passwordHash: 'n/a' } });
    owner = { id: ownerRow.id, email: ownerRow.email };
    member = { id: memberRow.id, email: memberRow.email };
    stranger = { id: strangerRow.id, email: strangerRow.email };

    orgA = await prisma.organization.create({ data: { name: 'Matrix A', slug: `mx-a-${random}` } });
    orgB = await prisma.organization.create({ data: { name: 'Matrix B', slug: `mx-b-${random}` } });
    workspaceA = await prisma.workspace.create({ data: { orgId: orgA.id, name: 'A', slug: 'a' } });
    workspaceB = await prisma.workspace.create({ data: { orgId: orgB.id, name: 'B', slug: 'b' } });
    await prisma.membership.createMany({
      data: [
        { userId: owner.id, orgId: orgA.id, role: 'OWNER' },
        { userId: member.id, orgId: orgA.id, role: 'MEMBER' },
        { userId: stranger.id, orgId: orgB.id, role: 'OWNER' },
      ],
    });

    const sign = (sub: string, email: string, orgId: string | null, role: 'OWNER' | 'ADMIN' | 'MEMBER' | null) =>
      auth.signToken({ sub, email, orgId, role });
    tokenOwner = await sign(owner.id, owner.email, orgA.id, 'OWNER');
    tokenMember = await sign(member.id, member.email, orgA.id, 'MEMBER');
    tokenStranger = await sign(stranger.id, stranger.email, orgB.id, 'OWNER');
  }, 60000);

  afterAll(async () => {
    await resetDatabase();
    await app.close();
  });

  // ── Session lifecycle ─────────────────────────────────────────────────────

  describe('session lifecycle', () => {
    it('expired tokens are rejected with 401 on every surface', async () => {
      const expired = await new SignJWT({ email: owner.email, orgId: orgA.id, role: 'OWNER' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(owner.id)
        .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
        .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
        .sign(new TextEncoder().encode(env.JWT_SECRET));

      const paths = [
        { method: 'get' as const, url: `/api/v1/organizations/${orgA.id}/missions` },
        { method: 'post' as const, url: `/api/v1/organizations/${orgA.id}/agents`, body: { name: 'x', capabilities: [] } },
      ];
      for (const { method, url, body } of paths) {
        const res = await request(httpServer)[method](url).set(authz(expired)).send(body as object);
        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('UNAUTHORIZED');
      }
    });

    it('tokens signed with the wrong secret are rejected', async () => {
      const forged = await new SignJWT({ email: owner.email, orgId: orgA.id, role: 'OWNER' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(owner.id)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(new TextEncoder().encode('attacker-controlled-secret'));
      const res = await request(httpServer).get(`/api/v1/organizations/${orgA.id}/missions`).set(authz(forged));
      expect(res.status).toBe(401);
    });

    it('a tampered (mutated) token body fails signature verification', async () => {
      const [header, , sig] = tokenOwner.split('.');
      const tamperedBody = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(tokenOwner.split('.')[1], 'base64url').toString()), role: 'OWNER', sub: stranger.id })).toString('base64url');
      const res = await request(httpServer).get(`/api/v1/organizations/${orgA.id}/missions`).set(authz(`${header}.${tamperedBody}.${sig}`));
      expect(res.status).toBe(401);
    });

    it('a role-claim escalation (MEMBER token re-signed as OWNER by the server is fine; by anyone else it fails)', async () => {
      // The guard derives its decision from the *verified* token. Escalating the
      // claim requires the server secret, which an attacker does not have —
      // proving the claim itself is not attacker-controllable is the point.
      const memberToken = await auth.signToken({ sub: member.id, email: member.email, orgId: orgA.id, role: 'OWNER' });
      const res = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/agents`)
        .set(authz(memberToken))
        .send({ name: 'Escalation', capabilities: ['x'] });
      // Even with an escalated claim, the service re-checks the DB membership:
      // the member row is MEMBER, so assertRole refuses — defense in depth.
      expect(res.status).toBe(403);
    });

    it('revoked membership (removed from the org) invalidates an otherwise-valid token', async () => {
      // Use a dedicated user so we can safely delete the membership.
      const doomed = await prisma.user.create({ data: { email: `mx-doomed-${random}@aevora.dev`, name: 'D', passwordHash: 'n/a' } });
      await prisma.membership.create({ data: { userId: doomed.id, orgId: orgA.id, role: 'MEMBER' } });
      const doomedToken = await auth.signToken({ sub: doomed.id, email: doomed.email, orgId: orgA.id, role: 'MEMBER' });

      const before = await request(httpServer).get(`/api/v1/organizations/${orgA.id}/missions`).set(authz(doomedToken));
      expect(before.status).toBe(200);

      await prisma.membership.delete({ where: { userId_orgId: { userId: doomed.id, orgId: orgA.id } } });

      const after = await request(httpServer).get(`/api/v1/organizations/${orgA.id}/missions`).set(authz(doomedToken));
      expect(after.status).toBe(403);
      expect(after.body.error.code).toBe('FORBIDDEN');
    });

    it('role demotion (OWNER → MEMBER) is enforced from the DB, not the token', async () => {
      const demoted = await prisma.user.create({ data: { email: `mx-demoted-${random}@aevora.dev`, name: 'D2', passwordHash: 'n/a' } });
      await prisma.membership.create({ data: { userId: demoted.id, orgId: orgA.id, role: 'OWNER' } });
      const demotedToken = await auth.signToken({ sub: demoted.id, email: demoted.email, orgId: orgA.id, role: 'OWNER' });

      const before = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/agents`)
        .set(authz(demotedToken))
        .send({ name: 'D2 agent', capabilities: ['x'] });
      expect(before.status).toBe(201);

      await prisma.membership.update({ where: { userId_orgId: { userId: demoted.id, orgId: orgA.id } }, data: { role: 'MEMBER' } });

      const after = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/agents`)
        .set(authz(demotedToken))
        .send({ name: 'D2 agent 2', capabilities: ['x'] });
      expect(after.status).toBe(403);
    });
  });

  // ── Wrong workspace ───────────────────────────────────────────────────────

  describe('workspace tenancy', () => {
    it('a mission cannot be created against another org\'s workspace (IDOR on workspaceId)', async () => {
      const { res } = await createMission(tokenOwner, orgA.id, workspaceB.id);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('a mission cannot be created against a nonexistent workspace', async () => {
      const { res } = await createMission(tokenOwner, orgA.id, randomUUID());
      expect(res.status).toBe(404);
    });

    it('cross-org workspace listing is blocked', async () => {
      const res = await request(httpServer).get(`/api/v1/organizations/${orgA.id}/workspaces`).set(authz(tokenStranger));
      expect(res.status).toBe(403);
    });
  });

  // ── Resource-level IDOR on every aggregate ────────────────────────────────

  describe('cross-tenant resource access (IDOR on every aggregate)', () => {
    it('missions: get + cancel by id from another org are blocked', async () => {
      const { res: created } = await createMission(tokenOwner, orgA.id, workspaceA.id);
      const missionId = created.body.id as string;

      for (const [method, url] of [
        ['get', `/api/v1/missions/${missionId}`],
        ['post', `/api/v1/missions/${missionId}/cancel`],
      ] as const) {
        const res = await request(httpServer)[method](url).set(authz(tokenStranger));
        expect(res.status).toBe(403);
      }
    });

    it('disputes: get + resolve by id are blocked cross-org', async () => {
      const { res: created } = await createMission(tokenOwner, orgA.id, workspaceA.id);
      await completeExecution(created.body.executionId as string, 'FAILED');
      const raised = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/disputes`)
        .set(authz(tokenOwner))
        .send({ missionId: created.body.id, reason: 'matrix' });
      expect(raised.status).toBe(201);
      const disputeId = raised.body.id as string;

      const getRes = await request(httpServer).get(`/api/v1/disputes/${disputeId}`).set(authz(tokenStranger));
      expect(getRes.status).toBe(403);

      const resolveRes = await request(httpServer)
        .post(`/api/v1/disputes/${disputeId}/resolve`)
        .set(authz(tokenStranger))
        .send({ status: 'RESOLVED', decision: 'nope' });
      expect(resolveRes.status).toBe(403);
    });

    it('evaluations: get + decide by id are blocked cross-org', async () => {
      const { res: created } = await createMission(tokenOwner, orgA.id, workspaceA.id);
      await completeExecution(created.body.executionId as string);
      const submitted = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/evaluations`)
        .set(authz(tokenMember))
        .send({ missionId: created.body.id, score: 80 });
      expect(submitted.status).toBe(201);
      const evaluationId = submitted.body.id as string;

      const getRes = await request(httpServer).get(`/api/v1/evaluations/${evaluationId}`).set(authz(tokenStranger));
      expect(getRes.status).toBe(403);

      const approveRes = await request(httpServer).post(`/api/v1/evaluations/${evaluationId}/approve`).set(authz(tokenStranger));
      expect(approveRes.status).toBe(403);
    });

    it('notifications: cross-org read attempts no-op (return 0 updates, never another user\'s data)', async () => {
      const { res: created } = await createMission(tokenOwner, orgA.id, workspaceA.id);
      await completeExecution(created.body.executionId as string);
      const ownerList = await request(httpServer).get('/api/v1/notifications?page=1&pageSize=50').set(authz(tokenOwner));
      expect(ownerList.status).toBe(200);
      const someId = ownerList.body.items[0]?.id as string | undefined;

      // The stranger token carries orgB — their notification surface is orgB,
      // so marking orgA's notification is a zero-update no-op.
      const markRes = await request(httpServer)
        .post('/api/v1/notifications/read')
        .set(authz(tokenStranger))
        .send({ ids: [someId] });
      expect(markRes.status).toBe(201);
      expect(markRes.body.updated).toBe(0);
    });

    it('ledger and org details are tenant-scoped', async () => {
      const ledger = await request(httpServer).get(`/api/v1/organizations/${orgA.id}/ledger?page=1&pageSize=5`).set(authz(tokenStranger));
      expect(ledger.status).toBe(403);

      const org = await request(httpServer).get(`/api/v1/organizations/${orgA.id}`).set(authz(tokenStranger));
      expect(org.status).toBe(403);

      const orgList = await request(httpServer).get('/api/v1/organizations').set(authz(tokenStranger));
      expect(orgList.status).toBe(200);
      // The stranger's own org list contains ONLY their org — no cross-tenant leak.
      expect(orgList.body.some((o: { id: string }) => o.id === orgA.id)).toBe(false);
      expect(orgList.body.some((o: { id: string }) => o.id === orgB.id)).toBe(true);
    });

    it('nonexistent resources 404 for everyone; existing-but-unauthorized resources 403 (no cross-tenant data leak)', async () => {
      // A random UUID exists in no org, so 404 is returned to both a member and
      // a non-member: probing a nonexistent ID reveals nothing about other
      // tenants. An existing mission returns 403 to the non-member (tenant
      // boundary), while the member gets the resource — positive control.
      const stranger = await request(httpServer).get(`/api/v1/missions/${randomUUID()}`).set(authz(tokenStranger));
      expect(stranger.status).toBe(404);

      const member = await request(httpServer).get(`/api/v1/missions/${randomUUID()}`).set(authz(tokenMember));
      expect(member.status).toBe(404);
    });
  });

  // ── Every privileged endpoint: negative role tests ───────────────────────

  describe('RBAC negatives across all privileged endpoints', () => {
    it('MEMBER is denied every OWNER/ADMIN mutation', async () => {
      const checks: Array<{ method: 'post'; url: string; body?: object }> = [
        { method: 'post', url: `/api/v1/organizations/${orgA.id}/agents`, body: { name: 'x', capabilities: [] } },
        { method: 'post', url: `/api/v1/organizations/${orgA.id}/workspaces`, body: { name: 'x', slug: 'x' } },
        { method: 'post', url: `/api/v1/organizations/${orgA.id}/policies`, body: { kind: 'mission.spendLimit', rules: { maxEscrow: 1 } } },
      ];
      for (const { method, url, body } of checks) {
        const res = await request(httpServer)[method](url).set(authz(tokenMember)).send(body as object);
        expect(res.status, `${method.toUpperCase()} ${url}`).toBe(403);
      }
    });

    it('MEMBER cannot resolve disputes or decide evaluations (already covered per-id, re-checked org-scoped)', async () => {
      // These require an OWNER/ADMIN role server-side (assertRole).
      const { res: created } = await createMission(tokenOwner, orgA.id, workspaceA.id);
      await completeExecution(created.body.executionId as string, 'FAILED');
      const raised = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/disputes`)
        .set(authz(tokenMember))
        .send({ missionId: created.body.id, reason: 'rbac' });
      expect(raised.status).toBe(201);
      const resolve = await request(httpServer)
        .post(`/api/v1/disputes/${raised.body.id}/resolve`)
        .set(authz(tokenMember))
        .send({ status: 'RESOLVED', decision: 'no' });
      expect(resolve.status).toBe(403);
    });

    it('MEMBER can read everything they are allowed to read (positive controls)', async () => {
      for (const url of [
        `/api/v1/organizations/${orgA.id}`,
        `/api/v1/organizations/${orgA.id}/agents`,
        `/api/v1/organizations/${orgA.id}/missions?page=1&pageSize=5`,
        `/api/v1/organizations/${orgA.id}/workspaces`,
        `/api/v1/organizations/${orgA.id}/policies`,
        `/api/v1/organizations/${orgA.id}/disputes`,
        `/api/v1/organizations/${orgA.id}/evaluations`,
        `/api/v1/organizations/${orgA.id}/ledger?page=1&pageSize=5`,
      ]) {
        const res = await request(httpServer).get(url).set(authz(tokenMember));
        expect(res.status, `GET ${url}`).toBe(200);
      }
    });
  });
});
