'use client';

import { useState } from 'react';
import { CheckCircle2, ClipboardCheck, Plus, XCircle } from 'lucide-react';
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
  useDecideEvaluation,
  useEvaluations,
  useLiveInvalidation,
  useMe,
  useMissions,
  useOrgs,
  useSubmitEvaluation,
} from '@/lib/queries';
import { timeAgo } from '@/lib/format';
import type { EvaluationDto } from '@/lib/types';

export default function EvaluationsPage() {
  const { data: orgs } = useOrgs();
  const orgId = orgs?.[0]?.id;
  useLiveInvalidation(orgId);
  const { data: evaluations, isLoading } = useEvaluations(orgId);
  const { data: me } = useMe();
  const canModerate = me?.user.role === 'OWNER' || me?.user.role === 'ADMIN';

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">Evaluations</h1>
          <p className="text-sm text-zinc-500">
            Score succeeded missions; moderators approve or reject submissions.
          </p>
        </div>
        <SubmitEvaluationForm orgId={orgId} />
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ClipboardCheck className="size-4 text-emerald-400" />
            Rubric results
          </CardTitle>
          <Badge tone="neutral">{evaluations?.length ?? 0} evaluations</Badge>
        </CardHeader>
        <CardBody className="px-2 py-2">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner className="size-5 text-emerald-400" />
            </div>
          ) : evaluations && evaluations.length > 0 ? (
            <ul className="divide-y divide-white/5">
              {evaluations.map((evaluation) => (
                <EvaluationRow
                  key={evaluation.id}
                  evaluation={evaluation}
                  orgId={orgId}
                  canModerate={Boolean(canModerate)}
                />
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<ClipboardCheck className="size-6" />}
              title="No evaluations yet"
              description="Evaluate a succeeded mission to record an outcome score."
            />
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function EvaluationRow({
  evaluation,
  orgId,
  canModerate,
}: {
  evaluation: EvaluationDto;
  orgId: string | undefined;
  canModerate: boolean;
}) {
  const decide = useDecideEvaluation(orgId);
  const moderated = evaluation.status === 'APPROVED' || evaluation.status === 'REJECTED';
  const [error, setError] = useState<string | null>(null);

  const moderate = async (decision: 'APPROVED' | 'REJECTED') => {
    setError(null);
    try {
      await decide.mutateAsync({ evaluationId: evaluation.id, decision });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <li className="flex flex-wrap items-center gap-4 px-4 py-4">
      <div
        className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5"
        aria-hidden
      >
        <span
          className={`text-sm font-semibold ${
            evaluation.score >= 70
              ? 'text-emerald-300'
              : evaluation.score >= 40
                ? 'text-amber-300'
                : 'text-rose-300'
          }`}
        >
          {evaluation.score}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-medium text-zinc-100">
            {evaluation.mission?.title ?? `Mission ${evaluation.missionId}`}
          </p>
          <StatusPill status={evaluation.status} />
        </div>
        <p className="mt-0.5 text-xs text-zinc-500">
          score {evaluation.score}/100 · submitted {timeAgo(evaluation.submittedAt)}
          {evaluation.rubricId && ` · rubric ${evaluation.rubricId}`}
        </p>
      </div>
      <div className="w-36 shrink-0">
        <div className="mb-1 flex items-center justify-between text-xs">
          <span className="text-zinc-500">Score</span>
          <span className="font-medium text-zinc-200">{evaluation.score}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              evaluation.score >= 70
                ? 'bg-gradient-to-r from-emerald-500 to-emerald-300'
                : evaluation.score >= 40
                  ? 'bg-gradient-to-r from-amber-500 to-amber-300'
                  : 'bg-gradient-to-r from-rose-500 to-rose-300'
            }`}
            style={{ width: `${evaluation.score}%` }}
          />
        </div>
      </div>
      {!moderated && canModerate && (
        <div className="flex shrink-0 flex-col items-end gap-2">
          <div className="flex gap-2">
            <Button
              size="sm"
              loading={decide.isPending}
              onClick={() => void moderate('APPROVED')}
            >
              <CheckCircle2 className="size-3.5" />
              Approve
            </Button>
            <Button
              size="sm"
              variant="danger"
              loading={decide.isPending}
              onClick={() => void moderate('REJECTED')}
            >
              <XCircle className="size-3.5" />
              Reject
            </Button>
          </div>
          {error && <p className="text-xs text-rose-400">{error}</p>}
        </div>
      )}
    </li>
  );
}

function SubmitEvaluationForm({ orgId }: { orgId: string | undefined }) {
  const [open, setOpen] = useState(false);
  const [missionId, setMissionId] = useState('');
  const [score, setScore] = useState('85');
  const [rubricId, setRubricId] = useState('');
  const submit = useSubmitEvaluation(orgId);
  // Only succeeded missions sit between execution and settlement — evaluable.
  const { data: missions } = useMissions(orgId);

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <Plus className="size-4" />
        Submit evaluation
      </Button>
    );
  }

  const eligible =
    missions?.items.filter((mission) => mission.status === 'SUCCEEDED') ?? [];

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    await submit.mutateAsync({
      missionId,
      score: Number(score),
      ...(rubricId.trim() ? { rubricId: rubricId.trim() } : {}),
    });
    setMissionId('');
    setScore('85');
    setRubricId('');
    setOpen(false);
  };

  return (
    <Card className="w-full max-w-md">
      <CardBody>
        <form onSubmit={submitForm} className="space-y-3">
          <Field label="Mission">
            <select
              className={inputClass}
              value={missionId}
              onChange={(e) => setMissionId(e.target.value)}
              required
            >
              <option value="" disabled>
                Select a succeeded mission…
              </option>
              {eligible.map((mission) => (
                <option key={mission.id} value={mission.id}>
                  {mission.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label={`Outcome score — ${score}/100`} hint="0–100; one evaluation per evaluator per mission.">
            <input
              className={inputClass}
              type="range"
              min="0"
              max="100"
              step="1"
              value={score}
              onChange={(e) => setScore(e.target.value)}
              required
            />
          </Field>
          <Field label="Rubric (optional)">
            <input
              className={inputClass}
              value={rubricId}
              onChange={(e) => setRubricId(e.target.value)}
              placeholder="e.g. quality-v1"
            />
          </Field>
          <div className="flex gap-2 pt-1">
            <Button type="submit" loading={submit.isPending} className="flex-1" disabled={!orgId}>
              <ClipboardCheck className="size-4" />
              Submit
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
          {submit.isError && <p className="text-sm text-rose-400">{(submit.error as Error).message}</p>}
        </form>
      </CardBody>
    </Card>
  );
}
