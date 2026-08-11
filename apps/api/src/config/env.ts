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
