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
