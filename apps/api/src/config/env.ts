import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  INTERNAL_API_KEY: z.string().min(8, 'INTERNAL_API_KEY must be at least 8 characters'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  STREAM_NAME: z.string().default('aevora:events'),
  REALTIME_CHANNEL: z.string().default('aevora:realtime'),
  /** Approximate max entries kept on the event stream (bounded replay window). */
  STREAM_MAXLEN: z.coerce.number().int().positive().default(10_000),
  // Observability (PROMPT 08)
  LOG_FORMAT: z.enum(['json', 'pretty']).optional(),
  OTEL_SERVICE_NAME: z.string().default('aevora-api'),
  /** OTLP endpoint (e.g. http://otel-collector:4318) — traces export when set. */
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().optional(),
  /** Standalone Prometheus + health port for this process (9464). */
  METRICS_PORT: z.coerce.number().int().positive().default(9464),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const fields = parsed.error.flatten().fieldErrors;
  console.error('[env] Invalid environment configuration:', JSON.stringify(fields, null, 2));
  console.error('[env] Copy apps/api/.env.example to apps/api/.env and fill in the values.');
  throw new Error('Invalid environment configuration');
}

export const env = parsed.data;
export type Env = typeof env;
