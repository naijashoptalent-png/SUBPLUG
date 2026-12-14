import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { validate } from '../middleware/validate';
import {
  adminAgentReviewSchema,
  adminAgentsQuerySchema,
  adminAuditQuerySchema,
  adminFundingQuerySchema,
  adminHistoryQuerySchema,
  adminPlanUpdateSchema,
  adminPlansQuerySchema,
  adminReferralsQuerySchema,
  adminReferrersQuerySchema,
  adminRefundSchema,
  announcementSchema,
  couponCreateSchema,
  couponUpdateSchema,
  paginationQuerySchema,
  adminRejectReviewSchema,
  adminSettingsSchema,
  adminSupportReplySchema,
  adminTransactionQuerySchema,
  adminUserStatusSchema,
  adminUsersQuerySchema,
  adminWalletAdjustSchema,
  idParamSchema,
  overviewQuerySchema,
  providerRouteSwitchSchema,
  referenceParamSchema,
  supportQuerySchema,
  ticketParamSchema,
} from '../validators/schemas';
import * as controller from '../controllers/adminController';

const router = Router();
router.use(authenticate, requireRole('SUPPORT', 'ADMIN'));

// Read-only operational views: SUPPORT + ADMIN
router.get('/overview', validate({ query: overviewQuerySchema }), controller.overview);
router.get('/users', validate({ query: adminUsersQuerySchema }), controller.listUsers);
router.get('/users/:id', validate({ params: idParamSchema }), controller.getUser);
router.get('/transactions', validate({ query: adminTransactionQuerySchema }), controller.listTransactions);
router.get('/history', validate({ query: adminHistoryQuerySchema }), controller.listHistory);
router.get('/agents', validate({ query: adminAgentsQuerySchema }), controller.listAgents);
router.get('/referrals/summary', controller.referralSummary);
router.get('/referrals/referrers', validate({ query: adminReferrersQuerySchema }), controller.listReferrers);
router.get('/referrals', validate({ query: adminReferralsQuerySchema }), controller.listReferrals);
router.get('/transactions/:reference', validate({ params: referenceParamSchema }), controller.getTransaction);
router.get('/fundings', validate({ query: adminFundingQuerySchema }), controller.listFundings);
router.get('/plans', validate({ query: adminPlansQuerySchema }), controller.listPlans);
router.get('/providers', controller.listProviders);
router.get('/support/tickets', validate({ query: supportQuerySchema }), controller.listSupportTickets);

// Mutating / sensitive actions: ADMIN only
router.patch('/users/:id/status', requireRole('ADMIN'), validate({ params: idParamSchema, body: adminUserStatusSchema }), controller.setUserStatus);
router.post('/users/:id/unlock', requireRole('ADMIN'), validate({ params: idParamSchema }), controller.unlockUser);
router.post('/users/:id/password-reset-link', requireRole('ADMIN'), validate({ params: idParamSchema }), controller.createPasswordResetLink);
router.post('/wallet/adjust', requireRole('ADMIN'), validate({ body: adminWalletAdjustSchema }), controller.adjustWallet);
router.post('/transactions/:reference/approve', requireRole('ADMIN'), validate({ params: referenceParamSchema }), controller.approveReview);
router.post('/transactions/:reference/reject', requireRole('ADMIN'), validate({ params: referenceParamSchema, body: adminRejectReviewSchema }), controller.rejectReview);
router.post('/transactions/:reference/refund', requireRole('ADMIN'), validate({ params: referenceParamSchema, body: adminRefundSchema }), controller.refundTransaction);
router.post('/transactions/:reference/check-status', requireRole('ADMIN'), validate({ params: referenceParamSchema }), controller.checkTransactionStatus);
router.post('/fundings/:reference/recheck', requireRole('ADMIN'), validate({ params: referenceParamSchema }), controller.recheckFunding);
router.post('/fundings/:reference/approve-manual', requireRole('ADMIN'), validate({ params: referenceParamSchema }), controller.approveManualFunding);
router.get('/funding-options', requireRole('ADMIN'), controller.fundingOptions);
router.get('/coupons', requireRole('ADMIN'), validate({ query: adminReferrersQuerySchema }), controller.listCoupons);
router.post('/coupons', requireRole('ADMIN'), validate({ body: couponCreateSchema }), controller.createCoupon);
router.patch('/coupons/:id', requireRole('ADMIN'), validate({ params: idParamSchema, body: couponUpdateSchema }), controller.updateCoupon);
router.get('/coupons/:id/redemptions', requireRole('ADMIN'), validate({ params: idParamSchema, query: paginationQuerySchema }), controller.listCouponRedemptions);
router.get('/announcements', requireRole('ADMIN'), validate({ query: paginationQuerySchema }), controller.listAnnouncements);
router.post('/announcements', requireRole('ADMIN'), validate({ body: announcementSchema }), controller.createAnnouncement);
router.post('/announcements/:id/end', requireRole('ADMIN'), validate({ params: idParamSchema }), controller.endAnnouncement);
router.post('/agents/:id/review', requireRole('ADMIN'), validate({ params: idParamSchema, body: adminAgentReviewSchema }), controller.reviewAgent);
router.post('/plans/sync', requireRole('ADMIN'), controller.syncCatalogue);
router.patch('/plans/:id', requireRole('ADMIN'), validate({ params: idParamSchema, body: adminPlanUpdateSchema }), controller.updatePlan);
router.get('/settings', requireRole('ADMIN'), controller.getSettings);
router.patch('/settings', requireRole('ADMIN'), validate({ body: adminSettingsSchema }), controller.saveSetting);
router.get('/audit-logs', requireRole('ADMIN'), validate({ query: adminAuditQuerySchema }), controller.listAuditLogs);
router.post('/providers/routing', requireRole('ADMIN'), validate({ body: providerRouteSwitchSchema }), controller.switchProviderRoute);
router.post('/providers/check', requireRole('ADMIN'), controller.checkProviders);
router.get('/reconciliation', requireRole('ADMIN'), controller.reconciliation);

router.get('/support/tickets/:id', requireRole('ADMIN', 'SUPPORT'), validate({ params: ticketParamSchema }), controller.getSupportTicket);
router.post(
  '/support/tickets/:id/reply',
  requireRole('ADMIN', 'SUPPORT'),
  validate({ params: ticketParamSchema, body: adminSupportReplySchema }),
  controller.replySupportTicket
);

export default router;
