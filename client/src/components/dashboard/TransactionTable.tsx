import { Link } from 'react-router-dom';
import { ArrowDownLeft, ChevronRight } from 'lucide-react';
import { ServiceIcon, serviceLabel } from '@/components/ui/ServiceIcon';
import { StatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/States';
import { formatNaira, formatPaymentGateway, formatRelative } from '@/lib/format';
import type { FundingActivity, HistoryItem, Transaction } from '@/types';

type Row = Transaction | HistoryItem;

function isFunding(row: Row): row is FundingActivity {
  return 'kind' in row && row.kind === 'FUNDING';
}

function recipientLabel(transaction: Transaction) {
  const { recipient } = transaction;
  if (transaction.service === 'AIRTIME' || transaction.service === 'DATA') {
    return recipient.phone ?? '—';
  }
  if (transaction.service === 'ELECTRICITY') {
    return recipient.meterNumber ? `Meter ${recipient.meterNumber}` : '—';
  }
  return recipient.smartcardNumber ? `Smartcard ${recipient.smartcardNumber}` : '—';
}

function fundingDetail(funding: FundingActivity) {
  const method = formatPaymentGateway(funding.gateway);
  if (funding.gateway === 'manual' && funding.status === 'PENDING') return `${method} · awaiting confirmation`;
  if (funding.transferReference) return `${method} · ${funding.transferReference}`;
  return method;
}

function OpenLink({ to, label }: { to: string; label: string }) {
  return (
    <Link
      to={to}
      className="inline-grid h-8 w-8 place-items-center rounded-lg text-subtle transition hover:bg-surface hover:text-ink"
      aria-label={label}
    >
      <ChevronRight className="h-4 w-4" aria-hidden="true" />
    </Link>
  );
}

const customerFundingHref = (funding: FundingActivity) =>
  `/wallet/funding/callback?reference=${encodeURIComponent(funding.reference)}`;

function FundingRow({
  funding,
  showUser,
  href,
}: {
  funding: FundingActivity;
  showUser: boolean;
  href: string;
}) {
  const credited = funding.status === 'SUCCESSFUL';
  return (
    <tr className="group">
      <td>
        <div className="flex items-center gap-3">
          <span
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-success/10 text-success"
            title="Wallet funding"
          >
            <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">
              Wallet funding
              {funding.isSandbox ? (
                <span className="ml-1.5 text-[9px] font-bold uppercase tracking-wider text-warning">Test</span>
              ) : null}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-subtle">{funding.reference}</p>
          </div>
        </div>
      </td>
      <td>
        <p className="text-xs font-medium text-ink">Your wallet</p>
        <p className="mt-0.5 max-w-[220px] truncate text-[11px] text-muted">{fundingDetail(funding)}</p>
      </td>
      {showUser ? (
        <td>
          <span className="font-mono text-[10px] text-subtle">{funding.userId ?? '—'}</span>
        </td>
      ) : null}
      <td>
        {/* Only a verified, credited funding has changed the balance. */}
        <p className={credited ? 'text-sm font-semibold text-success' : 'text-sm font-semibold text-muted'}>
          +{formatNaira(funding.amountMinor)}
        </p>
      </td>
      <td>
        <StatusBadge status={funding.status} />
      </td>
      <td>
        <p className="whitespace-nowrap text-xs text-muted">{formatRelative(funding.createdAt)}</p>
      </td>
      <td className="text-right">
        <OpenLink to={href} label={`Open funding ${funding.reference}`} />
      </td>
    </tr>
  );
}

export function TransactionTable({
  transactions,
  linkBase = '/dashboard/transactions',
  showUser = false,
  emptyTitle = 'No transactions yet',
  emptyDescription = 'Purchases will appear here as soon as you make one.',
  fundingHref = customerFundingHref,
}: {
  transactions: Row[];
  linkBase?: string;
  /** Where a wallet-funding row links to; defaults to the customer receipt. */
  fundingHref?: (funding: FundingActivity) => string;
  showUser?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  if (transactions.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <div className="table-wrap">
      <table className="table-base">
        <thead>
          <tr>
            <th scope="col">Transaction</th>
            <th scope="col">Recipient</th>
            {showUser ? <th scope="col">User</th> : null}
            <th scope="col">Amount</th>
            <th scope="col">Status</th>
            <th scope="col">Date</th>
            <th scope="col">
              <span className="sr-only">Open</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((row) =>
            isFunding(row) ? (
              <FundingRow
                key={`funding-${row.reference}`}
                funding={row}
                showUser={showUser}
                href={fundingHref(row)}
              />
            ) : (
              <tr key={row.reference} className="group">
                <td>
                  <div className="flex items-center gap-3">
                    <ServiceIcon service={row.service} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ink">{serviceLabel(row.service)}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-subtle">{row.reference}</p>
                    </div>
                  </div>
                </td>
                <td>
                  <p className="text-xs font-medium text-ink">{recipientLabel(row)}</p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {row.plan?.name ?? row.recipient.network ?? row.recipient.disco ?? '—'}
                  </p>
                </td>
                {showUser ? (
                  <td>
                    <span className="font-mono text-[10px] text-subtle">{row.userId ?? '—'}</span>
                  </td>
                ) : null}
                <td>
                  <p className="text-sm font-semibold text-ink">{formatNaira(row.payableMinor)}</p>
                  {row.feeMinor > 0 ? (
                    <p className="text-[10px] text-subtle">incl. {formatNaira(row.feeMinor)} fee</p>
                  ) : null}
                </td>
                <td>
                  <StatusBadge status={row.status} />
                </td>
                <td>
                  <p className="whitespace-nowrap text-xs text-muted">{formatRelative(row.createdAt)}</p>
                </td>
                <td className="text-right">
                  <OpenLink to={`${linkBase}/${row.reference}`} label={`Open transaction ${row.reference}`} />
                </td>
              </tr>
            )
          )}
        </tbody>
      </table>
    </div>
  );
}
