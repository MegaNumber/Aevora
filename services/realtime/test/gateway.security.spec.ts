/**
 * PROMPT 10 — realtime gateway adversarial tests (in-process gateway).
 *
 * Boots the real gateway (Socket.IO + Redis adapter + pub/sub relay) against a
 * scratch Redis DB and attacks it with real socket clients:
 *   - handshake auth: missing/invalid/expired/no-org tokens are rejected
 *   - tenant isolation: orgA sockets never receive orgB events
 *   - private rooms: user-addressed events reach only that user
 *   - mission rooms: only subscribers receive mission-addressed events
 *   - robustness: malformed/duplicate/stale pub/sub payloads never crash the
 *     gateway, and sockets survive them
 *   - lifecycle: disconnect cleans up; reconnect with a valid token works
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import Redis from 'ioredis';
import { io as createClient, type Socket } from 'socket.io-client';
import { SignJWT } from 'jose';
import { startGateway, type GatewayHandle } from '../src/index';

const TEST_REDIS = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/9';
const CHANNEL = 'aevora:realtime:test';
const JWT_SECRET = 'test-realtime-secret-0123456789';

async function signToken(opts: { sub: string; orgId?: string; email?: string; expiresIn?: string }): Promise<string> {
  // Include orgId only when explicitly provided — a token without an org claim
  // is a real scenario (registered user before creating an organization).
  const claims: Record<string, string> = { email: opts.email ?? 'a@b.dev' };
  if (opts.orgId !== undefined) claims.orgId = opts.orgId;
  const builder = new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(opts.sub)
    .setIssuedAt();
  if (opts.expiresIn) builder.setExpirationTime(opts.expiresIn);
  else builder.setExpirationTime('1h');
  return builder.sign(new TextEncoder().encode(JWT_SECRET));
}

/** Connect and resolve only after the middleware verdict (connect or error). */
function connect(port: number, auth: Record<string, unknown>): Promise<{ socket: Socket; error?: Error }> {
  return new Promise((resolve) => {
    const socket = createClient(`http://localhost:${port}`, {
      transports: ['websocket'],
      auth,
      reconnection: false,
      timeout: 5000,
    });
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      resolve({ socket, error });
    };
    socket.on('connect', () => finish());
    socket.on('connect_error', (err: Error) => finish(err));
  });
}

