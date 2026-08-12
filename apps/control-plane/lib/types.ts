export interface UserDto {
  id: string;
  email: string;
  name: string;
  orgId: string | null;
  role: string | null;
}

export interface AuthResponse {
  accessToken: string;
  user: UserDto;
}

export interface OrganizationDto {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
}

export interface OrganizationDetailDto extends OrganizationDto {
  workspaceCount: number;
  agentCount: number;
  missionCount: number;
  escrowBalance: string;
}

export interface WorkspaceDto {
  id: string;
  name: string;
  slug: string;
  orgId: string;
}

export interface AgentDto {
  id: string;
  orgId: string;
  name: string;
  description: string | null;
  capabilities: string[];
  status: 'AVAILABLE' | 'BUSY' | 'OFFLINE';
  trustScore: number;
  missionCount: number;
  createdAt: string;
}

export interface ExecutionDto {
  id: string;
  missionId: string;
  status: string;
  stepsTotal: number;
  stepsCompleted: number;
  startedAt: string | null;
  completedAt: string | null;
}

export interface MissionDto {
  id: string;
  orgId: string;
  workspaceId: string;
  title: string;
  objective: string;
  agentId: string;
  status: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  escrowAmount: string;
  resultSummary: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  agent?: { name: string; trustScore: number; status: string };
  workspace?: { name: string; slug: string };
  execution?: ExecutionDto;
}

export interface LedgerEntryDto {
  id: string;
  orgId: string;
  missionId: string | null;
  kind: 'ESCROW' | 'SETTLEMENT' | 'REFUND';
  amount: string;
  status: string;
  createdAt: string;
  mission?: { id: string; title: string } | null;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface LiveEvent {
  id: string;
  type: string;
  timestamp: string;
  orgId?: string;
  missionId?: string;
  executionId?: string;
  agentId?: string;
  status?: string;
  title?: string;
  [key: string]: unknown;
}

export interface NotificationDto {
  id: string;
  userId: string;
  orgId: string;
  type: string;
  payload: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
}

export interface UnreadCountDto {
  count: number;
}

/** Shape of GET /auth/me — claims cache of the active principal. */
export interface MeDto {
  user: {
    sub: string;
    email: string;
    orgId: string | null;
    role: 'OWNER' | 'ADMIN' | 'MEMBER' | null;
  };
}

export interface DisputeDto {
  id: string;
  missionId: string;
  orgId: string;
  raisedBy: string;
  reason: string;
  status: 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED' | 'REJECTED';
  decision: string | null;
  createdAt: string;
  resolvedAt: string | null;
  mission?: { id: string; title: string };
}

export interface EvaluationDto {
  id: string;
  missionId: string;
  evaluatorId: string;
  score: number;
  rubricId: string | null;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  submittedAt: string;
  mission?: { id: string; title: string };
}

export interface PolicyDto {
  id: string;
  orgId: string;
  kind: string;
  version: number;
  rules: Record<string, unknown>;
  enabled: boolean;
  createdAt: string;
}

export interface MarkReadResponseDto {
  updated: number;
}

export interface ClientTelemetryEvent {
  kind: 'route' | 'api' | 'realtime' | 'workflow';
  route?: string;
  durationMs?: number;
  status?: number;
  error?: string;
  timestamp?: string;
}
