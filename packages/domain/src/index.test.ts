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
  MISSION_LIFECYCLE_MAP,
  MISSION_LIFECYCLE_STAGES,
  MISSION_STATUSES,
  EXECUTION_STATUSES,
  DISPUTE_STATUSES,
  EVALUATION_STATUSES,
  LEDGER_KINDS,
  LEDGER_STATUSES,
  NOTIFICATION_TYPES,
  MEMBERSHIP_ROLES,
} from './index';

// ── PROMPT 10: exhaustive state-machine validation ──────────────────────────
// For every state machine: no self-transitions, no duplicate targets, every
// declared target is a real state, and terminal states have no outgoing edges.
// These invariants are what prevent "impossible" rows from ever being written.

function validateMachine<T extends string>(
  transitions: Record<T, readonly T[]>,
  states: readonly T[],
): void {
  const stateSet = new Set<T>(states);
  for (const [from, targets] of Object.entries(transitions) as [T, readonly T[]][]) {
    expect(stateSet.has(from), `${from} is not a declared state`).toBe(true);
    expect(new Set(targets).size, `${from} has duplicate targets`).toBe(targets.length);
    for (const to of targets) {
      expect(stateSet.has(to), `${from}->${to} references undeclared state`).toBe(true);
      expect(to, `${from} self-transition is always illegal`).not.toBe(from);
    }
  }
  // Every declared state must have an entry in the transition table (the
  // Record type enforces this at compile time; the runtime check guards
  // against shape-drift in the object itself).
  for (const state of states) {
    expect(Object.prototype.hasOwnProperty.call(transitions, state), `${state} missing from transition table`).toBe(true);
  }
}

describe('PROMPT 10 — state machines are well-formed', () => {
  it('mission transitions: every state declared, no self-loops, terminal states closed', () => {
    validateMachine(MISSION_TRANSITIONS, MISSION_STATUSES);
    // Terminal states (SUCCEEDED/FAILED/CANCELLED) must be absorbing.
    for (const terminal of ['SUCCEEDED', 'FAILED', 'CANCELLED'] as const) {
      expect(MISSION_TRANSITIONS[terminal]).toHaveLength(0);
    }
  });

  it('execution transitions: well-formed and terminal states closed', () => {
    validateMachine(EXECUTION_TRANSITIONS, EXECUTION_STATUSES);
    expect(EXECUTION_TRANSITIONS.SUCCEEDED).toHaveLength(0);
    expect(EXECUTION_TRANSITIONS.FAILED).toHaveLength(0);
  });

  it('dispute transitions: well-formed and terminal states closed', () => {
    validateMachine(DISPUTE_TRANSITIONS, DISPUTE_STATUSES);
    expect(DISPUTE_TRANSITIONS.RESOLVED).toHaveLength(0);
    expect(DISPUTE_TRANSITIONS.REJECTED).toHaveLength(0);
  });

  it('evaluation transitions: well-formed and terminal states closed', () => {
    validateMachine(EVALUATION_TRANSITIONS, EVALUATION_STATUSES);
    expect(EVALUATION_TRANSITIONS.APPROVED).toHaveLength(0);
    expect(EVALUATION_TRANSITIONS.REJECTED).toHaveLength(0);
  });

  it('every allowed transition is symmetric about its source (exhaustive reachability check)', () => {
    // Each declared transition must actually be accepted by the same table.
    for (const from of MISSION_STATUSES) {
      for (const to of MISSION_STATUSES) {
        const expected = MISSION_TRANSITIONS[from].includes(to);
        expect(canTransition(MISSION_TRANSITIONS, from, to)).toBe(expected);
      }
    }
    for (const from of DISPUTE_STATUSES) {
      for (const to of DISPUTE_STATUSES) {
        const expected = DISPUTE_TRANSITIONS[from].includes(to);
        expect(canTransition(DISPUTE_TRANSITIONS, from, to)).toBe(expected);
      }
    }
  });

  it('the roadmap mission lifecycle maps onto implemented states only', () => {
    expect(MISSION_LIFECYCLE_STAGES.length).toBeGreaterThan(0);
    for (const stage of MISSION_LIFECYCLE_STAGES) {
      const mapped = MISSION_LIFECYCLE_MAP[stage];
      expect(mapped).toBeDefined();
      expect(MISSION_STATUSES).toContain(mapped.current);
    }
  });
});

// ── PROMPT 10: economy/escrow invariants (unit level) ───────────────────────

describe('PROMPT 10 — ledger & escrow invariants', () => {
  it('ledger kinds and statuses are closed sets the API can rely on', () => {
    expect(LEDGER_KINDS).toEqual(['ESCROW', 'SETTLEMENT', 'REFUND']);
    expect(LEDGER_STATUSES).toEqual(['PENDING', 'COMMITTED', 'VOID']);
  });

  it('idempotency keys are namespaced per kind and deterministic (replay-safe)', () => {
    expect(idempotencyKey('ESCROW', 'm-1')).toBe('escrow:m-1');
    expect(idempotencyKey('SETTLEMENT', 'm-1')).toBe('settlement:m-1');
    expect(idempotencyKey('REFUND', 'm-1')).toBe('refund:m-1');
    // Two kinds for the same mission never collide.
    const keys = LEDGER_KINDS.map((kind) => idempotencyKey(kind, 'm-1'));
    expect(new Set(keys).size).toBe(keys.length);
    // Same kind + same mission → same key (this is the duplicate-detection basis).
    expect(idempotencyKey('ESCROW', 'm-1')).toBe(idempotencyKey('ESCROW', 'm-1'));
  });

  it('notification types are canonical and org-safe', () => {
    expect(NOTIFICATION_TYPES).toContain('mission.succeeded');
    expect(NOTIFICATION_TYPES).toContain('mission.failed');
    expect(NOTIFICATION_TYPES).toContain('mission.cancelled');
    expect(new Set(NOTIFICATION_TYPES).size).toBe(NOTIFICATION_TYPES.length);
  });

  it('membership roles are a closed set for RBAC enforcement', () => {
    expect(MEMBERSHIP_ROLES).toEqual(['OWNER', 'ADMIN', 'MEMBER']);
  });
});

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
