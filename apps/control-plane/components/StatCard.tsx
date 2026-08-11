import { Card } from '@aevora/ui';
import type { LucideIcon } from 'lucide-react';

const accents: Record<string, string> = {
  emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
  sky: 'bg-sky-500/15 text-sky-300 border-sky-500/25',
  amber: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
  violet: 'bg-violet-500/15 text-violet-300 border-violet-500/25',
  rose: 'bg-rose-500/15 text-rose-300 border-rose-500/25',
};

export function StatCard({
  label,
  value,
  icon: Icon,
  accent = 'emerald',
  hint,
}: {
  label: string;
  value: string | number;
  icon: LucideIcon;
  accent?: keyof typeof accents;
  hint?: string;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium uppercase tracking-wider text-zinc-500">
            {label}
          </p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-zinc-50">{value}</p>
          {hint && <p className="mt-1 text-xs text-zinc-500">{hint}</p>}
        </div>
        <div
          className={`flex size-10 shrink-0 items-center justify-center rounded-lg border ${accents[accent]}`}
        >
          <Icon className="size-5" />
        </div>
      </div>
    </Card>
  );
}
