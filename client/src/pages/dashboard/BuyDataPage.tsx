import { useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, CheckCircle2, Wifi } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button, buttonStyles } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Alert } from '@/components/ui/Alert';
import { Dialog } from '@/components/ui/Dialog';
import { StatusBadge } from '@/components/ui/Badge';
import { SandboxNotice } from '@/components/ui/SandboxNotice';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { ServiceIcon } from '@/components/ui/ServiceIcon';
import { CopyButton } from '@/components/ui/CopyButton';
import { useDataPlans } from '@/hooks/useCatalogue';
import { usePurchaseData } from '@/hooks/usePurchases';
import { useWallet } from '@/hooks/useWallet';
import { useBalanceVisibility } from '@/components/wallet/BalanceVisibilityContext';
import { dataFormSchema, type DataForm } from '@/lib/schemas';
import { formatNaira } from '@/lib/format';
import { getErrorMessage } from '@/lib/errors';
import { newIdempotencyKey } from '@/lib/utils';
import { CouponField } from '@/components/purchase/CouponField';
import type { CouponPreview, DataPlan, Transaction } from '@/types';

const networks = [
  { code: 'MTN', label: 'MTN' },
  { code: 'AIRTEL', label: 'Airtel' },
  { code: 'GLO', label: 'Glo' },
  { code: '9MOBILE', label: '9mobile' },
] as const;

/** "1GB Daily Plan - 1 day — ₦500.00": the plan, its validity (unless the name already says it) and the price. */
function planOptionLabel(plan: DataPlan) {
  const validity = plan.validity && !plan.name.toLowerCase().includes(plan.validity.toLowerCase()) ? ` - ${plan.validity}` : '';
  return `${plan.name}${validity} — ${formatNaira(plan.priceMinor)}`;
}

