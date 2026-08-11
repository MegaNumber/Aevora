'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Bot,
  CircleDollarSign,
  Plus,
  Rocket,
  Target,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  EmptyState,
  Field,
  Spinner,
  StatusPill,
  inputClass,
} from '@aevora/ui';
import { StatCard } from '@/components/StatCard';
import { LiveFeed } from '@/components/LiveFeed';
import { api, setToken } from '@/lib/api';
import {
  queryKeys,
  useCreateOrganization,
  useLiveInvalidation,
  useLogin,
  useOrgs,
} from '@/lib/queries';
import type { AgentDto, MissionDto, OrganizationDetailDto, Paged } from '@/lib/types';

export default function Dashboard() {
  const { data: orgs, isLoading } = useOrgs();
  const orgId = orgs?.[0]?.id;
  useLiveInvalidation(orgId);

  if (isLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Spinner className="size-6 text-emerald-400" />
      </div>
    );
  }

  if (!orgs || orgs.length === 0) {
    return <OrgOnboarding />;
  }

  return <DashboardView orgId={orgs[0].id} />;
}

// ── Onboarding: first-time users create an organization ──────────────

function OrgOnboarding() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [credentials] = useState(() => {
    if (typeof window === 'undefined') return null;
    const email = window.sessionStorage.getItem('aevora_email');
    const password = window.sessionStorage.getItem('aevora_password');
    return email && password ? { email, password } : null;
  });

  const createOrg = useCreateOrganization();
  const login = useLogin();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!credentials) return;
    await createOrg.mutateAsync({
      name,
      slug: slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    });
    // The token predates the membership — re-login to embed orgId (needed by realtime).
    const auth = await login.mutateAsync(credentials);
    setToken(auth.accessToken);
    router.refresh();
  };

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center">
      <Card className="w-full">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Rocket className="size-4 text-emerald-400" />
            Create your organization
          </CardTitle>
        </CardHeader>
        <CardBody>
          <p className="mb-5 text-sm text-zinc-400">
            Organizations are the tenancy boundary for your agent network. Creating one makes you
            the owner and provisions a default workspace.
          </p>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Organization name">
              <input
                className={inputClass}
                placeholder="Acme Intelligence"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </Field>
            <Field label="Slug" hint="Lowercase letters, digits, and hyphens. Used in URLs.">
              <input
                className={inputClass}
                placeholder="acme-intelligence"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              />
            </Field>
            <Button type="submit" loading={createOrg.isPending || login.isPending} className="w-full">
              <Plus className="size-4" />
              Create organization
            </Button>
            {createOrg.isError && (
              <p className="text-sm text-rose-400">{(createOrg.error as Error).message}</p>
            )}
          </form>
        </CardBody>
      </Card>
    </div>
  );
}

// ── Dashboard view ───────────────────────────────────────────────────

function DashboardView({ orgId }: { orgId: string }) {
  const { data: org } = useQuery({
    queryKey: queryKeys.org(orgId),
    queryFn: () => api<OrganizationDetailDto>(`/organizations/${orgId}`),
  });
  const { data: agents } = useQuery({
    queryKey: queryKeys.agents(orgId),
    queryFn: () => api<AgentDto[]>(`/organizations/${orgId}/agents`),
  });
  const { data: missions } = useQuery({
    queryKey: queryKeys.missions(orgId),
    queryFn: () =>
      api<Paged<MissionDto>>(`/organizations/${orgId}/missions?page=1&pageSize=10`),
  });

  const active =
    missions?.items.filter((m) => m.status === 'RUNNING' || m.status === 'PENDING').length ?? 0;
  const avgTrust =
    agents && agents.length > 0
      ? (agents.reduce((sum, agent) => sum + agent.trustScore, 0) / agents.length).toFixed(1)
      : '—';

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-50">{org?.name}</h1>
        <p className="text-sm text-zinc-500">Mission-critical agent operations, in real time.</p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Agents"
          value={org?.agentCount ?? '—'}
          icon={Bot}
          accent="sky"
          hint={`avg trust ${avgTrust}`}
        />
        <StatCard label="Missions" value={org?.missionCount ?? '—'} icon={Target} accent="emerald" hint="all time" />
        <StatCard label="Active now" value={active} icon={TrendingUp} accent="amber" hint="pending or running" />
        <StatCard
          label="Ledger balance"
          value={`$${Number(org?.escrowBalance ?? 0).toLocaleString()}`}
          icon={Wallet}
          accent="violet"
          hint="escrow + settlements − refunds"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <RecentMissions orgId={orgId} />
        </div>
        <div className="lg:col-span-2">
          <LiveFeed />
        </div>
      </div>
    </div>
  );
}

function RecentMissions({ orgId }: { orgId: string }) {
  const { data: missions, isLoading } = useQuery({
    queryKey: queryKeys.missions(orgId),
    queryFn: () => api<Paged<MissionDto>>(`/organizations/${orgId}/missions?page=1&pageSize=10`),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Target className="size-4 text-emerald-400" />
          Recent missions
        </CardTitle>
        <Badge tone="neutral">{missions?.total ?? 0} total</Badge>
      </CardHeader>
      <CardBody className="px-2 py-2">
        {isLoading ? (
          <div className="flex justify-center py-10">
            <Spinner className="size-5 text-emerald-400" />
          </div>
        ) : missions && missions.items.length > 0 ? (
          <ul className="divide-y divide-white/5">
            {missions.items.slice(0, 6).map((mission) => (
              <li key={mission.id} className="flex items-center gap-3 px-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-100">{mission.title}</p>
                  <p className="truncate text-xs text-zinc-500">
                    {mission.agent?.name ?? 'agent'} · $
                    {Number(mission.escrowAmount).toLocaleString()} escrow
                  </p>
                </div>
                <StatusPill status={mission.status} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<CircleDollarSign className="size-6" />}
            title="No missions yet"
            description="Head to the Missions page to create your first mission."
          />
        )}
      </CardBody>
    </Card>
  );
}
