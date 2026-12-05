import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { BadgePercent, Coins, Pencil, Plus, ReceiptText, Search, TicketPercent, Users } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Alert';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Dialog } from '@/components/ui/Dialog';
import { Input, Select } from '@/components/ui/Field';
import { Switch } from '@/components/ui/Switch';
import { StatCard } from '@/components/ui/StatCard';
import { Pagination } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { useAdminCoupons, useCouponRedemptions, useSaveCoupon, type CouponFormInput } from '@/hooks/useCoupons';
import { formatDateTime, formatNaira, formatRelative, parseNairaToMinor, SERVICE_LABELS } from '@/lib/format';
import { getErrorMessage } from '@/lib/errors';
import type { Coupon, CouponState, ServiceType } from '@/types';

const stateBadge: Record<CouponState, { tone: BadgeTone; label: string }> = {
  LIVE: { tone: 'success', label: 'Live' },
  PAUSED: { tone: 'neutral', label: 'Paused' },
  EXPIRED: { tone: 'danger', label: 'Expired' },
  SCHEDULED: { tone: 'info', label: 'Scheduled' },
  USED_UP: { tone: 'warning', label: 'Used up' },
};

const SERVICES = Object.keys(SERVICE_LABELS) as ServiceType[];

/** Form state as typed by the admin; converted to API units on save. */
interface Draft {
  id?: string;
  code: string;
  description: string;
  discountType: 'PERCENT' | 'FIXED';
  value: string; // percent, or naira for FIXED
  maxDiscount: string; // naira
  minOrder: string; // naira
  services: ServiceType[];
  maxRedemptions: string;
  perUserLimit: string;
  startsAt: string; // datetime-local
  expiresAt: string; // datetime-local
  active: boolean;
}

const emptyDraft: Draft = {
  code: '',
  description: '',
  discountType: 'PERCENT',
  value: '',
  maxDiscount: '',
  minOrder: '',
  services: [],
  maxRedemptions: '',
  perUserLimit: '1',
  startsAt: '',
  expiresAt: '',
  active: true,
};

