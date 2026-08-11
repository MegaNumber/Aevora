import 'dotenv/config';
import { createHash } from 'node:crypto';
import Redis from 'ioredis';
import { Worker } from 'bullmq';
import {
  QUEUES,
  type MissionExecutionJobData,
  type MissionExecutionResult,
} from '@aevora/queue';

const env = {
  REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
  INTERNAL_API_URL: process.env.INTERNAL_API_URL ?? 'http://localhost:4000/api/v1',
  INTERNAL_API_KEY: process.env.INTERNAL_API_KEY ?? 'change-me-in-production',
  REALTIME_CHANNEL: process.env.REALTIME_CHANNEL ?? 'aevora:realtime',
  CONCURRENCY: Number(process.env.CONCURRENCY ?? 2),
  FAILURE_RATE: Number(process.env.FAILURE_RATE ?? 0.1),
};

const realtime = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
realtime.on('error', (error) => console.error('[workers] realtime redis error:', error.message));

function publish(event: unknown): void {
  // Stamp the timestamp so producers satisfy the realtime message contract.
  const message = { ...(event as Record<string, unknown>), timestamp: new Date().toISOString() };
  void realtime.publish(env.REALTIME_CHANNEL, JSON.stringify(message)).catch(() => undefined);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function evidenceHash(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

const worker = new Worker<MissionExecutionJobData>(
  QUEUES.MISSION_EXECUTION,
  async (job) => {
    const { missionId, executionId, orgId, agentId, title, objective, steps } = job.data;
    console.log(`[workers] executing mission ${missionId} (${title})`);

    publish({
      type: 'execution.started',
      orgId,
      missionId,
      executionId,
      agentId,
      title,
      status: 'RUNNING',
    });

    const startedAt = Date.now();
    const executed: string[] = [];
    for (let index = 0; index < steps.length; index++) {
      await sleep(700 + Math.random() * 900); // simulate real work
      executed.push(steps[index]);
      const stepsCompleted = index + 1;
      const progress = Math.round((stepsCompleted / steps.length) * 100);

      // Persist progress to the API (drives mission RUNNING + progress bars)
      // and fan out a live progress event.
      const progressRes = await fetch(
        `${env.INTERNAL_API_URL}/internal/executions/${executionId}/progress`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-internal-api-key': env.INTERNAL_API_KEY,
          },
          body: JSON.stringify({ stepsTotal: steps.length, stepsCompleted }),
        },
      );
      if (!progressRes.ok) {
        console.warn(
          `[workers] progress report rejected (${progressRes.status}) — continuing anyway`,
        );
      }
      publish({
        type: 'execution.progress',
        orgId,
        missionId,
        executionId,
        stepsCompleted,
        stepsTotal: steps.length,
        progress,
      });
    }

    // Deterministic-ish outcome: most missions succeed, some fail (demos refunds + trust decay).
    const succeeded = Math.random() >= env.FAILURE_RATE;
    const durationMs = Date.now() - startedAt;
    const evidence = [
      {
        kind: 'execution.log',
        payload: {
          missionId,
          steps: executed,
          durationMs,
          objective,
        },
      },
      {
        kind: 'result.summary',
        payload: {
          title,
          outcome: succeeded ? 'SUCCEEDED' : 'FAILED',
          hash: evidenceHash({ title, executed, durationMs }),
        },
      },
    ];

    const result: MissionExecutionResult = {
      status: succeeded ? 'SUCCEEDED' : 'FAILED',
      resultSummary: succeeded
        ? `Mission "${title}" completed all ${steps.length} steps in ${(durationMs / 1000).toFixed(1)}s.`
        : `Mission "${title}" failed during execution after ${executed.length}/${steps.length} steps.`,
      stepsTotal: steps.length,
      stepsCompleted: succeeded ? steps.length : Math.max(0, steps.length - 1),
      evidence,
    };

    const completeRes = await fetch(
      `${env.INTERNAL_API_URL}/internal/executions/${executionId}/complete`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-internal-api-key': env.INTERNAL_API_KEY,
        },
        body: JSON.stringify(result),
      },
    );
    if (!completeRes.ok) {
      throw new Error(`API rejected execution result: ${completeRes.status} ${await completeRes.text()}`);
    }
    const body = (await completeRes.json()) as { status?: string };
    publish({
      type: 'execution.completed',
      orgId,
      missionId,
      executionId,
      agentId,
      status: body.status ?? result.status,
      resultSummary: result.resultSummary,
    });
    return body;
  },
  {
    connection: { url: env.REDIS_URL },
    concurrency: env.CONCURRENCY,
    limiter: { max: 20, duration: 1000 },
  },
);

worker.on('completed', (job) => {
  console.log(`[workers] mission ${job.data.missionId} executed (${job.returnvalue?.status ?? '?'})`);
});
worker.on('failed', (job, error) => {
  console.error(
    `[workers] mission ${job?.data?.missionId ?? 'unknown'} failed after ${job?.attemptsMade ?? 0} attempts: ${error.message}`,
  );
});

process.on('SIGTERM', () => {
  void worker.close().finally(() => {
    realtime.disconnect();
    process.exit(0);
  });
});

console.log(
  `[workers] listening on ${QUEUES.MISSION_EXECUTION} (concurrency ${env.CONCURRENCY}, failure rate ${env.FAILURE_RATE})`,
);
