import type { Request } from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Announcement, LedgerEntry, Notification, Referral, Transaction, User, Wallet } from '../src/models';
import { setVtuProviderForTests } from '../src/providers';
import { MockVtuProvider } from '../src/providers/mockVtuProvider';
import { adminRefundTransaction, purchaseAirtime } from '../src/services/purchaseService';
import { creditWallet, refundTransaction } from '../src/services/walletService';
import { retryFailedRefunds } from '../src/jobs/reconciliationJobs';
import {
  getReferralProgrammeSummary,
  listReferralsAdmin,
  listReferrersAdmin,
  qualifyReferral,
} from '../src/services/referralService';
import {
  createAnnouncement,
  endAnnouncement,
  getActiveBanners,
  processAnnouncementEmails,
} from '../src/services/announcementService';
import { createUser, uniqueReference } from './helpers';

const fakeReq = { ip: '127.0.0.1', get: () => 'vitest' } as unknown as Request;

async function fundedUser(amountMinor = 50_000) {
  const user = await createUser();
  await creditWallet({
    userId: String(user._id),
    amountMinor,
    type: 'FUNDING_CREDIT',
    idempotencyKey: uniqueReference('funding'),
    description: 'Test wallet funding',
  });
  return user;
}

const balanceOf = async (userId: unknown) => (await Wallet.findOne({ userId }).lean())?.balanceMinor ?? 0;

async function admin() {
  const user = await createUser({ role: 'ADMIN' });
  return { userId: String(user._id), role: 'ADMIN', req: fakeReq };
}

function buyAirtime(userId: string, phone: string) {
  return purchaseAirtime(
    { userId, role: 'CUSTOMER' },
    { network: 'MTN', phone, amountMinor: 10_000, idempotencyKey: uniqueReference('air') }
  );
}

beforeEach(() => setVtuProviderForTests(new MockVtuProvider()));
afterEach(() => setVtuProviderForTests(null));

describe('administrator refunds', () => {
  it('refunds an order stuck with an uncertain provider outcome, once, after confirmation', async () => {
    const user = await fundedUser();
    const order = await buyAirtime(String(user._id), '08012342222'); // uncertain in sandbox
    expect(order.status).toBe('REQUIRES_REVIEW');
    const charged = await balanceOf(user._id);
    const actor = await admin();

    await expect(adminRefundTransaction(actor, order.reference, { reason: 'Provider never delivered' })).rejects.toMatchObject({
      code: 'DELIVERY_CONFIRMATION_REQUIRED',
    });

    const refunded = await adminRefundTransaction(actor, order.reference, {
      reason: 'Provider confirmed not delivered',
      confirmNotDelivered: true,
    });
    expect(refunded).toMatchObject({ status: 'REFUNDED', refundedAmountMinor: order.payableMinor });
    expect(await balanceOf(user._id)).toBe(charged + order.payableMinor);

    await expect(
      adminRefundTransaction(actor, order.reference, { reason: 'Again please', confirmNotDelivered: true })
    ).rejects.toMatchObject({ code: 'ALREADY_REFUNDED' });
    expect(await LedgerEntry.countDocuments({ userId: user._id, type: 'REFUND' })).toBe(1);
    expect(await Notification.countDocuments({ userId: user._id, title: 'Refund completed' })).toBe(1);
  });

  it('reverses a successful order that was not delivered and keeps the history honest', async () => {
    const user = await fundedUser();
    const order = await buyAirtime(String(user._id), '08012345678');
    expect(order.status).toBe('SUCCESSFUL');

    const refunded = await adminRefundTransaction(await admin(), order.reference, {
      reason: 'Customer never received airtime',
      confirmNotDelivered: true,
    });
    expect(refunded.status).toBe('REVERSED');
    expect(refunded.refundedAmountMinor).toBe(order.payableMinor);
    expect(await balanceOf(user._id)).toBe(50_000);
  });

  it('refuses to refund an order that never charged the wallet', async () => {
    const user = await createUser();
    const tx = await Transaction.create({
      reference: uniqueReference('TXN'),
      userId: user._id,
      service: 'AIRTIME',
      amountMinor: 10_000,
      payableMinor: 10_000,
      status: 'FAILED',
      provider: 'mock',
      idempotencyKey: uniqueReference('k'),
      requestHash: 'h',
      completedAt: new Date(Date.now() - 5 * 60 * 1000),
    });
    await expect(
      adminRefundTransaction(await admin(), tx.reference, { reason: 'Customer asked', confirmNotDelivered: true })
    ).rejects.toMatchObject({ code: 'NO_WALLET_DEBIT' });
  });

  it('never lets the refund-retry job credit money that was never debited', async () => {
    const user = await createUser();
    await Transaction.create({
      reference: uniqueReference('TXN'),
      userId: user._id,
      service: 'AIRTIME',
      amountMinor: 10_000,
      payableMinor: 10_000,
      status: 'FAILED', // e.g. a stale order failed before it was charged
      provider: 'mock',
      idempotencyKey: uniqueReference('k'),
      requestHash: 'h',
      completedAt: new Date(Date.now() - 5 * 60 * 1000),
    });

    expect(await retryFailedRefunds()).toBe(0);
    expect(await balanceOf(user._id)).toBe(0);
    expect(await LedgerEntry.countDocuments({ userId: user._id })).toBe(0);
    // Settled, so later runs skip it.
    expect(await retryFailedRefunds()).toBe(0);
  });

  it('refunds the recorded debit, not the order total', async () => {
    const user = await fundedUser();
    const order = await buyAirtime(String(user._id), '08012342222');
    await Transaction.updateOne({ reference: order.reference }, { $set: { status: 'FAILED', payableMinor: 999_999 } });
    const tx = await Transaction.findOne({ reference: order.reference });
    const result = await refundTransaction(String(tx!._id), 'test');
    expect(result.refundedMinor).toBe(order.payableMinor);
  });
});

