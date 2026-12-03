import { useEffect, useRef, useState } from 'react';
import { BadgePercent, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useCheckCoupon } from '@/hooks/useCoupons';
import { formatNaira } from '@/lib/format';
import { getErrorMessage } from '@/lib/errors';
import type { CouponPreview, ServiceType } from '@/types';

/**
 * Optional coupon entry for a checkout. The server re-checks the coupon when
 * the order is placed, so this preview can never grant a discount on its own.
 */
export function CouponField({
  service,
  orderMinor,
  value,
  onChange,
}: {
  service: ServiceType;
  /** The amount the customer would pay before the coupon. */
  orderMinor: number;
  value: CouponPreview | null;
  onChange: (coupon: CouponPreview | null) => void;
}) {
  const check = useCheckCoupon();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const checkedFor = useRef<number | null>(null);

  const apply = async (candidate: string) => {
    setError(null);
    try {
      const preview = await check.mutateAsync({ code: candidate, service, amountMinor: orderMinor });
      checkedFor.current = orderMinor;
      onChange(preview);
    } catch (err) {
      onChange(null);
      setError(getErrorMessage(err));
    }
  };

  // The order total changed after a coupon was applied: check it again.
  useEffect(() => {
    if (!value || checkedFor.current === orderMinor) return;
    if (orderMinor <= 0) {
      onChange(null);
      return;
    }
    void apply(value.code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderMinor]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-success/25 bg-success/10 px-3 py-2 text-sm">
        <span className="flex min-w-0 items-center gap-2 text-success">
          <BadgePercent className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">
            <strong className="font-mono">{value.code}</strong> applied · you save {formatNaira(value.discountMinor)}
          </span>
        </span>
        <button
          type="button"
          onClick={() => {
            onChange(null);
            setCode('');
          }}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-black/5 hover:text-ink dark:hover:bg-white/10"
          aria-label={`Remove coupon ${value.code}`}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300"
      >
        <BadgePercent className="h-3.5 w-3.5" aria-hidden="true" />
        Have a coupon code?
      </button>
    );
  }

  return (
    <div>
      <div className="flex gap-2">
        <input
          aria-label="Coupon code"
          placeholder="Enter coupon code"
          autoCapitalize="characters"
          className="field h-10 flex-1 py-0 font-mono text-sm uppercase"
          value={code}
          maxLength={30}
          onChange={(event) => {
            setCode(event.target.value.replace(/[^A-Za-z0-9-]/g, '').toUpperCase());
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (code.length >= 2 && orderMinor > 0) void apply(code);
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          className="h-10"
          disabled={code.length < 2 || orderMinor <= 0}
          isLoading={check.isPending}
          onClick={() => void apply(code)}
        >
          Apply
        </Button>
      </div>
      {error ? (
        <p className="mt-1.5 text-xs font-medium text-danger" role="alert">
          {error}
        </p>
      ) : orderMinor <= 0 ? (
        <p className="mt-1.5 text-[11px] text-subtle">Choose what you are buying first.</p>
      ) : null}
    </div>
  );
}
