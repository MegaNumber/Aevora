'use client';

import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { useRealtime } from './realtime';
import type {
  AgentDto,
  AuthResponse,
  DisputeDto,
  EvaluationDto,
  LedgerEntryDto,
  MarkReadResponseDto,
  MeDto,
  MissionDto,
  NotificationDto,
  OrganizationDetailDto,
  OrganizationDto,
  Paged,
  PolicyDto,
  UnreadCountDto,
  WorkspaceDto,
} from './types';

export const queryKeys = {
  orgs: ['orgs'] as const,
  org: (orgId: string) => ['org', orgId] as const,
  workspaces: (orgId: string) => ['workspaces', orgId] as const,
  agents: (orgId: string) => ['agents', orgId] as const,
  missions: (orgId: string) => ['missions', orgId] as const,
  ledger: (orgId: string) => ['ledger', orgId] as const,
  notifications: (orgId: string) => ['notifications', orgId] as const,
  notificationsUnread: (orgId: string) => ['notifications-unread', orgId] as const,
  me: ['me'] as const,
  disputes: (orgId: string) => ['disputes', orgId] as const,
  evaluations: (orgId: string) => ['evaluations', orgId] as const,
  policies: (orgId: string) => ['policies', orgId] as const,
};

// ── Queries ──────────────────────────────────────────────────────────

export function useOrgs() {
  return useQuery({
    queryKey: queryKeys.orgs,
    queryFn: () => api<OrganizationDto[]>('/organizations'),
  });
}

export function useOrg(orgId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.org(orgId ?? ''),
    queryFn: () => api<OrganizationDetailDto>(`/organizations/${orgId}`),
    enabled: Boolean(orgId),
  });
}

export function useWorkspaces(orgId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.workspaces(orgId ?? ''),
    queryFn: () => api<WorkspaceDto[]>(`/organizations/${orgId}/workspaces`),
    enabled: Boolean(orgId),
  });
}

export function useAgents(orgId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.agents(orgId ?? ''),
    queryFn: () => api<AgentDto[]>(`/organizations/${orgId}/agents`),
    enabled: Boolean(orgId),
    refetchInterval: 10_000,
  });
}

export function useMissions(orgId: string | undefined, status?: string) {
  return useQuery({
    queryKey: [...queryKeys.missions(orgId ?? ''), status ?? 'all'],
    queryFn: () =>
      api<Paged<MissionDto>>(
        `/organizations/${orgId}/missions?page=1&pageSize=50${status ? `&status=${status}` : ''}`,
      ),
    enabled: Boolean(orgId),
    refetchInterval: 5_000,
  });
}

export function useLedger(orgId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.ledger(orgId ?? ''),
    queryFn: () => api<Paged<LedgerEntryDto>>(`/organizations/${orgId}/ledger?page=1&pageSize=100`),
    enabled: Boolean(orgId),
    refetchInterval: 10_000,
  });
}

export function useNotifications(orgId: string | undefined, unreadOnly = false) {
  return useQuery({
    queryKey: [...queryKeys.notifications(orgId ?? ''), unreadOnly ? 'unread' : 'all'],
    queryFn: () =>
      api<Paged<NotificationDto>>(
        `/notifications?page=1&pageSize=50${unreadOnly ? '&unreadOnly=true' : ''}`,
      ),
    enabled: Boolean(orgId),
    refetchInterval: 10_000,
  });
}

export function useUnreadCount(orgId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.notificationsUnread(orgId ?? ''),
    queryFn: () => api<UnreadCountDto>('/notifications/unread-count'),
    enabled: Boolean(orgId),
    refetchInterval: 10_000,
  });
}

export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: () => api<MeDto>('/auth/me'),
  });
}

export function useDisputes(orgId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.disputes(orgId ?? ''),
    queryFn: () => api<DisputeDto[]>(`/organizations/${orgId}/disputes`),
    enabled: Boolean(orgId),
    refetchInterval: 10_000,
  });
}

export function useEvaluations(orgId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.evaluations(orgId ?? ''),
    queryFn: () => api<EvaluationDto[]>(`/organizations/${orgId}/evaluations`),
    enabled: Boolean(orgId),
    refetchInterval: 10_000,
  });
}

export function usePolicies(orgId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.policies(orgId ?? ''),
    queryFn: () => api<PolicyDto[]>(`/organizations/${orgId}/policies`),
    enabled: Boolean(orgId),
    refetchInterval: 10_000,
  });
}

// ── Mutations ────────────────────────────────────────────────────────

export function useLogin() {
  return useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      api<AuthResponse>('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  });
}

export function useRegister() {
  return useMutation({
    mutationFn: (body: { email: string; password: string; name: string }) =>
      api<AuthResponse>('/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  });
}

export function useCreateOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; slug: string }) =>
      api<{ org: OrganizationDto; workspace: WorkspaceDto }>('/organizations', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: queryKeys.orgs }),
  });
}

export function useCreateWorkspace(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; slug: string }) =>
      api<WorkspaceDto>(`/organizations/${orgId}/workspaces`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      if (orgId) void qc.invalidateQueries({ queryKey: queryKeys.workspaces(orgId) });
    },
  });
}

export function useRegisterAgent(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; description?: string; capabilities: string[] }) =>
      api<AgentDto>(`/organizations/${orgId}/agents`, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => {
      if (orgId) void qc.invalidateQueries({ queryKey: queryKeys.agents(orgId) });
    },
  });
}

