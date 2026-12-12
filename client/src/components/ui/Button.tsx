import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'link';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

const base =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold tracking-[-0.005em] transition duration-150 disabled:pointer-events-none disabled:opacity-50 active:translate-y-px active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-surface';

const variants: Record<ButtonVariant, string> = {
  // Ink on paper. In dark mode the tokens flip, so this becomes paper on ink.
  primary: 'bg-ink text-surface shadow-[inset_0_-2px_0_rgb(0_0_0/0.22)] hover:bg-ink/85',
  // The highlighter: for the one action you want people to take.
  secondary: 'bg-volt text-[#17200f] shadow-[inset_0_-2px_0_rgb(0_0_0/0.12)] hover:bg-volt-deep',
  outline: 'border border-ink/15 bg-raised text-ink hover:border-ink/40 hover:bg-sunken/50',
  ghost: 'text-muted hover:bg-sunken/70 hover:text-ink',
  danger: 'bg-danger text-white hover:bg-danger/90',
  link: 'text-ink underline decoration-volt-deep decoration-2 underline-offset-4 hover:decoration-ink',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'h-11 px-5 text-sm',
  md: 'h-12 px-6 text-[15px]',
  lg: 'h-14 px-7 text-base',
  icon: 'h-11 w-11',
};

export function buttonStyles(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = 'primary',
    size = 'md',
    isLoading = false,
    leftIcon,
    rightIcon,
    children,
    disabled,
    type = 'button',
    ...props
  },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={buttonStyles(variant, size, className)}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      {...props}
    >
      {isLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : leftIcon}
      {children}
      {!isLoading && rightIcon}
    </button>
  );
});
