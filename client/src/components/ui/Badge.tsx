import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { STATUS_LABELS } from '@/lib/format';
import type { FundingStatus, TransactionStatus } from '@/types';

export type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'purple';

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-sunken/70 text-muted border-line',
  brand: 'bg-volt/35 text-ink border-volt-deep/50 dark:bg-volt/15 dark:text-volt',
  success: 'bg-success/[0.08] text-success border-success/30',
  warning: 'bg-warning/[0.08] text-warning border-warning/30',
  danger: 'bg-danger/[0.08] text-danger border-danger/30',
  info: 'bg-info/[0.08] text-info border-info/30',
  purple: 'bg-purple-500/[0.08] text-purple-700 border-purple-500/30 dark:text-purple-300',
};

export function Badge({
  tone = 'neutral',
  className,
  children,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-1.5 py-px font-mono text-[10.5px] font-medium uppercase leading-5 tracking-[0.04em]',
        tones[tone],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

const statusTones: Record<string, BadgeTone> = {
  SUCCESSFUL: 'success',
  PENDING: 'warning',
  PROCESSING: 'info',
  CREATED: 'neutral',
  FAILED: 'danger',
  REVERSED: 'purple',
  REFUNDED: 'purple',
  REQUIRES_REVIEW: 'warning',
  ABANDONED: 'neutral',
  ACTIVE: 'success',
  SUSPENDED: 'danger',
  CLOSED: 'neutral',
  OPEN: 'info',
  IN_PROGRESS: 'warning',
  RESOLVED: 'success',
  HEALTHY: 'success',
  DEGRADED: 'warning',
  DOWN: 'danger',
  UNKNOWN: 'neutral',
};

export function StatusBadge({
  status,
  className,
}: {
  status: TransactionStatus | FundingStatus | string;
  className?: string;
}) {
  const label =
    (STATUS_LABELS as Record<string, string>)[status] ??
    status.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  return (
    <Badge tone={statusTones[status] ?? 'neutral'} className={className}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {label}
    </Badge>
  );
}
