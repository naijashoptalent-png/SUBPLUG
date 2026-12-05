import { useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  BadgePercent,
  CalendarDays,
  Clock3,
  PiggyBank,
  Phone,
  Plus,
  ReceiptText,
  ShieldAlert,
  Store,
  TrendingUp,
  Tv,
  Wifi,
  Zap,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button, buttonStyles } from '@/components/ui/Button';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { StatCard } from '@/components/ui/StatCard';
import { Alert } from '@/components/ui/Alert';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/Field';
import { ServiceIcon, serviceLabel } from '@/components/ui/ServiceIcon';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { useOpenWalletFunding } from '@/components/wallet/WalletFundingContext';
import { useAgentDashboard, useAgentOverview, useAgentPriceList, useApplyForAgent } from '@/hooks/useAgent';
import { useAuth } from '@/hooks/useAuth';
import { AGENT_VOLUME_OPTIONS, agentApplicationSchema, type AgentApplicationForm } from '@/lib/schemas';
import { formatDate, formatMonthDay, formatNaira, formatNairaCompact, formatRelative } from '@/lib/format';
import { getErrorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import type { AgentApplication, AgentBenefits, AgentDashboard, AgentOverview } from '@/types';

const quickSales = [
  { to: '/dashboard/data', label: 'Sell data', icon: Wifi },
  { to: '/dashboard/airtime', label: 'Sell airtime', icon: Phone },
  { to: '/dashboard/electricity', label: 'Electricity', icon: Zap },
  { to: '/dashboard/cable', label: 'Cable TV', icon: Tv },
];

function benefitLines(benefits: AgentBenefits) {
  const lines: string[] = [];
  if (benefits.dataDiscountPercent > 0) lines.push(`Up to ${benefits.dataDiscountPercent}% off every data bundle`);
  if (benefits.cableDiscountPercent > 0) lines.push(`Up to ${benefits.cableDiscountPercent}% off cable TV packages`);
  if (benefits.waiveFees) lines.push('No service fees on airtime, electricity or cable');
  lines.push('A sales dashboard with daily volume, savings and recent sales');
  lines.push('Agent prices apply automatically on every purchase');
  return lines;
}

// ---------------------------------------------------------------------------
// Apply
// ---------------------------------------------------------------------------

function ApplyView({ overview }: { overview: AgentOverview }) {
  const apply = useApplyForAgent();
  const { user } = useAuth();
  const previous = overview.application;
  const form = useForm<AgentApplicationForm>({
    resolver: zodResolver(agentApplicationSchema),
    defaultValues: {
      businessName: previous?.businessName ?? '',
      businessPhone: previous?.businessPhone ?? user?.phone ?? '',
      location: previous?.location ?? '',
      expectedMonthlyVolume: previous?.expectedMonthlyVolume ?? undefined,
      note: '',
      acceptTerms: false,
    },
  });
  const { errors } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      await apply.mutateAsync({
        businessName: values.businessName,
        location: values.location,
        expectedMonthlyVolume: values.expectedMonthlyVolume,
        acceptTerms: true,
        ...(values.businessPhone ? { businessPhone: values.businessPhone } : {}),
        ...(values.note ? { note: values.note } : {}),
      });
      toast.success('Application submitted. We will notify you when it is reviewed.');
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  });

  return (
    <div className="mt-6 grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
      <Card className="overflow-hidden">
        <div className="balance-card relative p-6 text-white">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/10">
            <Store className="h-5 w-5" aria-hidden="true" />
          </span>
          <h2 className="mt-4 text-xl font-semibold">Sell more, pay less</h2>
          <p className="mt-1.5 text-sm leading-6 text-white/70">
            Agents resell airtime, data and bill payments to their own customers at lower prices.
          </p>
        </div>
        <ul className="space-y-3 p-6">
          {benefitLines(overview.benefits).map((line) => (
            <li key={line} className="flex items-start gap-2.5 text-sm text-ink">
              <BadgePercent className="mt-0.5 h-4 w-4 shrink-0 text-brand-600 dark:text-brand-300" aria-hidden="true" />
              {line}
            </li>
          ))}
        </ul>
        {!overview.benefits.pricingEnabled ? (
          <p className="border-t border-line px-6 py-4 text-xs text-muted">
            Agent pricing is paused platform-wide right now. Approved agents pay standard prices until it resumes.
          </p>
        ) : null}
      </Card>

      <Card>
        <CardHeader
          title="Apply to become an agent"
          description="An administrator reviews every application, usually within one business day."
        />
        {overview.status === 'REJECTED' && previous?.decisionReason ? (
          <Alert variant="warning" title="Your last application was not approved" className="mx-5 mt-5">
            {previous.decisionReason}. Update your details below and apply again.
          </Alert>
        ) : null}
        {!overview.benefits.applicationsOpen ? (
          <div className="p-5">
            <Alert variant="info" title="Applications are closed">
              We are not accepting new agent applications right now. Please check back later.
            </Alert>
          </div>
        ) : !user?.emailVerified ? (
          <div className="p-5">
            <Alert variant="warning" title="Verify your email first">
              Agent applications need a verified email address. Check your inbox for the verification link.
            </Alert>
          </div>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="space-y-4 p-5" noValidate>
            <Input
              label="Business or trading name"
              placeholder="e.g. Corner Shop Ventures"
              error={errors.businessName?.message}
              required
              {...form.register('businessName')}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Business phone"
                inputMode="tel"
                placeholder="080..."
                hint="Optional"
                error={errors.businessPhone?.message}
                {...form.register('businessPhone')}
              />
              <Input
                label="City and state"
                placeholder="e.g. Ikeja, Lagos"
                error={errors.location?.message}
                required
                {...form.register('location')}
              />
            </div>
            <Select
              label="Expected monthly sales"
              error={errors.expectedMonthlyVolume?.message}
              required
              defaultValue=""
              {...form.register('expectedMonthlyVolume')}
            >
              <option value="" disabled>
                Choose a range
              </option>
              {AGENT_VOLUME_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <Textarea
              label="Anything else we should know?"
              rows={3}
              hint="Optional. For example, where you sell or who your customers are."
              error={errors.note?.message}
              {...form.register('note')}
            />
            <Checkbox
              label="I will resell services honestly, keep my account secure, and understand that agent pricing can be paused if the account is misused."
              error={errors.acceptTerms?.message}
              {...form.register('acceptTerms')}
            />
            <Button type="submit" isLoading={apply.isPending} className="w-full sm:w-auto">
              Submit application
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pending / suspended
// ---------------------------------------------------------------------------

function ApplicationSummary({ application }: { application: AgentApplication }) {
  const rows = [
    ['Business', application.businessName],
    ['Phone', application.businessPhone],
    ['Location', application.location],
    ['Expected sales', application.expectedMonthlyVolumeLabel],
    ['Submitted', application.appliedAt ? formatDate(application.appliedAt) : null],
  ].filter(([, value]) => Boolean(value));
  return (
    <dl className="divide-y divide-line rounded-2xl border border-line">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
          <dt className="text-muted">{label}</dt>
          <dd className="text-right font-medium text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function PendingView({ overview }: { overview: AgentOverview }) {
  return (
    <Card className="mx-auto mt-6 max-w-2xl">
      <div className="p-6 text-center sm:p-8">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-warning/10 text-warning">
          <Clock3 className="h-7 w-7" aria-hidden="true" />
        </span>
        <h2 className="mt-4 text-xl font-semibold text-ink">Your application is under review</h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">
          We will send you a notification as soon as an administrator reviews it. Until then you keep buying at standard
          prices.
        </p>
      </div>
      {overview.application ? (
        <div className="px-6 pb-6">
          <ApplicationSummary application={overview.application} />
        </div>
      ) : null}
    </Card>
  );
}

function SuspendedView({ overview }: { overview: AgentOverview }) {
  return (
    <Card className="mx-auto mt-6 max-w-2xl p-6">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-danger/10 text-danger">
          <ShieldAlert className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-lg font-semibold text-ink">Agent pricing is paused on your account</h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            {overview.application?.decisionReason
              ? `Reason: ${overview.application.decisionReason}.`
              : 'An administrator suspended your agent tier.'}{' '}
            You can still use SubPlug at standard prices.
          </p>
          <Link to="/dashboard/support" className={buttonStyles('outline', 'sm', 'mt-4')}>
            Contact support
          </Link>
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

function SalesChart({ daily }: { daily: AgentDashboard['daily'] }) {
  const hasSales = daily.some((day) => day.volumeMinor > 0);
  if (!hasSales) {
    return (
      <EmptyState
        icon={TrendingUp}
        title="No sales in the last 30 days"
        description="Your daily sales volume appears here as soon as you start selling."
      />
    );
  }
  return (
    <div className="h-64 px-2 pb-4 pt-2">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={daily} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <defs>
            <linearGradient id="agentSalesGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#78ad1d" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#78ad1d" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={formatMonthDay}
            tick={{ fontSize: 10, fill: 'rgb(var(--muted))' }}
            axisLine={false}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis
            tickFormatter={(value: number) => formatNairaCompact(value)}
            tick={{ fontSize: 10, fill: 'rgb(var(--muted))' }}
            axisLine={false}
            tickLine={false}
            width={62}
          />
          <Tooltip
            formatter={(value, _name, item) => [
              `${formatNaira(Number(value))} · ${(item.payload as { count: number }).count} sales`,
              'Sales',
            ]}
            labelFormatter={(label) => formatMonthDay(String(label))}
            contentStyle={{
              background: 'rgb(var(--raised))',
              border: '1px solid rgb(var(--line))',
              borderRadius: '12px',
              fontSize: '12px',
              color: 'rgb(var(--ink))',
            }}
          />
          <Area
            type="monotone"
            dataKey="volumeMinor"
            stroke="#78ad1d"
            strokeWidth={2.5}
            fill="url(#agentSalesGradient)"
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: 'rgb(var(--raised))' }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function ServiceBreakdown({ byService }: { byService: AgentDashboard['byService'] }) {
  const total = byService.reduce((sum, row) => sum + row.volumeMinor, 0);
  if (!total) {
    return <p className="px-5 pb-5 text-sm text-muted">No sales in the last 30 days yet.</p>;
  }
  return (
    <ul className="space-y-4 px-5 pb-5">
      {byService.map((row) => {
        const share = Math.round((row.volumeMinor / total) * 100);
        return (
          <li key={row.service}>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-2 font-medium text-ink">
                <ServiceIcon service={row.service} size="sm" />
                {serviceLabel(row.service)}
              </span>
              <span className="text-right">
                <span className="font-semibold text-ink">{formatNaira(row.volumeMinor)}</span>
                <span className="ml-1.5 text-xs text-muted">{row.count} sales</span>
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface" aria-hidden="true">
              <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.max(share, 2)}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function PriceListCard() {
  const priceList = useAgentPriceList(true);
  const [tab, setTab] = useState<'data' | 'cable'>('data');
  const [network, setNetwork] = useState('');
  const networks = useMemo(
    () => Array.from(new Set((priceList.data?.data ?? []).map((plan) => plan.network))).sort(),
    [priceList.data]
  );
  const selectedNetwork = network || networks[0] || '';
  const plans = (priceList.data?.data ?? []).filter((plan) => plan.network === selectedNetwork);
  const [cableProvider, setCableProvider] = useState('');
  const cableGroups = priceList.data?.cable ?? [];
  const selectedCable = cableGroups.find((group) => group.provider === cableProvider) ?? cableGroups[0];

  const rows =
    tab === 'data'
      ? plans.map((plan) => ({
          id: plan.id,
          name: `${plan.name}${plan.categoryLabel ? ` · ${plan.categoryLabel}` : ''}`,
          validity: plan.validity,
          standard: plan.standardPriceMinor ?? plan.priceMinor,
          yours: plan.priceMinor,
        }))
      : (selectedCable?.packages ?? []).map((pkg) => ({
          id: pkg.id,
          name: pkg.name,
          validity: pkg.validity,
          standard: pkg.standardPriceMinor ?? pkg.priceMinor,
          yours: pkg.priceMinor,
        }));

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Your price list"
        description={
          priceList.data?.fees.waived
            ? 'Agent prices against standard prices. Service, electricity and cable fees are waived for you.'
            : 'Agent prices against standard prices.'
        }
      />
      <div className="flex flex-col gap-3 border-y border-line px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="Price list">
          {(['data', 'cable'] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                tab === key ? 'bg-raised text-ink shadow-sm' : 'text-muted hover:text-ink'
              )}
            >
              {key === 'data' ? 'Data bundles' : 'Cable TV'}
            </button>
          ))}
        </div>
        {tab === 'data' ? (
          <select
            aria-label="Network"
            className="field h-9 w-auto min-w-[140px] py-0 text-xs"
            value={selectedNetwork}
            onChange={(event) => setNetwork(event.target.value)}
          >
            {networks.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        ) : cableGroups.length ? (
          <select
            aria-label="Cable provider"
            className="field h-9 w-auto min-w-[140px] py-0 text-xs"
            value={selectedCable?.provider ?? ''}
            onChange={(event) => setCableProvider(event.target.value)}
          >
            {cableGroups.map((group) => (
              <option key={group.provider} value={group.provider}>
                {group.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {priceList.isLoading ? (
        <div className="space-y-2 p-5">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-10 w-full" />
          ))}
        </div>
      ) : priceList.isError ? (
        <ErrorState error={priceList.error} title="Price list unavailable" onRetry={() => void priceList.refetch()} />
      ) : rows.length ? (
        <div className="table-wrap max-h-[420px] overflow-y-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th scope="col">{tab === 'data' ? 'Bundle' : 'Package'}</th>
                <th scope="col">Validity</th>
                <th scope="col" className="text-right">Standard</th>
                <th scope="col" className="text-right">Your price</th>
                <th scope="col" className="text-right">You save</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="text-xs font-semibold text-ink">{row.name}</td>
                  <td className="text-xs text-muted">{row.validity ?? '—'}</td>
                  <td className="text-right text-xs text-muted">
                    {row.standard > row.yours ? <s>{formatNaira(row.standard)}</s> : formatNaira(row.standard)}
                  </td>
                  <td className="text-right text-sm font-semibold text-ink">{formatNaira(row.yours)}</td>
                  <td className="text-right text-xs font-semibold text-success">
                    {row.standard > row.yours ? formatNaira(row.standard - row.yours) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          icon={ReceiptText}
          title="Nothing to show"
          description={tab === 'data' ? 'No data bundles are available right now.' : 'No cable packages are available right now.'}
        />
      )}
    </Card>
  );
}

function DashboardView() {
  const dashboardQuery = useAgentDashboard(true);
  const openWalletFunding = useOpenWalletFunding();
  const data = dashboardQuery.data;
  const loading = dashboardQuery.isLoading;

  if (dashboardQuery.isError) {
    return (
      <Card className="mt-6">
        <ErrorState error={dashboardQuery.error}
          title="Your agent dashboard could not load"
          description={getErrorMessage(dashboardQuery.error)}
          onRetry={() => void dashboardQuery.refetch()}
        />
      </Card>
    );
  }

  return (
    <>
      {data && !data.benefits.pricingEnabled ? (
        <Alert variant="warning" title="Agent pricing is paused" className="mt-6">
          Agent pricing is switched off platform-wide right now, so purchases are charged at standard prices.
        </Alert>
      ) : null}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Today's sales"
          value={data ? formatNaira(data.today.volumeMinor) : '—'}
          hint={data ? `${data.today.count} completed` : undefined}
          icon={TrendingUp}
          tone="brand"
          loading={loading}
        />
        <StatCard
          label="Last 7 days"
          value={data ? formatNaira(data.week.volumeMinor) : '—'}
          hint={data ? `${data.week.count} completed` : undefined}
          icon={CalendarDays}
          tone="info"
          loading={loading}
        />
        <StatCard
          label="Last 30 days"
          value={data ? formatNaira(data.month.volumeMinor) : '—'}
          hint={data ? `${data.month.count} completed${data.pendingCount ? ` · ${data.pendingCount} in progress` : ''}` : undefined}
          icon={ReceiptText}
          tone="warning"
          loading={loading}
        />
        <StatCard
          label="Saved with agent pricing"
          value={data ? formatNaira(data.month.savingsMinor) : '—'}
          hint={data ? `Last 30 days · ${formatNaira(data.lifetime.savingsMinor)} all time` : undefined}
          icon={PiggyBank}
          tone="success"
          loading={loading}
        />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader title="Sales volume" description="Completed sales per day, last 30 days" />
          {loading ? <Skeleton className="mx-5 mb-5 h-56" /> : data ? <SalesChart daily={data.daily} /> : null}
        </Card>

        <div className="space-y-5">
          <Card className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-subtle">Wallet balance</p>
            <p className="mt-2 font-display text-3xl font-semibold tracking-tight text-ink">
              {loading ? '—' : formatNaira(data?.wallet.balanceMinor ?? 0)}
            </p>
            <p className="mt-1 text-xs text-muted">Keep your wallet funded so you never miss a sale.</p>
            <Button className="mt-4" size="sm" onClick={openWalletFunding} leftIcon={<Plus className="h-3.5 w-3.5" />}>
              Fund wallet
            </Button>
          </Card>
          <Card>
            <CardHeader title="Sell now" description="Agent prices apply automatically" />
            <div className="grid grid-cols-2 gap-2 px-5 pb-5">
              {quickSales.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="flex items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-xs font-semibold text-ink transition hover:border-brand-500/40 hover:bg-surface"
                >
                  <item.icon className="h-4 w-4 text-brand-600 dark:text-brand-300" aria-hidden="true" />
                  {item.label}
                </Link>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Sales by service" description="Last 30 days" />
          {loading ? <Skeleton className="mx-5 mb-5 h-40" /> : data ? <ServiceBreakdown byService={data.byService} /> : null}
        </Card>

        <Card>
          <CardHeader
            title="Recent sales"
            description="Your latest orders"
            action={
              <Link to="/dashboard/transactions" className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
                All
              </Link>
            }
          />
          {loading ? (
            <div className="space-y-3 px-5 pb-5">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-12 w-full" />
              ))}
            </div>
          ) : data?.recent.length ? (
            <ul className="divide-y divide-line">
              {data.recent.map((sale) => (
                <li key={sale.reference}>
                  <Link
                    to={`/dashboard/transactions/${sale.reference}`}
                    className="flex items-center gap-3 px-5 py-3 transition hover:bg-surface"
                  >
                    <ServiceIcon service={sale.service} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-ink">
                        {sale.planName ?? serviceLabel(sale.service)}
                        {sale.recipient.phone ? ` · ${sale.recipient.phone}` : ''}
                      </p>
                      <p className="mt-0.5 text-[10px] text-subtle">{formatRelative(sale.createdAt)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-semibold text-ink">{formatNaira(sale.payableMinor)}</p>
                      {sale.agentPriced && sale.discountMinor > 0 ? (
                        <p className="text-[10px] font-semibold text-success">saved {formatNaira(sale.discountMinor)}</p>
                      ) : (
                        <StatusBadge status={sale.status} className="mt-1" />
                      )}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={ReceiptText}
              title="No sales yet"
              description="Your first sale will appear here."
              action={
                <Link to="/dashboard/data" className={buttonStyles('primary', 'sm')}>
                  Sell data
                </Link>
              }
            />
          )}
        </Card>
      </div>

      <div className="mt-5">
        <PriceListCard />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function AgentPage() {
  const overviewQuery = useAgentOverview();
  const overview = overviewQuery.data;
  const approved = overview?.status === 'APPROVED';

  return (
    <>
      <Helmet>
        <title>{approved ? 'Agent dashboard' : 'Become an agent'} — SubPlug</title>
      </Helmet>

      <PageHeader
        eyebrow="Agent"
        title={
          approved ? (
            <span className="flex flex-wrap items-center gap-2">
              Agent dashboard
              <Badge tone="success">Approved agent</Badge>
            </span>
          ) : (
            'Become an agent'
          )
        }
        description={
          approved
            ? 'Your sales, savings and agent price list in one place.'
            : 'Resell airtime, data and bill payments at agent prices.'
        }
      />

      {overviewQuery.isLoading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-28 w-full" />
          ))}
        </div>
      ) : overviewQuery.isError || !overview ? (
        <Card className="mt-6">
          <ErrorState error={overviewQuery.error} title="Agent details could not load" onRetry={() => void overviewQuery.refetch()} />
        </Card>
      ) : !overview.eligible ? (
        <Card className="mt-6">
          <EmptyState
            icon={Store}
            title="Agent accounts are for customers"
            description="Staff accounts cannot become agents. Review agent applications from the operations console."
            action={
              <Link to="/admin/agents" className={buttonStyles('outline', 'sm')}>
                Open agent reviews
              </Link>
            }
          />
        </Card>
      ) : overview.status === 'APPROVED' ? (
        <DashboardView />
      ) : overview.status === 'PENDING' ? (
        <PendingView overview={overview} />
      ) : overview.status === 'SUSPENDED' ? (
        <SuspendedView overview={overview} />
      ) : (
        <ApplyView overview={overview} />
      )}
    </>
  );
}