export function useCreateMission(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      workspaceId: string;
      agentId: string;
      title: string;
      objective: string;
      escrowAmount: number;
    }) =>
      api<{ id: string; title: string; status: string; escrowAmount: string; executionId: string }>(
        `/organizations/${orgId}/missions`,
        { method: 'POST', body: JSON.stringify(body) },
      ),
    onSuccess: () => {
      if (orgId) {
        void qc.invalidateQueries({ queryKey: queryKeys.missions(orgId) });
        void qc.invalidateQueries({ queryKey: queryKeys.agents(orgId) });
        void qc.invalidateQueries({ queryKey: queryKeys.ledger(orgId) });
        void qc.invalidateQueries({ queryKey: queryKeys.org(orgId) });
      }
    },
  });
}

export function useMarkNotificationsRead(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) =>
      api<MarkReadResponseDto>('/notifications/read', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      }),
    onSuccess: () => {
      if (orgId) {
        void qc.invalidateQueries({ queryKey: queryKeys.notifications(orgId) });
        void qc.invalidateQueries({ queryKey: queryKeys.notificationsUnread(orgId) });
      }
    },
  });
}

export function useMarkAllNotificationsRead(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<MarkReadResponseDto>('/notifications/read-all', {
        method: 'POST',
      }),
    onSuccess: () => {
      if (orgId) {
        void qc.invalidateQueries({ queryKey: queryKeys.notifications(orgId) });
        void qc.invalidateQueries({ queryKey: queryKeys.notificationsUnread(orgId) });
      }
    },
  });
}

export function useCancelMission(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (missionId: string) =>
      api<{ ok: boolean; missionId: string; status: string }>(`/missions/${missionId}/cancel`, {
        method: 'POST',
      }),
    onSuccess: () => {
      if (orgId) {
        void qc.invalidateQueries({ queryKey: queryKeys.missions(orgId) });
        void qc.invalidateQueries({ queryKey: queryKeys.agents(orgId) });
        void qc.invalidateQueries({ queryKey: queryKeys.ledger(orgId) });
      }
    },
  });
}

export function useRaiseDispute(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { missionId: string; reason: string }) =>
      api<DisputeDto>(`/organizations/${orgId}/disputes`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      if (orgId) void qc.invalidateQueries({ queryKey: queryKeys.disputes(orgId) });
    },
  });
}

export function useResolveDispute(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { disputeId: string; status: 'RESOLVED' | 'REJECTED'; decision: string }) =>
      api<DisputeDto>(`/disputes/${args.disputeId}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ status: args.status, decision: args.decision }),
      }),
    onSuccess: () => {
      if (orgId) {
        void qc.invalidateQueries({ queryKey: queryKeys.disputes(orgId) });
        void qc.invalidateQueries({ queryKey: queryKeys.missions(orgId) });
        void qc.invalidateQueries({ queryKey: queryKeys.ledger(orgId) });
      }
    },
  });
}

export function useSubmitEvaluation(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { missionId: string; score: number; rubricId?: string }) =>
      api<{ id: string }>(`/organizations/${orgId}/evaluations`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      if (orgId) void qc.invalidateQueries({ queryKey: queryKeys.evaluations(orgId) });
    },
  });
}

export function useDecideEvaluation(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { evaluationId: string; decision: 'APPROVED' | 'REJECTED' }) =>
      api<EvaluationDto>(`/evaluations/${args.evaluationId}/${args.decision.toLowerCase()}`, {
        method: 'POST',
      }),
    onSuccess: () => {
      if (orgId) void qc.invalidateQueries({ queryKey: queryKeys.evaluations(orgId) });
    },
  });
}

export function useDefinePolicy(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { kind: string; rules: Record<string, unknown>; enabled?: boolean }) =>
      api<PolicyDto>(`/organizations/${orgId}/policies`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      if (orgId) void qc.invalidateQueries({ queryKey: queryKeys.policies(orgId) });
    },
  });
}

export function useSetPolicyEnabled(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { kind: string; enabled: boolean }) =>
      api<PolicyDto>(`/organizations/${orgId}/policies/${args.kind}/enabled`, {
        method: 'POST',
        body: JSON.stringify({ enabled: args.enabled }),
      }),
    onSuccess: () => {
      if (orgId) void qc.invalidateQueries({ queryKey: queryKeys.policies(orgId) });
    },
  });
}

// ── Live invalidation ────────────────────────────────────────────────

/**
 * Whenever a realtime event arrives, refresh the mission/agent/ledger/org
 * queries so the UI tracks worker progress without manual reloads.
 */
export function useLiveInvalidation(orgId: string | undefined) {
  const qc = useQueryClient();
  const { events } = useRealtime();

  useEffect(() => {
    const latest = events[0];
    if (!latest || !orgId) return;
    if (latest.type === 'notification.created') {
      // Refresh the bell badge + inbox whenever a new notification lands.
      void qc.invalidateQueries({ queryKey: queryKeys.notifications(orgId) });
      void qc.invalidateQueries({ queryKey: queryKeys.notificationsUnread(orgId) });
      return;
    }
    if (/^(mission|execution|agent)/.test(latest.type)) {
      void qc.invalidateQueries({ queryKey: queryKeys.missions(orgId) });
      void qc.invalidateQueries({ queryKey: queryKeys.agents(orgId) });
      void qc.invalidateQueries({ queryKey: queryKeys.ledger(orgId) });
      void qc.invalidateQueries({ queryKey: queryKeys.org(orgId) });
    }
    if (/^(dispute|evaluation)/.test(latest.type)) {
      void qc.invalidateQueries({ queryKey: queryKeys.disputes(orgId) });
      void qc.invalidateQueries({ queryKey: queryKeys.evaluations(orgId) });
    }
    if (/^policy\./.test(latest.type)) {
      void qc.invalidateQueries({ queryKey: queryKeys.policies(orgId) });
    }
  }, [events, orgId, qc]);
}
