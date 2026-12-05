import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { CheckCircle2, Clock3, FileUp, Layers, Phone, Send, Wifi, XCircle } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Alert';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { Dialog } from '@/components/ui/Dialog';
import { Select, Textarea } from '@/components/ui/Field';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { Pagination } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { useAirtimeQuote, useDataPlans } from '@/hooks/useCatalogue';
import { useBulkOrder, useBulkOrders, useCreateBulkOrder } from '@/hooks/useCoupons';
import { useWallet } from '@/hooks/useWallet';
import { useOpenWalletFunding } from '@/components/wallet/WalletFundingContext';
import { formatNaira, formatRelative, parseNairaToMinor } from '@/lib/format';
import { getErrorMessage } from '@/lib/errors';
import { cn, newIdempotencyKey } from '@/lib/utils';
import type { BulkItemOutcome } from '@/types';

const MAX_NUMBERS = 100;
const NETWORKS = ['MTN', 'AIRTEL', 'GLO', '9MOBILE'] as const;

/** Same rules as the server: 0803…, 803…, 234803…, +234803… */
function normalisePhone(raw: string): string | null {
  let local = raw.replace(/[\s()-]/g, '');
  if (local.startsWith('+234')) local = local.slice(4);
  else if (local.startsWith('234')) local = local.slice(3);
  else if (local.startsWith('0')) local = local.slice(1);
  return /^[789][01]\d{8}$/.test(local) ? `0${local}` : null;
}

function parseNumbers(text: string) {
  const valid: string[] = [];
  const invalid: string[] = [];
  let duplicates = 0;
  for (const token of text.split(/[\s,;|]+/).map((t) => t.trim()).filter(Boolean)) {
    // Skip header words from spreadsheets, e.g. "phone".
    if (!/\d/.test(token)) continue;
    const phone = normalisePhone(token.replace(/^"|"$/g, ''));
    if (!phone) invalid.push(token);
    else if (valid.includes(phone)) duplicates += 1;
    else valid.push(phone);
  }
  return { valid, invalid, duplicates };
}

const outcomeStyle: Record<BulkItemOutcome, { label: string; icon: typeof CheckCircle2; classes: string }> = {
  SUCCESSFUL: { label: 'Delivered', icon: CheckCircle2, classes: 'text-success' },
  IN_PROGRESS: { label: 'Processing', icon: Clock3, classes: 'text-warning' },
  WAITING: { label: 'Waiting', icon: Clock3, classes: 'text-subtle' },
  FAILED: { label: 'Failed', icon: XCircle, classes: 'text-danger' },
};

