import { cn } from '@/lib/utils';
import { initials } from '@/lib/utils';

export function Avatar({
  name,
  size = 'md',
  className,
}: {
  name: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const sizes = {
    sm: 'h-8 w-8 text-[11px]',
    md: 'h-9 w-9 text-xs',
    lg: 'h-12 w-12 text-sm',
  }[size];
  return (
    <span
      className={cn(
        'inline-grid shrink-0 place-items-center rounded-full bg-volt font-semibold uppercase text-[#17200f] ring-1 ring-inset ring-black/10',
        sizes,
        className
      )}
      aria-hidden="true"
    >
      {initials(name) || 'Q'}
    </span>
  );
}
