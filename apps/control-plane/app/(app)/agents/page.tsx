'use client';

import { useState } from 'react';
import { Bot, Plus, UserPlus } from 'lucide-react';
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
import { useAgents, useLiveInvalidation, useOrgs, useRegisterAgent } from '@/lib/queries';

export default function AgentsPage() {
  const { data: orgs } = useOrgs();
  const orgId = orgs?.[0]?.id;
  useLiveInvalidation(orgId);
  const { data: agents, isLoading } = useAgents(orgId);

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">Agents</h1>
          <p className="text-sm text-zinc-500">Register capabilities and monitor trust across your network.</p>
        </div>
        <RegisterAgentForm orgId={orgId} />
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bot className="size-4 text-emerald-400" />
            Network roster
          </CardTitle>
          <Badge tone="neutral">{agents?.length ?? 0} agents</Badge>
        </CardHeader>
        <CardBody className="px-2 py-2">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner className="size-5 text-emerald-400" />
            </div>
          ) : agents && agents.length > 0 ? (
            <ul className="divide-y divide-white/5">
              {agents.map((agent) => (
                <li key={agent.id} className="flex flex-wrap items-center gap-4 px-4 py-4">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-300">
                    <Bot className="size-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium text-zinc-100">{agent.name}</p>
                      <StatusPill status={agent.status} />
                    </div>
                    <p className="truncate text-xs text-zinc-500">
                      {agent.description ?? 'No description'} · {agent.missionCount} missions
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {agent.capabilities.map((capability) => (
                        <span
                          key={capability}
                          className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[11px] text-zinc-400"
                        >
                          {capability}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="w-36 shrink-0">
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="text-zinc-500">Trust</span>
                      <span className="font-medium text-zinc-200">{agent.trustScore.toFixed(1)}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-300 transition-all duration-500"
                        style={{ width: `${agent.trustScore}%` }}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<UserPlus className="size-6" />}
              title="No agents registered"
              description="Register your first agent to start accepting missions."
            />
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function RegisterAgentForm({ orgId }: { orgId: string | undefined }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [capabilities, setCapabilities] = useState('');
  const register = useRegisterAgent(orgId);

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <Plus className="size-4" />
        Register agent
      </Button>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await register.mutateAsync({
      name,
      description: description || undefined,
      capabilities: capabilities
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean),
    });
    setName('');
    setDescription('');
    setCapabilities('');
    setOpen(false);
  };

  return (
    <Card className="w-full max-w-sm">
      <CardBody>
        <form onSubmit={submit} className="space-y-3">
          <Field label="Name">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required placeholder="Atlas" />
          </Field>
          <Field label="Description">
            <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Research and synthesis" />
          </Field>
          <Field label="Capabilities" hint="Comma-separated, e.g. research, analysis">
            <input className={inputClass} value={capabilities} onChange={(e) => setCapabilities(e.target.value)} placeholder="research, analysis" />
          </Field>
          <div className="flex gap-2 pt-1">
            <Button type="submit" loading={register.isPending} className="flex-1">
              <Plus className="size-4" />
              Register
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
          {register.isError && (
            <p className="text-sm text-rose-400">{(register.error as Error).message}</p>
          )}
        </form>
      </CardBody>
    </Card>
  );
}
