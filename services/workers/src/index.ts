import 'dotenv/config';
import { createHash } from 'node:crypto';
import Redis from 'ioredis';
import { Worker, Queue } from 'bullmq';
import {
  QUEUES,
  type MissionExecutionJobData,
  type MissionExecutionResult,
} from '@aevora/queue';
import {
  createLogger,
  initTracing,
  startMetricsServer,
  startSpan,
  withTraceparent,
  Metrics,
} from '@aevora/telemetry';

const env = {
  REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
  INTERNAL_API_URL: process.env.INTERNAL_API_URL ?? 'http://localhost:4000/api/v1',
  INTERNAL_API_KEY: process.env.INTERNAL_API_KEY ?? 'change-me-in-production',
  REALTIME_CHANNEL: process.env.REALTIME_CHANNEL ?? 'aevora:realtime',
  CONCURRENCY: Number(process.env.CONCURRENCY ?? 2),
  FAILURE_RATE: Number(process.env.FAILURE_RATE ?? 0.1),
  METRICS_PORT: Number(process.env.METRICS_PORT ?? 9465),
  OTEL_SERVICE_NAME: process.env.OTEL_SERVICE_NAME ?? 'aevora-workers',
  OTEL_EXPORTER_OTLP_ENDPOINT: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
};

const logger = createLogger('aevora-workers');
initTracing({ serviceName: env.OTEL_SERVICE_NAME, otlpEndpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT });

// ── Metrics ──────────────────────────────────────────────────────────
const metrics = new Metrics({ service: 'aevora-workers' });
const jobsTotal = metrics.counter('aevora_worker_jobs_total', 'Jobs finished by outcome', ['status']);
const jobDuration = metrics.histogram('aevora_worker_job_duration_seconds', 'Job execution duration');
const activeJobs = metrics.gauge('aevora_worker_active_jobs', 'Jobs currently executing');
const queueDepth = metrics.gauge('aevora_worker_queue_depth', 'Pending jobs in the execution queue');
startMetricsServer({
  port: env.METRICS_PORT,
  metrics,
  health: async () => ({ status: 'ok' }),
});

// Poll the queue depth so Prometheus can drive worker autoscaling.
const queue = new Queue(QUEUES.MISSION_EXECUTION, { connection: { url: env.REDIS_URL } });
setInterval(() => {
  void queue
    .getJobCounts('waiting', 'active', 'delayed')
    .then((counts) =>
      queueDepth.set((counts.waiting ?? 0) + (counts.active ?? 0) + (counts.delayed ?? 0)),
    )
    .catch(() => undefined);
}, 10_000);

// ── Execution ────────────────────────────────────────────────────────
const realtime = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
realtime.on('error', (error) => logger.error('redis.error', { error: error.message }));

function publish(event: unknown): void {
  // Stamp the timestamp so producers satisfy the realtime message contract.
  const message = { ...(event as Record<string, unknown>), timestamp: new Date().toISOString() };
  void realtime.publish(env.REALTIME_CHANNEL, JSON.stringify(message)).catch(() => undefined);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function evidenceHash(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/** Forward trace/correlation headers to the API so its request log continues the trace. */
function traceHeaders(job: { data: MissionExecutionJobData }): Record<string, string> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-internal-api-key': env.INTERNAL_API_KEY,
  };
  if (job.data.traceparent) headers.traceparent = job.data.traceparent;
  if (job.data.correlationId) headers['x-correlation-id'] = job.data.correlationId;
  return headers;
}

const worker = new Worker<MissionExecutionJobData>(
  QUEUES.MISSION_EXECUTION,
  async (job) => {
    // Adopt the originating request's trace: worker logs + spans link back to
    // the API request that created the mission (PROMPT 08 gate).
    return withTraceparent(job.data.traceparent, () => executeJob(job));
  },
  {
    connection: { url: env.REDIS_URL },
    concurrency: env.CONCURRENCY,
    limiter: { max: 20, duration: 1000 },
  },
);

async function executeJob(job: import('bullmq').Job<MissionExecutionJobData>): Promise<MissionExecutionResult> {
  const { missionId, executionId, orgId, agentId, title, objective, steps } = job.data;
  const span = startSpan('worker.mission_execution', {
    'mission.id': missionId,
    'mission.title': title,
    'job.id': String(job.id),
  });
  activeJobs.inc();
  const startedAt = Date.now();

  try {
    logger.info('job.started', { missionId, executionId, title });

    publish({
      type: 'execution.started',
      orgId,
      missionId,
      executionId,
      agentId,
      title,
      status: 'RUNNING',
    });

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
          headers: traceHeaders(job),
          body: JSON.stringify({ stepsTotal: steps.length, stepsCompleted }),
        },
      );
      if (!progressRes.ok) {
        logger.warn('progress.rejected', { missionId, status: progressRes.status });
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
        headers: traceHeaders(job),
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
    logger.info('job.completed', { missionId, status: result.status, durationMs });
    span.setAttribute('mission.outcome', result.status);
    span.end();
    return result;
  } catch (error) {
    logger.error('job.failed', {
      missionId,
      error: (error as Error).message,
      durationMs: Date.now() - startedAt,
    });
    span.end({ status: 'error', error: error instanceof Error ? error : new Error(String(error)) });
    // The worker 'failed' event handler performs the activeJobs.dec() —
    // decrementing here too would double-count the gauge.
    throw error;
  }
}

worker.on('completed', (job) => {
  const durationMs = Date.now() - (job.processedOn ?? 0);
  jobsTotal.inc({ status: 'completed' });
  jobDuration.observe(durationMs / 1000);
  activeJobs.dec();
  logger.info('worker.job.completed', {
    missionId: job.data.missionId,
    outcome: job.returnvalue?.status ?? '?',
  });
});
worker.on('failed', (job, error) => {
  jobsTotal.inc({ status: 'failed' });
  activeJobs.dec();
  logger.error('worker.job.failed', {
    missionId: job?.data?.missionId ?? 'unknown',
    attemptsMade: job?.attemptsMade ?? 0,
    error: error.message,
  });
});

process.on('SIGTERM', () => {
  logger.info('shutdown', { signal: 'SIGTERM' });
  void worker.close().finally(() => {
    realtime.disconnect();
    void queue.close();
    process.exit(0);
  });
});

logger.info('listening', {
  queue: QUEUES.MISSION_EXECUTION,
  concurrency: env.CONCURRENCY,
  failureRate: env.FAILURE_RATE,
  metricsPort: env.METRICS_PORT,
});
