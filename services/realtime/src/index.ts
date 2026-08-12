import 'dotenv/config';
import { createServer, type Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { jwtVerify } from 'jose';
import {
  createLogger,
  initTracing,
  runWithTrace,
  startMetricsServer,
  withTraceparent,
  Metrics,
  closeServer,
} from '@aevora/telemetry';

export interface GatewayOptions {
  port: number;
  redisUrl: string;
  realtimeChannel: string;
  jwtSecret: string;
  corsOrigin: string;
  metricsPort: number;
  otelServiceName: string;
  otlpEndpoint?: string;
}

export interface GatewayHandle {
  io: Server;
  httpServer: HttpServer;
  port: number;
  close(): Promise<void>;
}

/**
 * Build + start the realtime gateway. Exported so the adversarial test suite
 * (PROMPT 10) can boot it in-process against a scratch Redis DB; `main()` calls
 * it with env-derived options, so production behavior is identical.
 */
export async function startGateway(options: GatewayOptions): Promise<GatewayHandle> {
  const { port, redisUrl, realtimeChannel, jwtSecret, corsOrigin, metricsPort, otelServiceName, otlpEndpoint } = options;
  const logger = createLogger('aevora-realtime');
  initTracing({ serviceName: otelServiceName, otlpEndpoint });

  // ── Metrics ──────────────────────────────────────────────────────────
  const metrics = new Metrics({ service: 'aevora-realtime' });
  const socketConnections = metrics.gauge('aevora_realtime_socket_connections', 'Connected sockets');
  const socketsTotal = metrics.counter('aevora_realtime_sockets_total', 'Total socket connections accepted');
  const messagesDelivered = metrics.counter('aevora_realtime_messages_delivered_total', 'Messages relayed to sockets');
  const metricsServer = startMetricsServer({
    port: metricsPort,
    metrics,
    health: async () => ({ status: 'ok', connections: socketConnections.get() }),
  });

  const httpServer = createServer((req, res) => {
    // The gateway's own HTTP surface: health for probes, everything else 404.
    if (req.url === '/health' || req.url === '/health/') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', connections: socketConnections.get() }));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  });
  const io = new Server(httpServer, {
    cors: {
      origin: corsOrigin.split(',').map((origin) => origin.trim()),
      credentials: true,
    },
    transports: ['websocket'],
  });

  const pubClient = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const subClient = pubClient.duplicate();
  io.adapter(createAdapter(pubClient, subClient));

  const secret = new TextEncoder().encode(jwtSecret);

  interface GatewayUser {
    sub: string;
    email: string;
    orgId: string;
  }

  io.use(async (socket: Socket, next: (err?: Error) => void) => {
    try {
      // The browser sends its session traceparent in the handshake; it rides
      // socket data so connect/disconnect logs continue the user's trace.
      const handshakeTraceparent = (socket.handshake.auth?.traceparent ??
        socket.handshake.headers.traceparent) as string | undefined;
      if (typeof handshakeTraceparent === 'string' && handshakeTraceparent.length > 0) {
        (socket.data as Record<string, unknown>).traceparent = handshakeTraceparent;
      }
      const token = (socket.handshake.auth?.token ?? socket.handshake.query?.token) as
        | string
        | undefined;
      if (!token) return next(new Error('Authentication required'));
      const { payload } = await jwtVerify(token, secret);
      const orgId = payload.orgId as string | undefined;
      if (!orgId) return next(new Error('No organization on this token'));
      (socket.data as { user: GatewayUser }).user = {
        sub: String(payload.sub ?? ''),
        email: typeof payload.email === 'string' ? payload.email : '',
        orgId,
      };
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const user = (socket.data as { user: GatewayUser }).user;
    // Socket logs run in the session's trace context (adopted from the handshake)
    // so a browser session's socket lifecycle links to the same trace id.
    const traceparent = (socket.data as Record<string, unknown>).traceparent as string | undefined;
    withTraceparent(traceparent, () => {
      // Connections are tenancy-scoped: a socket only receives events for its org.
      // The per-user room carries private events (e.g. notification.created) that
      // must reach exactly one user, not the whole org.
      void socket.join(`org:${user.orgId}`);
      void socket.join(`user:${user.sub}`);
      socket.emit('connected', { orgId: user.orgId });
      socket.on('subscribe:mission', (missionId: string) => {
        // Mission rooms are org-scoped: the room name embeds the *socket's*
        // org, so a subscriber can only ever receive events published for
        // missions inside their own tenant (PROMPT 10: no cross-tenant room).
        void socket.join(`mission:${user.orgId}:${missionId}`);
      });
      socketConnections.inc();
      socketsTotal.inc();
      logger.info('socket.connected', { userId: user.sub, orgId: user.orgId });
      socket.on('disconnect', (reason) => {
        socketConnections.dec();
        logger.warn('socket.disconnected', { userId: user.sub, reason });
      });
    });
  });

  // Redis pub/sub is the fan-out bus: the API publishes once, every gateway
  // instance (horizontal scaling) relays to its local sockets.
  subClient.subscribe(realtimeChannel);
  subClient.on('message', (_channel, message) => {
    try {
      // Deny by default: only well-formed typed event objects are relayed.
      // Anything else (strings, numbers, null, arrays, unknown shapes) is
      // dropped — it can never reach a socket, and never triggers a global
      // broadcast (PROMPT 10: malformed payloads are inert).
      const parsed = JSON.parse(message) as unknown;
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return;
      const event = parsed as {
        orgId?: string;
        missionId?: string;
        userId?: string;
        traceId?: string;
        type?: string;
      };
      if (typeof event.type !== 'string' || event.type.length === 0) return;

      // Each relayed message runs in its own trace context (adopting the
      // producer's traceId when the API stamped one) so delivery logs link back.
      const delivered = (target: string) => {
        messagesDelivered.inc();
        logger.debug('message.delivered', {
          target,
          type: event.type,
          traceId: event.traceId,
        });
      };
      runWithTrace(event.traceId ? { traceId: event.traceId, spanId: '0000000000000000' } : null, () => {
        // Every delivery target is tenant-scoped; events without an explicit
        // user/org/mission target are dropped (never a global broadcast).
        if (event.userId) {
          // Private delivery: user-addressed events go to the user's room only, so
          // a recipient socket never receives the same event twice (it also sits in
          // the org room).
          io.to(`user:${event.userId}`).emit('event', event);
          delivered(`user:${event.userId}`);
          return;
        }
        if (event.missionId && event.orgId) {
          io.to(`mission:${event.orgId}:${event.missionId}`).emit('event', event);
        }
        if (event.orgId) {
          io.to(`org:${event.orgId}`).emit('event', event);
          delivered(`org:${event.orgId}`);
        } else if (event.missionId) {
          // missionId without orgId cannot be routed safely — drop it.
          logger.warn('message.undeliverable', { type: event.type, reason: 'mission without org' });
        }
      });
    } catch {
      // ignore malformed payloads — never crash the gateway
    }
  });

  await new Promise<void>((resolve) => httpServer.listen(port, resolve));
  logger.info('listening', {
    port,
    channel: realtimeChannel,
    metricsPort,
  });

  return {
    io,
    httpServer,
    port,
    async close() {
      await Promise.all([new Promise<void>((r) => io.close(() => r())), subClient.disconnect(), pubClient.disconnect()]);
      await closeServer(metricsServer.server).catch(() => undefined);
    },
  };
}

async function main(): Promise<void> {
  const handle = await startGateway({
    port: Number(process.env.PORT ?? 5000),
    redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
    realtimeChannel: process.env.REALTIME_CHANNEL ?? 'aevora:realtime',
    jwtSecret: process.env.JWT_SECRET ?? 'change-me-in-production',
    corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
    metricsPort: Number(process.env.METRICS_PORT ?? 9466),
    otelServiceName: process.env.OTEL_SERVICE_NAME ?? 'aevora-realtime',
    otlpEndpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
  });
  const shutdown = async () => {
    await handle.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

if (require.main === module) {
  void main();
}
