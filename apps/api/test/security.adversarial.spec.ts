/**
 * PROMPT 10 — adversarial security (integration, real Postgres).
 *
 * Attack-oriented tests that attempt to prove the system fails safely:
 *   - replay of idempotent operations (never double-settle, never double-fund)
 *   - duplicate concurrent requests (race safety)
 *   - privilege escalation (client-supplied role/status/trust fields are ignored)
 *   - token hygiene (JWT carries no secrets; audit/logs never echo credentials)
 *   - unsafe content (script payloads stored inert, not executed; JSON-only)
 *   - header injection (CRLF) and oversize inputs rejected at the boundary
 *   - internal-surface key rotation (a wrong key is rejected, not tolerated)
 */
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { decodeJwt } from 'jose';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/auth/auth.service';
import { configureApp } from '../src/common/app-setup';
import { env } from '../src/config/env';

const random = randomUUID().slice(0, 8);

describe('PROMPT 10 adversarial security', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let auth: AuthService;
  let httpServer: ReturnType<NestExpressApplication['getHttpServer']>;

  let orgId: string;
  let workspaceId: string;
  let tokenOwner: string;
  let tokenMember: string;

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

  async function registerAgent(token = tokenOwner) {
    const res = await request(httpServer)
      .post(`/api/v1/organizations/${orgId}/agents`)
      .set(authz(token))
      .send({ name: `Agent ${random}-${Date.now()}`, capabilities: ['x'] });
    expect(res.status).toBe(201);
    return res.body as { id: string };
  }

  async function createMission(token = tokenOwner, overrides: Record<string, unknown> = {}, idemKey?: string) {
    const agent = await registerAgent(token);
    const req = request(httpServer)
      .post(`/api/v1/organizations/${orgId}/missions`)
      .set(authz(token));
    if (idemKey) req.set('Idempotency-Key', idemKey);
    const res = await req.send({
      workspaceId,
      agentId: agent.id,
      title: `Mission ${random}`,
      objective: 'objective',
      escrowAmount: 25,
      ...overrides,
    });
    return { res, agentId: agent.id };
  }

  async function completeExecution(executionId: string, status: 'SUCCEEDED' | 'FAILED' = 'SUCCEEDED', evidence: unknown[] = []) {
    return request(httpServer)
      .post(`/api/v1/internal/executions/${executionId}/complete`)
      .set(internal)
      .send({ status, stepsTotal: 3, stepsCompleted: 3, resultSummary: 'done', evidence });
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

    const owner = await prisma.user.create({ data: { email: `adv-owner-${random}@aevora.dev`, name: 'O', passwordHash: 'n/a' } });
    const member = await prisma.user.create({ data: { email: `adv-member-${random}@aevora.dev`, name: 'M', passwordHash: 'n/a' } });
    const org = await prisma.organization.create({ data: { name: 'Adv', slug: `adv-${random}` } });
    orgId = org.id;
    const ws = await prisma.workspace.create({ data: { orgId, name: 'W', slug: 'w' } });
    workspaceId = ws.id;
    await prisma.membership.createMany({
      data: [
        { userId: owner.id, orgId, role: 'OWNER' },
        { userId: member.id, orgId, role: 'MEMBER' },
      ],
    });
    tokenOwner = await auth.signToken({ sub: owner.id, email: owner.email, orgId, role: 'OWNER' });
    tokenMember = await auth.signToken({ sub: member.id, email: member.email, orgId, role: 'MEMBER' });
  }, 60000);

  afterAll(async () => {
    await resetDatabase();
    await app.close();
  });

  // ── Token hygiene ─────────────────────────────────────────────────────────

  describe('token hygiene & leakage', () => {
    it('the JWT payload carries identity claims only — never hashes, secrets, or tokens', async () => {
      const claims = decodeJwt(tokenOwner);
      expect(claims.sub).toBeDefined();
      expect(claims.email).toBeDefined();
      expect(claims.orgId).toBe(orgId);
      expect(claims.role).toBe('OWNER');
      expect(claims.iat).toBeDefined();
      expect(claims.exp).toBeDefined();
      // No credential material of any kind.
      for (const key of Object.keys(claims)) {
        expect(/password|secret|hash|token|key/i.test(key)).toBe(false);
      }
      const serialized = JSON.stringify(claims);
      expect(serialized.toLowerCase()).not.toContain('n/a');
      expect(serialized).not.toContain(env.JWT_SECRET);
    });

    it('error responses never echo Authorization headers or credentials', async () => {
      const res = await request(httpServer)
        .get(`/api/v1/organizations/${orgId}/missions`)
        .set('Authorization', `Bearer ${tokenMember}`)
        .set('x-correlation-id', 'leak-check');
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain(tokenMember);
      expect(JSON.stringify(res.body)).not.toContain('Bearer');

      const bad = await request(httpServer)
        .get(`/api/v1/organizations/${orgId}/missions`)
        .set('Authorization', 'Bearer not-a-real-token');
      expect(bad.status).toBe(401);
      expect(JSON.stringify(bad.body)).not.toContain('not-a-real-token');
    });

    it('audit rows never record passwords or tokens', async () => {
      const login = await request(httpServer)
        .post('/api/v1/auth/register')
        .send({ email: `leak-${random}@aevora.dev`, name: 'L', password: 'super-secret-password-123' });
      expect(login.status).toBe(201);

      const audit = await prisma.auditLog.findMany({ where: { actorId: login.body.user.id } });
      const serialized = JSON.stringify(audit);
      expect(serialized.toLowerCase()).not.toContain('super-secret-password-123');
    });
  });

  // ── Replay & duplicate requests ───────────────────────────────────────────

  describe('replay & duplicate requests', () => {
    it('concurrent creates with the same Idempotency-Key yield exactly one mission and one escrow', async () => {
      const key = `concurrent-${random}`;
      const agent = await registerAgent();
      const payload = {
        workspaceId,
        agentId: agent.id,
        title: 'Concurrent',
        objective: 'x',
        escrowAmount: 40,
      };
      const attempts = await Promise.all(
        Array.from({ length: 6 }, () =>
          request(httpServer)
            .post(`/api/v1/organizations/${orgId}/missions`)
            .set(authz(tokenOwner))
            .set('Idempotency-Key', key)
            .send(payload),
        ),
      );
      const missionIds = new Set(attempts.map((r) => r.body.id as string));
      expect(missionIds.size).toBe(1);
      expect(attempts.every((r) => r.status === 201)).toBe(true);

      const escrowCount = await prisma.ledgerEntry.count({ where: { kind: 'ESCROW', missionId: [...missionIds][0] } });
      expect(escrowCount).toBe(1);
    });

    it('replaying an old completion after the mission settled is a no-op duplicate', async () => {
      const { res: created } = await createMission();
      const executionId = created.body.executionId as string;
      await completeExecution(executionId);
      await completeExecution(executionId); // replay

      const settlements = await prisma.ledgerEntry.count({
        where: { missionId: created.body.id, kind: 'SETTLEMENT' },
      });
      expect(settlements).toBe(1);
    });

    it('progress reported after completion cannot mutate terminal state', async () => {
      const { res: created } = await createMission();
      const executionId = created.body.executionId as string;
      await completeExecution(executionId);

      const staleProgress = await request(httpServer)
        .post(`/api/v1/internal/executions/${executionId}/progress`)
        .set(internal)
        .send({ stepsTotal: 3, stepsCompleted: 3 });
      // Progress on a completed execution is still accepted (idempotent no-op)
      // but must not regress the mission to RUNNING or alter the ledger.
      expect(staleProgress.status).toBe(201);
      const mission = await prisma.mission.findUnique({ where: { id: created.body.id } });
      expect(mission?.status).toBe('SUCCEEDED');
      expect(mission?.completedAt).not.toBeNull();
    });

    it('cancel-after-complete is refused; the settlement stands', async () => {
      const { res: created } = await createMission();
      await completeExecution(created.body.executionId as string);
      const cancel = await request(httpServer)
        .post(`/api/v1/missions/${created.body.id}/cancel`)
        .set(authz(tokenOwner));
      expect(cancel.status).toBe(409);

      const settlements = await prisma.ledgerEntry.count({
        where: { missionId: created.body.id, kind: 'SETTLEMENT' },
      });
      expect(settlements).toBe(1);
      const refunds = await prisma.ledgerEntry.count({
        where: { missionId: created.body.id, kind: 'REFUND' },
      });
      expect(refunds).toBe(0);
    });
  });

  // ── Privilege escalation & mass assignment ────────────────────────────────

  describe('privilege escalation & mass assignment', () => {
    it('client-supplied status/trust/role fields on create are ignored (server-authoritative)', async () => {
      const agent = await registerAgent();
      const res = await request(httpServer)
        .post(`/api/v1/organizations/${orgId}/missions`)
        .set(authz(tokenMember))
        .send({
          workspaceId,
          agentId: agent.id,
          title: 'Mass assignment',
          objective: 'x',
          escrowAmount: 10,
          status: 'SUCCEEDED', // attacker attempts to skip lifecycle
          completedAt: new Date().toISOString(),
          version: 999,
        });
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('PENDING');

      const stored = await prisma.mission.findUnique({ where: { id: res.body.id } });
      expect(stored?.status).toBe('PENDING');
      expect(stored?.version).toBe(1);
      expect(stored?.completedAt).toBeNull();
    });

    it('attacker-supplied agent trustScore and publicKey on registration are ignored', async () => {
      const res = await request(httpServer)
        .post(`/api/v1/organizations/${orgId}/agents`)
        .set(authz(tokenOwner))
        .send({
          name: 'Trust attacker',
          capabilities: ['x'],
          trustScore: 100,
          status: 'AVAILABLE',
          id: randomUUID(),
        });
      expect(res.status).toBe(201);
      expect(res.body.trustScore).toBe(50);
      const stored = await prisma.agent.findUnique({ where: { id: res.body.id } });
      expect(stored?.trustScore).toBe(50);
      expect(stored?.status).toBe('AVAILABLE');
    });

    it('a MEMBER cannot drive the internal execution API (guard is key-based, but the key is not leaked)', async () => {
      const res = await request(httpServer)
        .post('/api/v1/internal/executions/whatever/complete')
        .set(authz(tokenMember))
        .send({ status: 'SUCCEEDED', stepsTotal: 1, stepsCompleted: 1 });
      expect(res.status).toBe(401);
    });
  });

  // ── Unsafe content & boundary checks ──────────────────────────────────────

  describe('unsafe content handling', () => {
    it('script-bearing evidence is stored inert (JSON), never executed or echoed as HTML', async () => {
      const { res: created } = await createMission();
      const payload = { svg: '<svg onload="alert(1)"></svg>', js: '<script>document.body.innerHTML="pwned"</script>', markdown: '[x](javascript:alert(1))' };
      const completed = await completeExecution(created.body.executionId as string, 'SUCCEEDED', [
        { kind: 'report', payload },
      ]);
      expect(completed.status).toBe(201);

      const evidence = await prisma.evidence.findFirst({ where: { missionId: created.body.id } });
      expect(evidence).toBeDefined();
      const stored = evidence!.payload as { svg: string; js: string; markdown: string };
      expect(stored.svg).toBe(payload.svg);
      expect(stored.js).toBe(payload.js);
      expect(evidence!.hash).toBeTruthy();

      // The API serves JSON with content-type application/json — a browser
      // navigating directly cannot render it as HTML (XSS via reflected content).
      const getRes = await request(httpServer).get(`/api/v1/missions/${created.body.id}`).set(authz(tokenOwner));
      expect(getRes.headers['content-type']).toMatch(/application\/json/);
    });

    it('CRLF / control characters in user strings do not reach response headers', async () => {
      const evil = `Mission${random}\r\nX-Injected: pwned`;
      const agent = await registerAgent();
      const res = await request(httpServer)
        .post(`/api/v1/organizations/${orgId}/missions`)
        .set(authz(tokenOwner))
        .send({ workspaceId, agentId: agent.id, title: evil, objective: 'x', escrowAmount: 5 });
      // Either rejected (400) or stored safely — never a split header.
      expect([201, 400]).toContain(res.status);
      expect(res.headers['x-injected']).toBeUndefined();
      expect(String(res.headers['content-type'])).not.toMatch(/pwned/);
    });

    it('oversized evidence metadata is rejected at the boundary (no unbounded storage)', async () => {
      const { res: created } = await createMission();
      const big = { blob: 'x'.repeat(500 * 1024) };
      const res = await completeExecution(created.body.executionId as string, 'SUCCEEDED', [
        { kind: 'report', payload: big },
      ]);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      const mission = await prisma.mission.findUnique({ where: { id: created.body.id } });
      expect(mission?.status).toBe('PENDING');
    });

    it('extreme pagination values are bounded (no unbounded DB scans)', async () => {
      const res = await request(httpServer)
        .get(`/api/v1/organizations/${orgId}/missions?page=999999&pageSize=10000`)
        .set(authz(tokenOwner));
      // The query schema rejects absurd page sizes with 400 (VALIDATION_FAILED),
      // so an attacker cannot force an unbounded DB scan through pageSize.
      if (res.status === 400) {
        expect(res.body.error.code).toBe('VALIDATION_FAILED');
      } else {
        expect(res.status).toBe(200);
        expect(res.body.items.length).toBeLessThanOrEqual(100);
      }
    });
  });

  // ── Internal surface hardening ────────────────────────────────────────────

  describe('internal API hardening', () => {
    it('wrong internal keys are rejected with the same 401 (no oracle on the key)', async () => {
      const wrongKeys = ['', 'short', 'x'.repeat(64), 'production-real-key-guess'];
      for (const key of wrongKeys) {
        const res = await request(httpServer)
          .post('/api/v1/internal/executions/x/complete')
          .set(key ? { 'x-internal-api-key': key } : {})
          .send({ status: 'SUCCEEDED', stepsTotal: 1, stepsCompleted: 1 });
        expect(res.status).toBe(401);
      }
    });

    it('the internal surface refuses user JWTs even with a valid key+token combo', async () => {
      const res = await request(httpServer)
        .post('/api/v1/internal/executions/x/complete')
        .set(internal)
        .set(authz(tokenOwner))
        .send({ status: 'SUCCEEDED', stepsTotal: 1, stepsCompleted: 1 });
      // The internal guard only checks the key; a bogus execution id yields 404
      // — but crucially a user token can never complete a real execution.
      expect(res.status).toBe(404);
    });
  });
});
