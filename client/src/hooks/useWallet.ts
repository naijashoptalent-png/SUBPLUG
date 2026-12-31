import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getData, postData } from '@/lib/api';
import { queryKeys } from '@/lib/queryClient';
import type {
  Funding,
  FundingInit,
  LedgerEntry,
  ManualFundingSettings,
  Pagination,
  VirtualAccount,
  BillstackAccount,
  WalletOverview,
} from '@/types';

export function useWallet() {
  return useQuery({
    queryKey: queryKeys.wallet,
    queryFn: () => getData<WalletOverview>('/wallet'),
    staleTime: 15_000,
  });
}

export function useVirtualAccount() {
  return useQuery({
    queryKey: queryKeys.virtualAccount,
    queryFn: () => getData<VirtualAccount | null>('/wallet/virtual-account'),
  });
}

export function useBillstackAccount(enabled = true) {
  return useQuery({
    queryKey: queryKeys.billstackAccount,
    queryFn: () => getData<BillstackAccount | null>('/wallet/billstack-account'),
    enabled,
  });
}

export function useCreateBillstackAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (nin?: string) => postData<BillstackAccount>('/wallet/billstack-account', nin ? { nin } : {}),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.billstackAccount }),
  });
}

export function useManualFundingSettings() {
  return useQuery({
    queryKey: queryKeys.manualFundingSettings,
    queryFn: () => getData<ManualFundingSettings>('/wallet/manual-funding'),
    staleTime: 60_000,
  });
}

export function useCreateVirtualAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (nin: string) => postData<VirtualAccount>('/wallet/virtual-account', { nin }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.virtualAccount }),
  });
}

export function useLedger(params: {
  page: number;
  limit?: number;
  type?: string;
  direction?: 'CREDIT' | 'DEBIT';
}) {
  return useQuery({
    queryKey: queryKeys.ledger(params),
    queryFn: () =>
      getData<{ entries: LedgerEntry[]; pagination: Pagination }>('/wallet/ledger', {
        page: params.page,
        limit: params.limit ?? 20,
        ...(params.type ? { type: params.type } : {}),
        ...(params.direction ? { direction: params.direction } : {}),
      }),
    placeholderData: keepPreviousData,
  });
}

export function useFundings(page: number, limit = 10) {
  return useQuery({
    queryKey: queryKeys.fundings(page),
    queryFn: () =>
      getData<{ fundings: Funding[]; pagination: Pagination }>('/wallet/fundings', { page, limit }),
    placeholderData: keepPreviousData,
  });
}

export function useFunding(reference: string | undefined) {
  return useQuery({
    queryKey: queryKeys.funding(reference ?? ''),
    queryFn: () => getData<Funding>(`/wallet/funding/${reference}`),
    enabled: Boolean(reference),
    refetchInterval: (query) => {
      const funding = query.state.data;
      if (funding?.status !== 'PENDING') return false;
      // A manual transfer waits for a person, not a gateway; poll gently.
      return funding.gateway === 'manual' ? 30_000 : 4000;
    },
  });
}

export function useInitializeFunding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { amountMinor: number; idempotencyKey: string; gateway?: string }) =>
      postData<FundingInit>(
        '/wallet/fund',
        { amountMinor: input.amountMinor, ...(input.gateway ? { gateway: input.gateway } : {}) },
        {
          'Idempotency-Key': input.idempotencyKey,
        }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.wallet });
      void queryClient.invalidateQueries({ queryKey: ['wallet', 'fundings'] });
      void queryClient.invalidateQueries({ queryKey: ['purchases', 'history'] });
    },
  });
}

export function useCreateManualFunding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      amountMinor: number;
      senderName: string;
      senderBank: string;
      transferReference: string;
      idempotencyKey: string;
    }) =>
      postData<{ reference: string; amountMinor: number; status: Funding['status']; duplicate: boolean }>(
        '/wallet/manual-funding',
        {
          amountMinor: input.amountMinor,
          senderName: input.senderName,
          senderBank: input.senderBank,
          transferReference: input.transferReference,
        },
        { 'Idempotency-Key': input.idempotencyKey }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.wallet });
      void queryClient.invalidateQueries({ queryKey: ['wallet', 'fundings'] });
      void queryClient.invalidateQueries({ queryKey: ['purchases', 'history'] });
    },
  });
}

export function useVerifyFunding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (reference: string) =>
      postData<{ status: string; reference: string; alreadyProcessed?: boolean; message?: string }>(
        `/wallet/funding/${reference}/verify`
      ),
    onSuccess: (_data, reference) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.funding(reference) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.wallet });
      void queryClient.invalidateQueries({ queryKey: ['wallet', 'fundings'] });
      void queryClient.invalidateQueries({ queryKey: ['purchases', 'history'] });
    },
  });
}

export function useSimulateFunding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { reference: string; outcome: 'success' | 'failed' }) =>
      postData<{ status: string; reference: string; amountMinor?: number; alreadyProcessed?: boolean }>(
        `/wallet/funding/${input.reference}/simulate`,
        { outcome: input.outcome }
      ),
    onSuccess: (_data, input) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.funding(input.reference) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.wallet });
      void queryClient.invalidateQueries({ queryKey: ['wallet', 'fundings'] });
      void queryClient.invalidateQueries({ queryKey: ['purchases', 'history'] });
    },
  });
}
