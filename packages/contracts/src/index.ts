/**
 * @aevora/contracts — Zod schemas for every API boundary.
 *
 * Single source of truth for DTOs: the API validates request bodies with these
 * schemas and serializes responses from them; the Control Plane derives its
 * types from them via `z.infer`. Drift between frontend and backend is a
 * compile error.
 */

import { z } from 'zod';
import {
  AGENT_STATUSES,
  EXECUTION_STATUSES,
  LEDGER_KINDS,
  LEDGER_STATUSES,
  MEMBERSHIP_ROLES,
  MISSION_STATUSES,
} from '@aevora/domain';

// ───────────────────────────── Primitives ─────────────────────────────

export const idSchema = z.string().min(1).max(64);
export const isoDateSchema = z.string().datetime({ offset: true });

// ───────────────────────────── Error contract ─────────────────────────────

/**
 * Machine-readable error envelope returned for every failed request.
 *
 * - `code` — stable, machine-readable error code (e.g. `VALIDATION_FAILED`).
 * - `message` — human-readable summary (no stack traces, no secrets).
 * - `correlationId` — echoes `x-correlation-id` so an error can be traced
 *   across API → workers → events.
 * - `retryable` — true when a retry is safe (5xx, 429).
 * - `fieldErrors` — per-field validation failures.
 */
export const errorFieldSchema = z.object({
  field: z.string(),
  message: z.string(),
  code: z.string().optional(),
});
export type ErrorField = z.infer<typeof errorFieldSchema>;

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    correlationId: z.string().nullable().optional(),
    retryable: z.boolean().default(false),
    fieldErrors: z.array(errorFieldSchema).optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

/** Stable error codes the API emits (see docs/contracts/errors.md). */
export const ERROR_CODES = {
  BAD_REQUEST: 'BAD_REQUEST',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export function pagedSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    items: z.array(item),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
  });
}

// ───────────────────────────── Auth ─────────────────────────────

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  name: z.string().min(1).max(120),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const userSchema = z.object({
  id: idSchema,
  email: z.string().email(),
  name: z.string(),
  orgId: idSchema.nullable(),
  role: z.enum(MEMBERSHIP_ROLES).nullable(),
});
export type UserDto = z.infer<typeof userSchema>;

export const authResponseSchema = z.object({
  accessToken: z.string(),
  user: userSchema,
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

// ───────────────────────────── Organizations & Workspaces ─────────────────────────────

export const createOrganizationSchema = z.object({
  name: z.string().min(1).max(120),
  slug: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase letters, digits, and hyphens'),
});
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

export const organizationSchema = z.object({
  id: idSchema,
  name: z.string(),
  slug: z.string(),
  createdAt: isoDateSchema,
});
export type OrganizationDto = z.infer<typeof organizationSchema>;

export const organizationDetailSchema = organizationSchema.extend({
  workspaceCount: z.number(),
  agentCount: z.number(),
  missionCount: z.number(),
  escrowBalance: z.string(),
});
export type OrganizationDetailDto = z.infer<typeof organizationDetailSchema>;

export const createWorkspaceSchema = z.object({
  name: z.string().min(1).max(120),
  slug: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase letters, digits, and hyphens'),
});
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

export const workspaceSchema = z.object({
  id: idSchema,
  name: z.string(),
  slug: z.string(),
  orgId: idSchema,
});
export type WorkspaceDto = z.infer<typeof workspaceSchema>;

// ───────────────────────────── Agents ─────────────────────────────

export const registerAgentSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(1000).optional(),
  capabilities: z.array(z.string().min(1).max(80)).max(20).default([]),
});
export type RegisterAgentInput = z.infer<typeof registerAgentSchema>;

