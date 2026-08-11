/**
 * @aevora/events — typed domain event schemas for the Event Fabric.
 *
 * Every event the platform can emit has a Zod schema here. Producers validate
 * before publishing; consumers validate on receipt. The envelope carries the
 * metadata needed for routing, tenancy isolation, and audit tracing.
 */

import { z } from 'zod';
import { AGENT_STATUSES, LEDGER_KINDS, LEDGER_STATUSES } from '@aevora/domain';

export const eventEnvelopeSchema = z.object({
  id: z.string(),
  type: z.string(),
  aggregateType: z.string(),
  aggregateId: z.string(),
  actorId: z.string().nullable().optional(),
  orgId: z.string().nullable().optional(),
  timestamp: z.string(),
  payload: z.unknown(),
});
export type EventEnvelope = z.infer<typeof eventEnvelopeSchema>;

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
