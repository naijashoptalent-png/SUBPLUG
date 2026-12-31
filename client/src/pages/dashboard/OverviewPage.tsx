import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Eye,
  EyeOff,
  Gift,
  LifeBuoy,
  Phone,
  Plus,
  ReceiptText,
  Tv,
  Wifi,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useDashboardSummary, useHistory } from '@/hooks/usePurchases';
import { formatMonthDay, formatNaira, formatNairaCompact, formatPaymentGateway, formatRelative } from '@/lib/format';
import { Card, CardHeader } from '@/components/ui/Card';
import { buttonStyles } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { ServiceIcon } from '@/components/ui/ServiceIcon';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { SandboxNotice } from '@/components/ui/SandboxNotice';
import { DedicatedAccountCard } from '@/components/wallet/DedicatedAccountCard';
import { BillstackAccountCard } from '@/components/wallet/BillstackAccountCard';
import { useOpenWalletFunding } from '@/components/wallet/WalletFundingContext';
import { useBalanceVisibility } from '@/components/wallet/BalanceVisibilityContext';

const quickActions = [
  { to: '/dashboard/airtime', label: 'Airtime', copy: 'Recharge a line', icon: Phone, tile: 'bg-svc-airtime' },
  { to: '/dashboard/data', label: 'Data', copy: 'Buy a bundle', icon: Wifi, tile: 'bg-svc-data' },
  { to: '/dashboard/electricity', label: 'Electricity', copy: 'Get a token', icon: Zap, tile: 'bg-svc-power' },
  { to: '/dashboard/cable', label: 'Cable TV', copy: 'Renew a package', icon: Tv, tile: 'bg-svc-cable' },
];

