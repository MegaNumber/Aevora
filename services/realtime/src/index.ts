import 'dotenv/config';
import { createServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { jwtVerify } from 'jose';

const env = {
  PORT: Number(process.env.PORT ?? 5000),
  REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
  REALTIME_CHANNEL: process.env.REALTIME_CHANNEL ?? 'aevora:realtime',
  JWT_SECRET: process.env.JWT_SECRET ?? 'change-me-in-production',
  CORS_ORIGIN: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
};

const httpServer = createServer();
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
  // Connections are tenancy-scoped: a socket only receives events for its org.
  void socket.join(`org:${user.orgId}`);
  socket.emit('connected', { orgId: user.orgId });
  socket.on('subscribe:mission', (missionId: string) => {
    void socket.join(`mission:${missionId}`);
  });
});

// Redis pub/sub is the fan-out bus: the API publishes once, every gateway
// instance (horizontal scaling) relays to its local sockets.
subClient.subscribe(env.REALTIME_CHANNEL);
subClient.on('message', (_channel, message) => {
  try {
    const event = JSON.parse(message) as { orgId?: string; missionId?: string };
    if (event.missionId) {
      io.to(`mission:${event.missionId}`).emit('event', event);
    }
    if (event.orgId) {
      io.to(`org:${event.orgId}`).emit('event', event);
    } else {
      io.emit('event', event);
    }
  } catch {
    // ignore malformed payloads — never crash the gateway
  }
});

httpServer.listen(env.PORT, () => {
  console.log(`[realtime] gateway listening on :${env.PORT} (channel ${env.REALTIME_CHANNEL})`);
});
