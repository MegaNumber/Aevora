'use client';

import { useState } from 'react';
import { Ban, Plus, Target, Wand2 } from 'lucide-react';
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
import {
  useAgents,
  useCancelMission,
  useCreateMission,
  useLiveInvalidation,
  useMissions,
  useOrgs,
  useWorkspaces,
} from '@/lib/queries';
import { telemetry } from '@/lib/telemetry';

export default function MissionsPage() {
  const { data: orgs } = useOrgs();
  const orgId = orgs?.[0]?.id;
  useLiveInvalidation(orgId);
  const { data: missions, isLoading } = useMissions(orgId);

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">Missions</h1>
          <p className="text-sm text-zinc-500">
            Fund missions with escrow and watch agents execute them live.
          </p>
        </div>
        <CreateMissionForm orgId={orgId} />
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Target className="size-4 text-emerald-400" />
            Mission queue
          </CardTitle>
          <Badge tone="neutral">{missions?.total ?? 0} missions</Badge>
        </CardHeader>
        <CardBody className="px-2 py-2">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner className="size-5 text-emerald-400" />
            </div>
          ) : missions && missions.items.length > 0 ? (
            <ul className="divide-y divide-white/5">
              {missions.items.map((mission) => (
                <MissionRow key={mission.id} mission={mission} orgId={orgId} />
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<Wand2 className="size-6" />}
              title="No missions yet"
              description="Create a mission to assign an agent with an escrow-funded objective."
            />
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function MissionRow({
  mission,
  orgId,
}: {
  mission: import('@/lib/types').MissionDto;
  orgId: string | undefined;
}) {
  const cancel = useCancelMission(orgId);
  const progress =
    mission.execution && mission.execution.stepsTotal > 0
      ? Math.round((mission.execution.stepsCompleted / mission.execution.stepsTotal) * 100)
      : 0;
  const cancellable = mission.status === 'PENDING';

  return (
    <li className="px-4 py-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-medium text-zinc-100">{mission.title}</p>
            <StatusPill status={mission.status} />
            {mission.status === 'RUNNING' && mission.execution?.status === 'RUNNING' && (
              <span className="text-xs text-zinc-500">
                {mission.execution.stepsCompleted}/{mission.execution.stepsTotal} steps
              </span>
            )}
          </div>
          <p className="mt-0.5 line-clamp-1 text-xs text-zinc-500">{mission.objective}</p>
          <p className="mt-0.5 text-xs text-zinc-600">
            {mission.agent?.name ?? 'agent'} · {mission.workspace?.name ?? 'workspace'} · $
            {Number(mission.escrowAmount).toLocaleString()} escrow
            {mission.completedAt && ` · ${new Date(mission.completedAt).toLocaleString()}`}
          </p>
          {mission.resultSummary && (
            <p className="mt-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-zinc-400">
              {mission.resultSummary}
            </p>
          )}
        </div>
        {cancellable && (
          <Button
            variant="danger"
            size="sm"
            loading={cancel.isPending}
            onClick={() =>
              cancel.mutate(mission.id, {
                onError: (error) => telemetry.workflow('mission.cancel', error.message),
              })
            }
          >
            <Ban className="size-3.5" />
            Cancel
          </Button>
        )}
      </div>
      {mission.status === 'RUNNING' && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-700"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
    </li>
  );
}

function CreateMissionForm({ orgId }: { orgId: string | undefined }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [objective, setObjective] = useState('');
  const [agentId, setAgentId] = useState('');
  const [escrowAmount, setEscrowAmount] = useState('100');

  const { data: agents } = useAgents(orgId);
  const { data: workspaces } = useWorkspaces(orgId);
  const create = useCreateMission(orgId);

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <Plus className="size-4" />
        New mission
      </Button>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !agentId || !workspaces?.[0]) return;
    try {
      await create.mutateAsync({
        workspaceId: workspaces[0].id,
        agentId,
        title,
        objective,
        escrowAmount: Number(escrowAmount),
      });
    } catch (error) {
      // Important workflow failure → client telemetry (PROMPT 08).
      telemetry.workflow('mission.create', (error as Error).message);
      return;
    }
    setTitle('');
    setObjective('');
    setAgentId('');
    setEscrowAmount('100');
    setOpen(false);
  };

  return (
    <Card className="w-full max-w-md">
      <CardBody>
        <form onSubmit={submit} className="space-y-3">
          <Field label="Title">
            <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Competitive landscape brief" />
          </Field>
          <Field label="Objective">
            <textarea
              className={`${inputClass} min-h-20 resize-y`}
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              required
              placeholder="What should the agent accomplish?"
            />
          </Field>
          <Field label="Agent">
            <select className={inputClass} value={agentId} onChange={(e) => setAgentId(e.target.value)} required>
              <option value="" disabled>
                Select an available agent…
              </option>
              {agents?.map((agent) => (
                <option key={agent.id} value={agent.id} disabled={agent.status !== 'AVAILABLE'}>
                  {agent.name} ({agent.status.toLowerCase()}) — trust {agent.trustScore.toFixed(1)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Escrow (USD)" hint="Locked at creation; settled on success, refunded on failure or cancellation.">
            <input
              className={inputClass}
              type="number"
              min="0"
              step="0.01"
              value={escrowAmount}
              onChange={(e) => setEscrowAmount(e.target.value)}
              required
            />
          </Field>
          <div className="flex gap-2 pt-1">
            <Button type="submit" loading={create.isPending} className="flex-1" disabled={!orgId}>
              <Wand2 className="size-4" />
              Fund &amp; dispatch
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
          {create.isError && (
            <p className="text-sm text-rose-400">{(create.error as Error).message}</p>
          )}
        </form>
      </CardBody>
    </Card>
  );
}
