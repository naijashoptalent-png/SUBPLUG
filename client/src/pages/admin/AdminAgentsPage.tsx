import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Clock3, Download, Eye, Search, ShieldOff, Store, TrendingUp } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Alert } from '@/components/ui/Alert';
import { StatCard } from '@/components/ui/StatCard';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Dialog } from '@/components/ui/Dialog';
import { DescriptionList } from '@/components/ui/DescriptionList';
import { Textarea } from '@/components/ui/Field';
import { Pagination } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States';
import { useAdminAgents, useReviewAgent, type AgentReviewAction } from '@/hooks/useAgent';
import { useAuth } from '@/hooks/useAuth';
import { formatDateTime, formatNaira, formatRelative } from '@/lib/format';
import { getErrorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import type { AdminAgent, AgentStatus } from '@/types';

const tabs: Array<{ value: AgentStatus | ''; label: string }> = [
  { value: 'APPROVED', label: 'Active agents' },
  { value: 'PENDING', label: 'Applications' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: '', label: 'Everyone' },
];

function csvCell(value: string | number | null | undefined) {
  const text = value === null || value === undefined ? '' : String(value);
  // Quote everything; neutralise spreadsheet formulas in user-entered text.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

function exportAgents(agents: AdminAgent[], label: string) {
  const header = ['Business', 'Full name', 'Email', 'Phone', 'Location', 'Status', 'Approved', 'Applied', 'Sales (30 days)', 'Volume (30 days, NGN)'];
  const rows = agents.map((a) => [
    a.application?.businessName,
    a.fullName,
    a.email,
    a.application?.businessPhone ?? a.phone,
    a.application?.location,
    a.application?.status,
    a.application?.approvedAt ? formatDateTime(a.application.approvedAt) : '',
    a.application?.appliedAt ? formatDateTime(a.application.appliedAt) : '',
    a.last30Days.count,
    (a.last30Days.volumeMinor / 100).toFixed(2),
  ]);
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `subplug-agents-${label.toLowerCase().replace(/\s+/g, '-')}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

const statusTone: Record<AgentStatus, BadgeTone> = {
  NONE: 'neutral',
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  SUSPENDED: 'danger',
};

const actionCopy: Record<AgentReviewAction, { label: string; confirm: string; needsReason: boolean; done: string }> = {
  APPROVE: { label: 'Approve', confirm: 'Approve agent', needsReason: false, done: 'Agent approved' },
  REJECT: { label: 'Reject', confirm: 'Reject application', needsReason: true, done: 'Application rejected' },
  SUSPEND: { label: 'Suspend', confirm: 'Suspend agent', needsReason: true, done: 'Agent suspended' },
  REINSTATE: { label: 'Reinstate', confirm: 'Reinstate agent', needsReason: false, done: 'Agent reinstated' },
};

function actionsFor(status: AgentStatus | undefined): AgentReviewAction[] {
  if (status === 'PENDING') return ['APPROVE', 'REJECT'];
  if (status === 'APPROVED') return ['SUSPEND'];
  if (status === 'SUSPENDED') return ['REINSTATE'];
  return [];
}

export function AdminAgentsPage() {
  const { isAdmin } = useAuth();
  const [status, setStatus] = useState<AgentStatus | ''>('APPROVED');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AdminAgent | null>(null);
  const [pending, setPending] = useState<{ agent: AdminAgent; action: AgentReviewAction } | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);

  const agentsQuery = useAdminAgents({ page, limit: 20, status, search });
  const review = useReviewAgent();
  const counts = agentsQuery.data?.counts ?? {};

  const startAction = (agent: AdminAgent, action: AgentReviewAction) => {
    setReason('');
    setReasonError(null);
    setPending({ agent, action });
  };

  const confirmAction = async () => {
    if (!pending) return;
    const copy = actionCopy[pending.action];
    if (copy.needsReason && reason.trim().length < 3) {
      setReasonError('Give a short reason. The customer will see it.');
      return;
    }
    try {
      await review.mutateAsync({ id: pending.agent.id, action: pending.action, reason });
      toast.success(copy.done);
      setPending(null);
      setSelected(null);
    } catch (error) {
      setReasonError(getErrorMessage(error));
    }
  };

  const renderActions = (agent: AdminAgent, size: 'sm' | 'md' = 'sm') =>
    isAdmin
      ? actionsFor(agent.application?.status).map((action) => (
          <Button
            key={action}
            size={size}
            variant={action === 'APPROVE' || action === 'REINSTATE' ? 'primary' : 'outline'}
            onClick={() => startAction(agent, action)}
          >
            {actionCopy[action].label}
          </Button>
        ))
      : null;

  return (
    <>
      <Helmet>
        <title>Agents — SubPlug operations</title>
      </Helmet>

      <PageHeader
        eyebrow="Operations"
        title="Agents"
        description="Every reseller agent on the platform, their applications and their sales. Approved agents pay agent prices automatically; suspending one returns them to standard prices immediately."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Download className="h-3.5 w-3.5" />}
              disabled={!agentsQuery.data?.agents.length}
              onClick={() =>
                exportAgents(agentsQuery.data?.agents ?? [], tabs.find((t) => t.value === status)?.label ?? 'agents')
              }
            >
              Export CSV
            </Button>
            {isAdmin ? (
              <Link to="/admin/settings#agent-pricing" className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
                Agent pricing settings
              </Link>
            ) : null}
          </>
        }
      />

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Active agents"
          value={(counts.APPROVED ?? 0).toLocaleString()}
          icon={Store}
          tone="success"
          loading={agentsQuery.isLoading}
        />
        <StatCard
          label="Applications waiting"
          value={(counts.PENDING ?? 0).toLocaleString()}
          hint={counts.PENDING ? 'Open the Applications tab to review' : 'Nothing to review'}
          icon={Clock3}
          tone="warning"
          loading={agentsQuery.isLoading}
        />
        <StatCard
          label="Suspended"
          value={(counts.SUSPENDED ?? 0).toLocaleString()}
          hint={`${(counts.REJECTED ?? 0).toLocaleString()} rejected`}
          icon={ShieldOff}
          tone="info"
          loading={agentsQuery.isLoading}
        />
        <StatCard
          label="Agent sales, 30 days"
          value={formatNaira(agentsQuery.data?.network.volumeLast30DaysMinor ?? 0)}
          hint={`${(agentsQuery.data?.network.salesLast30Days ?? 0).toLocaleString()} completed orders by active agents`}
          icon={TrendingUp}
          tone="brand"
          loading={agentsQuery.isLoading}
        />
      </div>

      {status !== 'PENDING' && counts.PENDING ? (
        <Alert variant="warning" className="mt-4" title={`${counts.PENDING} agent application${counts.PENDING === 1 ? '' : 's'} waiting`}>
          <button
            type="button"
            className="font-semibold underline underline-offset-2"
            onClick={() => {
              setStatus('PENDING');
              setPage(1);
            }}
          >
            Review applications
          </button>
        </Alert>
      ) : null}

      <Card className="mt-6 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="Agent status">
            {tabs.map((tab) => (
              <button
                key={tab.label}
                type="button"
                role="tab"
                aria-selected={status === tab.value}
                onClick={() => {
                  setStatus(tab.value);
                  setPage(1);
                }}
                className={cn(
                  'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                  status === tab.value ? 'bg-raised text-ink shadow-sm' : 'text-muted hover:text-ink'
                )}
              >
                {tab.label}
                {tab.value && counts[tab.value] ? (
                  <span
                    className={cn(
                      'rounded-full px-1.5 text-[10px]',
                      tab.value === 'PENDING' ? 'bg-warning/15 text-warning' : 'bg-line text-muted'
                    )}
                  >
                    {counts[tab.value]}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
          <div className="relative w-full lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search agents"
              placeholder="Name, email, phone or business"
              className="field py-2.5 pl-10 text-sm"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>

        {agentsQuery.isLoading && !agentsQuery.data ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-14 w-full" />
            ))}
          </div>
        ) : agentsQuery.isError ? (
          <ErrorState error={agentsQuery.error} title="Agents could not load" onRetry={() => void agentsQuery.refetch()} />
        ) : agentsQuery.data?.agents.length ? (
          <>
            <div className="table-wrap">
              <table className="table-base">
                <thead>
                  <tr>
                    <th scope="col">Business</th>
                    <th scope="col">Applicant</th>
                    <th scope="col">Expected sales</th>
                    <th scope="col">Last 30 days</th>
                    <th scope="col">Status</th>
                    <th scope="col">{status === 'APPROVED' ? 'Agent since' : 'Applied'}</th>
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {agentsQuery.data.agents.map((agent) => (
                    <tr key={agent.id}>
                      <td>
                        <p className="text-xs font-semibold text-ink">{agent.application?.businessName ?? '—'}</p>
                        <p className="mt-0.5 text-[11px] text-muted">{agent.application?.location ?? '—'}</p>
                      </td>
                      <td>
                        <Link
                          to={`/admin/users/${agent.id}`}
                          className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-300"
                        >
                          {agent.fullName}
                        </Link>
                        <p className="mt-0.5 text-[11px] text-muted">{agent.email}</p>
                      </td>
                      <td className="text-xs text-muted">{agent.application?.expectedMonthlyVolumeLabel ?? '—'}</td>
                      <td>
                        <p className="text-xs font-semibold text-ink">{formatNaira(agent.last30Days.volumeMinor)}</p>
                        <p className="text-[10px] text-subtle">{agent.last30Days.count} sales</p>
                      </td>
                      <td>
                        {agent.application ? (
                          <Badge tone={statusTone[agent.application.status]}>{agent.application.status.toLowerCase()}</Badge>
                        ) : null}
                        {agent.accountStatus !== 'ACTIVE' ? (
                          <p className="mt-1 text-[10px] text-danger">Account {agent.accountStatus.toLowerCase()}</p>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap text-xs text-muted">
                        {status === 'APPROVED' && agent.application?.approvedAt
                          ? formatRelative(agent.application.approvedAt)
                          : agent.application?.appliedAt
                            ? formatRelative(agent.application.appliedAt)
                            : '—'}
                      </td>
                      <td>
                        <div className="flex items-center justify-end gap-1.5">
                          {renderActions(agent)}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setSelected(agent)}
                            leftIcon={<Eye className="h-3.5 w-3.5" />}
                          >
                            Details
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination pagination={agentsQuery.data.pagination} onPageChange={setPage} />
          </>
        ) : (
          <EmptyState
            icon={Store}
            title={
              search
                ? 'No agents match'
                : status === 'PENDING'
                  ? 'No applications waiting'
                  : status === 'APPROVED'
                    ? 'No active agents yet'
                    : 'Nobody here yet'
            }
            description={
              search
                ? 'Try another status tab or search term.'
                : status === 'APPROVED'
                  ? 'Customers apply from their dashboard (Become an agent). Approve them under Applications.'
                  : 'New agent applications appear here automatically.'
            }
          />
        )}
      </Card>

      {!isAdmin ? (
        <p className="mt-4 text-[11px] text-subtle">Only an administrator can approve, reject or suspend agents.</p>
      ) : null}

      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected?.application?.businessName ?? 'Agent application'}
        description={selected ? `${selected.fullName} · ${selected.email}` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setSelected(null)}>
              Close
            </Button>
            {selected ? renderActions(selected, 'md') : null}
          </>
        }
      >
        {selected?.application ? (
          <div className="space-y-4">
            <DescriptionList
              columns={2}
              items={[
                { label: 'Status', value: <Badge tone={statusTone[selected.application.status]}>{selected.application.status.toLowerCase()}</Badge> },
                { label: 'Business phone', value: selected.application.businessPhone ?? '—' },
                { label: 'Account phone', value: selected.phone },
                { label: 'Location', value: selected.application.location ?? '—' },
                { label: 'Expected sales', value: selected.application.expectedMonthlyVolumeLabel ?? '—' },
                { label: 'Last 30 days', value: `${formatNaira(selected.last30Days.volumeMinor)} · ${selected.last30Days.count} sales` },
                { label: 'Applied', value: selected.application.appliedAt ? formatDateTime(selected.application.appliedAt) : '—' },
                { label: 'Reviewed', value: selected.application.reviewedAt ? formatDateTime(selected.application.reviewedAt) : '—' },
              ]}
            />
            {selected.application.note ? (
              <div className="rounded-2xl border border-line bg-surface px-4 py-3 text-sm">
                <p className="text-xs font-semibold text-muted">Applicant note</p>
                <p className="mt-1 whitespace-pre-line text-ink">{selected.application.note}</p>
              </div>
            ) : null}
            {selected.application.decisionReason ? (
              <div className="rounded-2xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
                <p className="font-semibold">Last decision reason</p>
                <p className="mt-0.5">{selected.application.decisionReason}</p>
              </div>
            ) : null}
            <Link
              to={`/admin/users/${selected.id}`}
              className="inline-flex text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300"
            >
              Open customer account
            </Link>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={Boolean(pending)}
        onOpenChange={(open) => {
          if (!open && !review.isPending) setPending(null);
        }}
        title={pending ? `${actionCopy[pending.action].confirm}?` : ''}
        description={
          pending
            ? `${pending.agent.application?.businessName ?? pending.agent.fullName} will be notified of this decision.`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setPending(null)} disabled={review.isPending}>
              Cancel
            </Button>
            <Button
              variant={pending?.action === 'APPROVE' || pending?.action === 'REINSTATE' ? 'primary' : 'danger'}
              onClick={() => void confirmAction()}
              isLoading={review.isPending}
            >
              {pending ? actionCopy[pending.action].confirm : 'Confirm'}
            </Button>
          </>
        }
      >
        {pending ? (
          <div className="space-y-3 text-sm text-muted">
            {pending.action === 'APPROVE' ? (
              <p>Agent prices will apply to this customer's purchases straight away.</p>
            ) : pending.action === 'SUSPEND' ? (
              <p>This customer will pay standard prices again until reinstated. Their account and wallet are not affected.</p>
            ) : pending.action === 'REINSTATE' ? (
              <p>Agent prices will apply to this customer's purchases again.</p>
            ) : (
              <p>The applicant can correct their details and apply again.</p>
            )}
            {actionCopy[pending.action].needsReason ? (
              <Textarea
                label="Reason (shown to the customer)"
                rows={3}
                maxLength={300}
                value={reason}
                error={reasonError ?? undefined}
                onChange={(event) => {
                  setReason(event.target.value);
                  setReasonError(null);
                }}
              />
            ) : reasonError ? (
              <p className="text-xs font-medium text-danger">{reasonError}</p>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </>
  );
}
