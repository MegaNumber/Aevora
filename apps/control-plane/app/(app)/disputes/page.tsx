'use client';

import { useState } from 'react';
import { Gavel, Plus, Scale } from 'lucide-react';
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
  useDisputes,
  useLiveInvalidation,
  useMe,
  useMissions,
  useOrgs,
  useRaiseDispute,
  useResolveDispute,
} from '@/lib/queries';
import { timeAgo } from '@/lib/format';
import type { DisputeDto } from '@/lib/types';

export default function DisputesPage() {
  const { data: orgs } = useOrgs();
  const orgId = orgs?.[0]?.id;
  useLiveInvalidation(orgId);
  const { data: disputes, isLoading } = useDisputes(orgId);
  const { data: me } = useMe();
  const canModerate = me?.user.role === 'OWNER' || me?.user.role === 'ADMIN';

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">Disputes</h1>
          <p className="text-sm text-zinc-500">
            Challenge completed outcomes; resolutions are final and audited.
          </p>
        </div>
        <RaiseDisputeForm orgId={orgId} />
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Scale className="size-4 text-emerald-400" />
            Docket
          </CardTitle>
          <Badge tone="neutral">{disputes?.length ?? 0} disputes</Badge>
        </CardHeader>
        <CardBody className="px-2 py-2">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner className="size-5 text-emerald-400" />
            </div>
          ) : disputes && disputes.length > 0 ? (
            <ul className="divide-y divide-white/5">
              {disputes.map((dispute) => (
                <DisputeRow
                  key={dispute.id}
                  dispute={dispute}
                  orgId={orgId}
                  canModerate={Boolean(canModerate)}
                />
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<Gavel className="size-6" />}
              title="No disputes"
              description="When a mission outcome is contested, raise a dispute here to open the docket."
            />
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function DisputeRow({
  dispute,
  orgId,
  canModerate,
}: {
  dispute: DisputeDto;
  orgId: string | undefined;
  canModerate: boolean;
}) {
  const resolve = useResolveDispute(orgId);
  const open = dispute.status === 'OPEN' || dispute.status === 'UNDER_REVIEW';
  const [resolving, setResolving] = useState(false);
  const [decision, setDecision] = useState('');
  const [outcome, setOutcome] = useState<'RESOLVED' | 'REJECTED'>('RESOLVED');
  const [error, setError] = useState<string | null>(null);

  return (
    <li className="px-4 py-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-medium text-zinc-100">
              {dispute.mission?.title ?? `Mission ${dispute.missionId}`}
            </p>
            <StatusPill status={dispute.status} />
          </div>
          <p className="mt-0.5 line-clamp-2 text-xs text-zinc-500">{dispute.reason}</p>
          <p className="mt-0.5 text-xs text-zinc-600">
            raised {timeAgo(dispute.createdAt)}
            {dispute.resolvedAt && ` · decided ${timeAgo(dispute.resolvedAt)}`}
          </p>
          {dispute.decision && (
            <p className="mt-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-zinc-400">
              <span className="font-medium text-zinc-300">Decision: </span>
              {dispute.decision}
            </p>
          )}
        </div>
        {open && canModerate && (
          <div className="w-full max-w-sm shrink-0 sm:w-80">
            <div className="mb-2 flex gap-2">
              {(['RESOLVED', 'REJECTED'] as const).map((option) => (
                <button
                  key={option}
                  onClick={() => setOutcome(option)}
                  className={
                    option === outcome
                      ? 'rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-300'
                      : 'rounded-full border border-white/10 px-3 py-1 text-xs text-zinc-400 hover:border-white/20'
                  }
                >
                  {option === 'RESOLVED' ? 'Resolve (pay)' : 'Reject'}
                </button>
              ))}
            </div>
            {resolving ? (
              <form
                className="flex flex-col gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!decision.trim()) return;
                  setError(null);
                  try {
                    await resolve.mutateAsync({ disputeId: dispute.id, status: outcome, decision });
                    setDecision('');
                    setResolving(false);
                  } catch (err) {
                    setError((err as Error).message);
                  }
                }}
              >
                <textarea
                  className={`${inputClass} min-h-16 resize-y text-xs`}
                  value={decision}
                  onChange={(e) => setDecision(e.target.value)}
                  placeholder="Written decision (audited, final)…"
                  required
                />
                {error && <p className="text-xs text-rose-400">{error}</p>}
                <div className="flex gap-2">
                  <Button type="submit" size="sm" loading={resolve.isPending} className="flex-1">
                    Confirm
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setResolving(false)}>
                    Back
                  </Button>
                </div>
              </form>
            ) : (
              <Button size="sm" variant="secondary" className="w-full" onClick={() => setResolving(true)}>
                <Gavel className="size-3.5" />
                Decide
              </Button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function RaiseDisputeForm({ orgId }: { orgId: string | undefined }) {
  const [open, setOpen] = useState(false);
  const [missionId, setMissionId] = useState('');
  const [reason, setReason] = useState('');
  const raise = useRaiseDispute(orgId);
  // Disputes apply to completed outcomes — only terminal missions are eligible.
  const { data: missions } = useMissions(orgId);

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <Plus className="size-4" />
        Raise dispute
      </Button>
    );
  }

  const eligible =
    missions?.items.filter((mission) => mission.status === 'SUCCEEDED' || mission.status === 'FAILED') ?? [];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await raise.mutateAsync({ missionId, reason });
    setMissionId('');
    setReason('');
    setOpen(false);
  };

  return (
    <Card className="w-full max-w-md">
      <CardBody>
        <form onSubmit={submit} className="space-y-3">
          <Field label="Mission">
            <select
              className={inputClass}
              value={missionId}
              onChange={(e) => setMissionId(e.target.value)}
              required
            >
              <option value="" disabled>
                Select a completed mission…
              </option>
              {eligible.map((mission) => (
                <option key={mission.id} value={mission.id}>
                  {mission.title} ({mission.status.toLowerCase()})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Reason" hint="Supporting evidence ids are captured automatically at raise time.">
            <textarea
              className={`${inputClass} min-h-20 resize-y`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              placeholder="Describe the contested outcome…"
            />
          </Field>
          <div className="flex gap-2 pt-1">
            <Button type="submit" loading={raise.isPending} className="flex-1" disabled={!orgId}>
              <Scale className="size-4" />
              Open dispute
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
          {raise.isError && <p className="text-sm text-rose-400">{(raise.error as Error).message}</p>}
        </form>
      </CardBody>
    </Card>
  );
}
