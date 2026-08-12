// Vitest global setup (runs once, before all test files, in its own context —
// setupFiles are NOT applied here, so env is set explicitly).
import { execSync } from 'node:child_process';
import path from 'node:path';
import { Client } from 'pg';
import './setup-env';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://aevora:aevora@localhost:5432/aevora_test';

export default async function globalSetup(): Promise<void> {
  const dbName = new URL(TEST_DB_URL).pathname.replace('/', '') || 'aevora_test';
  // Maintenance DB (`postgres`) with the same credentials — the aevora user is
  // the container superuser and may create databases.
  const adminUrl = TEST_DB_URL.replace(/\/[^/]+$/, '/postgres');

  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${dbName}"`);
  } catch (error) {
    // 42P04 = duplicate_database — already exists, that is fine.
    if ((error as { code?: string }).code !== '42P04') throw error;
  } finally {
    await admin.end();
  }

  // Apply the full migration history so the test DB matches production schema.
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
    stdio: 'pipe',
  });
}
