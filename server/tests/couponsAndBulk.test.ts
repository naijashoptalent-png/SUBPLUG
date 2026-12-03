import type { Request } from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Coupon, CouponRedemption, LedgerEntry, Transaction, Wallet } from '../src/models';
import { setVtuProviderForTests } from '../src/providers';
import { MockVtuProvider } from '../src/providers/mockVtuProvider';
import { checkCoupon, createCoupon, listRedemptions } from '../src/services/couponService';
import { purchaseAirtime } from '../src/services/purchaseService';
import { quoteAirtime } from '../src/services/catalogueService';
import { creditWallet } from '../src/services/walletService';
import { createBulkOrder, getBulkOrder, processBulkOrder } from '../src/services/bulkService';
import { BulkOrder } from '../src/models';
import { createUser, uniqueReference } from './helpers';

const fakeReq = { ip: '127.0.0.1', get: () => 'vitest' } as unknown as Request;

async function fundedUser(amountMinor = 100_000) {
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
  return { id: String(user._id), name: 'Admin', role: 'ADMIN' };
}

function buyAirtime(userId: string, couponCode?: string, phone = '08012345678', amountMinor = 10_000) {
  return purchaseAirtime(
    { userId, role: 'CUSTOMER' },
    { network: 'MTN', phone, amountMinor, idempotencyKey: uniqueReference('air'), couponCode }
  );
}

beforeEach(() => setVtuProviderForTests(new MockVtuProvider()));
afterEach(() => setVtuProviderForTests(null));

describe('checkout coupons', () => {
  it('applies a percentage discount with a cap and records the redemption', async () => {
    await createCoupon(
      await admin(),
      { code: 'save10', discountType: 'PERCENT', discountValue: 10, maxDiscountMinor: 500, services: ['AIRTIME'] },
      fakeReq
    );
    const user = await fundedUser();
    const before = await balanceOf(user._id);

    const preview = await checkCoupon({ userId: String(user._id), code: 'SAVE10', service: 'AIRTIME', orderMinor: 10_000 });
    expect(preview).toMatchObject({ code: 'SAVE10', discountMinor: 500 }); // 10% of ₦100 = ₦10, capped at ₦5

    const { payableMinor: quotedPayable } = await quoteAirtime('MTN', 10_000);
    const order = await buyAirtime(String(user._id), 'save10');
    expect(order.status).toBe('SUCCESSFUL');
    expect(order.payableMinor).toBe(quotedPayable - 500);
    expect(await balanceOf(user._id)).toBe(before - order.payableMinor);

    const coupon = await Coupon.findOne({ code: 'SAVE10' }).lean();
    expect(coupon).toMatchObject({ redeemedCount: 1, discountGivenMinor: 500 });
    const { redemptions } = await listRedemptions(String(coupon!._id), { page: 1, limit: 10 });
    expect(redemptions[0]).toMatchObject({ status: 'APPLIED', transaction: { reference: order.reference } });
  });

  it('enforces the per-customer limit and the total limit', async () => {
    await createCoupon(
      await admin(),
      { code: 'ONCE', discountType: 'FIXED', discountValue: 1_000, perUserLimit: 1, maxRedemptions: 2 },
      fakeReq
    );
    const first = await fundedUser();
    const second = await fundedUser();
    const third = await fundedUser();

    await buyAirtime(String(first._id), 'ONCE');
    await expect(buyAirtime(String(first._id), 'ONCE')).rejects.toMatchObject({ code: 'COUPON_ALREADY_USED' });
    await buyAirtime(String(second._id), 'ONCE');
    await expect(buyAirtime(String(third._id), 'ONCE')).rejects.toMatchObject({ code: 'COUPON_EXHAUSTED' });
    // A rejected coupon never charges the wallet.
    expect(await balanceOf(third._id)).toBe(100_000);
  });

  it('cannot be overrun by simultaneous checkouts', async () => {
    await createCoupon(await admin(), { code: 'RACE', discountType: 'FIXED', discountValue: 1_000, perUserLimit: 1 }, fakeReq);
    const user = await fundedUser();
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => buyAirtime(String(user._id), 'RACE')));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await CouponRedemption.countDocuments({ status: 'APPLIED' })).toBe(1);
  });

  it('gives the coupon back when the purchase fails and is refunded', async () => {
    await createCoupon(await admin(), { code: 'BACK', discountType: 'FIXED', discountValue: 1_000 }, fakeReq);
    const user = await fundedUser();
    const failed = await buyAirtime(String(user._id), 'BACK', '08012340000'); // sandbox: definitive failure
    expect(failed.status).toBe('REFUNDED');
    expect(await balanceOf(user._id)).toBe(100_000);
    expect((await Coupon.findOne({ code: 'BACK' }).lean())?.redeemedCount).toBe(0);

    const retry = await buyAirtime(String(user._id), 'BACK');
    expect(retry.status).toBe('SUCCESSFUL');
  });

  it('rejects expired, wrong-service and below-minimum use', async () => {
    const actor = await admin();
    await createCoupon(actor, { code: 'OLD', discountType: 'FIXED', discountValue: 500, expiresAt: new Date(Date.now() - 1000).toISOString() }, fakeReq);
    await createCoupon(actor, { code: 'DATAONLY', discountType: 'FIXED', discountValue: 500, services: ['DATA'] }, fakeReq);
    await createCoupon(actor, { code: 'BIG', discountType: 'FIXED', discountValue: 500, minOrderMinor: 50_000 }, fakeReq);
    const user = await fundedUser();
    await expect(buyAirtime(String(user._id), 'OLD')).rejects.toMatchObject({ code: 'COUPON_EXPIRED' });
    await expect(buyAirtime(String(user._id), 'DATAONLY')).rejects.toMatchObject({ code: 'COUPON_WRONG_SERVICE' });
    await expect(buyAirtime(String(user._id), 'BIG')).rejects.toMatchObject({ code: 'COUPON_MIN_ORDER' });
    await expect(createCoupon(actor, { code: 'old', discountType: 'FIXED', discountValue: 1 }, fakeReq)).rejects.toMatchObject({
      code: 'COUPON_CODE_EXISTS',
    });
  });
});