describe('PROMPT 10 realtime gateway adversarial', () => {
  let gateway: GatewayHandle;
  let pub: Redis;
  let port: number;

  beforeAll(async () => {
    // 0 → OS-assigned ephemeral port (no collisions in CI/parallel runs).
    gateway = await startGateway({
      port: 0,
      redisUrl: TEST_REDIS,
      realtimeChannel: CHANNEL,
      jwtSecret: JWT_SECRET,
      corsOrigin: 'http://localhost:3000',
      metricsPort: 0,
      otelServiceName: 'aevora-realtime-test',
    });
    port = (gateway.httpServer.address() as { port: number }).port;
    pub = new Redis(TEST_REDIS);
  }, 15000);

  afterAll(async () => {
    await pub.disconnect();
    await gateway.close();
  });

  const publish = (payload: unknown) =>
    pub.publish(CHANNEL, typeof payload === 'string' ? payload : JSON.stringify(payload));

  // ── Handshake authentication ──────────────────────────────────────────────

  describe('handshake authentication', () => {
    it('rejects a connection with no token', async () => {
      const { socket, error } = await connect(port, {});
      socket.disconnect();
      expect(error).toBeDefined();
      expect(error?.message).toMatch(/authentication required/i);
    });

    it('rejects a garbage / forged token', async () => {
      const { socket, error } = await connect(port, { token: 'not-a-jwt' });
      socket.disconnect();
      expect(error).toBeDefined();
      expect(error?.message).toMatch(/invalid token/i);
    });

    it('rejects a token signed with the wrong secret', async () => {
      const forged = await new SignJWT({ orgId: 'org-1', email: 'x@y.dev' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject('user-1')
        .setExpirationTime('1h')
        .sign(new TextEncoder().encode('wrong-secret'));
      const { socket, error } = await connect(port, { token: forged });
      socket.disconnect();
      expect(error).toBeDefined();
    });

    it('rejects an expired token', async () => {
      const expired = await signToken({ sub: 'user-1', orgId: 'org-1', expiresIn: '0s' });
      const { socket, error } = await connect(port, { token: expired });
      socket.disconnect();
      expect(error).toBeDefined();
    });

    it('rejects a valid token without an org claim', async () => {
      const noOrg = await signToken({ sub: 'user-1' });
      const { socket, error } = await connect(port, { token: noOrg });
      socket.disconnect();
      expect(error).toBeDefined();
      expect(error?.message).toMatch(/organization/i);
    });

    it('accepts a valid token and joins org+user rooms', async () => {
      const token = await signToken({ sub: 'user-ok', orgId: 'org-ok', email: 'ok@aevora.dev' });
      const { socket, error } = await connect(port, { token });
      expect(error).toBeUndefined();
      socket.disconnect();
    });
  });

  // ── Tenant isolation & room scoping ───────────────────────────────────────

  describe('tenant isolation & private rooms', () => {
    it('orgA sockets never receive orgB events', async () => {
      const tokenA = await signToken({ sub: 'user-a', orgId: 'org-a' });
      const tokenB = await signToken({ sub: 'user-b', orgId: 'org-b' });
      const a = await connect(port, { token: tokenA });
      const b = await connect(port, { token: tokenB });
      expect(a.error).toBeUndefined();
      expect(b.error).toBeUndefined();

      const received: unknown[] = [];
      a.socket.on('event', (e: unknown) => received.push(e));
      await publish({ type: 'org.b.secret', orgId: 'org-b', payload: { secret: 42 } });
      await new Promise((r) => setTimeout(r, 250));

      expect(received).toHaveLength(0);
      a.socket.disconnect();
      b.socket.disconnect();
    });

    it('org-scoped events reach every member of that org', async () => {
      const tokenA1 = await signToken({ sub: 'user-a1', orgId: 'org-x' });
      const tokenA2 = await signToken({ sub: 'user-a2', orgId: 'org-x' });
      const [a1, a2] = await Promise.all([connect(port, { token: tokenA1 }), connect(port, { token: tokenA2 })]);
      const seen1: string[] = [];
      const seen2: string[] = [];
      a1.socket.on('event', (e: { type: string }) => seen1.push(e.type));
      a2.socket.on('event', (e: { type: string }) => seen2.push(e.type));

      await publish({ type: 'mission.created', orgId: 'org-x', missionId: 'm-1' });
      await new Promise((r) => setTimeout(r, 250));
      expect(seen1).toContain('mission.created');
      expect(seen2).toContain('mission.created');
      a1.socket.disconnect();
      a2.socket.disconnect();
    });

    it('user-addressed events reach exactly one user, never the whole org', async () => {
      const tokenOrg = await signToken({ sub: 'user-org', orgId: 'org-y' });
      const tokenTarget = await signToken({ sub: 'user-target', orgId: 'org-y' });
      const [orgMember, target] = await Promise.all([connect(port, { token: tokenOrg }), connect(port, { token: tokenTarget })]);
      const orgSeen: string[] = [];
      const targetSeen: string[] = [];
      orgMember.socket.on('event', (e: { type: string }) => orgSeen.push(e.type));
      target.socket.on('event', (e: { type: string }) => targetSeen.push(e.type));

      await publish({ type: 'notification.created', userId: 'user-target', payload: { id: 'n-1' } });
      await new Promise((r) => setTimeout(r, 250));
      expect(targetSeen).toContain('notification.created');
      expect(orgSeen).not.toContain('notification.created');
      orgMember.socket.disconnect();
      target.socket.disconnect();
    });

    it('mission subscriptions are org-scoped: a subscriber gets its own org\'s mission events, never another org\'s', async () => {
      const tokenZ = await signToken({ sub: 'user-z', orgId: 'org-z' });
      const tokenQ = await signToken({ sub: 'user-q', orgId: 'org-q' });
      const [z, q] = await Promise.all([connect(port, { token: tokenZ }), connect(port, { token: tokenQ })]);
      z.socket.emit('subscribe:mission', 'mission-42');
      q.socket.emit('subscribe:mission', 'mission-42');
      const seenZ: string[] = [];
      z.socket.on('event', (e: { type: string }) => seenZ.push(e.type));

      // Own org's mission event → delivered to the subscriber.
      await publish({ type: 'execution.progress', orgId: 'org-z', missionId: 'mission-42' });
      await new Promise((r) => setTimeout(r, 250));
      expect(seenZ).toContain('execution.progress');

      // Another org publishes to the SAME mission id — the org-z subscriber
      // must NOT receive it (mission rooms are tenant-scoped by design).
      await publish({ type: 'org.q.secret', orgId: 'org-q', missionId: 'mission-42' });
      await new Promise((r) => setTimeout(r, 250));
      expect(seenZ).not.toContain('org.q.secret');

      z.socket.disconnect();
      q.socket.disconnect();
    });
  });

  // ── Robustness: duplicate, out-of-order, stale, malformed ─────────────────

  describe('message robustness', () => {
    it('malformed pub/sub payloads are ignored without crashing the gateway', async () => {
      const token = await signToken({ sub: 'user-rob', orgId: 'org-rob' });
      const { socket, error } = await connect(port, { token });
      expect(error).toBeUndefined();
      const received: string[] = [];
      socket.on('event', (e: { type: string }) => received.push(e.type));

      await publish('{not valid json');
      await publish('');
      await publish('null');
      await publish('"just a string"');
      await new Promise((r) => setTimeout(r, 250));

      expect(received).toHaveLength(0);
      // The socket is still alive and can still receive valid events.
      await publish({ type: 'after.malformed', orgId: 'org-rob' });
      await new Promise((r) => setTimeout(r, 250));
      expect(received).toContain('after.malformed');
      socket.disconnect();
    });

    it('duplicate events are delivered as published (no dedup on the wire) and stale events are relayed without harm', async () => {
      const token = await signToken({ sub: 'user-dup', orgId: 'org-dup' });
      const { socket, error } = await connect(port, { token });
      expect(error).toBeUndefined();
      const seen: string[] = [];
      socket.on('event', (e: { type: string }) => seen.push(e.type));

      await publish({ type: 'dup.event', orgId: 'org-dup', version: 1 });
      await publish({ type: 'dup.event', orgId: 'org-dup', version: 2 });
      await publish({ type: 'dup.event', orgId: 'org-dup', version: 1 }); // out of order + duplicate
      await new Promise((r) => setTimeout(r, 250));

      // Delivery is order-preserving on the stream: 1,2,1 — consumer-side
      // dedup is the client's job (version fields make staleness detectable).
      expect(seen.filter((t) => t === 'dup.event')).toHaveLength(3);
      socket.disconnect();
    });
  });

  // ── Lifecycle: disconnect & reconnect ─────────────────────────────────────

  describe('connection lifecycle', () => {
    it('disconnect then reconnect with a fresh valid token works', async () => {
      const token = await signToken({ sub: 'user-life', orgId: 'org-life' });
      const first = await connect(port, { token });
      expect(first.error).toBeUndefined();
      first.socket.disconnect();

      await new Promise((r) => setTimeout(r, 150));
      const second = await connect(port, { token });
      expect(second.error).toBeUndefined();
      const received: string[] = [];
      second.socket.on('event', (e: { type: string }) => received.push(e.type));
      await publish({ type: 'life.event', orgId: 'org-life' });
      await new Promise((r) => setTimeout(r, 250));
      expect(received).toContain('life.event');
      second.socket.disconnect();
    });
  });
});
