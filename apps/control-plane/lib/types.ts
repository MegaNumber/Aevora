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