export function BuyDataPage() {
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Transaction | null>(null);
  const idempotencyKey = useRef(newIdempotencyKey('data'));
  const [coupon, setCoupon] = useState<CouponPreview | null>(null);
  const walletQuery = useWallet();
  const { isBalanceHidden } = useBalanceVisibility();
  const purchase = usePurchaseData();

  const form = useForm<DataForm>({
    resolver: zodResolver(dataFormSchema),
    defaultValues: { network: 'MTN', phone: '', providerPlanId: '' },
  });
  const network = form.watch('network');
  const phone = form.watch('phone');
  const selectedPlanId = form.watch('providerPlanId');
  const plansQuery = useDataPlans(network);
  const plans = useMemo(() => plansQuery.data ?? [], [plansQuery.data]);
  const selectedPlan = plans.find((plan) => plan.providerPlanId === selectedPlanId);
  // Plans grouped by type (SME, gifting, ...) for the dropdown, most common types first.
  const planGroups = useMemo(() => {
    const rank = ['STANDARD', 'CORPORATE', 'GIFTING', 'COUPON', 'SHARE', 'OTHER'];
    const grouped = new Map<string, { code: string; label: string; plans: typeof plans }>();
    for (const plan of plans) {
      const existing = grouped.get(plan.category);
      if (existing) existing.plans.push(plan);
      else grouped.set(plan.category, { code: plan.category, label: plan.categoryLabel, plans: [plan] });
    }
    return [...grouped.values()].sort((a, b) => {
      const aRank = rank.indexOf(a.code);
      const bRank = rank.indexOf(b.code);
      return (aRank === -1 ? 99 : aRank) - (bRank === -1 ? 99 : bRank);
    });
  }, [plans]);

  useEffect(() => {
    idempotencyKey.current = newIdempotencyKey('data');
  }, [network, phone, selectedPlanId, coupon?.code]);

  // Data type (SME, Corporate Gifting, ...) is chosen before the plan. With a
  // single type on the network it is picked automatically.
  const [chosenType, setChosenType] = useState('');
  const planType = planGroups.length === 1 ? (planGroups[0]?.code ?? '') : chosenType;
  const activeGroup = planGroups.find((group) => group.code === planType);

  useEffect(() => {
    if (chosenType && !planGroups.some((group) => group.code === chosenType)) setChosenType('');
  }, [planGroups, chosenType]);

  const changeNetwork = (code: DataForm['network']) => {
    setChosenType('');
    form.setValue('network', code, { shouldValidate: true });
    form.setValue('providerPlanId', '');
  };

  const changePlanType = (code: string) => {
    setChosenType(code);
    if (selectedPlanId) form.setValue('providerPlanId', '', { shouldValidate: false });
  };

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    if (!selectedPlan) {
      form.setError('providerPlanId', { message: 'Choose a data plan' });
      return;
    }
    try {
      const transaction = await purchase.mutateAsync({
        network: values.network,
        phone: values.phone,
        providerPlanId: values.providerPlanId,
        idempotencyKey: idempotencyKey.current,
        couponCode: coupon?.code,
      });
      setCoupon(null);
      setReceipt(transaction);
      toast.success(transaction.duplicate ? 'This purchase was already processed' : 'Data purchase submitted');
      form.reset({ network: values.network, phone: values.phone, providerPlanId: '' });
    } catch (err) {
      setError(getErrorMessage(err));
    }
  });

  return (
    <>
      <Helmet>
        <title>Buy data — SubPlug</title>
      </Helmet>

      <PageHeader
        eyebrow="Buy & pay"
        title="Buy mobile data"
        description="Pick a network and bundle. Prices shown are the exact amount debited from your wallet."
        actions={
          <Link to="/dashboard/transactions" className={buttonStyles('outline', 'sm')}>
            History
          </Link>
        }
      />

      <div className="mt-6 grid gap-5 lg:grid-cols-[1.35fr_0.65fr]">
        <Card className="overflow-hidden">
          <div className="border-b border-line px-5 py-4 sm:px-6">
            <div className="flex items-center gap-3">
              <ServiceIcon service="DATA" />
              <div>
                <h2 className="text-base font-semibold">Choose a bundle</h2>
                <p className="text-xs text-muted">Choose the network, then the data type and plan.</p>
              </div>
            </div>
          </div>

          <form onSubmit={submit} className="space-y-5 p-5 sm:p-6" noValidate>
            <SandboxNotice />
            {error ? <Alert variant="danger">{error}</Alert> : null}

            <Select
              label="Network"
              value={network}
              onChange={(event) => changeNetwork(event.target.value as DataForm['network'])}
            >
              {networks.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </Select>

            {plansQuery.isLoading ? (
              <div className="space-y-2">
                <p className="label">Data type</p>
                <Skeleton className="h-12 w-full rounded-[14px]" />
              </div>
            ) : plansQuery.isError ? (
              <ErrorState error={plansQuery.error}
                title="Plans could not load"
                description="Check your connection and try again."
                onRetry={() => void plansQuery.refetch()}
                className="py-8"
              />
            ) : plans.length === 0 ? (
              <EmptyState
                icon={Wifi}
                title="No plans available"
                description="This network has no enabled plans right now. Try another network or contact support."
                className="py-8"
              />
            ) : (
              <>
                <Select
                  label="Data type"
                  hint="SME, Corporate Gifting and Gifting plans differ in price, speed of delivery and how they show on the line."
                  value={planType}
                  onChange={(event) => changePlanType(event.target.value)}
                >
                  <option value="">— Choose data type —</option>
                  {planGroups.map((group) => (
                    <option key={group.code} value={group.code}>
                      {group.label} ({group.plans.length})
                    </option>
                  ))}
                </Select>

                <Select
                  label="Data plan"
                  value={selectedPlanId}
                  disabled={!activeGroup}
                  error={form.formState.errors.providerPlanId?.message}
                  onChange={(event) => form.setValue('providerPlanId', event.target.value, { shouldValidate: true })}
                >
                  <option value="">{activeGroup ? '— Choose data plan —' : '— Choose a data type first —'}</option>
                  {activeGroup?.plans.map((plan) => (
                    <option key={plan.id} value={plan.providerPlanId}>
                      {planOptionLabel(plan)}
                    </option>
                  ))}
                </Select>

                {selectedPlan ? (
                  <div className="-mt-2 flex items-start justify-between gap-3 rounded-[14px] border border-ink/15 bg-volt/15 p-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink">{selectedPlan.name}</p>
                      <p className="mt-1 text-[11px] text-muted">
                        {[selectedPlan.categoryLabel, selectedPlan.validity].filter(Boolean).join(' · ') || 'Data bundle'}
                        {selectedPlan.isSandbox ? <span className="ml-2 font-bold uppercase tracking-wider text-warning">Sandbox</span> : null}
                      </p>
                    </div>
                    <p className="shrink-0 text-right text-base font-semibold text-ink">
                      {formatNaira(selectedPlan.priceMinor)}
                      {selectedPlan.standardPriceMinor && selectedPlan.standardPriceMinor > selectedPlan.priceMinor ? (
                        <s className="block text-[11px] font-medium text-subtle" title="Standard price">
                          {formatNaira(selectedPlan.standardPriceMinor)}
                        </s>
                      ) : null}
                    </p>
                  </div>
                ) : null}
              </>
            )}

            <Input
              label="Phone number"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="0801 234 5678"
              error={form.formState.errors.phone?.message}
              {...form.register('phone')}
            />

            <CouponField service="DATA" orderMinor={selectedPlan?.priceMinor ?? 0} value={coupon} onChange={setCoupon} />

            <div className="rounded-[14px] border border-line bg-surface p-4">
              {coupon ? (
                <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                  <span className="text-muted">Coupon {coupon.code}</span>
                  <span className="font-semibold text-success">− {formatNaira(coupon.discountMinor)}</span>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted">Total to pay</span>
                <span className="text-lg font-semibold text-ink ">
                  {selectedPlan ? formatNaira(coupon ? coupon.payableMinor : selectedPlan.priceMinor) : '—'}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px] text-subtle">
                <span>Wallet balance</span>
                <span>{walletQuery.data ? (isBalanceHidden ? '••••••' : formatNaira(walletQuery.data.wallet.balanceMinor)) : '—'}</span>
              </div>
            </div>

            <div className="flex justify-end border-t border-line pt-4">
              <Button
                type="submit"
                size="lg"
                isLoading={purchase.isPending}
                disabled={!selectedPlan}
                rightIcon={<ArrowRight className="h-4 w-4" />}
              >
                Pay and buy data
              </Button>
            </div>
          </form>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="text-sm font-semibold">How delivery works</h2>
            <p className="mt-2 text-xs leading-6 text-muted">
              The bundle is sent to the phone number you enter. If the provider returns a pending result, the transaction
              page will refresh automatically until a final status is known.
            </p>
            <p className="mt-3 text-xs leading-6 text-muted">
              Data bundles are non-refundable once delivered. If delivery fails, the wallet debit is refunded through a
              separate ledger entry.
            </p>
          </Card>
          <Card className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-subtle">Prefer airtime?</p>
            <p className="mt-2 text-sm text-muted">Airtime can be sent in any amount from ₦50.</p>
            <Link to="/dashboard/airtime" className={buttonStyles('outline', 'sm', 'mt-4')}>
              Buy airtime
            </Link>
          </Card>
        </div>
      </div>

      <Dialog
        open={Boolean(receipt)}
        onOpenChange={(open) => {
          if (!open) setReceipt(null);
        }}
        title={receipt?.status === 'SUCCESSFUL' ? 'Data delivered' : 'Purchase submitted'}
        description="The server is the source of truth for delivery status."
        footer={
          <>
            <Link to="/dashboard/data" className={buttonStyles('outline')}>
              Buy another bundle
            </Link>
            {receipt ? (
              <Link to={`/dashboard/transactions/${receipt.reference}`} className={buttonStyles('primary')}>
                View transaction
              </Link>
            ) : null}
          </>
        }
      >
        {receipt ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 rounded-[14px] border border-line bg-surface p-4">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-success/10 text-success">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-semibold">{receipt.plan?.name ?? 'Data bundle'}</p>
                  <p className="text-xs text-muted">{receipt.recipient.phone}</p>
                </div>
              </div>
              <StatusBadge status={receipt.status} />
            </div>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Paid</dt>
                <dd className="font-semibold">{formatNaira(receipt.payableMinor)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Reference</dt>
                <dd className="flex items-center gap-2">
                  <span className="font-mono text-xs">{receipt.reference}</span>
                  <CopyButton value={receipt.reference} label="" />
                </dd>
              </div>
            </dl>
            {receipt.duplicate ? (
              <Alert variant="info">This was an idempotent retry; you were not charged twice.</Alert>
            ) : null}
            {receipt.status === 'PENDING' || receipt.status === 'PROCESSING' ? (
              <Alert variant="warning">
                The provider has not confirmed delivery yet. We will update this transaction as soon as a result arrives.
              </Alert>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </>
  );
}
