/**
 * PROMPT 05 security gate — integration suite against a real Postgres.
 *
 * The gate requires both halves of authorization to be proven:
 *   "Can an authorized user perform the action?"          (positive)
 *   "Can an unauthorized user definitely NOT do it?"      (negative)
 *
 * Covered here:
 *   - authentication enforcement (401 + error contract)
 *   - tenant escape / IDOR across organizations (403)
 *   - RBAC negatives: MEMBER cannot register agents / create workspaces /
 *     define policies / resolve disputes / decide evaluations
 *   - RBAC positives: MEMBER can read + create missions
 *   - idempotency replay: same Idempotency-Key → same mission, single escrow
 *   - ABAC: org escrow spend-limit policy enforced before money moves
 *   - untrusted content: evidence payload size caps rejected at the boundary
 *   - dispute lifecycle (raise/resolve, illegal transitions → 409)
 *   - evaluation lifecycle (submit on SUCCEEDED only, unique, decide)
 *   - internal API key enforcement
 *   - duplicate completion idempotency (single settlement)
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
import { env } from '../src/config/env';

const random = randomUUID().slice(0, 8);

describe('PROMPT 05 security gate', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let auth: AuthService;
  let httpServer: ReturnType<NestExpressApplication['getHttpServer']>;

  // Fixtures
  let orgA: { id: string };
  let workspaceA: { id: string };
  let tokenOwner: string;
  let tokenMember: string;
  let tokenOther: string;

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

  /** Register a fresh agent (OWNER/ADMIN action) and return its record. */
  async function registerAgent() {
    const res = await request(httpServer)
      .post(`/api/v1/organizations/${orgA.id}/agents`)
      .set(authz(tokenOwner))
      .send({ name: `Agent ${random}-${Date.now()}`, capabilities: ['x'] });
    expect(res.status).toBe(201);
    return res.body as { id: string; trustScore: number };
  }

  /**
   * Create a mission with a brand-new agent each time. Agents go BUSY once
   * they accept a mission, so reusing one agent across tests would starve
   * every subsequent create with a 409.
   */
  async function createMission(token: string, overrides: Record<string, unknown> = {}, idempotencyKey?: string) {
    const freshAgent = await registerAgent();
    const req = request(httpServer)
      .post(`/api/v1/organizations/${orgA.id}/missions`)
      .set(authz(token));
    if (idempotencyKey) req.set('Idempotency-Key', idempotencyKey);
    const res = await req.send({
      workspaceId: workspaceA.id,
      agentId: freshAgent.id,
      title: `Mission ${random}`,
      objective: 'A test objective',
      escrowAmount: 50,
      ...overrides,
    });
    return { res, agentId: freshAgent.id };
  }

  async function completeExecution(executionId: string, status: 'SUCCEEDED' | 'FAILED' = 'SUCCEEDED') {
    return request(httpServer)
      .post(`/api/v1/internal/executions/${executionId}/complete`)
      .set(internal)
      .send({
        status,
        stepsTotal: 5,
        stepsCompleted: 5,
        resultSummary: 'finished',
        evidence: [{ kind: 'report', payload: { ok: true } }],
      });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    // Same wiring as main.ts — any drift here is a test artifact, not a config.
    configureApp(app);
    await app.init();
    httpServer = app.getHttpServer();
    prisma = app.get(PrismaService);
    auth = app.get(AuthService);

    await resetDatabase();

    const owner = await prisma.user.create({
      data: { email: `owner-${random}@aevora.dev`, name: 'Owner', passwordHash: 'n/a' },
    });
    const member = await prisma.user.create({
      data: { email: `member-${random}@aevora.dev`, name: 'Member', passwordHash: 'n/a' },
    });
    const other = await prisma.user.create({
      data: { email: `other-${random}@aevora.dev`, name: 'Other', passwordHash: 'n/a' },
    });
    orgA = await prisma.organization.create({
      data: { name: 'Org A', slug: `org-a-${random}` },
    });
    const orgB = await prisma.organization.create({
      data: { name: 'Org B', slug: `org-b-${random}` },
    });
    workspaceA = await prisma.workspace.create({
      data: { orgId: orgA.id, name: 'Default', slug: 'default' },
    });
    await prisma.membership.createMany({
      data: [
        { userId: owner.id, orgId: orgA.id, role: 'OWNER' },
        { userId: member.id, orgId: orgA.id, role: 'MEMBER' },
        { userId: other.id, orgId: orgB.id, role: 'OWNER' },
      ],
    });
    tokenOwner = await auth.signToken({
      sub: owner.id,
      email: owner.email,
      orgId: orgA.id,
      role: 'OWNER',
    });
    tokenMember = await auth.signToken({
      sub: member.id,
      email: member.email,
      orgId: orgA.id,
      role: 'MEMBER',
    });
    tokenOther = await auth.signToken({
      sub: other.id,
      email: other.email,
      orgId: orgB.id,
      role: 'OWNER',
    });
  }, 60000);

  afterAll(async () => {
    await resetDatabase();
    await app.close();
  });

  describe('authentication', () => {
    it('rejects unauthenticated requests with the error contract (401)', async () => {
      const res = await request(httpServer).get('/api/v1/organizations');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
      expect(typeof res.body.error.correlationId).toBe('string');
      expect(res.headers['x-correlation-id']).toBeDefined();
      expect(res.body.error.retryable).toBe(false);
    });
  });

  describe('tenant isolation (IDOR / tenant escape)', () => {
    it('blocks a user of org B from reading org A resources', async () => {
      for (const path of [
        `/api/v1/organizations/${orgA.id}/missions`,
        `/api/v1/organizations/${orgA.id}/agents`,
        `/api/v1/organizations/${orgA.id}/workspaces`,
        `/api/v1/organizations/${orgA.id}/policies`,
        `/api/v1/organizations/${orgA.id}/disputes`,
        `/api/v1/organizations/${orgA.id}/evaluations`,
      ]) {
        const res = await request(httpServer).get(path).set(authz(tokenOther));
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
      }
    });

    it('blocks cross-org access by resource id (IDOR)', async () => {
      const { res: created } = await createMission(tokenOwner);
      expect(created.status).toBe(201);
      const missionId = created.body.id as string;

      const byId = await request(httpServer)
        .get(`/api/v1/missions/${missionId}`)
        .set(authz(tokenOther));
      expect(byId.status).toBe(403);
      expect(byId.body.error.code).toBe('FORBIDDEN');

      const cancel = await request(httpServer)
        .post(`/api/v1/missions/${missionId}/cancel`)
        .set(authz(tokenOther));
      expect(cancel.status).toBe(403);

      // The owner (authorized) can see it — positive control.
      const ownerView = await request(httpServer)
        .get(`/api/v1/missions/${missionId}`)
        .set(authz(tokenOwner));
      expect(ownerView.status).toBe(200);
      expect(ownerView.body.id).toBe(missionId);
    });
  });

  describe('RBAC (role-based authorization)', () => {
    it('MEMBER cannot register agents (negative)', async () => {
      const res = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/agents`)
        .set(authz(tokenMember))
        .send({ name: 'Rogue', capabilities: ['x'] });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('MEMBER cannot create workspaces (negative)', async () => {
      const res = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/workspaces`)
        .set(authz(tokenMember))
        .send({ name: 'Rogue WS', slug: 'rogue-ws' });
      expect(res.status).toBe(403);
    });

    it('MEMBER cannot cancel missions — cancelling moves money (negative)', async () => {
      const { res: created } = await createMission(tokenMember);
      const cancel = await request(httpServer)
        .post(`/api/v1/missions/${created.body.id}/cancel`)
        .set(authz(tokenMember));
      expect(cancel.status).toBe(403);
      expect(cancel.body.error.code).toBe('FORBIDDEN');
    });

    it('MEMBER cannot define policies (negative)', async () => {
      const res = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/policies`)
        .set(authz(tokenMember))
        .send({ kind: 'mission.spendLimit', rules: { maxEscrow: 10 } });
      expect(res.status).toBe(403);
    });

    it('OWNER can register an agent with a public key (positive)', async () => {
      const res = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/agents`)
        .set(authz(tokenOwner))
        .send({
          name: `Alpha ${random}`,
          description: 'Primary agent',
          capabilities: ['research', 'writing'],
          publicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI test-key',
        });
      expect(res.status).toBe(201);
      expect(res.body.publicKey).toContain('ssh-ed25519');
      expect(res.body.trustScore).toBe(50);
    });

    it('MEMBER can read org state and create missions (positive)', async () => {
      const list = await request(httpServer)
        .get(`/api/v1/organizations/${orgA.id}/agents`)
        .set(authz(tokenMember));
      expect(list.status).toBe(200);
      expect(Array.isArray(list.body)).toBe(true);

      const { res: created } = await createMission(tokenMember);
      expect(created.status).toBe(201);
      expect(created.body.id).toBeDefined();
    });
  });

  describe('idempotency', () => {
    it('replays of the same Idempotency-Key return the original mission with a single escrow', async () => {
      const key = `create-${random}`;
      const first = await createMission(tokenOwner, {}, key);
      expect(first.res.status).toBe(201);
      const missionId = first.res.body.id as string;

      const replay = await createMission(tokenOwner, {}, key);
      expect(replay.res.status).toBe(201);
      expect(replay.res.body.id).toBe(missionId);
      expect(replay.res.body.duplicate).toBe(true);

      const escrowCount = await prisma.ledgerEntry.count({
        where: { missionId, kind: 'ESCROW' },
      });
      expect(escrowCount).toBe(1);
    });

    it('a duplicate completion never double-settles', async () => {
      const { res: created } = await createMission(tokenOwner);
      const executionId = created.body.executionId as string;

      const first = await completeExecution(executionId);
      expect(first.status).toBe(201);
      expect(first.body.ok).toBe(true);

      const replay = await completeExecution(executionId);
      expect(replay.status).toBe(201);
      expect(replay.body.duplicate).toBe(true);

      const settlements = await prisma.ledgerEntry.count({
        where: { missionId: created.body.id, kind: 'SETTLEMENT' },
      });
      expect(settlements).toBe(1);
    });
  });

  describe('ABAC — escrow spend-limit policy', () => {
    it('enforces the org spend limit before escrow is committed', async () => {
      const defined = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/policies`)
        .set(authz(tokenOwner))
        .send({ kind: 'mission.spendLimit', rules: { maxEscrow: 10 }, enabled: true });
      expect(defined.status).toBe(201);

      const over = await createMission(tokenOwner, { escrowAmount: 100 });
      expect(over.res.status).toBe(403);
      expect(over.res.body.error.code).toBe('FORBIDDEN');

      const under = await createMission(tokenOwner, { escrowAmount: 5 });
      expect(under.res.status).toBe(201);

      // Leave the org unconstrained for later tests.
      const disabled = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/policies/mission.spendLimit/enabled`)
        .set(authz(tokenOwner))
        .send({ enabled: false });
      expect(disabled.status).toBe(201);
    });
  });

  describe('untrusted content — evidence payload caps', () => {
    it('rejects oversized evidence payloads with VALIDATION_FAILED', async () => {
      const { res: created } = await createMission(tokenOwner);
      const executionId = created.body.executionId as string;

      const res = await request(httpServer)
        .post(`/api/v1/internal/executions/${executionId}/complete`)
        .set(internal)
        .send({
          status: 'SUCCEEDED',
          stepsTotal: 1,
          stepsCompleted: 1,
          evidence: [{ kind: 'report', payload: { blob: 'x'.repeat(300 * 1024) } }],
        });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(res.body.error.fieldErrors).toBeDefined();
      expect(res.body.error.fieldErrors[0].field).toContain('evidence');

      // The mission must remain untouched by the rejected payload.
      const mission = await prisma.mission.findUnique({
        where: { id: created.body.id },
      });
      expect(mission?.status).toBe('PENDING');
    });
  });

  describe('reputation (server-computed, never client-supplied)', () => {
    it('reflects outcomes after a successful mission', async () => {
      const { res: created, agentId } = await createMission(tokenOwner);
      await completeExecution(created.body.executionId as string);

      const list = await request(httpServer)
        .get(`/api/v1/organizations/${orgA.id}/agents`)
        .set(authz(tokenOwner));
      const me = list.body.find((a: { id: string }) => a.id === agentId);
      expect(me.reputation.outcomes.succeeded).toBeGreaterThanOrEqual(1);
      // One completed outcome → confidence = 1/(1+1) = 0.5 exactly.
      expect(me.reputation.confidence).toBe(0.5);
      expect(me.trustScore).toBe(55);

      const ledger = await prisma.ledgerEntry.findFirst({
        where: { missionId: created.body.id, kind: 'SETTLEMENT' },
      });
      expect(ledger).toBeDefined();
    });
  });

  describe('disputes', () => {
    it('cannot raise a dispute on a non-terminal mission (409)', async () => {
      const { res: created } = await createMission(tokenOwner);
      const executionId = created.body.executionId as string;
      await request(httpServer)
        .post(`/api/v1/internal/executions/${executionId}/progress`)
        .set(internal)
        .send({ stepsTotal: 5, stepsCompleted: 1 });

      const res = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/disputes`)
        .set(authz(tokenMember))
        .send({ missionId: created.body.id, reason: 'still running' });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONFLICT');
    });

    it('full lifecycle: raise (member) → resolve requires OWNER/ADMIN → resolve → illegal re-resolve', async () => {
      const { res: created } = await createMission(tokenOwner);
      await completeExecution(created.body.executionId as string, 'FAILED');

      const raised = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/disputes`)
        .set(authz(tokenMember))
        .send({ missionId: created.body.id, reason: 'quality below spec' });
      expect(raised.status).toBe(201);
      expect(raised.body.status).toBe('OPEN');
      const disputeId = raised.body.id as string;

      // MEMBER cannot resolve — OWNER/ADMIN only.
      const memberResolve = await request(httpServer)
        .post(`/api/v1/disputes/${disputeId}/resolve`)
        .set(authz(tokenMember))
        .send({ status: 'RESOLVED', decision: 'nope' });
      expect(memberResolve.status).toBe(403);

      const resolved = await request(httpServer)
        .post(`/api/v1/disputes/${disputeId}/resolve`)
        .set(authz(tokenOwner))
        .send({ status: 'RESOLVED', decision: 'refund 50%' });
      expect(resolved.status).toBe(201);
      expect(resolved.body.status).toBe('RESOLVED');
      expect(resolved.body.decision).toBe('refund 50%');

      const again = await request(httpServer)
        .post(`/api/v1/disputes/${disputeId}/resolve`)
        .set(authz(tokenOwner))
        .send({ status: 'REJECTED', decision: 'too late' });
      expect(again.status).toBe(409);
    });
  });

  describe('evaluations', () => {
    it('only succeeded missions can be evaluated; one evaluation per evaluator', async () => {
      const { res: created } = await createMission(tokenOwner);
      const missionId = created.body.id as string;

      // PENDING mission → 409.
      const premature = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/evaluations`)
        .set(authz(tokenMember))
        .send({ missionId, score: 90 });
      expect(premature.status).toBe(409);

      await completeExecution(created.body.executionId as string);

      const submitted = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/evaluations`)
        .set(authz(tokenMember))
        .send({ missionId, score: 90 });
      expect(submitted.status).toBe(201);
      expect(submitted.body.status).toBe('SUBMITTED');
      const evaluationId = submitted.body.id as string;

      // Duplicate by the same evaluator → 409 (DB unique constraint).
      const duplicate = await request(httpServer)
        .post(`/api/v1/organizations/${orgA.id}/evaluations`)
        .set(authz(tokenMember))
        .send({ missionId, score: 10 });
      expect(duplicate.status).toBe(409);

      // MEMBER cannot decide; OWNER can; double decision is illegal.
      const memberDecide = await request(httpServer)
        .post(`/api/v1/evaluations/${evaluationId}/approve`)
        .set(authz(tokenMember));
      expect(memberDecide.status).toBe(403);

      const approved = await request(httpServer)
        .post(`/api/v1/evaluations/${evaluationId}/approve`)
        .set(authz(tokenOwner));
      expect(approved.status).toBe(201);
      expect(approved.body.status).toBe('APPROVED');

      const reDecide = await request(httpServer)
        .post(`/api/v1/evaluations/${evaluationId}/reject`)
        .set(authz(tokenOwner));
      expect(reDecide.status).toBe(409);
    });
  });

  describe('notifications', () => {
    it('fan out mission outcomes to every org member', async () => {
      const { res: created } = await createMission(tokenOwner);
      await completeExecution(created.body.executionId as string);

      for (const token of [tokenOwner, tokenMember]) {
        const res = await request(httpServer).get('/api/v1/notifications?page=1&pageSize=50').set(authz(token));
        expect(res.status).toBe(200);
        const mine = res.body.items.filter(
          (n: { type: string }) => n.type === 'mission.succeeded',
        );
        expect(mine.length).toBeGreaterThanOrEqual(1);
        expect(mine[0].payload.missionId).toBe(created.body.id);
        expect(mine[0].readAt).toBeNull();
      }
    });

    it('reports unread count and honors the unreadOnly filter', async () => {
      const count = await request(httpServer)
        .get('/api/v1/notifications/unread-count')
        .set(authz(tokenMember));
      expect(count.status).toBe(200);
      expect(count.body.count).toBeGreaterThan(0);

      const filtered = await request(httpServer)
        .get('/api/v1/notifications?unreadOnly=true&page=1&pageSize=50')
        .set(authz(tokenMember));
      expect(filtered.status).toBe(200);
      expect(filtered.body.items.length).toBeGreaterThan(0);
      expect(filtered.body.items.every((n: { readAt: string | null }) => n.readAt === null)).toBe(true);
    });

    it('cannot mark another user\'s notification as read', async () => {
      const mine = await request(httpServer)
        .get('/api/v1/notifications?page=1&pageSize=1')
        .set(authz(tokenMember));
      const ownerList = await request(httpServer)
        .get('/api/v1/notifications?page=1&pageSize=50')
        .set(authz(tokenOwner));
      const ownersNotification = ownerList.body.items.find(
        (n: { readAt: string | null }) => n.readAt === null,
      );

      // The id belongs to the owner — the member's scoped update must no-op.
      const res = await request(httpServer)
        .post('/api/v1/notifications/read')
        .set(authz(tokenMember))
        .send({ ids: [ownersNotification.id] });
      expect(res.status).toBe(201);
      expect(res.body.updated).toBe(0);

      // Sanity: the member still has their own unread item.
      expect(mine.body.items.length).toBeGreaterThan(0);
    });

    it('mark-all-read clears the badge', async () => {
      const res = await request(httpServer)
        .post('/api/v1/notifications/read-all')
        .set(authz(tokenOwner));
      expect(res.status).toBe(201);
      expect(res.body.updated).toBeGreaterThan(0);

      const count = await request(httpServer)
        .get('/api/v1/notifications/unread-count')
        .set(authz(tokenOwner));
      expect(count.body.count).toBe(0);
    });
  });

  describe('internal API surface', () => {
    it('rejects requests without the internal key (401)', async () => {
      const res = await request(httpServer)
        .post('/api/v1/internal/executions/some-id/complete')
        .send({ status: 'SUCCEEDED', stepsTotal: 1, stepsCompleted: 1 });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });
  });

  describe('PROMPT 08 observability gate — correlation/trace propagation', () => {
    it('echoes correlation and W3C traceparent headers on every response', async () => {
      const res = await request(httpServer)
        .get('/api/v1/organizations')
        .set(authz(tokenOwner))
        .set('x-correlation-id', 'e2e-corr-123')
        .set('traceparent', '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01');
      expect(res.status).toBe(200);
      // Client-supplied correlation id is echoed back unchanged.
      expect(res.headers['x-correlation-id']).toBe('e2e-corr-123');
      // A valid W3C traceparent: 00-<32 hex traceId>-<16 hex spanId>-<flags>.
      const traceparent = res.headers['traceparent'] as string;
      expect(traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
      // The API adopted the caller's trace id, minting a new span for the request.
      expect(traceparent.startsWith('00-4bf92f3577b34da6a3ce929d0e0e4736-')).toBe(true);
      expect(traceparent.split('-')[2]).not.toBe('00f067aa0ba902b7');
    });

    it('persists the correlation id on audit rows so a failure can be traced to its request', async () => {
      const correlationId = `e2e-audit-${randomUUID()}`;
      const traceparent = `00-${randomUUID().replaceAll('-', '')}-9b8a0b2c3d4e5f60-01`;
      const { res: created } = await createMission(tokenOwner);
      expect(created.status).toBe(201);
      const missionId = created.body.id as string;

      // Complete the mission with the internal API (trace/correlation forwarded
      // by the worker in production) and verify the audit trail keeps the link.
      const completed = await request(httpServer)
        .post(`/api/v1/internal/executions/${created.body.executionId}/complete`)
        .set(internal)
        .set('x-correlation-id', correlationId)
        .set('traceparent', traceparent)
        .send({
          status: 'SUCCEEDED',
          stepsTotal: 5,
          stepsCompleted: 5,
          resultSummary: 'finished',
          evidence: [{ kind: 'report', payload: { ok: true } }],
        });
      expect(completed.status).toBe(201);

      // The mission.succeeded audit row carries the exact correlation id that
      // rode the internal request — the gate's traceable-failure requirement.
      const audit = await prisma.auditLog.findFirst({
        where: { eventType: 'mission.succeeded', aggregateId: missionId },
      });
      expect(audit).toBeDefined();
      expect(audit?.correlationId).toBe(correlationId);
      // Outcome is populated (PROMPT 08: actor/action/resource/outcome/correlation).
      expect(audit?.outcome).toBe('SUCCEEDED');
      expect(audit?.actorId).toBeNull(); // internal service — no user actor

      // The outbox envelope also carries the correlation id, so event consumers
      // (realtime, workers) can continue the trace from the stream.
      const outbox = await prisma.outboxEvent.findFirst({
        where: { eventType: 'mission.succeeded', aggregateId: missionId },
      });
      expect(outbox?.correlationId).toBe(correlationId);
    });

    it('mints correlation ids for requests that do not send one', async () => {
      const res = await request(httpServer).get('/api/v1/organizations').set(authz(tokenOwner));
      expect(res.status).toBe(200);
      expect(res.headers['x-correlation-id']).toBeDefined();
      expect(String(res.headers['x-correlation-id']).length).toBeGreaterThan(10);
      expect(res.headers['traceparent']).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    });
  });
});
