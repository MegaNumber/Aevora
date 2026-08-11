'use client';

import { BookOpen, Scale } from 'lucide-react';
import { Badge, Card, CardBody, CardHeader, CardTitle, EmptyState, Spinner, StatusPill } from '@aevora/ui';
import { useLedger, useLiveInvalidation, useOrgs } from '@/lib/queries';

const kindMeta: Record<string, { label: string; tone: 'info' | 'success' | 'warning' }> = {
  ESCROW: { label: 'Escrow', tone: 'info' },
  SETTLEMENT: { label: 'Settlement', tone: 'success' },
  REFUND: { label: 'Refund', tone: 'warning' },
};

export default function LedgerPage() {
  const { data: orgs } = useOrgs();
  const orgId = orgs?.[0]?.id;
  useLiveInvalidation(orgId);
  const { data: ledger, isLoading } = useLedger(orgId);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-50">Ledger</h1>
        <p className="text-sm text-zinc-500">
          Append-only money movements: every entry is idempotency-keyed and audit-linked to a mission.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BookOpen className="size-4 text-emerald-400" />
            Ledger entries
          </CardTitle>
          <Badge tone="neutral">{ledger?.total ?? 0} entries</Badge>
        </CardHeader>
        <CardBody className="px-2 py-2">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner className="size-5 text-emerald-400" />
            </div>
          ) : ledger && ledger.items.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-500">
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium">Mission</th>
                    <th className="px-4 py-3 font-medium">Amount</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">When</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {ledger.items.map((entry) => {
                    const meta = kindMeta[entry.kind] ?? { label: entry.kind, tone: 'neutral' as const };
                    return (
                      <tr key={entry.id} className="transition-colors hover:bg-white/[0.03]">
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-2 text-zinc-200">
                            <Scale className="size-3.5 text-zinc-500" />
                            {meta.label}
                          </span>
                        </td>
                        <td className="max-w-52 truncate px-4 py-3 text-zinc-400">
                          {entry.mission?.title ?? '—'}
                        </td>
                        <td className="px-4 py-3 font-medium text-zinc-100">
                          ${Number(entry.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </td>
                        <td className="px-4 py-3">
                          <StatusPill status={entry.status} />
                        </td>
                        <td className="px-4 py-3 text-xs text-zinc-500">
                          {new Date(entry.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={<Scale className="size-6" />}
              title="Ledger is empty"
              description="Create a mission and its escrow entry will appear here."
            />
          )}
        </CardBody>
      </Card>
    </div>
  );
}
