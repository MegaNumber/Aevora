'use client';

import { useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  EmptyState,
  Spinner,
  cn,
} from '@aevora/ui';
import {
  useLiveInvalidation,
  useMarkAllNotificationsRead,
  useMarkNotificationsRead,
  useNotifications,
  useOrgs,
} from '@/lib/queries';
import { timeAgo } from '@/lib/format';
import { notificationDetail, notificationTitle } from '@/lib/notifications';

export default function NotificationsPage() {
  const { data: orgs } = useOrgs();
  const orgId = orgs?.[0]?.id;
  useLiveInvalidation(orgId);

  const [unreadOnly, setUnreadOnly] = useState(false);
  const { data: notifications, isLoading } = useNotifications(orgId, unreadOnly);
  const markAll = useMarkAllNotificationsRead(orgId);

  const unread = notifications?.items.filter((item) => !item.readAt).length ?? 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">Notifications</h1>
          <p className="text-sm text-zinc-500">
            Mission outcomes, disputes, and evaluations across your organization.
          </p>
        </div>
        {unread > 0 && (
          <Button variant="secondary" size="sm" loading={markAll.isPending} onClick={() => markAll.mutate()}>
            <CheckCheck className="size-3.5" />
            Mark all as read
          </Button>
        )}
      </header>

      <div className="flex items-center gap-2">
        {(['all', 'unread'] as const).map((filter) => {
          const active = filter === 'unread' ? unreadOnly : !unreadOnly;
          return (
            <button
              key={filter}
              onClick={() => setUnreadOnly(filter === 'unread')}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                active
                  ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/10 text-zinc-400 hover:border-white/20 hover:text-zinc-200',
              )}
            >
              {filter === 'unread' ? 'Unread' : 'All'}
            </button>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bell className="size-4 text-emerald-400" />
            Inbox
          </CardTitle>
          <Badge tone="neutral">
            {unreadOnly ? `${unread} unread` : `${notifications?.total ?? 0} total`}
          </Badge>
        </CardHeader>
        <CardBody className="px-2 py-2">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner className="size-5 text-emerald-400" />
            </div>
          ) : notifications && notifications.items.length > 0 ? (
            <ul className="divide-y divide-white/5">
              {notifications.items.map((notification) => (
                <NotificationRow key={notification.id} notification={notification} orgId={orgId} />
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<Bell className="size-6" />}
              title={unreadOnly ? 'Nothing unread' : 'No notifications yet'}
              description={
                unreadOnly
                  ? 'You are all caught up.'
                  : 'Mission outcomes, disputes, and evaluations will appear here.'
              }
            />
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function NotificationRow({
  notification,
  orgId,
}: {
  notification: import('@/lib/types').NotificationDto;
  orgId: string | undefined;
}) {
  // Mark-read invalidates the shared cache, so the page list (and this row's
  // read state) refreshes without a second query subscription.
  const markRead = useMarkNotificationsRead(orgId);

  const read = Boolean(notification.readAt);
  const mark = () => {
    if (!read) void markRead.mutateAsync([notification.id]);
  };

  return (
    <li>
      <button
        onClick={mark}
        className={cn(
          'flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/5',
          !read && 'bg-emerald-500/[0.04]',
        )}
      >
        <span
          className={cn(
            'mt-1.5 size-2 shrink-0 rounded-full',
            read ? 'bg-white/15' : 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]',
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className={cn('text-sm', read ? 'text-zinc-400' : 'font-medium text-zinc-100')}>
              {notificationTitle(notification)}
            </span>
            {!read && <Badge tone="success">new</Badge>}
          </span>
          <span className="mt-0.5 block text-xs text-zinc-500">{notificationDetail(notification)}</span>
        </span>
        <Badge tone="neutral" className="shrink-0 text-zinc-500">
          {timeAgo(notification.createdAt)}
        </Badge>
      </button>
    </li>
  );
}
