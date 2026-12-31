import { useState } from 'react';
import { Building2, Landmark, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Field';
import { CopyButton } from '@/components/ui/CopyButton';
import { useBillstackAccount, useCreateBillstackAccount } from '@/hooks/useWallet';
import { usePublicSettings } from '@/hooks/usePublicSettings';
import { getErrorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';

/**
 * The customer's own bank account number (via BillStack). Money sent to it
 * lands in the SubPlug wallet automatically, any amount, any time.
 */
export function BillstackAccountCard({ className }: { className?: string } = {}) {
  const { settings, isLoading: settingsLoading } = usePublicSettings();
  const offered = settings.environment.billstackEnabled === true;
  const needsNin = settings.environment.billstackNeedsNin === true;
  const accountQuery = useBillstackAccount(offered);
  const createAccount = useCreateBillstackAccount();
  const [nin, setNin] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (settingsLoading || !offered) return null;
  const account = accountQuery.data;
  const ready = account?.status === 'ACTIVE' && Boolean(account.accountNumber);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = nin.trim();
    if (needsNin && !/^[1-9]\d{10}$/.test(value)) {
      setError('Enter your 11-digit NIN.');
      return;
    }
    setError(null);
    try {
      await createAccount.mutateAsync(needsNin ? value : undefined);
      setNin('');
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    }
  };

  return (
    <Card className={cn('relative overflow-hidden border-ink/15 bg-raised', className)}>
      <div className="p-4 sm:px-5 sm:py-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-volt/40 text-ink dark:bg-volt/15 dark:text-volt">
              <Landmark className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-ink">Your SubPlug account number</h2>
              <p className="mt-0.5 text-xs text-muted">Transfer from any bank app. Your wallet tops up by itself.</p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success/10 px-2 py-1 text-[10px] font-semibold text-success">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" /> Automatic
          </span>
        </div>

        <div className="mt-4 border-t border-line/70 pt-4">
          {accountQuery.isLoading ? (
            <div className="h-20 animate-pulse rounded-xl bg-surface" />
          ) : ready && account?.accountNumber ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-raised text-ink shadow-sm">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-subtle">{account.bankName}</p>
                  <p className="mt-0.5 font-mono text-lg font-semibold tracking-[0.08em] text-ink sm:text-xl">{account.accountNumber}</p>
                  {account.accountName ? <p className="mt-0.5 truncate text-xs text-muted">{account.accountName}</p> : null}
                </div>
              </div>
              <CopyButton value={account.accountNumber} label="Copy number" className="self-start sm:self-auto" />
            </div>
          ) : account?.status === 'PENDING' ? (
            <p className="text-sm text-muted">Your account number is being created. Refresh this page in a moment.</p>
          ) : (
            <form
              onSubmit={(event) => void submit(event)}
              className={needsNin ? 'grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-end' : 'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'}
            >
              <p className="text-xs leading-5 text-muted">
                {needsNin
                  ? 'Get a bank account number that is yours alone. The bank needs your NIN once; it is sent securely and never stored by SubPlug.'
                  : 'Get a bank account number that is yours alone. It takes a few seconds and costs nothing.'}
              </p>
              {needsNin ? (
                <Input
                  label="NIN"
                  value={nin}
                  onChange={(event) => setNin(event.target.value.replace(/\D/g, '').slice(0, 11))}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="11-digit NIN"
                  error={error ?? undefined}
                  required
                />
              ) : null}
              <Button type="submit" isLoading={createAccount.isPending} className="shrink-0">
                Get my account number
              </Button>
              {!needsNin && error ? <p className="text-xs font-medium text-danger sm:basis-full">{error}</p> : null}
            </form>
          )}
        </div>
        {ready ? (
          <p className="mt-3 text-[11px] text-muted">
            Send any amount to this account. Your wallet is credited as soon as the bank confirms the transfer, usually within a minute.
          </p>
        ) : null}
      </div>
    </Card>
  );
}
