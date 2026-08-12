/**
 * PROMPT 11 — complete end-to-end system integration.
 *
 * Boots ALL real components in one process:
 *   - the NestJS API (real Postgres via Prisma, real Redis fabric/queue)
 *   - the actual BullMQ execution worker (services/workers startWorker)
 *   - the realtime Socket.IO gateway (services/realtime startGateway)
 *
 * Then proves the PRIMARY WORKFLOW over real HTTP + real sockets:
 *   authenticate → org → agent → mission (escrow) → worker executes →
 *   progress events → evidence → settlement → audit → notifications →
 *   realtime UI events → evaluation, and that DB / API / events / realtime /
 *   audit are all consistent at the end.
 *
 * Failure scenarios: failed execution → refund + trust decay, mission cancel
 * → refund, duplicate completion (no double settlement), expired session
 * mid-workflow, cross-tenant rejection, and a correlated trace that lets an
 * operator reconstruct who/what/when.
 */
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { io as createClient, type Socket } from 'socket.io-client';
import Redis from 'ioredis';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/auth/auth.service';
import { configureApp } from '../src/common/app-setup';
import { env } from '../src/config/env';
// Import the real worker + gateway from source: their package `main` points at
// dist/, which is not built when tests run. Relative imports keep the suite
// working in CI without a preceding build step.
import { Queue } from 'bullmq';
import { QUEUES } from '@aevora/queue';
import { startWorker, type WorkerHandle } from '../../services/workers/src/index';
import { startGateway, type GatewayHandle } from '../../services/realtime/src/index';

const random = randomUUID().slice(0, 8);
const REDIS = process.env.REDIS_URL ?? 'redis://localhost:6379/1';

