/**
 * @aevora/domain — framework-free domain model for the Aevora Agent Network.
 *
 * This package is the single source of truth for domain enums, aggregate
 * shapes, and state-machine transition rules. Nothing here depends on NestJS,
 * Prisma, or any runtime — it can be unit-tested in isolation and consumed by
 * the API, workers, realtime gateway, and Control Plane.
 */

// ───────────────────────────── Identity & Tenancy ─────────────────────────────

export const MEMBERSHIP_ROLES = ['OWNER', 'ADMIN', 'MEMBER'] as const;
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

export interface Organization {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  orgId: string;
}

export interface Membership {
  id: string;
  userId: string;
  orgId: string;
  role: MembershipRole;
}

// ───────────────────────────── Agent Network ─────────────────────────────

export const AGENT_STATUSES = ['AVAILABLE', 'BUSY', 'OFFLINE'] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

export interface Agent {
  id: string;
  orgId: string;
  name: string;
  description: string | null;
  capabilities: string[];
  status: AgentStatus;
  trustScore: number;
  createdAt: Date;
}

export const TRUST_MIN = 0;
export const TRUST_MAX = 100;
export const TRUST_START = 50;
export const TRUST_DELTA_SUCCESS = 5;
export const TRUST_DELTA_FAILURE = -5;

/** Clamp a trust score to [TRUST_MIN, TRUST_MAX] and round to one decimal. */
export function clampTrustScore(score: number): number {
  return Math.min(TRUST_MAX, Math.max(TRUST_MIN, Math.round(score * 10) / 10));
}

export function applyTrustDelta(score: number, delta: number): number {
  return clampTrustScore(score + delta);
}

// ───────────────────────────── Mission Engine ─────────────────────────────

export const MISSION_STATUSES = ['PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED'] as const;
export type MissionStatus = (typeof MISSION_STATUSES)[number];

export const MISSION_TRANSITIONS: Record<MissionStatus, readonly MissionStatus[]> = {
  PENDING: ['RUNNING', 'CANCELLED'],
  RUNNING: ['SUCCEEDED', 'FAILED', 'CANCELLED'],
  SUCCEEDED: [],
  FAILED: [],
  CANCELLED: [],
};

export const EXECUTION_STATUSES = ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED'] as const;
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];

export const EXECUTION_TRANSITIONS: Record<ExecutionStatus, readonly ExecutionStatus[]> = {
  QUEUED: ['RUNNING', 'FAILED'],
  RUNNING: ['SUCCEEDED', 'FAILED'],
  SUCCEEDED: [],
  FAILED: [],
};

export interface Mission {
  id: string;
  orgId: string;
  workspaceId: string;
  title: string;
  objective: string;
  agentId: string;
  status: MissionStatus;
  /** Decimal money amount as a string to avoid float drift. */
  escrowAmount: string;
  resultSummary: string | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}

export interface Execution {
  id: string;
  missionId: string;
  status: ExecutionStatus;
  stepsTotal: number;
  stepsCompleted: number;
  startedAt: Date | null;
  completedAt: Date | null;
}

// ───────────────────────────── Evidence ─────────────────────────────

export interface Evidence {
  id: string;
  executionId: string;
  missionId: string;
  kind: string;
  payload: unknown;
  hash: string;
  createdAt: Date;
}

// ───────────────────────────── Economy ─────────────────────────────

export const LEDGER_KINDS = ['ESCROW', 'SETTLEMENT', 'REFUND'] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const LEDGER_STATUSES = ['PENDING', 'COMMITTED', 'VOID'] as const;
export type LedgerStatus = (typeof LEDGER_STATUSES)[number];

export interface LedgerEntry {
  id: string;
  orgId: string;
  missionId: string | null;
  kind: LedgerKind;
  amount: string;
  idempotencyKey: string;
  status: LedgerStatus;
  metadata: unknown | null;
  createdAt: Date;
}

export function idempotencyKey(kind: LedgerKind, missionId: string): string {
  return `${kind.toLowerCase()}:${missionId}`;
}

// ───────────────────────────── Roadmap contexts (contract-only) ─────────────
// These entities are the typed contracts for bounded contexts that are designed
// but not yet implemented (see docs/architecture/domain-model.md). They are
// additive: nothing in the runtime consumes them yet.

/** First-class capability definition (roadmap: replaces free-form strings). */
export interface Capability {
  id: string;
  orgId: string;
  name: string;
  category: string;
  /** JSON schema describing the capability's I/O contract. */
  schema: unknown;
}

export interface ReputationProfile {
  agentId: string;
  orgId: string;
  score: number;
  outcomes: { succeeded: number; failed: number; cancelled: number };
  /** Weighted confidence in the score. */
  confidence: number;
  updatedAt: Date;
}

