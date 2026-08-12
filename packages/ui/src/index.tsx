import * as React from 'react';
import { cn } from './cn';

export { cn };

export type { ClassValue } from 'clsx';

// ───────────────────────────── Button ─────────────────────────────

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    'bg-emerald-500 text-emerald-950 hover:bg-emerald-400 focus-visible:ring-emerald-400/60 shadow-lg shadow-emerald-500/20',
  secondary:
    'bg-white/10 text-zinc-100 hover:bg-white/15 focus-visible:ring-white/40 border border-white/10',
  ghost: 'bg-transparent text-zinc-300 hover:bg-white/10 hover:text-zinc-100',
  danger: 'bg-rose-600/90 text-white hover:bg-rose-500 focus-visible:ring-rose-400/60',
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-base gap-2.5',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  className,
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center rounded-lg font-medium transition-all duration-150',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950',
        'disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]',
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Spinner className="size-4" />}
      {children}
    </button>
  );
}

// ───────────────────────────── Card ─────────────────────────────

export type CardProps = React.HTMLAttributes<HTMLDivElement>;

export function Card({ className, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'rounded-xl border border-white/10 bg-zinc-900/60 backdrop-blur-sm shadow-xl shadow-black/20',
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex items-center justify-between gap-4 border-b border-white/10 px-5 py-4', className)} {...props} />;
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('text-sm font-semibold tracking-wide text-zinc-100', className)} {...props} />;
}

export function CardBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-5 py-4', className)} {...props} />;
}

// ───────────────────────────── Badge & StatusPill ─────────────────────────────

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

const badgeTones: Record<BadgeTone, string> = {
  neutral: 'bg-white/10 text-zinc-300 border-white/10',
  success: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
  warning: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
  danger: 'bg-rose-500/15 text-rose-300 border-rose-500/25',
  info: 'bg-sky-500/15 text-sky-300 border-sky-500/25',
};

export function Badge({ tone = 'neutral', className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide',
        badgeTones[tone],
        className,
      )}
      {...props}
    />
  );
}

const STATUS_TONES: Record<string, BadgeTone> = {
  // missions / executions
  PENDING: 'warning',
  QUEUED: 'neutral',
  RUNNING: 'info',
  SUCCEEDED: 'success',
  FAILED: 'danger',
  CANCELLED: 'neutral',
  // agents
  AVAILABLE: 'success',
  BUSY: 'info',
  OFFLINE: 'neutral',
  // ledger
  ESCROW: 'info',
  SETTLEMENT: 'success',
  REFUND: 'warning',
  COMMITTED: 'success',
  VOID: 'neutral',
  // disputes
  OPEN: 'warning',
  UNDER_REVIEW: 'info',
  RESOLVED: 'success',
  REJECTED: 'danger',
  // evaluations
  DRAFT: 'neutral',
  SUBMITTED: 'info',
  APPROVED: 'success',
  // roles
  OWNER: 'warning',
  ADMIN: 'info',
  MEMBER: 'neutral',
};

export function StatusPill({ status, className }: { status: string; className?: string }) {
  return (
    <Badge tone={STATUS_TONES[status] ?? 'neutral'} className={className}>
      {status}
    </Badge>
  );
}

// ───────────────────────────── Spinner ─────────────────────────────

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      className={cn('size-5 animate-spin text-current', className)}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path
        className="opacity-90"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
      />
    </svg>
  );
}

// ───────────────────────────── EmptyState ─────────────────────────────

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      {icon && (
        <div className="flex size-12 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-zinc-400">
          {icon}
        </div>
      )}
      <div>
        <p className="text-sm font-semibold text-zinc-200">{title}</p>
        {description && <p className="mt-1 max-w-sm text-sm text-zinc-500">{description}</p>}
      </div>
      {action}
    </div>
  );
}

// ───────────────────────────── Input / Field primitives ─────────────────────────────

export const inputClass =
  'w-full rounded-lg border border-white/10 bg-zinc-950/60 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 transition-colors focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-50';

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium uppercase tracking-wider text-zinc-500">{label}</span>
      {children}
      {hint && <span className="block text-xs text-zinc-600">{hint}</span>}
    </label>
  );
}
