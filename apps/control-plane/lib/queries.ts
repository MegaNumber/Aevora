'use client';

import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { useRealtime } from './realtime';
import type {
  AgentDto,
  AuthResponse,
  LedgerEntryDto,
  MissionDto,
  OrganizationDetailDto,
  OrganizationDto,
  Paged,
  WorkspaceDto,
} from './types';

export const queryKeys = {
  orgs: ['orgs'] as const,
  org: (orgId: string) => ['org', orgId] as const,
  workspaces: (orgId: string) => ['workspaces', orgId] as const,
  agents: (orgId: string) => ['agents', orgId] as const,
  missions: (orgId: string) => ['missions', orgId] as const,
  ledger: (orgId: string) => ['ledger', orgId] as const,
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
    if (/^(mission|execution|agent)/.test(latest.type)) {
      void qc.invalidateQueries({ queryKey: queryKeys.missions(orgId) });
      void qc.invalidateQueries({ queryKey: queryKeys.agents(orgId) });
      void qc.invalidateQueries({ queryKey: queryKeys.ledger(orgId) });
      void qc.invalidateQueries({ queryKey: queryKeys.org(orgId) });
    }
  }, [events, orgId, qc]);
}
