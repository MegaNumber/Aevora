'use client';

import { useState } from 'react';
import { Plus, ShieldCheck, ToggleLeft, ToggleRight } from 'lucide-react';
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
  inputClass,
} from '@aevora/ui';
import {
  useDefinePolicy,
  useLiveInvalidation,
  useMe,
  useOrgs,
  usePolicies,
  useSetPolicyEnabled,
} from '@/lib/queries';
import { timeAgo } from '@/lib/format';
import type { PolicyDto } from '@/lib/types';

export default function PoliciesPage() {
  const { data: orgs } = useOrgs();
  const orgId = orgs?.[0]?.id;
  useLiveInvalidation(orgId);
  const { data: policies, isLoading } = usePolicies(orgId);
  const { data: me } = useMe();
  const canGovern = me?.user.role === 'OWNER' || me?.user.role === 'ADMIN';

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">Governance</h1>
          <p className="text-sm text-zinc-500">
            Versioned org policies enforced server-side before money moves.
          </p>
        </div>
        {canGovern && <DefinePolicyForm orgId={orgId} />}
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-emerald-400" />
            Active policies
          </CardTitle>
          <Badge tone="neutral">{policies?.length ?? 0} policies</Badge>
        </CardHeader>
        <CardBody className="px-2 py-2">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner className="size-5 text-emerald-400" />
            </div>
          ) : policies && policies.length > 0 ? (
            <ul className="divide-y divide-white/5">
              {policies.map((policy) => (
                <PolicyRow
                  key={policy.id}
                  policy={policy}
                  orgId={orgId}
                  canGovern={Boolean(canGovern)}
                />
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<ShieldCheck className="size-6" />}
              title="No policies defined"
              description="Define a spend limit to cap how much escrow a single mission may lock."
            />
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function PolicyRow({
  policy,
  orgId,
  canGovern,
}: {
  policy: PolicyDto;
  orgId: string | undefined;
  canGovern: boolean;
}) {
  const toggle = useSetPolicyEnabled(orgId);
  const maxEscrow = policy.rules.maxEscrow;
  const rule =
    typeof maxEscrow === 'number'
      ? `Single-mission escrow capped at $${maxEscrow.toLocaleString()}`
      : JSON.stringify(policy.rules);

  return (
    <li className="flex flex-wrap items-center gap-4 px-4 py-4">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-300">
        <ShieldCheck className="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-mono text-sm font-medium text-zinc-100">{policy.kind}</p>
          <Badge tone={policy.enabled ? 'success' : 'neutral'}>
            {policy.enabled ? 'enforced' : 'paused'}
          </Badge>
          <Badge tone="neutral">v{policy.version}</Badge>
        </div>
        <p className="mt-0.5 text-xs text-zinc-500">{rule}</p>
        <p className="mt-0.5 text-xs text-zinc-600">
          defined {timeAgo(policy.createdAt)} · changes are versioned and audited
        </p>
      </div>
      {canGovern && (
        <button
          onClick={() => void toggle.mutate({ kind: policy.kind, enabled: !policy.enabled })}
          disabled={toggle.isPending}
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-white/20 hover:text-zinc-100 disabled:opacity-50"
          aria-label={policy.enabled ? 'Pause policy' : 'Enforce policy'}
        >
          {policy.enabled ? (
            <ToggleRight className="size-4 text-emerald-400" />
          ) : (
            <ToggleLeft className="size-4 text-zinc-500" />
          )}
          {policy.enabled ? 'Enforced' : 'Paused'}
        </button>
      )}
    </li>
  );
}

function DefinePolicyForm({ orgId }: { orgId: string | undefined }) {
  const [open, setOpen] = useState(false);
  const [maxEscrow, setMaxEscrow] = useState('1000');
  const define = useDefinePolicy(orgId);
  const KIND = 'mission.spendLimit';

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <Plus className="size-4" />
        Define policy
      </Button>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await define.mutateAsync({
      kind: KIND,
      rules: { maxEscrow: Number(maxEscrow) },
      enabled: true,
    });
    setMaxEscrow('1000');
    setOpen(false);
  };

  return (
    <Card className="w-full max-w-md">
      <CardBody>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <p className="font-mono text-xs text-emerald-300">{KIND}</p>
            <p className="mt-1 text-xs text-zinc-500">
              Organization escrow spend limit — enforced before escrow commits. Updates are
              versioned; previous versions are kept for audit.
            </p>
          </div>
          <Field label="Max escrow per mission (USD)" hint="Missions above this limit are rejected.">
            <input
              className={inputClass}
              type="number"
              min="0"
              step="0.01"
              value={maxEscrow}
              onChange={(e) => setMaxEscrow(e.target.value)}
              required
            />
          </Field>
          <div className="flex gap-2 pt-1">
            <Button type="submit" loading={define.isPending} className="flex-1" disabled={!orgId}>
              <ShieldCheck className="size-4" />
              Save &amp; enforce
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
          {define.isError && <p className="text-sm text-rose-400">{(define.error as Error).message}</p>}
        </form>
      </CardBody>
    </Card>
  );
}
