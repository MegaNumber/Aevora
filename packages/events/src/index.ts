/**
 * @aevora/events — typed domain event schemas for the Event Fabric.
 *
 * Every event the platform can emit has a Zod schema here. Producers validate
 * before publishing; consumers validate on receipt. The envelope carries the
 * metadata needed for routing, tenancy isolation, audit tracing, and
 * correlation across API → fabric → workers → realtime.
 *
 * Versioning: the envelope itself is versioned via `schemaVersion`. Event
 * payload schemas evolve additively (new optional fields); breaking payload
 * changes introduce a new event type (e.g. `mission.completed.v2`) rather than
 * mutating an existing one. See docs/contracts/versioning.md.
 */

import { z } from 'zod';
import {
  AGENT_STATUSES,
  DISPUTE_STATUSES,
  LEDGER_KINDS,
  LEDGER_STATUSES,
} from '@aevora/domain';

// ───────────────────────────── Event envelope ─────────────────────────────

export const EVENT_SCHEMA_VERSION = 1;

export const eventEnvelopeSchema = z.object({
  /** Unique event identifier (uuid). */
  id: z.string(),
  /** Domain event type, e.g. `mission.created`. */
  type: z.string(),
  /** Envelope schema version — additive evolution, starts at 1. */
  schemaVersion: z.number().int().positive().default(EVENT_SCHEMA_VERSION),
  /** Aggregate the event describes. */
  aggregateType: z.string(),
  /** Aggregate instance the event describes. */
  aggregateId: z.string(),
  /** Emitting component, e.g. `aevora.api`, `aevora.workers`. */
  producer: z.string().default('aevora.api'),
  /** Correlation id from the originating request (`x-correlation-id`). */
  correlationId: z.string().nullable().optional(),
  /** Id of the event that caused this one (event-log parent span). */
  causationId: z.string().nullable().optional(),
  /** Acting principal, when known. */
  actorId: z.string().nullable().optional(),
  /** Tenant scope. */
  orgId: z.string().nullable().optional(),
  /** When the event occurred (ISO-8601). */
  timestamp: z.string(),
  payload: z.unknown(),
});
export type EventEnvelope = z.infer<typeof eventEnvelopeSchema>;

/** Build a validated envelope around a typed payload. */
export function createEnvelope(
  input: Omit<EventEnvelope, 'schemaVersion' | 'producer'> &
    Partial<Pick<EventEnvelope, 'schemaVersion' | 'producer'>>,
): EventEnvelope {
  return eventEnvelopeSchema.parse(input);
}

// ───────────────────────────── Domain payloads ─────────────────────────────

const missionRef = z.object({
  missionId: z.string(),
  orgId: z.string(),
});

const executionRef = z.object({
  missionId: z.string(),
  executionId: z.string(),
  orgId: z.string(),
});

