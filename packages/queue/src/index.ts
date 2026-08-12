/**
 * @aevora/queue — shared queue contracts for the Aevora execution runtime.
 *
 * Producers (the API) and consumers (the workers service) must agree on queue
 * names, job names, and payload shapes. This package is that contract, so a
 * payload drift is a compile error rather than a runtime mystery.
 */

// NOTE: BullMQ queue names must not contain ':' (reserved for keys).
export const QUEUES = {
  MISSION_EXECUTION: 'aevora-mission-execution',
} as const;

export const MISSION_EXECUTION_JOB = 'run-mission' as const;

export interface MissionExecutionJobData {
  missionId: string;
  executionId: string;
  orgId: string;
  agentId: string;
  title: string;
  objective: string;
  /** Ordered steps the worker should execute (progress is reported per step). */
  steps: string[];
  /** W3C traceparent of the originating request (PROMPT 08) — the worker adopts
   * it so its logs/spans link back to the API request that created the mission. */
  traceparent?: string;
  /** Correlation id of the originating request. */
  correlationId?: string;
}

export interface MissionExecutionResult {
  status: 'SUCCEEDED' | 'FAILED';
  resultSummary: string | null;
  stepsTotal: number;
  stepsCompleted: number;
  evidence: Array<{ kind: string; payload: unknown }>;
}

export const defaultJobOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 2000 },
  removeOnComplete: 100,
  removeOnFail: 1000,
} as const;
