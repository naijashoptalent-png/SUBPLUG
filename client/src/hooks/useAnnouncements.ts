import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getData, postData } from '@/lib/api';
import type {
  ActiveBanner,
  AdminReferral,
  AdminReferrer,
  Announcement,
  AnnouncementAudience,
  AnnouncementTone,
  Pagination,
  ReferralProgrammeSummary,
  ReferralStatus,
} from '@/types';

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

export function useActiveBanners(enabled: boolean) {
  return useQuery({
    queryKey: ['announcements', 'active'],
    queryFn: () => getData<ActiveBanner[]>('/announcements/active'),
    enabled,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
}

export function useAdminAnnouncements(page: number) {
  return useQuery({
    queryKey: ['admin', 'announcements', page],
    queryFn: () =>
      getData<{
        announcements: Announcement[];
        audienceSizes: Record<AnnouncementAudience, number>;
        pagination: Pagination;
      }>('/admin/announcements', { page, limit: 15 }),
    placeholderData: keepPreviousData,
    // Email delivery progresses in the background; keep the counters live.
    refetchInterval: (query) =>
      query.state.data?.announcements.some((a) => a.email.status === 'QUEUED' || a.email.status === 'SENDING')
        ? 10_000
        : false,
  });
}

export interface AnnouncementInput {
  title: string;
  body: string;
  audience: AnnouncementAudience;
  tone: AnnouncementTone;
  link?: string;
  linkLabel?: string;
  sendInApp: boolean;
  showBanner: boolean;
  bannerEndsAt?: string;
  sendEmail: boolean;
}

export function useCreateAnnouncement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AnnouncementInput) => postData<Announcement>('/admin/announcements', input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'announcements'] });
      void queryClient.invalidateQueries({ queryKey: ['announcements'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useEndAnnouncement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => postData<Announcement>(`/admin/announcements/${id}/end`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'announcements'] });
      void queryClient.invalidateQueries({ queryKey: ['announcements'] });
    },
  });
}

// ---------------------------------------------------------------------------
// Admin referral views
// ---------------------------------------------------------------------------

export function useReferralSummary() {
  return useQuery({
    queryKey: ['admin', 'referrals', 'summary'],
    queryFn: () => getData<ReferralProgrammeSummary>('/admin/referrals/summary'),
  });
}

export function useAdminReferrers(params: { page: number; search?: string }) {
  const query = { page: params.page, limit: 20, ...(params.search?.trim() ? { search: params.search.trim() } : {}) };
  return useQuery({
    queryKey: ['admin', 'referrals', 'referrers', query],
    queryFn: () =>
      getData<{ referrers: AdminReferrer[]; pagination: Pagination }>('/admin/referrals/referrers', query),
    placeholderData: keepPreviousData,
  });
}

export function useAdminReferrals(params: {
  page: number;
  status?: ReferralStatus | '';
  search?: string;
  referrerId?: string;
}) {
  const query = {
    page: params.page,
    limit: 20,
    ...(params.status ? { status: params.status } : {}),
    ...(params.search?.trim() ? { search: params.search.trim() } : {}),
    ...(params.referrerId ? { referrerId: params.referrerId } : {}),
  };
  return useQuery({
    queryKey: ['admin', 'referrals', 'list', query],
    queryFn: () => getData<{ referrals: AdminReferral[]; pagination: Pagination }>('/admin/referrals', query),
    placeholderData: keepPreviousData,
  });
}
