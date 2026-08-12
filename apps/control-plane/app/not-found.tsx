import Link from 'next/link';
import { Hexagon } from 'lucide-react';
import { Button, Card, CardBody } from '@aevora/ui';

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-sm">
        <CardBody className="space-y-4 py-10 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
            <Hexagon className="size-6" />
          </div>
          <div>
            <p className="text-sm font-semibold uppercase tracking-widest text-zinc-500">404</p>
            <h1 className="mt-1 text-lg font-semibold tracking-tight text-zinc-50">Page not found</h1>
            <p className="mt-1 text-sm text-zinc-500">The page you are looking for does not exist.</p>
          </div>
          <div className="flex justify-center">
            <Link href="/">
              <Button variant="secondary">Back to dashboard</Button>
            </Link>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
