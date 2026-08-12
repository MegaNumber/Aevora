'use client';

import { useEffect } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, Card, CardBody } from '@aevora/ui';

/**
 * App Router error boundary for the authenticated shell. Catches render/lifecycle
 * errors in any (app) page so a single component failure degrades to a
 * recoverable screen instead of a white page. Next.js resets the boundary when
 * the user navigates or clicks "Try again".
 */
export default function AppErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Surface the failure to client telemetry so operators see it.
    try {
      const { telemetry } = require('@/lib/telemetry') as typeof import('@/lib/telemetry');
      telemetry.api('/app/error', 0, 500, error.message);
    } catch {
      // telemetry must never take down the error screen itself
    }
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <Card className="w-full max-w-md">
        <CardBody className="space-y-4 py-8 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/30">
            <TriangleAlert className="size-6" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-zinc-50">Something went wrong</h1>
            <p className="mt-1 text-sm text-zinc-500">
              The control plane hit an unexpected error. Your data is safe — try again or reload.
            </p>
          </div>
          <div className="flex justify-center gap-2">
            <Button onClick={reset} variant="secondary">
              Try again
            </Button>
            <Button onClick={() => window.location.reload()} variant="ghost">
              Reload
            </Button>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