function todayLabel() {
  return new Intl.DateTimeFormat('en-NG', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
}

export function OverviewPage() {
  const { user } = useAuth();
  const summaryQuery = useDashboardSummary();
  const recentQuery = useHistory({ page: 1, limit: 5 });
  const openWalletFunding = useOpenWalletFunding();
  const { isBalanceHidden, toggleBalanceVisibility } = useBalanceVisibility();
  const summary = summaryQuery.data;
  const monthlySpendMinor = summary?.monthlyActivity.reduce((total, day) => total + day.amountMinor, 0) ?? 0;

  const firstName = user?.fullName.split(' ')[0] ?? 'there';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <Helmet>
        <title>Dashboard — SubPlug</title>
      </Helmet>

      <div className="flex flex-col gap-6">
        <div>
          <p className="kicker">{todayLabel()}</p>
          <h1 className="mt-2 text-[34px] font-semibold leading-[1] tracking-[-0.04em] sm:text-[44px]">
            {greeting}, {firstName}.
          </h1>
        </div>

        <BillstackAccountCard />
        <DedicatedAccountCard />

        <SandboxNotice />

        <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
          {/* Wallet ticket: balance on top, the month's numbers on the stub. */}
          <div className="ticket balance-card rounded-[20px] shadow-lift" style={{ '--notch': 'calc(100% - 93px)' } as CSSProperties}>
            <div className="px-6 pb-6 pt-6 sm:px-8 sm:pt-7">
              <div className="flex items-center justify-between gap-3">
                <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-on-contrast/55">
                  Wallet balance · {summary?.wallet.currency ?? 'NGN'}
                </p>
                <button
                  type="button"
                  onClick={toggleBalanceVisibility}
                  className="grid h-9 w-9 place-items-center rounded-full border border-on-contrast/15 text-on-contrast/70 transition hover:bg-on-contrast/10 hover:text-on-contrast"
                  aria-label={isBalanceHidden ? 'Show wallet balance' : 'Hide wallet balance'}
                >
                  {isBalanceHidden ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>

              {summaryQuery.isLoading ? (
                <div className="mt-5 h-14 w-56 animate-pulse rounded-lg bg-on-contrast/10" />
              ) : (
                <p className="money mt-4 text-[44px] font-semibold leading-none sm:text-[58px]">
                  {isBalanceHidden ? '₦ ••••••' : formatNaira(summary?.wallet.balanceMinor ?? 0)}
                </p>
              )}
              <p className="mt-3 text-sm text-on-contrast/60">
                {summary?.wallet.status === 'ACTIVE' || !summary ? 'Ready to spend' : `Wallet status: ${summary.wallet.status}`}
                {summary?.provider.isSandbox ? ' · test mode, nothing is really delivered' : ''}
              </p>

              <div className="mt-7 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={openWalletFunding}
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-volt px-6 text-[15px] font-semibold text-[#17200f] shadow-[inset_0_-2px_0_rgb(0_0_0/0.12)] transition hover:bg-volt-deep"
                >
                  <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                  Top up wallet
                </button>
                <Link
                  to="/dashboard/wallet"
                  className="inline-flex h-12 items-center gap-2 rounded-full border border-on-contrast/20 px-5 text-[15px] font-semibold text-on-contrast transition hover:bg-on-contrast/10"
                >
                  Wallet history
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </div>

            <div className="mx-5 border-t-2 border-dashed border-on-contrast/15" aria-hidden="true" />

            <dl className="grid grid-cols-3 gap-3 px-6 pb-6 pt-5 sm:px-8">
              {[
                { label: 'Spent · 30 days', value: summaryQuery.isLoading ? '—' : formatNaira(monthlySpendMinor) },
                { label: 'Successful', value: summaryQuery.isLoading ? '—' : String(summary?.statusCounts.successful ?? 0) },
                { label: 'In progress', value: summaryQuery.isLoading ? '—' : String(summary?.statusCounts.pending ?? 0) },
              ].map((stat) => (
                <div key={stat.label} className="min-w-0">
                  <dt className="truncate font-mono text-[10px] uppercase tracking-[0.06em] text-on-contrast/50">{stat.label}</dt>
                  <dd className="money mt-1.5 truncate text-lg font-semibold sm:text-xl">{stat.value}</dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Pay for… */}
          <div className="flex flex-col">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-xl font-semibold">Pay for</h2>
              <Link to="/dashboard/bulk" className="text-sm font-medium text-muted underline decoration-line decoration-2 underline-offset-4 hover:text-ink hover:decoration-volt-deep">
                Many numbers at once
              </Link>
            </div>
            <div className="grid flex-1 grid-cols-2 gap-3">
              {quickActions.map((action) => (
                <Link
                  key={action.to}
                  to={action.to}
                  className={`group relative flex min-h-[8.5rem] flex-col justify-between overflow-hidden rounded-[16px] p-4 text-[#17200f] ring-1 ring-inset ring-black/10 transition hover:-translate-y-0.5 hover:shadow-soft ${action.tile}`}
                >
                  <span className="flex items-start justify-between">
                    <span className="grid h-10 w-10 place-items-center rounded-full bg-[#17200f]/10">
                      <action.icon className="h-[18px] w-[18px]" strokeWidth={2.25} aria-hidden="true" />
                    </span>
                    <ArrowUpRight className="h-5 w-5 opacity-50 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block text-lg font-semibold leading-tight tracking-[-0.01em]">{action.label}</span>
                    <span className="mt-0.5 block text-[13px] opacity-70">{action.copy}</span>
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </div>

        {summaryQuery.isError ? (
          <Card>
            <ErrorState error={summaryQuery.error}
              title="Your dashboard could not load"
              description="We could not reach the API. Try refreshing."
              onRetry={() => void summaryQuery.refetch()}
            />
          </Card>
        ) : null}

        <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <Card>
            <CardHeader
              title="Spending, last 30 days"
              description="What your successful purchases added up to, day by day"
              action={
                <Link to="/dashboard/transactions" className="text-sm font-medium text-ink underline decoration-volt-deep decoration-2 underline-offset-4">
                  View all
                </Link>
              }
            />
            <div className="h-64 px-2 py-4 sm:px-4">
              {summaryQuery.isLoading ? (
                <div className="flex h-full items-end gap-2 px-4">
                  {[40, 65, 35, 80, 55, 70, 45, 90].map((height, index) => (
                    <Skeleton key={index} className="flex-1" style={{ height: `${height}%` } as CSSProperties} />
                  ))}
                </div>
              ) : summary?.monthlyActivity.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={summary.monthlyActivity} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                    <defs>
                      <linearGradient id="spendGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#c8f051" stopOpacity={0.75} />
                        <stop offset="100%" stopColor="#c8f051" stopOpacity={0.04} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="2 4" stroke="rgb(var(--line))" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={formatMonthDay}
                      tick={{ fontSize: 11, fill: 'rgb(var(--subtle))', fontFamily: 'JetBrains Mono' }}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      tickFormatter={(value: number) => formatNairaCompact(value)}
                      tick={{ fontSize: 11, fill: 'rgb(var(--subtle))', fontFamily: 'JetBrains Mono' }}
                      axisLine={false}
                      tickLine={false}
                      width={62}
                    />
                    <Tooltip
                      formatter={(value) => [formatNaira(Number(value)), 'Spent']}
                      labelFormatter={(label) => formatMonthDay(String(label))}
                      cursor={{ stroke: 'rgb(var(--ink))', strokeDasharray: '3 3', strokeOpacity: 0.4 }}
                      contentStyle={{
                        background: 'rgb(var(--raised))',
                        border: '1px solid rgb(var(--line))',
                        borderRadius: '10px',
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono',
                        color: 'rgb(var(--ink))',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="amountMinor"
                      stroke="rgb(var(--ink))"
                      strokeWidth={2}
                      fill="url(#spendGradient)"
                      dot={false}
                      activeDot={{ r: 4.5, strokeWidth: 2, stroke: 'rgb(var(--raised))', fill: 'rgb(var(--ink))' }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <EmptyState
                  icon={ReceiptText}
                  title="Nothing spent yet"
                  description="Your chart fills up after your first successful purchase."
                  className="h-full py-6"
                  action={
                    <Link to="/dashboard/airtime" className={buttonStyles('outline', 'sm')}>
                      Buy airtime
                    </Link>
                  }
                />
              )}
            </div>
          </Card>

          <Card className="flex flex-col">
            <CardHeader
              title="Recent activity"
              action={
                <Link to="/dashboard/transactions" className="text-sm font-medium text-ink underline decoration-volt-deep decoration-2 underline-offset-4">
                  See all
                </Link>
              }
            />
            {recentQuery.isLoading ? (
              <div className="space-y-3 p-5">
                {Array.from({ length: 4 }).map((_, index) => (
                  <Skeleton key={index} className="h-12 w-full" />
                ))}
              </div>
            ) : recentQuery.data?.items.length ? (
              <ul className="divide-y divide-dashed divide-line">
                {recentQuery.data.items.map((item) =>
                  item.kind === 'FUNDING' ? (
                    <li key={`funding-${item.reference}`}>
                      <Link
                        to={`/wallet/funding/callback?reference=${encodeURIComponent(item.reference)}`}
                        className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-sunken/50 sm:px-6"
                      >
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-ink text-volt ring-1 ring-inset ring-black/10 dark:text-brand-800">
                          <ArrowDownLeft className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-ink">Top-up · {formatPaymentGateway(item.gateway)}</p>
                          <p className="mt-0.5 text-xs text-subtle">{formatRelative(item.createdAt)}</p>
                        </div>
                        <div className="text-right">
                          <p className={`money text-sm font-semibold ${item.status === 'SUCCESSFUL' ? 'text-success' : 'text-muted'}`}>
                            +{formatNaira(item.amountMinor)}
                          </p>
                          {item.status !== 'SUCCESSFUL' ? <StatusBadge status={item.status} className="mt-1" /> : null}
                        </div>
                      </Link>
                    </li>
                  ) : (
                    <li key={item.reference}>
                      <Link
                        to={`/dashboard/transactions/${item.reference}`}
                        className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-sunken/50 sm:px-6"
                      >
                        <ServiceIcon service={item.service} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-ink">
                            {item.plan?.name ?? item.recipient.network ?? item.recipient.disco ?? item.service}
                          </p>
                          <p className="mt-0.5 text-xs text-subtle">{formatRelative(item.createdAt)}</p>
                        </div>
                        <div className="text-right">
                          <p className="money text-sm font-semibold">−{formatNaira(item.payableMinor)}</p>
                          {item.status !== 'SUCCESSFUL' ? <StatusBadge status={item.status} className="mt-1" /> : null}
                        </div>
                      </Link>
                    </li>
                  )
                )}
              </ul>
            ) : (
              <EmptyState
                icon={ReceiptText}
                title="Nothing here yet"
                description="Top up your wallet or buy airtime, and it will show up here."
                action={
                  <div className="flex gap-2">
                    <Link to="/dashboard/airtime" className={buttonStyles('primary', 'sm')}>
                      Buy airtime
                    </Link>
                    <Link to="/dashboard/data" className={buttonStyles('outline', 'sm')}>
                      Buy data
                    </Link>
                  </div>
                }
              />
            )}
          </Card>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Link
            to="/dashboard/referrals"
            className="group flex items-center gap-4 rounded-[16px] border border-dashed border-ink/25 p-5 transition hover:border-ink/50 hover:bg-raised"
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-svc-cable text-[#17200f]">
              <Gift className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Invite a friend, get rewarded</span>
              <span className="mt-0.5 block text-sm text-muted">Share your code. You earn once they make a qualifying purchase.</span>
            </span>
            <ArrowRight className="h-5 w-5 shrink-0 text-subtle transition group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden="true" />
          </Link>
          <Link
            to="/dashboard/support"
            className="group flex items-center gap-4 rounded-[16px] border border-dashed border-ink/25 p-5 transition hover:border-ink/50 hover:bg-raised"
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-svc-data text-[#17200f]">
              <LifeBuoy className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Something not right?</span>
              <span className="mt-0.5 block text-sm text-muted">Open a ticket with the reference and a real person will help.</span>
            </span>
            <ArrowRight className="h-5 w-5 shrink-0 text-subtle transition group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </>
  );
}