function toLocalInput(iso: string | null) {
  if (!iso) return '';
  const date = new Date(iso);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function draftFromCoupon(coupon: Coupon): Draft {
  return {
    id: coupon.id,
    code: coupon.code,
    description: coupon.description ?? '',
    discountType: coupon.discountType,
    value: coupon.discountType === 'PERCENT' ? String(coupon.discountValue) : String(coupon.discountValue / 100),
    maxDiscount: coupon.maxDiscountMinor ? String(coupon.maxDiscountMinor / 100) : '',
    minOrder: coupon.minOrderMinor ? String(coupon.minOrderMinor / 100) : '',
    services: coupon.services,
    maxRedemptions: coupon.maxRedemptions ? String(coupon.maxRedemptions) : '',
    perUserLimit: String(coupon.perUserLimit),
    startsAt: toLocalInput(coupon.startsAt),
    expiresAt: toLocalInput(coupon.expiresAt),
    active: coupon.active,
  };
}

function describeDiscount(coupon: Pick<Coupon, 'discountType' | 'discountValue' | 'maxDiscountMinor'>) {
  if (coupon.discountType === 'FIXED') return `${formatNaira(coupon.discountValue)} off`;
  return `${coupon.discountValue}% off${coupon.maxDiscountMinor ? ` (max ${formatNaira(coupon.maxDiscountMinor)})` : ''}`;
}

function Redemptions({ coupon }: { coupon: Coupon }) {
  const [page, setPage] = useState(1);
  const query = useCouponRedemptions(coupon.id, page);
  if (query.isLoading) return <Skeleton className="h-32 w-full" />;
  if (query.isError) return <ErrorState error={query.error} title="Redemptions could not load" onRetry={() => void query.refetch()} />;
  if (!query.data?.redemptions.length) {
    return <EmptyState icon={ReceiptText} title="Not used yet" description="Each checkout that uses this code appears here." />;
  }
  return (
    <>
      <div className="table-wrap">
        <table className="table-base">
          <thead>
            <tr>
              <th scope="col">Customer</th>
              <th scope="col">Order</th>
              <th scope="col" className="text-right">Discount</th>
              <th scope="col">When</th>
            </tr>
          </thead>
          <tbody>
            {query.data.redemptions.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link to={`/admin/users/${r.customer.id}`} className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
                    {r.customer.fullName}
                  </Link>
                  {r.customer.email ? <p className="text-[11px] text-muted">{r.customer.email}</p> : null}
                </td>
                <td>
                  {r.transaction ? (
                    <Link
                      to={`/admin/transactions/${r.transaction.reference}`}
                      className="font-mono text-[10px] text-brand-700 hover:underline dark:text-brand-300"
                    >
                      {r.transaction.reference}
                    </Link>
                  ) : (
                    <span className="text-[11px] text-subtle">—</span>
                  )}
                  <p className="text-[11px] text-muted">
                    {SERVICE_LABELS[r.service]} · {formatNaira(r.orderMinor)}
                  </p>
                </td>
                <td className="text-right">
                  <p className={r.status === 'APPLIED' ? 'text-sm font-semibold text-success' : 'text-sm text-subtle line-through'}>
                    {formatNaira(r.discountMinor)}
                  </p>
                  {r.status === 'RELEASED' ? (
                    <p className="text-[10px] text-subtle">{r.releaseReason ?? 'Given back'}</p>
                  ) : null}
                </td>
                <td className="whitespace-nowrap text-xs text-muted">{formatRelative(r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination pagination={query.data.pagination} onPageChange={setPage} />
    </>
  );
}

export function AdminCouponsPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Coupon | null>(null);
  const couponsQuery = useAdminCoupons({ page, search });
  const save = useSaveCoupon();
  const totals = couponsQuery.data?.totals;

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((current) => (current ? { ...current, [key]: value } : current));
    setFormError(null);
  };

  const submit = async () => {
    if (!draft) return;
    const isPercent = draft.discountType === 'PERCENT';
    const value = isPercent ? Number(draft.value) : parseNairaToMinor(draft.value);
    if (!draft.id && !/^[A-Za-z0-9-]{3,30}$/.test(draft.code.trim())) {
      setFormError('Codes need 3–30 letters, numbers or dashes.');
      return;
    }
    if (!value || value <= 0 || (isPercent && (!Number.isInteger(value) || value > 100))) {
      setFormError(isPercent ? 'Enter a whole percentage from 1 to 100.' : 'Enter the amount of the discount.');
      return;
    }
    if (draft.startsAt && draft.expiresAt && new Date(draft.expiresAt) <= new Date(draft.startsAt)) {
      setFormError('The expiry must be after the start.');
      return;
    }
    const payload: CouponFormInput & { id?: string } = {
      id: draft.id,
      ...(draft.id ? {} : { code: draft.code.trim().toUpperCase() }),
      description: draft.description.trim(),
      discountType: draft.discountType,
      discountValue: value,
      maxDiscountMinor: isPercent && draft.maxDiscount ? parseNairaToMinor(draft.maxDiscount) : null,
      minOrderMinor: draft.minOrder ? parseNairaToMinor(draft.minOrder) ?? 0 : 0,
      services: draft.services,
      maxRedemptions: draft.maxRedemptions ? Math.max(1, Math.floor(Number(draft.maxRedemptions))) : null,
      perUserLimit: Math.max(1, Math.floor(Number(draft.perUserLimit) || 1)),
      startsAt: draft.startsAt ? new Date(draft.startsAt).toISOString() : null,
      expiresAt: draft.expiresAt ? new Date(draft.expiresAt).toISOString() : null,
      active: draft.active,
    };
    try {
      await save.mutateAsync(payload);
      toast.success(draft.id ? 'Coupon updated' : `Coupon ${payload.code} created`);
      setDraft(null);
    } catch (error) {
      setFormError(getErrorMessage(error));
    }
  };

  const toggleActive = async (coupon: Coupon) => {
    try {
      await save.mutateAsync({
        id: coupon.id,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        active: !coupon.active,
      });
      toast.success(coupon.active ? `${coupon.code} paused` : `${coupon.code} is live again`);
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  return (
    <>
      <Helmet>
        <title>Coupons — SubPlug operations</title>
      </Helmet>

      <PageHeader
        eyebrow="Operations"
        title="Coupons"
        description="Discount codes customers enter at checkout. Discounts are paid for by SubPlug, so set limits that fit your margins."
        actions={
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setDraft({ ...emptyDraft })}>
            New coupon
          </Button>
        }
      />

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Coupons" value={totals ? totals.coupons.toLocaleString() : '—'} icon={TicketPercent} tone="info" loading={couponsQuery.isLoading} />
        <StatCard label="Switched on" value={totals ? totals.active.toLocaleString() : '—'} icon={BadgePercent} tone="success" loading={couponsQuery.isLoading} />
        <StatCard label="Times used" value={totals ? totals.redemptions.toLocaleString() : '—'} icon={Users} tone="warning" loading={couponsQuery.isLoading} />
        <StatCard
          label="Discount given"
          value={totals ? formatNaira(totals.discountGivenMinor) : '—'}
          hint="Refunded orders give their discount back"
          icon={Coins}
          tone="brand"
          loading={couponsQuery.isLoading}
        />
      </div>

      <Card className="mt-6 overflow-hidden">
        <div className="flex justify-end border-b border-line p-4 sm:p-5">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search coupon codes"
              placeholder="Search code"
              className="field py-2.5 pl-10 text-sm uppercase"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>
        {couponsQuery.isLoading && !couponsQuery.data ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-14 w-full" />
            ))}
          </div>
        ) : couponsQuery.isError ? (
          <ErrorState error={couponsQuery.error} title="Coupons could not load" onRetry={() => void couponsQuery.refetch()} />
        ) : couponsQuery.data?.coupons.length ? (
          <>
            <div className="table-wrap">
              <table className="table-base">
                <thead>
                  <tr>
                    <th scope="col">Code</th>
                    <th scope="col">Discount</th>
                    <th scope="col">Rules</th>
                    <th scope="col">Used</th>
                    <th scope="col">Status</th>
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {couponsQuery.data.coupons.map((coupon) => (
                    <tr key={coupon.id}>
                      <td>
                        <p className="font-mono text-sm font-semibold text-ink">{coupon.code}</p>
                        {coupon.description ? <p className="max-w-[220px] truncate text-[11px] text-muted">{coupon.description}</p> : null}
                      </td>
                      <td className="text-xs font-semibold text-ink">{describeDiscount(coupon)}</td>
                      <td className="text-[11px] leading-5 text-muted">
                        <p>{coupon.services.length ? coupon.services.map((s) => SERVICE_LABELS[s]).join(', ') : 'All services'}</p>
                        {coupon.minOrderMinor ? <p>Min order {formatNaira(coupon.minOrderMinor)}</p> : null}
                        <p>{coupon.perUserLimit === 1 ? 'Once per customer' : `${coupon.perUserLimit}× per customer`}</p>
                        {coupon.expiresAt ? <p>Ends {formatDateTime(coupon.expiresAt)}</p> : null}
                      </td>
                      <td>
                        <p className="text-sm font-semibold text-ink">
                          {coupon.redeemedCount.toLocaleString()}
                          {coupon.maxRedemptions ? <span className="text-xs font-normal text-muted"> / {coupon.maxRedemptions.toLocaleString()}</span> : null}
                        </p>
                        <p className="text-[11px] text-muted">{formatNaira(coupon.discountGivenMinor)} given</p>
                      </td>
                      <td>
                        <Badge tone={stateBadge[coupon.state].tone}>{stateBadge[coupon.state].label}</Badge>
                      </td>
                      <td>
                        <div className="flex items-center justify-end gap-1.5">
                          <Button variant="ghost" size="sm" onClick={() => setViewing(coupon)}>
                            Usage
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => void toggleActive(coupon)}>
                            {coupon.active ? 'Pause' : 'Resume'}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            leftIcon={<Pencil className="h-3.5 w-3.5" />}
                            onClick={() => {
                              setFormError(null);
                              setDraft(draftFromCoupon(coupon));
                            }}
                          >
                            Edit
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination pagination={couponsQuery.data.pagination} onPageChange={setPage} />
          </>
        ) : (
          <EmptyState
            icon={TicketPercent}
            title={search ? 'No coupons match' : 'No coupons yet'}
            description={search ? 'Try another code.' : 'Create a code customers can enter at checkout.'}
            action={
              !search ? (
                <Button size="sm" onClick={() => setDraft({ ...emptyDraft })}>
                  New coupon
                </Button>
              ) : undefined
            }
          />
        )}
      </Card>

      <Dialog
        open={Boolean(draft)}
        onOpenChange={(open) => {
          if (!open && !save.isPending) setDraft(null);
        }}
        size="lg"
        title={draft?.id ? `Edit ${draft.code}` : 'New coupon'}
        description={draft?.id ? 'Changes apply to future checkouts only. The code itself cannot change.' : 'Customers type this code at checkout.'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDraft(null)} disabled={save.isPending}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} isLoading={save.isPending}>
              {draft?.id ? 'Save changes' : 'Create coupon'}
            </Button>
          </>
        }
      >
        {draft ? (
          <div className="space-y-4">
            {formError ? <Alert variant="danger">{formError}</Alert> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Code"
                placeholder="e.g. WELCOME10"
                className="font-mono uppercase"
                value={draft.code}
                disabled={Boolean(draft.id)}
                maxLength={30}
                onChange={(event) => set('code', event.target.value.replace(/[^A-Za-z0-9-]/g, '').toUpperCase())}
              />
              <Input
                label="Note (admins only)"
                placeholder="e.g. December promo"
                maxLength={200}
                value={draft.description}
                onChange={(event) => set('description', event.target.value)}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Select
                label="Discount type"
                value={draft.discountType}
                onChange={(event) => set('discountType', event.target.value as Draft['discountType'])}
              >
                <option value="PERCENT">Percentage</option>
                <option value="FIXED">Fixed amount</option>
              </Select>
              <Input
                label={draft.discountType === 'PERCENT' ? 'Percent off' : 'Amount off (₦)'}
                inputMode="decimal"
                value={draft.value}
                onChange={(event) => set('value', event.target.value.replace(/[^\d.]/g, ''))}
              />
              {draft.discountType === 'PERCENT' ? (
                <Input
                  label="Max discount (₦)"
                  hint="Optional cap"
                  inputMode="decimal"
                  value={draft.maxDiscount}
                  onChange={(event) => set('maxDiscount', event.target.value.replace(/[^\d.]/g, ''))}
                />
              ) : (
                <div />
              )}
            </div>
            <div>
              <p className="label">Works on</p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {SERVICES.map((service) => {
                  const checked = draft.services.includes(service);
                  return (
                    <label
                      key={service}
                      className="flex cursor-pointer items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs font-medium text-ink"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          set('services', checked ? draft.services.filter((s) => s !== service) : [...draft.services, service])
                        }
                      />
                      {SERVICE_LABELS[service]}
                    </label>
                  );
                })}
              </div>
              <p className="mt-1 text-[11px] text-subtle">Leave all unticked to allow every service.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Input
                label="Minimum order (₦)"
                hint="Optional"
                inputMode="decimal"
                value={draft.minOrder}
                onChange={(event) => set('minOrder', event.target.value.replace(/[^\d.]/g, ''))}
              />
              <Input
                label="Total uses allowed"
                hint="Empty for unlimited"
                inputMode="numeric"
                value={draft.maxRedemptions}
                onChange={(event) => set('maxRedemptions', event.target.value.replace(/\D/g, ''))}
              />
              <Input
                label="Uses per customer"
                inputMode="numeric"
                value={draft.perUserLimit}
                onChange={(event) => set('perUserLimit', event.target.value.replace(/\D/g, ''))}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                type="datetime-local"
                label="Starts"
                hint="Optional"
                value={draft.startsAt}
                onChange={(event) => set('startsAt', event.target.value)}
              />
              <Input
                type="datetime-local"
                label="Expires"
                hint="Optional"
                value={draft.expiresAt}
                onChange={(event) => set('expiresAt', event.target.value)}
              />
            </div>
            <div className="rounded-2xl border border-line p-4">
              <Switch
                id="coupon-active"
                label="Switched on"
                description="Customers can use the code while this is on and it is within its dates."
                checked={draft.active}
                onCheckedChange={(checked) => set('active', checked)}
              />
            </div>
            <p className="text-[11px] text-subtle">
              A customer always pays at least ₦1. If an order fails and is refunded, the customer gets the coupon use back.
            </p>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={Boolean(viewing)}
        onOpenChange={(open) => {
          if (!open) setViewing(null);
        }}
        size="lg"
        title={viewing ? `${viewing.code} usage` : 'Usage'}
        description={viewing ? `${describeDiscount(viewing)} · used ${viewing.redeemedCount} times · ${formatNaira(viewing.discountGivenMinor)} given` : undefined}
        footer={
          <Button variant="ghost" onClick={() => setViewing(null)}>
            Close
          </Button>
        }
      >
        {viewing ? <Redemptions coupon={viewing} /> : null}
      </Dialog>
    </>
  );
}
