'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, BookOpen, Bot, ClipboardCheck, Hexagon, LayoutDashboard, LogOut, Radio, Scale, ShieldCheck, Target } from 'lucide-react';
import { cn } from '@aevora/ui';
import { getToken, setToken } from '@/lib/api';
import { clearCredentials } from '@/lib/credentials';
import { useOrgs } from '@/lib/queries';
import { useRealtime } from '@/lib/realtime';
import { NotificationBell } from '@/components/NotificationBell';
import { RouteTelemetry } from '@/components/RouteTelemetry';

const NAV = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/agents', label: 'Agents', icon: Bot },
  { href: '/missions', label: 'Missions', icon: Target },
  { href: '/evaluations', label: 'Evaluations', icon: ClipboardCheck },
  { href: '/disputes', label: 'Disputes', icon: Scale },
  { href: '/policies', label: 'Governance', icon: ShieldCheck },
  { href: '/notifications', label: 'Notifications', icon: Bell },
  { href: '/ledger', label: 'Ledger', icon: BookOpen },
];

export default function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { connected } = useRealtime();
  const { data: orgs } = useOrgs();
  const orgId = orgs?.[0]?.id;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      router.replace('/login');
    } else {
      setReady(true);
    }
  }, [router]);

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-zinc-500">
        Loading control plane…
      </div>
    );
  }

  const logout = () => {
    setToken(null);
    clearCredentials();
    router.replace('/login');
  };

  return (
    <div className="min-h-screen">
      <RouteTelemetry />
      <aside className="fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-white/10 bg-zinc-950/70 backdrop-blur-xl">
        <div className="flex items-center gap-2.5 border-b border-white/10 px-5 py-5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
            <Hexagon className="size-5" />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-zinc-50">Aevora</p>
            <p className="text-[11px] uppercase tracking-widest text-zinc-500">Control Plane</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  active
                    ? 'bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-500/20'
                    : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-100',
                )}
              >
                <Icon className="size-4" />
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 px-3 py-3">
          <div className="flex items-center justify-between px-3 py-2">
            <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
              <Radio className={cn('size-3', connected && 'animate-pulse text-emerald-400')} />
              {connected ? 'realtime connected' : 'realtime offline'}
            </span>
          </div>
          <button
            onClick={logout}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-zinc-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
          >
            <LogOut className="size-4" />
            Sign out
          </button>
        </div>
      </aside>

      <main className="ml-60">
        <header className="flex items-center justify-end gap-3 border-b border-white/5 px-8 py-4">
          <NotificationBell orgId={orgId} />
        </header>
        <div className="px-8 py-8">{children}</div>
      </main>
    </div>
  );
}