function BulkProgress({ reference }: { reference: string }) {
  const query = useBulkOrder(reference);
  const order = query.data;
  if (query.isLoading) return <Skeleton className="h-48 w-full" />;
  if (query.isError || !order) return <ErrorState error={query.error} title="Bulk order could not load" onRetry={() => void query.refetch()} />;
  const done = order.counts.total - order.counts.waiting;
  const percent = Math.round((done / Math.max(order.counts.total, 1)) * 100);
  const finished = order.status === 'COMPLETED' && order.counts.inProgress === 0;

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={`${order.service === 'DATA' ? order.planName ?? 'Data' : `${formatNaira(order.amountMinor ?? 0)} airtime`} · ${order.network}`}
        description={`${order.reference} · started ${formatRelative(order.createdAt)}`}
        action={finished ? <Badge tone="success">Finished</Badge> : <Badge tone="warning">Processing</Badge>}
      />
      <div className="px-5">
        <div className="h-2 overflow-hidden rounded-full bg-surface" aria-hidden="true">
          <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${Math.max(percent, 2)}%` }} />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <p><span className="block text-[11px] text-muted">Delivered</span><strong className="text-success">{order.counts.successful}</strong></p>
          <p><span className="block text-[11px] text-muted">Processing</span><strong className="text-warning">{order.counts.inProgress + order.counts.waiting}</strong></p>
          <p><span className="block text-[11px] text-muted">Failed</span><strong className="text-danger">{order.counts.failed}</strong></p>
          <p><span className="block text-[11px] text-muted">Charged so far</span><strong>{formatNaira(order.chargedMinor)}</strong></p>
        </div>
        {order.counts.failed > 0 ? (
          <p className="mt-2 text-[11px] text-muted">Failed numbers were refunded automatically or never charged.</p>
        ) : null}
      </div>
      <div className="table-wrap mt-4 max-h-[420px] overflow-y-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th scope="col">Number</th>
              <th scope="col">Result</th>
              <th scope="col">Order</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => {
              const style = outcomeStyle[item.outcome];
              const Icon = style.icon;
              return (
                <tr key={item.phone}>
                  <td className="font-mono text-xs">{item.phone}</td>
                  <td>
                    <span className={cn('inline-flex items-center gap-1.5 text-xs font-semibold', style.classes)}>
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {style.label}
                    </span>
                    {item.error ? <p className="mt-0.5 max-w-[280px] text-[11px] text-muted">{item.error}</p> : null}
                  </td>
                  <td>
                    {item.transactionReference ? (
                      <div className="flex items-center gap-2">
                        <Link
                          to={`/dashboard/transactions/${item.transactionReference}`}
                          className="font-mono text-[10px] text-brand-700 hover:underline dark:text-brand-300"
                        >
                          {item.transactionReference}
                        </Link>
                        {item.transactionStatus ? <StatusBadge status={item.transactionStatus} /> : null}
                      </div>
                    ) : (
                      <span className="text-[11px] text-subtle">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function BulkPurchasePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeRef = searchParams.get('ref');
  const [service, setService] = useState<'DATA' | 'AIRTIME'>('DATA');
  const [network, setNetwork] = useState<(typeof NETWORKS)[number]>('MTN');
  const [planId, setPlanId] = useState('');
  const [amount, setAmount] = useState('');
  const [numbersText, setNumbersText] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const fileInput = useRef<HTMLInputElement>(null);
  const idempotencyKey = useRef(newIdempotencyKey('bulk'));

  const walletQuery = useWallet();
  const openWalletFunding = useOpenWalletFunding();
  const plansQuery = useDataPlans(service === 'DATA' ? network : undefined);
  const amountMinor = parseNairaToMinor(amount) ?? 0;
  const quoteQuery = useAirtimeQuote(service === 'AIRTIME' ? network : undefined, service === 'AIRTIME' ? amountMinor : 0);
  const create = useCreateBulkOrder();
  const historyQuery = useBulkOrders(historyPage);

  const parsed = useMemo(() => parseNumbers(numbersText), [numbersText]);
  const plan = plansQuery.data?.find((p) => p.providerPlanId === planId);
  const unitPriceMinor = service === 'DATA' ? plan?.priceMinor ?? 0 : quoteQuery.data?.payableMinor ?? 0;
  const totalMinor = unitPriceMinor * parsed.valid.length;
  const balance = walletQuery.data?.wallet.balanceMinor ?? 0;
  const tooMany = parsed.valid.length > MAX_NUMBERS;
  const shortBy = totalMinor - balance;
  const ready = unitPriceMinor > 0 && parsed.valid.length > 0 && !tooMany && shortBy <= 0;

  const loadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 200_000) {
      toast.error('That file is too large. Use a .txt or .csv with up to 100 numbers.');
      return;
    }
    const text = await file.text();
    setNumbersText((current) => (current.trim() ? `${current.trim()}\n${text}` : text));
    toast.success(`Loaded numbers from ${file.name}`);
  };

  const submit = async () => {
    setSubmitError(null);
    try {
      const order = await create.mutateAsync({
        service,
        network,
        ...(service === 'DATA' ? { providerPlanId: planId } : { amountMinor }),
        phones: parsed.valid,
        idempotencyKey: idempotencyKey.current,
      });
      toast.success(`Bulk order started for ${order.counts.total} numbers`);
      setConfirmOpen(false);
      setNumbersText('');
      idempotencyKey.current = newIdempotencyKey('bulk');
      setSearchParams({ ref: order.reference });
    } catch (error) {
      setSubmitError(getErrorMessage(error));
    }
  };

  return (
    <>
      <Helmet>
        <title>Bulk purchase — SubPlug</title>
      </Helmet>

      <PageHeader
        eyebrow="Buy & pay"
        title="Bulk purchase"
        description="Send the same data bundle or airtime amount to up to 100 numbers at once. Each number gets its own order and receipt; failed ones are refunded automatically."
      />

      {activeRef ? (
        <div className="mt-6 space-y-3">
          <BulkProgress reference={activeRef} />
          <Button variant="ghost" size="sm" onClick={() => setSearchParams({})}>
            Start another bulk order
          </Button>
        </div>
      ) : (
        <div className="mt-6 grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
          <Card>
            <div className="flex border-b border-line p-4 sm:p-5">
              <div className="flex rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="What to send">
                {(['DATA', 'AIRTIME'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={service === key}
                    onClick={() => setService(key)}
                    className={cn(
                      'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                      service === key ? 'bg-raised text-ink shadow-sm' : 'text-muted hover:text-ink'
                    )}
                  >
                    {key === 'DATA' ? <Wifi className="h-3.5 w-3.5" /> : <Phone className="h-3.5 w-3.5" />}
                    {key === 'DATA' ? 'Data' : 'Airtime'}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-4 p-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <Select
                  label="Network"
                  value={network}
                  onChange={(event) => {
                    setNetwork(event.target.value as (typeof NETWORKS)[number]);
                    setPlanId('');
                  }}
                >
                  {NETWORKS.map((code) => (
                    <option key={code} value={code}>
                      {code === '9MOBILE' ? '9mobile' : code === 'AIRTEL' ? 'Airtel' : code === 'GLO' ? 'Glo' : code}
                    </option>
                  ))}
                </Select>
                {service === 'DATA' ? (
                  <Select
                    label="Data plan"
                    value={planId}
                    disabled={plansQuery.isLoading}
                    onChange={(event) => setPlanId(event.target.value)}
                  >
                    <option value="">{plansQuery.isLoading ? 'Loading plans…' : 'Choose a plan'}</option>
                    {(plansQuery.data ?? []).map((p) => (
                      <option key={p.id} value={p.providerPlanId}>
                        {p.name}
                        {p.validity ? ` · ${p.validity}` : ''} — {formatNaira(p.priceMinor)}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <MoneyInput
                    label="Airtime per number"
                    value={amount}
                    onChange={setAmount}
                    hint={quoteQuery.data ? `Each costs ${formatNaira(quoteQuery.data.payableMinor)}` : 'Minimum ₦50'}
                  />
                )}
              </div>

              <div>
                <Textarea
                  label="Phone numbers"
                  rows={7}
                  placeholder={'08031234567\n08121234567, 09031234567'}
                  value={numbersText}
                  onChange={(event) => setNumbersText(event.target.value)}
                  hint="One per line, or separated by commas or spaces. Duplicates are removed."
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input ref={fileInput} type="file" accept=".txt,.csv,text/plain,text/csv" className="hidden" onChange={(e) => void loadFile(e)} />
                  <Button variant="outline" size="sm" leftIcon={<FileUp className="h-3.5 w-3.5" />} onClick={() => fileInput.current?.click()}>
                    Upload .txt or .csv
                  </Button>
                  {numbersText ? (
                    <Button variant="ghost" size="sm" onClick={() => setNumbersText('')}>
                      Clear
                    </Button>
                  ) : null}
                </div>
              </div>

              {parsed.invalid.length ? (
                <Alert variant="warning" title={`${parsed.invalid.length} entr${parsed.invalid.length === 1 ? 'y is' : 'ies are'} not a valid Nigerian number and will be ignored`}>
                  {parsed.invalid.slice(0, 8).join(', ')}
                  {parsed.invalid.length > 8 ? ` and ${parsed.invalid.length - 8} more` : ''}
                </Alert>
              ) : null}
              {tooMany ? (
                <Alert variant="danger">Up to {MAX_NUMBERS} numbers per bulk order. Split the list into smaller orders.</Alert>
              ) : null}
            </div>
          </Card>

          <div className="space-y-5">
            <Card className="p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-subtle">Order summary</p>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Valid numbers</dt>
                  <dd className="font-semibold">
                    {parsed.valid.length}
                    {parsed.duplicates ? <span className="ml-1 text-xs font-normal text-subtle">({parsed.duplicates} duplicates removed)</span> : null}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Price each</dt>
                  <dd className="font-semibold">{unitPriceMinor ? formatNaira(unitPriceMinor) : '—'}</dd>
                </div>
                <div className="flex justify-between gap-3 border-t border-line pt-2">
                  <dt className="font-medium text-ink">Total</dt>
                  <dd className="text-lg font-semibold text-brand-800 dark:text-brand-200">{totalMinor ? formatNaira(totalMinor) : '—'}</dd>
                </div>
                <div className="flex justify-between gap-3 text-xs text-muted">
                  <dt>Wallet balance</dt>
                  <dd>{formatNaira(balance)}</dd>
                </div>
              </dl>
              {totalMinor > 0 && shortBy > 0 ? (
                <Alert variant="warning" className="mt-3">
                  You need {formatNaira(shortBy)} more.{' '}
                  <button type="button" className="font-semibold underline" onClick={openWalletFunding}>
                    Fund wallet
                  </button>
                </Alert>
              ) : null}
              <Button
                className="mt-4 w-full"
                disabled={!ready}
                leftIcon={<Send className="h-4 w-4" />}
                onClick={() => {
                  setSubmitError(null);
                  setConfirmOpen(true);
                }}
              >
                Review and send
              </Button>
            </Card>

            <Card>
              <CardHeader title="Recent bulk orders" />
              {historyQuery.isLoading ? (
                <div className="space-y-2 px-5 pb-5">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : historyQuery.data?.orders.length ? (
                <>
                  <ul className="divide-y divide-line">
                    {historyQuery.data.orders.map((o) => (
                      <li key={o.reference}>
                        <button
                          type="button"
                          onClick={() => setSearchParams({ ref: o.reference })}
                          className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition hover:bg-surface"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-semibold text-ink">
                              {o.count} × {o.service === 'DATA' ? o.planName ?? 'Data' : `${formatNaira(o.amountMinor ?? 0)} airtime`} · {o.network}
                            </span>
                            <span className="text-[10px] text-subtle">{formatRelative(o.createdAt)}</span>
                          </span>
                          <Badge tone={o.status === 'COMPLETED' ? 'success' : 'warning'}>
                            {o.status === 'COMPLETED' ? 'Finished' : 'Processing'}
                          </Badge>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <Pagination pagination={historyQuery.data.pagination} onPageChange={setHistoryPage} />
                </>
              ) : (
                <EmptyState icon={Layers} title="No bulk orders yet" description="Your bulk orders and their results appear here." />
              )}
            </Card>
          </div>
        </div>
      )}

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!create.isPending) setConfirmOpen(open);
        }}
        title="Send this bulk order?"
        description="Each number is charged as its own order. Orders that fail are refunded automatically."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)} disabled={create.isPending}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} isLoading={create.isPending} leftIcon={<Send className="h-4 w-4" />}>
              Pay {formatNaira(totalMinor)}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          {submitError ? <Alert variant="danger">{submitError}</Alert> : null}
          <p>
            <strong>{service === 'DATA' ? plan?.name ?? 'Data' : `${formatNaira(amountMinor)} airtime`}</strong> on {network} to{' '}
            <strong>{parsed.valid.length}</strong> number{parsed.valid.length === 1 ? '' : 's'}, at {formatNaira(unitPriceMinor)} each.
          </p>
          <p className="text-xs text-muted">Coupons do not apply to bulk orders. Agent prices apply automatically.</p>
        </div>
      </Dialog>
    </>
  );
}
