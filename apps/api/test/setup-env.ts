// Runs before test files are imported so src/config/env.ts can validate.
process.env.NODE_ENV = 'test';
process.env.PORT = '4123';
process.env.DATABASE_URL = 'postgresql://aevora:aevora@localhost:5432/aevora_test';
// Tests use a dedicated Redis database (index 1) so BullMQ jobs and the
// realtime stream never interfere with the running dev stack (index 0).
process.env.REDIS_URL = 'redis://localhost:6379/1';
process.env.JWT_SECRET = 'test-only-jwt-secret-0123456789';
process.env.JWT_EXPIRES_IN = '7d';
process.env.INTERNAL_API_KEY = 'test-internal-key-0123456789';
process.env.CORS_ORIGIN = 'http://localhost:3000';
process.env.STREAM_NAME = 'aevora:events';
process.env.REALTIME_CHANNEL = 'aevora:realtime';
