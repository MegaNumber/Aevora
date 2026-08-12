import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.spec.ts'],
    setupFiles: ['test/setup-env.ts'],
    globalSetup: ['test/global-setup.ts'],
    testTimeout: 45000,
    hookTimeout: 45000,
    // Integration suites share one Postgres test database and each wipes it in
    // beforeAll/afterAll. Running files in parallel would race the resets, so
    // the API suite runs its spec files sequentially.
    fileParallelism: false,
  },
});