export const eventSchemas = {
  'organization.created': z.object({
    orgId: z.string(),
    name: z.string(),
    slug: z.string(),
  }),
  'agent.registered': z.object({
    agentId: z.string(),
    orgId: z.string(),
    name: z.string(),
    capabilities: z.array(z.string()),
  }),
  'agent.statusChanged': z.object({
    agentId: z.string(),
    orgId: z.string(),
    from: z.enum(AGENT_STATUSES),
    to: z.enum(AGENT_STATUSES),
  }),
  'agent.trustUpdated': z.object({
    agentId: z.string(),
    orgId: z.string(),
    trustScore: z.number(),
  }),
  'mission.created': missionRef.extend({
    workspaceId: z.string(),
    agentId: z.string(),
    title: z.string(),
    objective: z.string(),
    escrowAmount: z.string(),
  }),
  'mission.started': missionRef,
  'mission.succeeded': missionRef.extend({
    resultSummary: z.string().nullable().optional(),
  }),
  'mission.failed': missionRef.extend({
    reason: z.string().nullable().optional(),
  }),
  'mission.cancelled': missionRef,
  'execution.queued': executionRef,
  'execution.started': executionRef.extend({
    title: z.string(),
  }),
  'execution.progress': executionRef.extend({
    stepsCompleted: z.number(),
    stepsTotal: z.number(),
    progress: z.number().min(0).max(100),
  }),
  'execution.completed': executionRef.extend({
    status: z.enum(['SUCCEEDED', 'FAILED']),
    resultSummary: z.string().nullable().optional(),
  }),
  'evidence.recorded': z.object({
    evidenceId: z.string(),
    executionId: z.string(),
    missionId: z.string(),
    orgId: z.string(),
    kind: z.string(),
    hash: z.string(),
  }),
  'ledger.recorded': z.object({
    ledgerEntryId: z.string(),
    orgId: z.string(),
    missionId: z.string().nullable(),
    kind: z.enum(LEDGER_KINDS),
    amount: z.string(),
    status: z.enum(LEDGER_STATUSES),
  }),
  'dispute.raised': z.object({
    disputeId: z.string(),
    missionId: z.string(),
    orgId: z.string(),
    raisedBy: z.string(),
    reason: z.string(),
  }),
  'dispute.resolved': z.object({
    disputeId: z.string(),
    missionId: z.string(),
    orgId: z.string(),
    status: z.enum(DISPUTE_STATUSES),
    decision: z.string().nullable(),
  }),
  'evaluation.submitted': z.object({
    evaluationId: z.string(),
    missionId: z.string(),
    orgId: z.string(),
    evaluatorId: z.string(),
    score: z.number(),
  }),
  'policy.defined': z.object({
    policyId: z.string(),
    orgId: z.string(),
    kind: z.string(),
    version: z.number(),
    enabled: z.boolean(),
  }),
  // Notifications are derived inbox data: today they ride the realtime pub/sub
  // (user-addressed), not the durable stream. The schema is the contract for a
  // future notification service (see target-architecture.md extraction seams).
  'notification.created': z.object({
    notificationId: z.string(),
    userId: z.string(),
    orgId: z.string(),
    type: z.string(),
  }),
} satisfies Record<string, z.ZodTypeAny>;

export type DomainEventType = keyof typeof eventSchemas;

export type EventPayload<T extends DomainEventType> = z.infer<(typeof eventSchemas)[T]>;

export const DOMAIN_EVENT_TYPES = Object.keys(eventSchemas) as DomainEventType[];

/** Validate a payload against the schema registered for `type`. */
export function parseEvent<T extends DomainEventType>(type: T, payload: unknown): EventPayload<T> {
  const schema = eventSchemas[type];
  if (!schema) {
    throw new Error(`Unknown domain event type: ${String(type)}`);
  }
  return schema.parse(payload);
}

// ───────────────────────────── Realtime messages ─────────────────────────────

/**
 * Messages pushed over the realtime channel (pub/sub → gateway → sockets).
 * They are snapshots for the UI, not a durable log — durability lives in the
 * outbox + event stream. Fields beyond `type`/`orgId`/`timestamp` are routing
 * and display hints; clients must not derive authoritative state from them.
 */
export const realtimeMessageSchema = z.object({
  type: z.string(),
  orgId: z.string().nullable().optional(),
  timestamp: z.string(),
  missionId: z.string().nullable().optional(),
  executionId: z.string().nullable().optional(),
  agentId: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  /** Message shape version — additive evolution. */
  version: z.number().int().positive().default(1),
  /** Free-form display payload. */
  payload: z.record(z.string(), z.unknown()).optional(),
});
export type RealtimeMessage = z.infer<typeof realtimeMessageSchema>;

export const realtimeEventTypes = [
  'mission.created',
  'mission.started',
  'mission.completed',
  'mission.cancelled',
  'execution.started',
  'execution.progress',
  'execution.completed',
  'agent.registered',
  'agent.statusChanged',
  'agent.trustUpdated',
  'dispute.raised',
  'dispute.resolved',
  'evaluation.submitted',
  'notification.created',
] as const;
