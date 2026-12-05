import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useSearchParams } from 'react-router-dom';
import { Coins, Gift, Hourglass, Search, Users, X } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Alert } from '@/components/ui/Alert';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { StatCard } from '@/components/ui/StatCard';
import { Pagination } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { serviceLabel } from '@/components/ui/ServiceIcon';
import { useAdminReferrals, useAdminReferrers, useReferralSummary } from '@/hooks/useAnnouncements';
import { formatDate, formatNaira, formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { AdminReferrer, ReferralPerson, ReferralStatus } from '@/types';

const statusTone: Record<ReferralStatus, BadgeTone> = {
  PENDING: 'warning',
  QUALIFIED: 'info',
  REWARDED: 'success',
  REJECTED: 'danger',
};

const statusLabel: Record<ReferralStatus, string> = {
  PENDING: 'Waiting',
  QUALIFIED: 'Qualified',
  REWARDED: 'Rewarded',
  REJECTED: 'Not paid',
};

const statusFilters: Array<{ value: ReferralStatus | ''; label: string }> = [
  { value: '', label: 'All' },
  { value: 'REWARDED', label: 'Rewarded' },
  { value: 'PENDING', label: 'Waiting' },
  { value: 'REJECTED', label: 'Not paid' },
];

function PersonCell({ person, showCode = false }: { person: ReferralPerson; showCode?: boolean }) {
  return (
    <div className="min-w-0">
      <Link
        to={`/admin/users/${person.id}`}
        className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300"
      >
        {person.fullName}
      </Link>
      {person.email ? <p className="mt-0.5 truncate text-[11px] text-muted">{person.email}</p> : null}
      {person.phone ? <p className="text-[11px] text-muted">{person.phone}</p> : null}
      {showCode && person.referralCode ? (
        <p className="mt-0.5 font-mono text-[10px] text-subtle">Code {person.referralCode}</p>
      ) : null}
      {person.accountStatus && person.accountStatus !== 'ACTIVE' ? (
        <p className="text-[10px] font-medium text-danger">Account {person.accountStatus.toLowerCase()}</p>
      ) : null}
    </div>
  );
}

export function AdminReferralsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const referrerId = searchParams.get('referrerId') ?? '';
  const [tab, setTab] = useState<'referrers' | 'referrals'>(referrerId ? 'referrals' : 'referrers');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<ReferralStatus | ''>('');
  const [page, setPage] = useState(1);
  const [focusName, setFocusName] = useState<string | null>(null);

  const summaryQuery = useReferralSummary();
  const referrersQuery = useAdminReferrers({ page, search: tab === 'referrers' ? search : undefined });
  const referralsQuery = useAdminReferrals({
    page,
    status,
    search: tab === 'referrals' ? search : undefined,
    referrerId: referrerId || undefined,
  });
  const summary = summaryQuery.data;
  const ledgerMismatch = summary && summary.paidOutMinor !== summary.ledgerPaidOutMinor;

  const switchTab = (next: 'referrers' | 'referrals') => {
    setTab(next);
    setPage(1);
    setSearch('');
  };

  const openReferrer = (referrer: AdminReferrer) => {
    setFocusName(referrer.fullName);
    setSearchParams({ referrerId: referrer.id });
    setStatus('');
    switchTab('referrals');
  };

  const clearReferrer = () => {
    setFocusName(null);
    setSearchParams({});
    setPage(1);
  };

  const focusedReferrer = referralsQuery.data?.referrals[0]?.referrer;

  return (
    <>
      <Helmet>
        <title>Referrals — SubPlug operations</title>
      </Helmet>

      <PageHeader
        eyebrow="Operations"
        title="Referrals"
        description={
          summary
            ? `Who introduced whom, and what each referrer earned. A referral pays ${formatNaira(summary.settings.rewardMinor)} once the new customer completes a purchase of at least ${formatNaira(summary.settings.qualifyingPurchaseMinor)}.`
            : 'Who introduced whom, and what each referrer earned.'
        }
        actions={
          <Link to="/admin/settings" className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
            Referral settings
          </Link>
        }
      />

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total referrals"
          value={summary ? summary.totalReferrals.toLocaleString() : '—'}
          hint={summary ? `From ${summary.referrers.toLocaleString()} referrers` : undefined}
          icon={Users}
          tone="info"
          loading={summaryQuery.isLoading}
        />
        <StatCard
          label="Rewarded"
          value={summary ? summary.rewarded.toLocaleString() : '—'}
          hint="Completed the qualifying purchase"
          icon={Gift}
          tone="success"
          loading={summaryQuery.isLoading}
        />
        <StatCard
          label="Waiting"
          value={summary ? summary.pending.toLocaleString() : '—'}
          hint={summary ? `${summary.rejected.toLocaleString()} not paid` : undefined}
          icon={Hourglass}
          tone="warning"
          loading={summaryQuery.isLoading}
        />
        <StatCard
          label="Total paid out"
          value={summary ? formatNaira(summary.paidOutMinor) : '—'}
          hint="Matches the wallet ledger"
          icon={Coins}
          tone="brand"
          loading={summaryQuery.isLoading}
        />
      </div>

      {ledgerMismatch ? (
        <Alert variant="warning" title="Referral records and the ledger disagree" className="mt-4">
          Referral records show {formatNaira(summary.paidOutMinor)} paid, but the wallet ledger shows{' '}
          {formatNaira(summary.ledgerPaidOutMinor)} in referral rewards. Investigate before paying further rewards.
        </Alert>
      ) : null}

      <Card className="mt-6 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="Referral views">
            {(['referrers', 'referrals'] as const).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => switchTab(key)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                  tab === key ? 'bg-raised text-ink shadow-sm' : 'text-muted hover:text-ink'
                )}
              >
                {key === 'referrers' ? 'Referrers' : 'All referrals'}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {tab === 'referrals' ? (
              <select
                aria-label="Filter by status"
                className="field h-10 w-auto min-w-[130px] py-0 text-xs"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value as ReferralStatus | '');
                  setPage(1);
                }}
              >
                {statusFilters.map((option) => (
                  <option key={option.label} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : null}
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden="true" />
              <input
                type="search"
                aria-label="Search referrals"
                placeholder={tab === 'referrers' ? 'Referrer name, email, phone or code' : 'Either person: name, email, phone'}
                className="field py-2.5 pl-10 text-sm"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>
        </div>

        {tab === 'referrals' && referrerId ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface/60 px-5 py-2.5 text-xs">
            <span className="text-muted">Showing people referred by</span>
            <Badge tone="brand">{focusName ?? focusedReferrer?.fullName ?? 'this referrer'}</Badge>
            <Button variant="ghost" size="sm" onClick={clearReferrer} leftIcon={<X className="h-3.5 w-3.5" />}>
              Show everyone
            </Button>
          </div>
        ) : null}

        {tab === 'referrers' ? (
          referrersQuery.isLoading && !referrersQuery.data ? (
            <div className="space-y-3 p-5">
              {Array.from({ length: 5 }).map((_, index) => (
                <Skeleton key={index} className="h-14 w-full" />
              ))}
            </div>
          ) : referrersQuery.isError ? (
            <ErrorState error={referrersQuery.error} title="Referrers could not load" onRetry={() => void referrersQuery.refetch()} />
          ) : referrersQuery.data?.referrers.length ? (
            <>
              <div className="table-wrap">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th scope="col">Referrer</th>
                      <th scope="col" className="text-right">Referred</th>
                      <th scope="col" className="text-right">Rewarded</th>
                      <th scope="col" className="text-right">Waiting</th>
                      <th scope="col" className="text-right">Earned</th>
                      <th scope="col">Last referral</th>
                      <th scope="col"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {referrersQuery.data.referrers.map((referrer) => (
                      <tr key={referrer.id}>
                        <td>
                          <PersonCell
                            showCode
                            person={{ ...referrer, joinedAt: null }}
                          />
                        </td>
                        <td className="text-right text-sm font-semibold text-ink">{referrer.total}</td>
                        <td className="text-right text-xs text-success">{referrer.rewarded}</td>
                        <td className="text-right text-xs text-muted">{referrer.pending}</td>
                        <td className="text-right text-sm font-semibold text-ink">{formatNaira(referrer.earnedMinor)}</td>
                        <td className="whitespace-nowrap text-xs text-muted">{formatRelative(referrer.lastReferralAt)}</td>
                        <td className="text-right">
                          <Button variant="outline" size="sm" onClick={() => openReferrer(referrer)}>
                            View referrals
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination pagination={referrersQuery.data.pagination} onPageChange={setPage} />
            </>
          ) : (
            <EmptyState
              icon={Gift}
              title={search ? 'No referrers match' : 'No referrals yet'}
              description={search ? 'Try another name, email, phone or code.' : 'Referrers appear here once someone signs up with a referral code.'}
            />
          )
        ) : referralsQuery.isLoading && !referralsQuery.data ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-16 w-full" />
            ))}
          </div>
        ) : referralsQuery.isError ? (
          <ErrorState error={referralsQuery.error} title="Referrals could not load" onRetry={() => void referralsQuery.refetch()} />
        ) : referralsQuery.data?.referrals.length ? (
          <>
            <div className="table-wrap">
              <table className="table-base">
                <thead>
                  <tr>
                    {!referrerId ? <th scope="col">Referrer</th> : null}
                    <th scope="col">Referred person</th>
                    <th scope="col">Joined</th>
                    <th scope="col">Qualifying purchase</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="text-right">Reward earned</th>
                  </tr>
                </thead>
                <tbody>
                  {referralsQuery.data.referrals.map((referral) => (
                    <tr key={referral.id}>
                      {!referrerId ? (
                        <td>
                          <PersonCell person={referral.referrer} />
                        </td>
                      ) : null}
                      <td>
                        <PersonCell person={referral.referred} />
                      </td>
                      <td className="whitespace-nowrap text-xs text-muted">
                        {referral.referred.joinedAt ? formatDate(referral.referred.joinedAt) : formatDate(referral.createdAt)}
                      </td>
                      <td>
                        {referral.qualifyingTransaction ? (
                          <div>
                            <Link
                              to={`/admin/transactions/${referral.qualifyingTransaction.reference}`}
                              className="font-mono text-[10px] text-brand-700 hover:underline dark:text-brand-300"
                            >
                              {referral.qualifyingTransaction.reference}
                            </Link>
                            <p className="mt-0.5 text-[11px] text-muted">
                              {serviceLabel(referral.qualifyingTransaction.service)} ·{' '}
                              {formatNaira(referral.qualifyingTransaction.payableMinor)} ·{' '}
                              {formatDate(referral.qualifyingTransaction.createdAt)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-subtle">Not yet</span>
                        )}
                      </td>
                      <td>
                        <Badge tone={statusTone[referral.status]}>{statusLabel[referral.status]}</Badge>
                        {referral.statusReason ? (
                          <p className="mt-1 max-w-[220px] text-[10px] leading-4 text-muted">{referral.statusReason}</p>
                        ) : null}
                      </td>
                      <td className="text-right">
                        <p className={cn('text-sm font-semibold', referral.status === 'REWARDED' ? 'text-success' : 'text-subtle')}>
                          {referral.status === 'REWARDED' ? formatNaira(referral.rewardMinor) : '—'}
                        </p>
                        {referral.rewardedAt ? (
                          <p className="text-[10px] text-subtle">paid {formatDate(referral.rewardedAt)}</p>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination pagination={referralsQuery.data.pagination} onPageChange={setPage} />
          </>
        ) : (
          <EmptyState
            icon={Users}
            title="No referrals match"
            description={referrerId ? 'This referrer has no referrals with that status.' : 'Try another status or search term.'}
          />
        )}
      </Card>
    </>
  );
}
