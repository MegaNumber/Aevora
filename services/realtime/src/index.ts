import 'dotenv/config';
import { createServer } from 'node:http';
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
} from '@aevora/telemetry';

const env = {
  PORT: Number(process.env.PORT ?? 5000),
  REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
  REALTIME_CHANNEL: process.env.REALTIME_CHANNEL ?? 'aevora:realtime',
  JWT_SECRET: process.env.JWT_SECRET ?? 'change-me-in-production',
  CORS_ORIGIN: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
  METRICS_PORT: Number(process.env.METRICS_PORT ?? 9466),
  OTEL_SERVICE_NAME: process.env.OTEL_SERVICE_NAME ?? 'aevora-realtime',
  OTEL_EXPORTER_OTLP_ENDPOINT: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
};

const logger = createLogger('aevora-realtime');
initTracing({ serviceName: env.OTEL_SERVICE_NAME, otlpEndpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT });

// ── Metrics ──────────────────────────────────────────────────────────
const metrics = new Metrics({ service: 'aevora-realtime' });
const socketConnections = metrics.gauge('aevora_realtime_socket_connections', 'Connected sockets');
const socketsTotal = metrics.counter('aevora_realtime_sockets_total', 'Total socket connections accepted');
const messagesDelivered = metrics.counter('aevora_realtime_messages_delivered_total', 'Messages relayed to sockets');
startMetricsServer({
  port: env.METRICS_PORT,
  metrics,
  health: async () => ({ status: 'ok' }),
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
    origin: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
    credentials: true,
  },
  transports: ['websocket'],
});

const pubClient = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
const subClient = pubClient.duplicate();
io.adapter(createAdapter(pubClient, subClient));

const secret = new TextEncoder().encode(env.JWT_SECRET);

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
      void socket.join(`mission:${missionId}`);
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
subClient.subscribe(env.REALTIME_CHANNEL);
subClient.on('message', (_channel, message) => {
  try {
    const event = JSON.parse(message) as {
      orgId?: string;
      missionId?: string;
      userId?: string;
      traceId?: string;
      type?: string;
    };
    // Each relayed message runs in its own trace context (adopting the
    // producer's traceId when the API stamped one) so delivery logs link back.
    const delivered = (target: string) => {
      messagesDelivered.inc();
      logger.debug('message.delivered', {
        target,
        type: event.type ?? 'unknown',
        traceId: event.traceId,
      });
    };
    runWithTrace(event.traceId ? { traceId: event.traceId, spanId: '0000000000000000' } : null, () => {
      if (event.userId) {
        // Private delivery: user-addressed events go to the user's room only, so
        // a recipient socket never receives the same event twice (it also sits in
        // the org room).
        io.to(`user:${event.userId}`).emit('event', event);
        delivered(`user:${event.userId}`);
        return;
      }
      if (event.missionId) {
        io.to(`mission:${event.missionId}`).emit('event', event);
      }
      if (event.orgId) {
        io.to(`org:${event.orgId}`).emit('event', event);
      } else {
        io.emit('event', event);
      }
      delivered(event.missionId ? `mission:${event.missionId}` : event.orgId ? `org:${event.orgId}` : 'broadcast');
    });
  } catch {
    // ignore malformed payloads — never crash the gateway
  }
});

httpServer.listen(env.PORT, () => {
  logger.info('listening', {
    port: env.PORT,
    channel: env.REALTIME_CHANNEL,
    metricsPort: env.METRICS_PORT,
  });
});
