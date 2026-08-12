import { describe, expect, it } from 'vitest';
import {
  EXECUTION_TRANSITIONS,
  MISSION_TRANSITIONS,
  TRUST_MAX,
  TRUST_MIN,
  applyTrustDelta,
  assertDisputeTransition,
  assertEvaluationTransition,
  assertTransition,
  canTransition,
  clampTrustScore,
  DISPUTE_TRANSITIONS,
  EVALUATION_TRANSITIONS,
  DomainError,
  idempotencyKey,
} from './index';

describe('mission state machine', () => {
  it('allows PENDING -> RUNNING and PENDING -> CANCELLED', () => {
    expect(canTransition(MISSION_TRANSITIONS, 'PENDING', 'RUNNING')).toBe(true);
    expect(canTransition(MISSION_TRANSITIONS, 'PENDING', 'CANCELLED')).toBe(true);
  });

  it('allows RUNNING -> SUCCEEDED / FAILED / CANCELLED', () => {
    expect(canTransition(MISSION_TRANSITIONS, 'RUNNING', 'SUCCEEDED')).toBe(true);
    expect(canTransition(MISSION_TRANSITIONS, 'RUNNING', 'FAILED')).toBe(true);
    expect(canTransition(MISSION_TRANSITIONS, 'RUNNING', 'CANCELLED')).toBe(true);
  });

  it('rejects terminal transitions and backwards jumps', () => {
    expect(canTransition(MISSION_TRANSITIONS, 'SUCCEEDED', 'RUNNING')).toBe(false);
    expect(canTransition(MISSION_TRANSITIONS, 'FAILED', 'CANCELLED')).toBe(false);
    expect(canTransition(MISSION_TRANSITIONS, 'CANCELLED', 'PENDING')).toBe(false);
  });

  it('assertTransition throws DomainError on illegal moves', () => {
    expect(() => assertTransition(MISSION_TRANSITIONS, 'PENDING', 'SUCCEEDED', 'Mission')).toThrow(DomainError);
    expect(() => assertTransition(MISSION_TRANSITIONS, 'PENDING', 'SUCCEEDED', 'Mission')).toThrow(
      /Illegal Mission transition: PENDING -> SUCCEEDED/,
    );
  });
});

describe('execution state machine', () => {
  it('allows QUEUED -> RUNNING and RUNNING -> SUCCEEDED/FAILED', () => {
    expect(canTransition(EXECUTION_TRANSITIONS, 'QUEUED', 'RUNNING')).toBe(true);
    expect(canTransition(EXECUTION_TRANSITIONS, 'RUNNING', 'SUCCEEDED')).toBe(true);
    expect(canTransition(EXECUTION_TRANSITIONS, 'RUNNING', 'FAILED')).toBe(true);
  });

  it('does not allow terminal states to move', () => {
    expect(canTransition(EXECUTION_TRANSITIONS, 'SUCCEEDED', 'FAILED')).toBe(false);
    expect(canTransition(EXECUTION_TRANSITIONS, 'FAILED', 'RUNNING')).toBe(false);
  });
});

describe('trust score', () => {
  it('starts inside bounds and clamps at the extremes', () => {
    expect(clampTrustScore(50)).toBe(50);
    expect(clampTrustScore(-10)).toBe(TRUST_MIN);
    expect(clampTrustScore(120)).toBe(TRUST_MAX);
  });

  it('applies deltas and rounds to one decimal', () => {
    expect(applyTrustDelta(45.5, 5)).toBe(50.5);
    expect(applyTrustDelta(97, 5)).toBe(TRUST_MAX);
    expect(applyTrustDelta(3, -5)).toBe(TRUST_MIN);
  });
});

describe('ledger idempotency keys', () => {
  it('derives deterministic keys per kind and mission', () => {
    expect(idempotencyKey('ESCROW', 'm1')).toBe('escrow:m1');
    expect(idempotencyKey('SETTLEMENT', 'm1')).toBe('settlement:m1');
  });
});

describe('dispute state machine (PROMPT 04/05)', () => {
  it('allows OPEN -> UNDER_REVIEW / RESOLVED / REJECTED', () => {
    expect(canTransition(DISPUTE_TRANSITIONS, 'OPEN', 'UNDER_REVIEW')).toBe(true);
    expect(canTransition(DISPUTE_TRANSITIONS, 'OPEN', 'RESOLVED')).toBe(true);
    expect(canTransition(DISPUTE_TRANSITIONS, 'OPEN', 'REJECTED')).toBe(true);
  });

  it('allows UNDER_REVIEW -> RESOLVED / REJECTED', () => {
    expect(canTransition(DISPUTE_TRANSITIONS, 'UNDER_REVIEW', 'RESOLVED')).toBe(true);
    expect(canTransition(DISPUTE_TRANSITIONS, 'UNDER_REVIEW', 'REJECTED')).toBe(true);
  });

  it('rejects reopening resolved disputes and illegal jumps', () => {
    expect(canTransition(DISPUTE_TRANSITIONS, 'RESOLVED', 'OPEN')).toBe(false);
    expect(canTransition(DISPUTE_TRANSITIONS, 'REJECTED', 'UNDER_REVIEW')).toBe(false);
    expect(() => assertDisputeTransition('RESOLVED', 'OPEN')).toThrow(DomainError);
    expect(() => assertDisputeTransition('OPEN', 'OPEN')).toThrow(/Illegal Dispute transition: OPEN -> OPEN/);
  });
});

describe('evaluation state machine (PROMPT 04/05)', () => {
  it('allows DRAFT -> SUBMITTED and SUBMITTED -> APPROVED / REJECTED', () => {
    expect(canTransition(EVALUATION_TRANSITIONS, 'DRAFT', 'SUBMITTED')).toBe(true);
    expect(canTransition(EVALUATION_TRANSITIONS, 'SUBMITTED', 'APPROVED')).toBe(true);
    expect(canTransition(EVALUATION_TRANSITIONS, 'SUBMITTED', 'REJECTED')).toBe(true);
  });

  it('rejects double decisions and backwards jumps', () => {
    expect(canTransition(EVALUATION_TRANSITIONS, 'APPROVED', 'REJECTED')).toBe(false);
    expect(canTransition(EVALUATION_TRANSITIONS, 'REJECTED', 'SUBMITTED')).toBe(false);
    expect(canTransition(EVALUATION_TRANSITIONS, 'DRAFT', 'APPROVED')).toBe(false);
    expect(() => assertEvaluationTransition('APPROVED', 'REJECTED')).toThrow(DomainError);
    expect(() => assertEvaluationTransition('SUBMITTED', 'DRAFT')).toThrow(
      /Illegal Evaluation transition: SUBMITTED -> DRAFT/,
    );
  });
});
