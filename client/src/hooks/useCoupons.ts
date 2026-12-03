import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getData, patchData, postData } from '@/lib/api';
import { queryKeys } from '@/lib/queryClient';
import type {
  BulkOrder,
  BulkOrderSummary,
  Coupon,
  CouponPreview,
  CouponRedemption,
  Pagination,
  ServiceType,
} from '@/types';

// ---------------------------------------------------------------------------
// Customer: coupon check at checkout
// ---------------------------------------------------------------------------

export function useCheckCoupon() {
  return useMutation({
    mutationFn: (input: { code: string; service: ServiceType; amountMinor: number }) =>
      postData<CouponPreview>('/purchases/coupons/check', input),
  });
}

// ---------------------------------------------------------------------------
// Admin: coupons
// ---------------------------------------------------------------------------

export interface CouponFormInput {
  code?: string;
  description?: string;
  discountType: 'PERCENT' | 'FIXED';
  discountValue: number;
  maxDiscountMinor?: number | null;
  minOrderMinor?: number;
  services?: ServiceType[];
  maxRedemptions?: number | null;
  perUserLimit?: number;
  startsAt?: string | null;
  expiresAt?: string | null;
  active?: boolean;
}

export function useAdminCoupons(params: { page: number; search?: string }) {
  const query = { page: params.page, limit: 20, ...(params.search?.trim() ? { search: params.search.trim() } : {}) };
  return useQuery({
    queryKey: ['admin', 'coupons', query],
    queryFn: () =>
      getData<{
        coupons: Coupon[];
        totals: { coupons: number; active: number; redemptions: number; discountGivenMinor: number };
        pagination: Pagination;
      }>('/admin/coupons', query),
    placeholderData: keepPreviousData,
  });
}

export function useSaveCoupon() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: CouponFormInput & { id?: string }) =>
      id ? patchData<Coupon>(`/admin/coupons/${id}`, input) : postData<Coupon>('/admin/coupons', input),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin', 'coupons'] }),
  });
}

export function useCouponRedemptions(couponId: string | null, page: number) {
  return useQuery({
    queryKey: ['admin', 'coupons', 'redemptions', couponId, page],
    queryFn: () =>
      getData<{ redemptions: CouponRedemption[]; pagination: Pagination }>(`/admin/coupons/${couponId}/redemptions`, {
        page,
        limit: 10,
      }),
    enabled: Boolean(couponId),
    placeholderData: keepPreviousData,
  });
}

// ---------------------------------------------------------------------------
// Customer: bulk purchase
// ---------------------------------------------------------------------------

export function useCreateBulkOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      service: 'AIRTIME' | 'DATA';
      network: string;
      providerPlanId?: string;
      amountMinor?: number;
      phones: string[];
      idempotencyKey: string;
    }) => {
      const { idempotencyKey, ...body } = input;
      return postData<BulkOrder>('/purchases/bulk', body, { 'Idempotency-Key': idempotencyKey });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['purchases', 'bulk'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.wallet });
    },
  });
}

export function useBulkOrder(reference: string | null) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ['purchases', 'bulk', 'detail', reference],
    queryFn: async () => {
      const order = await getData<BulkOrder>(`/purchases/bulk/${reference}`);
      // Wallet and history change as each number is processed.
      void queryClient.invalidateQueries({ queryKey: queryKeys.wallet });
      return order;
    },
    enabled: Boolean(reference),
    refetchInterval: (query) => {
      const order = query.state.data;
      if (!order) return 3000;
      return order.status !== 'COMPLETED' || order.counts.inProgress > 0 ? 3000 : false;
    },
  });
}

export function useBulkOrders(page: number) {
  return useQuery({
    queryKey: ['purchases', 'bulk', 'list', page],
    queryFn: () =>
      getData<{ orders: BulkOrderSummary[]; pagination: Pagination }>('/purchases/bulk', { page, limit: 10 }),
    placeholderData: keepPreviousData,
  });
}