describe('admin referral views', () => {
  it('shows each referrer, the people they introduced, and the exact reward per referral', async () => {
    const referrer = await createUser({ fullName: 'Ada Referrer' });
    const referred = await fundedUser();
    const waiting = await createUser({ fullName: 'Still Waiting' });
    await Referral.create([
      { referrerId: referrer._id, referredUserId: referred._id, code: referrer.referralCode },
      { referrerId: referrer._id, referredUserId: waiting._id, code: referrer.referralCode },
    ]);

    const order = await buyAirtime(String(referred._id), '08012345678');
    const tx = await Transaction.findOne({ reference: order.reference });
    await qualifyReferral(String(referred._id), String(tx!._id), 20_000);

    const { referrers } = await listReferrersAdmin({ page: 1, limit: 20 });
    expect(referrers).toHaveLength(1);
    expect(referrers[0]).toMatchObject({ fullName: 'Ada Referrer', total: 2, rewarded: 1, pending: 1, earnedMinor: 20_000 });

    const { referrals } = await listReferralsAdmin({ page: 1, limit: 20, referrerId: String(referrer._id) });
    const paid = referrals.find((r) => r.status === 'REWARDED')!;
    expect(paid).toMatchObject({
      rewardMinor: 20_000,
      referred: { id: String(referred._id), email: referred.email, phone: referred.phone },
      qualifyingTransaction: { reference: order.reference },
    });
    const pending = referrals.find((r) => r.status === 'PENDING')!;
    expect(pending.referred.fullName).toBe('Still Waiting');
    expect(pending.statusReason).toMatch(/Waiting for a first purchase/);

    const summary = await getReferralProgrammeSummary();
    expect(summary).toMatchObject({ totalReferrals: 2, referrers: 1, rewarded: 1, pending: 1, paidOutMinor: 20_000 });
    expect(summary.ledgerPaidOutMinor).toBe(20_000);

    expect((await listReferralsAdmin({ page: 1, limit: 20, search: 'still waiting' })).referrals).toHaveLength(1);
  });
});

describe('announcements', () => {
  const adminActor = async () => {
    const user = await createUser({ role: 'ADMIN', fullName: 'Ops Admin' });
    return { id: String(user._id), name: 'Ops Admin', role: 'ADMIN' };
  };
  const base = {
    title: 'Scheduled maintenance',
    body: 'Data purchases pause at midnight for 30 minutes.',
    tone: 'WARNING' as const,
    sendInApp: true,
    showBanner: true,
    sendEmail: true,
  };

  it('delivers in-app, banner and email only to the chosen audience', async () => {
    const actor = await adminActor();
    const customer = await createUser();
    const agent = await createUser({ agent: { status: 'APPROVED' } });
    await createUser({ status: 'SUSPENDED' });

    const announcement = await createAnnouncement(actor, { ...base, audience: 'AGENTS', link: '/dashboard/agent' }, fakeReq);
    expect(announcement.inAppRecipients).toBe(1);
    expect(await Notification.countDocuments({ userId: agent._id, title: base.title })).toBe(1);
    expect(await Notification.countDocuments({ userId: customer._id, title: base.title })).toBe(0);

    expect(await getActiveBanners(String(agent._id))).toHaveLength(1);
    expect(await getActiveBanners(String(customer._id))).toHaveLength(0);

    expect((await processAnnouncementEmails()).sent).toBe(1);
    await processAnnouncementEmails(); // finds nobody left and finishes
    const stored = await Announcement.findById(announcement.id).lean();
    expect(stored?.email).toMatchObject({ status: 'DONE', sent: 1, total: 1 });

    await endAnnouncement(actor, announcement.id, fakeReq);
    expect(await getActiveBanners(String(agent._id))).toHaveLength(0);
  });

  it('rejects unsafe links and announcements with no delivery channel', async () => {
    const actor = await adminActor();
    await expect(
      createAnnouncement(actor, { ...base, audience: 'ALL', link: 'javascript:alert(1)' }, fakeReq)
    ).rejects.toMatchObject({ code: 'INVALID_LINK' });
    await expect(
      createAnnouncement(actor, { ...base, audience: 'ALL', sendInApp: false, showBanner: false, sendEmail: false }, fakeReq)
    ).rejects.toMatchObject({ code: 'NO_CHANNEL' });
    expect(await User.countDocuments()).toBeGreaterThan(0);
  });
});