describe('bulk purchases', () => {
  it('places one order per number, dedupes, and reports live outcomes', async () => {
    const user = await fundedUser(100_000);
    const order = await createBulkOrder(
      { userId: String(user._id), role: 'CUSTOMER' },
      {
        service: 'AIRTIME',
        network: 'MTN',
        amountMinor: 10_000,
        phones: ['08012345678', '+2348012345678', '08098765432', '08012340000'],
        idempotencyKey: uniqueReference('bulk'),
      }
    );
    expect(order.counts.total).toBe(3); // duplicate removed
    await processBulkOrder();

    const result = await getBulkOrder(String(user._id), order.reference);
    expect(result.status).toBe('COMPLETED');
    expect(result.counts).toMatchObject({ total: 3, successful: 2, failed: 1, waiting: 0 });
    // The failed number was refunded, so only two orders were paid for.
    expect(result.chargedMinor).toBe(result.unitPriceMinor * 2);
    expect(await balanceOf(user._id)).toBe(100_000 - result.unitPriceMinor * 2);
  });

  it('refuses an order the wallet cannot cover and never double-charges on re-run', async () => {
    const poor = await fundedUser(15_000);
    await expect(
      createBulkOrder(
        { userId: String(poor._id), role: 'CUSTOMER' },
        { service: 'AIRTIME', network: 'MTN', amountMinor: 10_000, phones: ['08012345678', '08098765432'], idempotencyKey: uniqueReference('bulk') }
      )
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_BALANCE' });

    const user = await fundedUser(100_000);
    const order = await createBulkOrder(
      { userId: String(user._id), role: 'CUSTOMER' },
      { service: 'AIRTIME', network: 'MTN', amountMinor: 10_000, phones: ['08012345678', '08098765432'], idempotencyKey: uniqueReference('bulk') }
    );
    await processBulkOrder();
    // Simulate a crash before completion was recorded, then a second run.
    await BulkOrder.updateOne(
      { reference: order.reference },
      { $set: { status: 'PROCESSING', leaseUntil: null, 'items.0.status': 'QUEUED', 'items.1.status': 'QUEUED' } }
    );
    await processBulkOrder();
    expect(await Transaction.countDocuments({ userId: user._id })).toBe(2);
    expect(await LedgerEntry.countDocuments({ userId: user._id, type: 'PURCHASE_DEBIT' })).toBe(2);
  });

  it('rejects invalid numbers up front', async () => {
    const user = await fundedUser();
    await expect(
      createBulkOrder(
        { userId: String(user._id), role: 'CUSTOMER' },
        { service: 'AIRTIME', network: 'MTN', amountMinor: 10_000, phones: ['08012345678', '12345'], idempotencyKey: uniqueReference('bulk') }
      )
    ).rejects.toMatchObject({ code: 'INVALID_PHONE' });
  });
});
