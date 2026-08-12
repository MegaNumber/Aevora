'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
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
import { useMarkAllNotificationsRead, useMarkNotificationsRead, useNotifications, useUnreadCount } from '@/lib/queries';
import { timeAgo } from '@/lib/format';
import { notificationDetail, notificationTitle } from '@/lib/notifications';

export function NotificationBell({ orgId }: { orgId: string | undefined }) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const { data: unread } = useUnreadCount(orgId);
  const { data: notifications, isLoading } = useNotifications(orgId);
  const markRead = useMarkNotificationsRead(orgId);
  const markAll = useMarkAllNotificationsRead(orgId);

  const unreadCount = unread?.count ?? 0;

  // Close on outside click; Escape closes and returns focus to the trigger;
  // opening moves focus into the panel so keyboard users can reach the list
  // without tabbing through the whole sidebar (PROMPT 10 accessibility).
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    // Focus the first focusable element in the panel once it is rendered.
    const timer = window.setTimeout(() => {
      panelRef.current?.querySelector<HTMLElement>('button, a, [tabindex]')?.focus();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const readOne = (id: string) => {
    if (!notifications) return;
    const target = notifications.items.find((item) => item.id === id);
    if (target && !target.readAt) void markRead.mutateAsync([id]);
  };

  return (
    <div ref={panelRef} className="relative">
      <button
        ref={triggerRef}
        onClick={() => setOpen((value) => !value)}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="notification-panel"
        className={cn(
          'relative flex size-9 items-center justify-center rounded-lg border transition-colors',
          open
            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
            : 'border-white/10 bg-white/5 text-zinc-300 hover:border-white/20 hover:text-zinc-100',
        )}
      >
        <Bell className="size-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-semibold text-emerald-950">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <Card
          id="notification-panel"
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 z-50 mt-2 w-96 border-white/10 shadow-2xl shadow-black/40"
        >
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bell className="size-4 text-emerald-400" />
              Notifications
            </CardTitle>
            {unreadCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                loading={markAll.isPending}
                onClick={() => markAll.mutate()}
              >
                <CheckCheck className="size-3.5" />
                Mark all read
              </Button>
            )}
          </CardHeader>
          <CardBody className="max-h-96 overflow-y-auto px-2 py-2">
            {isLoading ? (
              <div className="flex justify-center py-10">
                <Spinner className="size-5 text-emerald-400" />
              </div>
            ) : notifications && notifications.items.length > 0 ? (
              <ul className="divide-y divide-white/5">
                {notifications.items.slice(0, 8).map((notification) => (
                  <li key={notification.id}>
                    <button
                      onClick={() => readOne(notification.id)}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-white/5',
                        !notification.readAt && 'bg-emerald-500/[0.04]',
                      )}
                    >
                      <span
                        className={cn(
                          'mt-1.5 size-1.5 shrink-0 rounded-full',
                          notification.readAt ? 'bg-white/15' : 'bg-emerald-400',
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            'block truncate text-[13px]',
                            notification.readAt ? 'text-zinc-400' : 'font-medium text-zinc-100',
                          )}
                        >
                          {notificationTitle(notification)}
                        </span>
                        <span className="block truncate text-xs text-zinc-500">
                          {notificationDetail(notification)}
                        </span>
                      </span>
                      <Badge tone="neutral" className="shrink-0 text-zinc-500">
                        {timeAgo(notification.createdAt)}
                      </Badge>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={<Bell className="size-5" />}
                title="No notifications"
                description="Mission outcomes and disputes will land here."
              />
            )}
          </CardBody>
          <CardHeader className="border-t border-white/10">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-medium text-emerald-400 transition-colors hover:text-emerald-300"
            >
              View all notifications →
            </Link>
          </CardHeader>
        </Card>
      )}
    </div>
  );
}