describe('PROMPT 11 end-to-end integration', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let auth: AuthService;
  let httpServer: ReturnType<NestExpressApplication['getHttpServer']>;
  let apiPort: number;

  let worker: WorkerHandle;
  let gateway: GatewayHandle;
  let socket: Socket;
  let executionQueue: Queue;

  let tokenOwner: string;
  let orgId: string;
  let workspaceId: string;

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

  /** Wait until a predicate holds (polling), or fail after timeoutMs. */
  async function waitFor(description: string, predicate: () => Promise<boolean>, timeoutMs = 30000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let lastError: unknown;
    while (Date.now() < deadline) {
      try {
        if (await predicate()) return;
      } catch (error) {
        lastError = error;
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    throw new Error(`Timed out waiting for ${description}${lastError ? ` (last: ${(lastError as Error).message})` : ''}`);
  }

  async function registerAgent() {
    const res = await request(httpServer)
      .post(`/api/v1/organizations/${orgId}/agents`)
      .set(authz(tokenOwner))
      .send({ name: `E2E Agent ${random}-${Date.now()}`, capabilities: ['research'] });
    expect(res.status).toBe(201);
    return res.body as { id: string; trustScore: number };
  }

  /** Create a mission and capture its trace/correlation ids for observability checks. */
  async function createMission(overrides: Record<string, unknown> = {}, correlationId?: string) {
    const agent = await registerAgent();
    let req = request(httpServer)
      .post(`/api/v1/organizations/${orgId}/missions`)
      .set(authz(tokenOwner));
    if (correlationId) req = req.set('x-correlation-id', correlationId);
    const res = await req.send({
      workspaceId,
      agentId: agent.id,
      title: `E2E ${random}-${Date.now()}`,
      objective: 'Prove the full loop end to end.',
      escrowAmount: 100,
      ...overrides,
    });
    expect(res.status).toBe(201);
    return { res, agentId: agent.id };
  }

  const liveEvents: unknown[] = [];

  beforeAll(async () => {
    // ── Boot the real API ──
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    httpServer = app.getHttpServer();
    // Listen on a real port so the worker can reach the API over HTTP.
    await new Promise<void>((resolve) => {
      httpServer.listen(0, () => resolve());
    });
    apiPort = (httpServer.address() as { port: number }).port;
    prisma = app.get(PrismaService);
    auth = app.get(AuthService);

    await resetDatabase();

    // Purge any leftover jobs from previous runs: DB resets do not clear the
    // BullMQ queue, and stale jobs (referencing deleted missions) would be
    // processed before fresh ones, starving this run's missions. The handle is
    // kept so failure-scenario tests can deterministically remove a job before
    // driving the API directly (no race with the live worker).
    executionQueue = new Queue(QUEUES.MISSION_EXECUTION, { connection: { url: REDIS } });
    await executionQueue.obliterate({ force: true });

    const owner = await prisma.user.create({ data: { email: `e2e-owner-${random}@aevora.dev`, name: 'O', passwordHash: 'n/a' } });
    const org = await prisma.organization.create({ data: { name: 'E2E', slug: `e2e-${random}` } });
    orgId = org.id;
    const ws = await prisma.workspace.create({ data: { orgId, name: 'W', slug: 'w' } });
    workspaceId = ws.id;
    await prisma.membership.create({ data: { userId: owner.id, orgId, role: 'OWNER' } });
    tokenOwner = await auth.signToken({ sub: owner.id, email: owner.email, orgId, role: 'OWNER' });

    // ── Boot the real worker (always-succeed mode for the happy path) ──
    worker = await startWorker({
      redisUrl: REDIS,
      internalApiUrl: `http://localhost:${apiPort}/api/v1`,
      internalApiKey: env.INTERNAL_API_KEY,
      realtimeChannel: env.REALTIME_CHANNEL,
      concurrency: 2,
      failureRate: 0, // deterministic success for the primary workflow
      metricsPort: 0,
      otelServiceName: 'aevora-workers-test',
    });

    // ── Boot the realtime gateway and attach a real UI-like client ──
    gateway = await startGateway({
      port: 0,
      redisUrl: REDIS,
      realtimeChannel: env.REALTIME_CHANNEL,
      jwtSecret: env.JWT_SECRET,
      corsOrigin: 'http://localhost:3000',
      metricsPort: 0,
      otelServiceName: 'aevora-realtime-test',
    });
    const gwPort = (gateway.httpServer.address() as { port: number }).port;
    socket = createClient(`http://localhost:${gwPort}`, {
      transports: ['websocket'],
      auth: { token: tokenOwner },
      reconnection: false,
      timeout: 5000,
    });
    socket.on('event', (event: unknown) => liveEvents.push(event));
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', (error: Error) => reject(error));
    });
  }, 60000);

  afterAll(async () => {
    socket?.disconnect();
    await gateway?.close();
    await worker?.close();
    await executionQueue?.close();
    await resetDatabase();
    await app.close();
  });

  describe('PRIMARY WORKFLOW — full mission lifecycle end to end', () => {
    it('authenticate → agent → mission → worker → evidence → settlement → audit → realtime', async () => {
      const correlationId = `e2e-primary-${randomUUID()}`;
      const { res, agentId } = await createMission({ escrowAmount: 100 }, correlationId);
      const missionId = res.body.id as string;
      expect(res.body.status).toBe('PENDING');

      // Escrow committed atomically at creation.
      const escrow = await prisma.ledgerEntry.findFirst({ where: { missionId, kind: 'ESCROW' } });
      expect(escrow?.status).toBe('COMMITTED');
      expect(Number(escrow?.amount)).toBe(100);

      // 1. The real worker executes the mission and drives it to a terminal state.
      await waitFor('mission to reach a terminal state', async () => {
        const mission = await prisma.mission.findUnique({ where: { id: missionId } });
        return mission !== null && ['SUCCEEDED', 'FAILED'].includes(mission.status);
      }, 45000);

      const mission = await prisma.mission.findUnique({
        where: { id: missionId },
        include: { execution: true, evidence: true, ledger: true },
      });
      expect(mission).toBeDefined();
      expect(mission!.status).toBe('SUCCEEDED'); // failureRate=0
      expect(mission!.execution!.status).toBe('SUCCEEDED');
      expect(mission!.execution!.stepsCompleted).toBe(mission!.execution!.stepsTotal);
      expect(mission!.startedAt).not.toBeNull();
      expect(mission!.completedAt).not.toBeNull();

      // 2. Evidence was produced by the worker and stored immutably with hashes.
      expect(mission!.evidence.length).toBeGreaterThanOrEqual(2);
      for (const evidence of mission!.evidence) {
        expect(evidence.hash).toBeTruthy();
        expect(evidence.payload).toBeTruthy();
      }

      // 3. Settlement: success pays the escrow to the agent exactly once.
      const settlement = await prisma.ledgerEntry.findFirst({ where: { missionId, kind: 'SETTLEMENT' } });
      expect(settlement?.status).toBe('COMMITTED');
      expect(Number(settlement?.amount)).toBe(100);
      const settlementCount = await prisma.ledgerEntry.count({ where: { missionId, kind: 'SETTLEMENT' } });
      expect(settlementCount).toBe(1);

      // 4. Trust moved with the outcome; the agent returned to the pool.
      const agent = await prisma.agent.findUnique({ where: { id: agentId } });
      expect(agent?.trustScore).toBe(55); // 50 + 5
      expect(agent?.status).toBe('AVAILABLE');

      // 5. Audit records trace the whole lifecycle (who/what/when).
      const auditEvents = await prisma.auditLog.findMany({ where: { aggregateId: missionId }, orderBy: { createdAt: 'asc' } });
      const auditTypes = auditEvents.map((row) => row.eventType);
      expect(auditTypes).toContain('mission.created');
      expect(auditTypes).toContain('mission.succeeded');
      // The correlation id survived API → outbox → worker → internal complete.
      const succeededAudit = auditEvents.find((row) => row.eventType === 'mission.succeeded');
      expect(succeededAudit?.correlationId).toBe(correlationId);

      // 6. Outbox events were relayed to the event stream (Redis XADD).
      await waitFor('outbox rows published', async () => {
        const pending = await prisma.outboxEvent.count({ where: { aggregateId: missionId, status: 'PENDING' } });
        return pending === 0;
      }, 15000);
      const outbox = await prisma.outboxEvent.findMany({ where: { aggregateId: missionId } });
      expect(outbox.length).toBeGreaterThanOrEqual(2); // created + succeeded
      expect(outbox.some((row) => row.correlationId === correlationId)).toBe(true);

      // 7. Notifications fanned out to the org.
      const notifications = await prisma.notification.findMany({ where: { orgId, type: 'mission.succeeded' } });
      expect(notifications.length).toBeGreaterThanOrEqual(1);

      // 8. The realtime UI client received the live events over the socket.
      await waitFor('realtime events arrive on the socket', () =>
        Promise.resolve(
          liveEvents.some((e) => (e as { missionId?: string }).missionId === missionId && (e as { type?: string }).type === 'mission.completed'),
        ),
      );
      const missionEvents = (liveEvents as Array<{ missionId?: string; type?: string; status?: string }>).filter(
        (e) => e.missionId === missionId,
      );
      const eventTypes = missionEvents.map((e) => e.type);
      expect(eventTypes).toContain('mission.created');
      expect(eventTypes).toContain('mission.completed');

      // 9. API response is consistent with the DB state.
      const detail = await request(httpServer).get(`/api/v1/missions/${missionId}`).set(authz(tokenOwner));
      expect(detail.status).toBe(200);
      expect(detail.body.status).toBe('SUCCEEDED');
      expect(detail.body.evidence.length).toBe(mission!.evidence.length);
      expect(detail.body.ledger.map((l: { kind: string }) => l.kind)).toContain('SETTLEMENT');
    }, 90000);

    it('an evaluation can be submitted and decided on the completed mission', async () => {
      const { res } = await createMission({ escrowAmount: 10 });
      const missionId = res.body.id as string;
      await waitFor('mission succeeded', async () => {
        const mission = await prisma.mission.findUnique({ where: { id: missionId } });
        return mission?.status === 'SUCCEEDED';
      }, 45000);

      const submitted = await request(httpServer)
        .post(`/api/v1/organizations/${orgId}/evaluations`)
        .set(authz(tokenOwner))
        .send({ missionId, score: 92 });
      expect(submitted.status).toBe(201);

      const approved = await request(httpServer)
        .post(`/api/v1/evaluations/${submitted.body.id}/approve`)
        .set(authz(tokenOwner));
      expect(approved.status).toBe(201);
      expect(approved.body.status).toBe('APPROVED');
    }, 90000);
  });

  describe('FAILURE SCENARIOS — the system fails predictably', () => {
    it('a failed execution refunds the org and decays trust (no money lost)', async () => {
      // Drive a FAILED completion through the internal API directly — this is
      // exactly what a worker would send when its execution fails. Remove the
      // queued job first so the live (always-succeed) worker cannot race us and
      // turn this into a SUCCEEDED settlement.
      const { res, agentId } = await createMission({ escrowAmount: 50 });
      const missionId = res.body.id as string;
      const executionId = res.body.executionId as string;
      await executionQueue.remove(missionId).catch(() => undefined);

      const completed = await request(httpServer)
        .post(`/api/v1/internal/executions/${executionId}/complete`)
        .set('x-internal-api-key', env.INTERNAL_API_KEY)
        .send({
          status: 'FAILED',
          stepsTotal: 3,
          stepsCompleted: 1,
          resultSummary: 'execution failed',
          evidence: [{ kind: 'error.log', payload: { error: 'boom' } }],
        });
      expect(completed.status).toBe(201);

      const mission = await prisma.mission.findUnique({ where: { id: missionId } });
      expect(mission?.status).toBe('FAILED');

      const refund = await prisma.ledgerEntry.findFirst({ where: { missionId, kind: 'REFUND' } });
      expect(refund?.status).toBe('COMMITTED');
      expect(Number(refund?.amount)).toBe(50);
      // No settlement on a failed mission — escrow is never double-spent.
      expect(await prisma.ledgerEntry.count({ where: { missionId, kind: 'SETTLEMENT' } })).toBe(0);

      const agent = await prisma.agent.findUnique({ where: { id: agentId } });
      expect(agent?.trustScore).toBe(45); // 50 - 5
      expect(agent?.status).toBe('AVAILABLE');
    }, 30000);

    it('a cancelled mission refunds and never settles', async () => {
      const { res } = await createMission({ escrowAmount: 75 });
      const missionId = res.body.id as string;
      const executionId = res.body.executionId as string;

      // Cancel immediately — the mission is still PENDING (and the queued job
      // is removed by cancelMission itself, so the worker cannot execute it).
      const cancel = await request(httpServer).post(`/api/v1/missions/${missionId}/cancel`).set(authz(tokenOwner));
      expect(cancel.status).toBe(201);

      const refund = await prisma.ledgerEntry.findFirst({ where: { missionId, kind: 'REFUND' } });
      expect(refund?.status).toBe('COMMITTED');
      expect(await prisma.ledgerEntry.count({ where: { missionId, kind: 'SETTLEMENT' } })).toBe(0);

      // The worker must NOT settle a cancelled mission — whichever race wins
      // (the worker completing after the cancel, or the cancel winning), the
      // result is idempotent and money never moves: either `ignored` (mission
      // already CANCELLED) or `duplicate` (execution already terminal).
      const late = await request(httpServer)
        .post(`/api/v1/internal/executions/${executionId}/complete`)
        .set('x-internal-api-key', env.INTERNAL_API_KEY)
        .send({ status: 'SUCCEEDED', stepsTotal: 1, stepsCompleted: 1, resultSummary: 'too late', evidence: [] });
      expect(late.status).toBe(201);
      expect(late.body.ignored === true || late.body.duplicate === true).toBe(true);

      const mission = await prisma.mission.findUnique({ where: { id: missionId } });
      expect(mission?.status).toBe('CANCELLED');
      expect(await prisma.ledgerEntry.count({ where: { missionId, kind: 'SETTLEMENT' } })).toBe(0);
    }, 30000);

    it('duplicate completion never double-settles (worker retry replay)', async () => {
      const { res } = await createMission({ escrowAmount: 20 });
      const missionId = res.body.id as string;
      const executionId = res.body.executionId as string;
      const internal = { 'x-internal-api-key': env.INTERNAL_API_KEY };

      const first = await request(httpServer)
        .post(`/api/v1/internal/executions/${executionId}/complete`)
        .set(internal)
        .send({ status: 'SUCCEEDED', stepsTotal: 2, stepsCompleted: 2, resultSummary: 'ok', evidence: [] });
      expect(first.status).toBe(201);
      const replay = await request(httpServer)
        .post(`/api/v1/internal/executions/${executionId}/complete`)
        .set(internal)
        .send({ status: 'SUCCEEDED', stepsTotal: 2, stepsCompleted: 2, resultSummary: 'ok', evidence: [] });
      expect(replay.body.duplicate).toBe(true);

      expect(await prisma.ledgerEntry.count({ where: { missionId, kind: 'SETTLEMENT' } })).toBe(1);
    }, 30000);

    it('an expired session is rejected mid-workflow and an attacker cannot act', async () => {
      const expired = await new (await import('jose')).SignJWT({ email: 'x@y.dev', orgId, role: 'OWNER' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject('user-x')
        .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
        .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
        .sign(new TextEncoder().encode(env.JWT_SECRET));

      const res = await request(httpServer).post(`/api/v1/organizations/${orgId}/missions`).set(authz(expired));
      expect(res.status).toBe(401);
    }, 15000);

    it('cross-tenant isolation holds during execution', async () => {
      const stranger = await prisma.user.create({ data: { email: `e2e-stranger-${random}@aevora.dev`, name: 'S', passwordHash: 'n/a' } });
      const orgB = await prisma.organization.create({ data: { name: 'E2E-B', slug: `e2e-b-${random}` } });
      await prisma.membership.create({ data: { userId: stranger.id, orgId: orgB.id, role: 'OWNER' } });
      const strangerToken = await auth.signToken({ sub: stranger.id, email: stranger.email, orgId: orgB.id, role: 'OWNER' });

      const { res } = await createMission({ escrowAmount: 5 });
      const missionId = res.body.id as string;

      const read = await request(httpServer).get(`/api/v1/missions/${missionId}`).set(authz(strangerToken));
      expect(read.status).toBe(403);

      const cancel = await request(httpServer).post(`/api/v1/missions/${missionId}/cancel`).set(authz(strangerToken));
      expect(cancel.status).toBe(403);
    }, 30000);
  });

  describe('OBSERVABILITY — one trace reconstructs the whole workflow', () => {
    it('correlation + W3C traceparent flow from the create request through audit, outbox, and realtime', async () => {
      const correlationId = `e2e-observability-${randomUUID()}`;
      const traceId = randomUUID().replaceAll('-', '');
      const traceparent = `00-${traceId}-${'0'.repeat(15)}1-01`;

      // The browser session headers ride the mission create request.
      const agent = await registerAgent();
      const created = await request(httpServer)
        .post(`/api/v1/organizations/${orgId}/missions`)
        .set(authz(tokenOwner))
        .set('x-correlation-id', correlationId)
        .set('traceparent', traceparent)
        .send({ workspaceId, agentId: agent.id, title: 'Traceable', objective: 'x', escrowAmount: 8 });
      expect(created.status).toBe(201);
      expect(created.headers['x-correlation-id']).toBe(correlationId);

      // The API minted its own span under the caller's trace id.
      const responseTraceparent = String(created.headers['traceparent']);
      expect(responseTraceparent).toMatch(new RegExp(`^00-${traceId}-`));

      await waitFor('mission completes', async () => {
        const mission = await prisma.mission.findUnique({ where: { id: created.body.id } });
        return mission?.status === 'SUCCEEDED';
      }, 45000);

      // The operator can reconstruct: who initiated (audit actor), what happened
      // (audit outcome), where it failed (none), which agent (mission.agentId),
      // what evidence (evidence rows), what economic state (ledger).
      const audit = await prisma.auditLog.findFirst({ where: { aggregateId: created.body.id, eventType: 'mission.succeeded' } });
      expect(audit).toBeDefined();
      expect(audit!.correlationId).toBe(correlationId);
      expect(audit!.outcome).toBe('SUCCEEDED');

      const outbox = await prisma.outboxEvent.findFirst({ where: { aggregateId: created.body.id, eventType: 'mission.succeeded' } });
      expect(outbox?.correlationId).toBe(correlationId);

      // The realtime event the UI received carried the same trace id.
      const traceableEvent = (liveEvents as Array<{ missionId?: string; traceId?: string }>).find(
        (e) => e.missionId === created.body.id,
      );
      expect(traceableEvent).toBeDefined();
      expect(traceableEvent!.traceId).toBe(traceId);

      // Redis stream has the enveloped event (the durable event log). The
      // outbox relay runs on a 2s interval, so poll for the row instead of
      // asserting immediately (relay is async by design).
      const redis = new Redis(REDIS);
      try {
        await waitFor('mission events relayed to the Redis stream', async () => {
          // The test stream accumulates across runs (never truncated), so read
          // from the NEWEST entries: xrange with COUNT only returns the oldest
          // N and this mission's events — relayed last — would sit beyond the
          // window once the stream exceeds COUNT entries.
          const rows = await redis.xrevrange(env.STREAM_NAME, '+', '-', 'COUNT', 200);
          return rows.some(([, fields]) => {
            const i = fields.indexOf('event');
            const envelope = JSON.parse(fields[i + 1]) as { aggregateId?: string };
            return envelope.aggregateId === created.body.id;
          });
        }, 15000);
      } finally {
        await redis.quit();
      }
    }, 90000);
  });
});
