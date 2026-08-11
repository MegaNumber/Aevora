'use client';

import { Activity, Radio } from 'lucide-react';
import { Badge, Card, CardBody, CardHeader, CardTitle, EmptyState, StatusPill, cn } from '@aevora/ui';
import { useRealtime } from '@/lib/realtime';
import type { LiveEvent } from '@/lib/types';

function timeAgo(iso: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}

export function LiveFeed() {
  const { events, connected } = useRealtime();

  return (
    <Card className="flex h-full flex-col">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Activity className="size-4 text-emerald-400" />
          Live activity
        </CardTitle>
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium',
            connected
              ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-300'
              : 'border-amber-500/25 bg-amber-500/15 text-amber-300',
          )}
        >
          <Radio className={cn('size-3', connected && 'animate-pulse')} />
          {connected ? 'live' : 'offline'}
        </span>
      </CardHeader>
      <CardBody className="flex-1 overflow-y-auto px-3 py-2">
        {events.length === 0 ? (
          <EmptyState
            icon={<Activity className="size-6" />}
            title="No activity yet"
            description="Create a mission and watch its execution stream in here in real time."
          />
        ) : (
          <ul className="divide-y divide-white/5">
            {events.map((event) => (
              <FeedRow key={event.id} event={event} />
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

function FeedRow({ event }: { event: LiveEvent }) {
  const status = typeof event.status === 'string' ? event.status : undefined;
  return (
    <li className="flex items-center gap-3 px-2 py-2.5">
      <span className="size-1.5 shrink-0 rounded-full bg-emerald-400/70" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-mono text-[13px] text-zinc-200">{event.type}</p>
        <p className="truncate text-xs text-zinc-500">
          {event.title ?? event.missionId ?? event.agentId ?? ''}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {status && <StatusPill status={status} />}
        <Badge tone="neutral" className="text-zinc-500">
          {timeAgo(event.timestamp)}
        </Badge>
      </div>
    </li>
  );
}