export const EVALUATION_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'] as const;
export type EvaluationStatus = (typeof EVALUATION_STATUSES)[number];

export const EVALUATION_TRANSITIONS: Record<EvaluationStatus, readonly EvaluationStatus[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['APPROVED', 'REJECTED'],
  APPROVED: [],
  REJECTED: [],
};

export interface Evaluation {
  id: string;
  missionId: string;
  evaluatorId: string;
  score: number;
  rubricId: string | null;
  status: EvaluationStatus;
  submittedAt: Date | null;
}

export const DISPUTE_STATUSES = ['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'REJECTED'] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const DISPUTE_TRANSITIONS: Record<DisputeStatus, readonly DisputeStatus[]> = {
  OPEN: ['UNDER_REVIEW', 'RESOLVED', 'REJECTED'],
  UNDER_REVIEW: ['RESOLVED', 'REJECTED'],
  RESOLVED: [],
  REJECTED: [],
};

export function assertDisputeTransition(from: DisputeStatus, to: DisputeStatus): void {
  assertTransition(DISPUTE_TRANSITIONS, from, to, 'Dispute');
}

export function assertEvaluationTransition(from: EvaluationStatus, to: EvaluationStatus): void {
  assertTransition(EVALUATION_TRANSITIONS, from, to, 'Evaluation');
}

export interface Dispute {
  id: string;
  missionId: string;
  orgId: string;
  raisedBy: string;
  reason: string;
  status: DisputeStatus;
  decision: string | null;
  evidenceIds: string[];
  createdAt: Date;
  resolvedAt: Date | null;
}

export interface Policy {
  id: string;
  orgId: string;
  kind: string;
  version: number;
  rules: unknown[];
  enabled: boolean;
  createdAt: Date;
}

export interface Notification {
  id: string;
  userId: string;
  orgId: string;
  type: string;
  payload: unknown;
  readAt: Date | null;
  createdAt: Date;
}

/**
 * Canonical notification types the platform emits. Notifications are per-user,
 * org-scoped summaries of domain activity (mission outcomes, disputes,
 * evaluations) — they carry display hints (missionId, title), never secrets.
 */
export const NOTIFICATION_TYPES = [
  'mission.succeeded',
  'mission.failed',
  'mission.cancelled',
  'dispute.raised',
  'dispute.resolved',
  'evaluation.submitted',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface Role {
  id: string;
  orgId: string;
  name: string;
  permissions: string[];
}

export interface Permission {
  action: string;
  resource: string;
  scope: 'org' | 'workspace' | 'self';
}

/**
 * Target mission lifecycle (roadmap) and its mapping to today's implemented
 * states. The implemented state machine (MISSION_TRANSITIONS) is authoritative
 * for the running system; the lifecycle shows where it is heading.
 */
export const MISSION_LIFECYCLE_STAGES = [
  'CREATED',
  'NEGOTIATING',
  'ACCEPTED',
  'FUNDED',
  'EXECUTING',
  'EVALUATING',
  'SETTLING',
  'COMPLETED',
] as const;
export type MissionLifecycleStage = (typeof MISSION_LIFECYCLE_STAGES)[number];

export const MISSION_LIFECYCLE_MAP: Record<
  MissionLifecycleStage,
  { current: MissionStatus; notes: string }
> = {
  CREATED: { current: 'PENDING', notes: 'mission record + escrow created' },
  NEGOTIATING: { current: 'PENDING', notes: 'acceptance flow (roadmap)' },
  ACCEPTED: { current: 'PENDING', notes: 'agent accepts (roadmap)' },
  FUNDED: { current: 'PENDING', notes: 'escrow confirmed' },
  EXECUTING: { current: 'RUNNING', notes: 'worker in progress' },
  EVALUATING: { current: 'RUNNING', notes: 'evaluation gate before settlement (roadmap)' },
  SETTLING: { current: 'RUNNING', notes: 'settlement in flight (roadmap)' },
  COMPLETED: { current: 'SUCCEEDED', notes: 'terminal success' },
};

// ───────────────────────────── State machines ─────────────────────────────

export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainError';
  }
}

export function canTransition<T extends string>(
  transitions: Record<T, readonly T[]>,
  from: T,
  to: T,
): boolean {
  return transitions[from]?.includes(to) ?? false;
}

export function assertTransition<T extends string>(
  transitions: Record<T, readonly T[]>,
  from: T,
  to: T,
  label: string,
): void {
  if (!canTransition(transitions, from, to)) {
    throw new DomainError(`Illegal ${label} transition: ${String(from)} -> ${String(to)}`);
  }
}
