import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getData, postData } from '@/lib/api';
import { queryKeys } from '@/lib/queryClient';
import type {
  AdminAgent,
  AgentDashboard,
  AgentOverview,
  AgentPriceList,
  AgentStatus,
  AgentVolumeBand,
  Pagination,
} from '@/types';

export const agentKeys = {
  overview: ['agent', 'overview'] as const,
  dashboard: ['agent', 'dashboard'] as const,
  priceList: ['agent', 'price-list'] as const,
  admin: (params: Record<string, unknown>) => ['admin', 'agents', params] as const,
};

export function useAgentOverview() {
  return useQuery({
    queryKey: agentKeys.overview,
    queryFn: () => getData<AgentOverview>('/agent'),
  });
}

export function useAgentDashboard(enabled: boolean) {
  return useQuery({
    queryKey: agentKeys.dashboard,
    queryFn: () => getData<AgentDashboard>('/agent/dashboard'),
    enabled,
    staleTime: 15_000,
  });
}

export function useAgentPriceList(enabled: boolean) {
  return useQuery({
    queryKey: agentKeys.priceList,
    queryFn: () => getData<AgentPriceList>('/agent/price-list'),
    enabled,
    staleTime: 60_000,
  });
}

export interface AgentApplicationInput {
  businessName: string;
  businessPhone?: string;
  location: string;
  expectedMonthlyVolume: AgentVolumeBand;
  note?: string;
  acceptTerms: true;
}

export function useApplyForAgent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AgentApplicationInput) => postData<AgentOverview>('/agent/apply', input),
    onSuccess: (data) => {
      queryClient.setQueryData(agentKeys.overview, data);
      void queryClient.invalidateQueries({ queryKey: queryKeys.me });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useAdminAgents(params: { page: number; limit?: number; status?: AgentStatus | ''; search?: string }) {
  const query = {
    page: params.page,
    limit: params.limit ?? 20,
    ...(params.status ? { status: params.status } : {}),
    ...(params.search?.trim() ? { search: params.search.trim() } : {}),
  };
  return useQuery({
    queryKey: agentKeys.admin(query),
    queryFn: () =>
      getData<{
        agents: AdminAgent[];
        counts: Partial<Record<AgentStatus, number>>;
        network: { salesLast30Days: number; volumeLast30DaysMinor: number };
        pagination: Pagination;
      }>(
        '/admin/agents',
        query
      ),
    placeholderData: keepPreviousData,
    // New applications arrive at any time; keep the review queue current.
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
}

export type AgentReviewAction = 'APPROVE' | 'REJECT' | 'SUSPEND' | 'REINSTATE';

export function useReviewAgent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; action: AgentReviewAction; reason?: string }) =>
      postData<{ id: string; status: AgentStatus }>(`/admin/agents/${input.id}/review`, {
        action: input.action,
        ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'agents'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
  });
}
