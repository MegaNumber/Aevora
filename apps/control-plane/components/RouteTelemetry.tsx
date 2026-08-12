'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { telemetry } from '@/lib/telemetry';

/**
 * Reports client-side route performance (PROMPT 08). First paint uses the
 * navigation timing entry; subsequent navigations measure between pathname
 * changes. Emits only route + duration — no query strings or data.
 */
export function RouteTelemetry() {
  const pathname = usePathname();
  const lastPath = useRef<string | null>(null);
  const lastTime = useRef<number>(0);

  useEffect(() => {
    const now = performance.now();
    let durationMs: number;
    if (lastPath.current === null) {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      durationMs = Math.round(nav?.duration ?? 0);
    } else {
      durationMs = Math.round(now - lastTime.current);
    }
    lastPath.current = pathname;
    lastTime.current = now;
    telemetry.route(pathname, Math.max(0, durationMs));
  }, [pathname]);

  return null;
}
