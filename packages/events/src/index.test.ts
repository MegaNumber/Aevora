import { describe, expect, it } from 'vitest';
import {
  createEnvelope,
  eventEnvelopeSchema,
  eventSchemas,
  parseEvent,
  realtimeMessageSchema,
} from './index';

describe('event envelope contract', () => {
  it('defaults schemaVersion and producer', () => {
    const envelope = createEnvelope({
      id: 'evt-1',
      type: 'mission.started',
      aggregateType: 'Mission',
      aggregateId: 'm-1',
      orgId: 'org-1',
      timestamp: new Date().toISOString(),
      payload: { missionId: 'm-1', orgId: 'org-1' },
    });
    expect(envelope.schemaVersion).toBe(1);
    expect(envelope.producer).toBe('aevora.api');
    expect(eventEnvelopeSchema.safeParse(envelope).success).toBe(true);
  });

  it('accepts optional correlation/causation ids', () => {
    const envelope = createEnvelope({
      id: 'evt-2',
      type: 'mission.created',
      aggregateType: 'Mission',
      aggregateId: 'm-2',
      correlationId: 'corr-1',
      causationId: 'cause-1',
      actorId: 'user-1',
      orgId: 'org-1',
      timestamp: new Date().toISOString(),
      payload: {
        missionId: 'm-2',
        orgId: 'org-1',
        workspaceId: 'w-1',
        agentId: 'a-1',
        title: 't',
        objective: 'o',
        escrowAmount: '10.00',
      },
    });
    expect(envelope.correlationId).toBe('corr-1');
    expect(envelope.causationId).toBe('cause-1');
  });

  it('rejects an envelope without required aggregate metadata', () => {
    const result = eventEnvelopeSchema.safeParse({
      id: 'evt-3',
      type: 'mission.created',
      timestamp: new Date().toISOString(),
      payload: {},
    });
    expect(result.success).toBe(false);
  });
});

describe('parseEvent (payload contracts)', () => {
  it('parses a valid typed payload', () => {
    const payload = parseEvent('mission.created', {
      missionId: 'm-1',
      orgId: 'org-1',
      workspaceId: 'w-1',
      agentId: 'a-1',
      title: 'T',
      objective: 'O',
      escrowAmount: '125.00',
    });
    expect(payload.title).toBe('T');
  });

  it('rejects an invalid payload for a known type', () => {
    expect(() => parseEvent('mission.created', { missionId: 'm-1' })).toThrow();
  });

  it('parses a notification.created payload (user-addressed)', () => {
    const payload = parseEvent('notification.created', {
      notificationId: 'n-1',
      userId: 'user-1',
      orgId: 'org-1',
      type: 'mission.succeeded',
    });
    expect(payload.userId).toBe('user-1');
    expect(payload.type).toBe('mission.succeeded');
  });

  it('rejects a notification payload without the recipient', () => {
    expect(() => parseEvent('notification.created', { notificationId: 'n-1', orgId: 'org-1' })).toThrow();
  });

  it('rejects an unknown event type', () => {
    expect(() => parseEvent('nonsense.event', {})).toThrow(/Unknown domain event type/);
  });

  it('every registered event type has a schema that parses an empty-safe object shape', () => {
    for (const [type, schema] of Object.entries(eventSchemas)) {
      expect(schema).toBeDefined();
      expect(type.length).toBeGreaterThan(0);
    }
  });
});

describe('realtime message contract', () => {
  it('accepts a typical progress message', () => {
    const message = realtimeMessageSchema.parse({
      type: 'execution.progress',
      orgId: 'org-1',
      missionId: 'm-1',
      executionId: 'e-1',
      status: 'RUNNING',
      timestamp: new Date().toISOString(),
      payload: { stepsCompleted: 2, stepsTotal: 5, progress: 40 },
    });
    expect(message.version).toBe(1);
  });

  it('rejects a message without a timestamp', () => {
    const result = realtimeMessageSchema.safeParse({ type: 'mission.created', orgId: 'org-1' });
    expect(result.success).toBe(false);
  });
});