export const agentSchema = z.object({
  id: idSchema,
  orgId: idSchema,
  name: z.string(),
  description: z.string().nullable(),
  capabilities: z.array(z.string()),
  status: z.enum(AGENT_STATUSES),
  trustScore: z.number().min(0).max(100),
  missionCount: z.number().int().nonnegative().default(0),
  createdAt: isoDateSchema,
});
export type AgentDto = z.infer<typeof agentSchema>;

// ───────────────────────────── Missions ─────────────────────────────

export const createMissionSchema = z.object({
  workspaceId: idSchema,
  agentId: idSchema,
  title: z.string().min(1).max(160),
  objective: z.string().min(1).max(4000),
  escrowAmount: z.coerce.number().min(0, 'Escrow cannot be negative').max(1_000_000),
});
export type CreateMissionInput = z.infer<typeof createMissionSchema>;

export const executionSchema = z.object({
  id: idSchema,
  missionId: idSchema,
  status: z.enum(EXECUTION_STATUSES),
  stepsTotal: z.number().int().nonnegative(),
  stepsCompleted: z.number().int().nonnegative(),
  startedAt: isoDateSchema.nullable(),
  completedAt: isoDateSchema.nullable(),
});
export type ExecutionDto = z.infer<typeof executionSchema>;

export const ledgerEntrySchema = z.object({
  id: idSchema,
  orgId: idSchema,
  missionId: idSchema.nullable(),
  kind: z.enum(LEDGER_KINDS),
  amount: z.string(),
  status: z.enum(LEDGER_STATUSES),
  createdAt: isoDateSchema,
  mission: z.object({ id: idSchema, title: z.string() }).nullable().optional(),
});
export type LedgerEntryDto = z.infer<typeof ledgerEntrySchema>;

export const missionSchema = z.object({
  id: idSchema,
  orgId: idSchema,
  workspaceId: idSchema,
  title: z.string(),
  objective: z.string(),
  agentId: idSchema,
  status: z.enum(MISSION_STATUSES),
  escrowAmount: z.string(),
  resultSummary: z.string().nullable(),
  createdAt: isoDateSchema,
  startedAt: isoDateSchema.nullable(),
  completedAt: isoDateSchema.nullable(),
  agent: agentSchema.pick({ name: true, trustScore: true, status: true }).optional(),
  workspace: workspaceSchema.pick({ name: true, slug: true }).optional(),
  execution: executionSchema.optional(),
});
export type MissionDto = z.infer<typeof missionSchema>;

export const missionQuerySchema = paginationQuerySchema.extend({
  status: z.enum(MISSION_STATUSES).optional(),
});
export type MissionQuery = z.infer<typeof missionQuerySchema>;

export const evidenceDtoSchema = z.object({
  id: idSchema,
  executionId: idSchema,
  missionId: idSchema,
  kind: z.string(),
  hash: z.string(),
  createdAt: isoDateSchema,
});
export type EvidenceDto = z.infer<typeof evidenceDtoSchema>;

export const missionDetailSchema = missionSchema.extend({
  evidence: z.array(evidenceDtoSchema),
  ledger: z.array(ledgerEntrySchema),
});
export type MissionDetailDto = z.infer<typeof missionDetailSchema>;

// ───────────────────────────── Internal (workers → API) ─────────────────────────────

export const internalExecutionCompleteSchema = z.object({
  status: z.enum(['SUCCEEDED', 'FAILED']),
  resultSummary: z.string().max(4000).nullable().optional(),
  stepsTotal: z.number().int().min(0),
  stepsCompleted: z.number().int().min(0),
  evidence: z
    .array(
      z.object({
        kind: z.string().min(1).max(80),
        payload: z.unknown(),
      }),
    )
    .max(100)
    .default([]),
});
export type InternalExecutionCompleteInput = z.infer<typeof internalExecutionCompleteSchema>;

export const internalExecutionProgressSchema = z.object({
  stepsTotal: z.number().int().min(0),
  stepsCompleted: z.number().int().min(0),
});
export type InternalExecutionProgressInput = z.infer<typeof internalExecutionProgressSchema>;
