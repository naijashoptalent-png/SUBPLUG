import { createHmac } from 'crypto';
import { Request } from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import { LedgerEntry, PaymentEvent, Transaction, WalletFunding } from '../src/models';
import { reconcileFundings } from '../src/jobs/reconciliationJobs';
import { listHistory } from '../src/services/purchaseService';
import { getPaymentProvider } from '../src/providers/paymentIndex';
import { MockPaymentProvider } from '../src/providers/mockPaymentProvider';
import { getManualFundingSettings, getPublicSettings, updateSetting } from '../src/services/settingsService';
import { approveManualFunding, saveSetting } from '../src/services/adminService';
import {
  assertVirtualAccountOffered,
  isVirtualAccountOffered,
  listOfferedPaymentMethods,
} from '../src/services/fundingOptionsService';
import {
  confirmFunding,
  createManualFundingRequest,
  handlePaymentWebhook,
  initializeFunding,
  reconcilePendingFundings,
  simulateSandboxPayment,
  verifyFundingWithGateway,
} from '../src/services/fundingService';
import { getWallet } from '../src/services/walletService';
import { createUser, uniqueReference } from './helpers';

const fakeReq = {
  ip: '127.0.0.1',
  get: () => 'vitest',
} as unknown as Request;

function mockGateway(): MockPaymentProvider {
  const provider = getPaymentProvider();
  if (!(provider instanceof MockPaymentProvider)) {
    throw new Error('Expected the sandbox payment provider in tests');
  }
  return provider;
}

async function startFunding(userId: string, amountMinor = 25_000) {
  return initializeFunding({
    userId,
    amountMinor,
    idempotencyKey: uniqueReference('fund'),
    req: fakeReq,
  });
}

describe('wallet funding initialization', () => {
  it('creates a pending sandbox funding record and returns a checkout URL', async () => {
    const user = await createUser();
    const result = await startFunding(String(user._id));

    expect(result.status).toBe('PENDING');
    expect(result.duplicate).toBe(false);
    expect(result.isSandbox).toBe(true);
    expect(result.authorizationUrl).toContain('/mock-payment?reference=');
    expect(result.authorizationUrl).toContain(result.reference);

    const stored = await WalletFunding.findOne({ reference: result.reference }).lean();
    expect(stored?.amountMinor).toBe(25_000);
    expect(stored?.isSandbox).toBe(true);
    expect(stored?.gateway).toBe('mock');
    expect(stored?.paidAt).toBeFalsy();
    expect(stored?.creditedAt).toBeFalsy();
  });

  it('replays the same funding request without creating a second record', async () => {
    const user = await createUser();
    const key = uniqueReference('fund-idem');
    const initialize = () =>
      initializeFunding({
        userId: String(user._id),
        amountMinor: 25_000,
        idempotencyKey: key,
        req: fakeReq,
      });

    const first = await initialize();
    const second = await initialize();

    expect(second.duplicate).toBe(true);
    expect(second.reference).toBe(first.reference);
    expect(await WalletFunding.countDocuments({ userId: user._id })).toBe(1);
  });

  it('rejects key reuse for a different funding amount', async () => {
    const user = await createUser();
    const key = uniqueReference('fund-mismatch');
    await initializeFunding({
      userId: String(user._id),
      amountMinor: 25_000,
      idempotencyKey: key,
      req: fakeReq,
    });

    await expect(
      initializeFunding({
        userId: String(user._id),
        amountMinor: 30_000,
        idempotencyKey: key,
        req: fakeReq,
      })
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_MISMATCH' });

    expect(await WalletFunding.countDocuments({ userId: user._id })).toBe(1);
  });

  it('rejects key reuse when the payment gateway changes', async () => {
    const user = await createUser();
    const key = uniqueReference('fund-gateway-mismatch');
    await initializeFunding({
      userId: String(user._id),
      amountMinor: 25_000,
      idempotencyKey: key,
      req: fakeReq,
    });

    await expect(
      initializeFunding({
        userId: String(user._id),
        amountMinor: 25_000,
        gateway: 'paystack',
        idempotencyKey: key,
        req: fakeReq,
      })
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_MISMATCH' });

    expect(await WalletFunding.countDocuments({ userId: user._id })).toBe(1);
  });

  it('refuses a gateway that is not enabled for customers', async () => {
    const user = await createUser();

    await expect(
      initializeFunding({
        userId: String(user._id),
        amountMinor: 25_000,
        gateway: 'paystack',
        idempotencyKey: uniqueReference('fund-gateway'),
        req: fakeReq,
      })
    ).rejects.toMatchObject({ code: 'PAYMENT_GATEWAY_UNAVAILABLE' });

    expect(await WalletFunding.countDocuments({ userId: user._id })).toBe(0);
  });

  it('enforces the configured minimum funding amount', async () => {
    const user = await createUser();

    await expect(startFunding(String(user._id), 9_999)).rejects.toMatchObject({
      code: 'AMOUNT_OUT_OF_RANGE',
    });
    expect(await WalletFunding.countDocuments({ userId: user._id })).toBe(0);
  });
});

describe('funding confirmation', () => {
  it('credits the wallet only after a verified successful sandbox payment', async () => {
    const user = await createUser();
    const funding = await startFunding(String(user._id));

    expect((await getWallet(String(user._id))).balanceMinor).toBe(0);

    expect(mockGateway().markPaid(funding.reference)).toBe(true);
    const result = await simulateSandboxPayment(String(user._id), funding.reference, 'success');

    expect(result.status).toBe('SUCCESSFUL');
    expect((await getWallet(String(user._id))).balanceMinor).toBe(25_000);

    const stored = await WalletFunding.findOne({ reference: funding.reference }).lean();
    expect(stored?.status).toBe('SUCCESSFUL');
    expect(stored?.paidAt).toBeInstanceOf(Date);
    expect(stored?.creditedAt).toBeInstanceOf(Date);

    const replay = await simulateSandboxPayment(String(user._id), funding.reference, 'success');
    expect(replay.status).toBe('SUCCESSFUL');
    expect((await getWallet(String(user._id))).balanceMinor).toBe(25_000);
    expect(await LedgerEntry.countDocuments({ userId: user._id })).toBe(1);
  });

  it('does not credit the wallet for a failed sandbox payment', async () => {
    const user = await createUser();
    const funding = await startFunding(String(user._id));

    expect(mockGateway().markFailed(funding.reference)).toBe(true);
    const result = await simulateSandboxPayment(String(user._id), funding.reference, 'failed');

    expect(result.status).toBe('FAILED');
    expect((await getWallet(String(user._id))).balanceMinor).toBe(0);
    expect(await LedgerEntry.countDocuments({ userId: user._id })).toBe(0);

    const stored = await WalletFunding.findOne({ reference: funding.reference }).lean();
    expect(stored?.status).toBe('FAILED');
    expect(stored?.failureReason).toContain('failed');
  });

  it('quarantines payments whose verified amount or currency does not match', async () => {
    const user = await createUser();
    const reference = uniqueReference('FUND');
    const funding = await WalletFunding.create({
      reference,
      userId: user._id,
      amountMinor: 25_000,
      status: 'PENDING',
      gateway: 'mock',
      idempotencyKey: uniqueReference('funding'),
      requestHash: 'test-hash',
      isSandbox: true,
    });

    const result = await confirmFunding(
      reference,
      {
        outcome: 'SUCCESSFUL',
        amountMinor: 20_000,
        currency: 'NGN',
        gatewayReference: reference,
        paidAt: new Date(),
      },
      'webhook'
    );

    expect(result.status).toBe('REQUIRES_REVIEW');
    expect((await getWallet(String(user._id))).balanceMinor).toBe(0);
    expect(await LedgerEntry.countDocuments({ userId: user._id })).toBe(0);

    const stored = await WalletFunding.findById(funding._id).lean();
    expect(stored?.status).toBe('REQUIRES_REVIEW');
    expect(stored?.reviewReason).toContain('Gateway mismatch');
  });

  it('accepts a matching verified payment and rejects a replay at the ledger level', async () => {
    const user = await createUser();
    const reference = uniqueReference('FUND');
    await WalletFunding.create({
      reference,
      userId: user._id,
      amountMinor: 15_000,
      status: 'PENDING',
      gateway: 'mock',
      idempotencyKey: uniqueReference('funding'),
      requestHash: 'test-hash',
      isSandbox: true,
    });

    const verification = {
      outcome: 'SUCCESSFUL' as const,
      amountMinor: 15_000,
      currency: 'NGN',
      gatewayReference: reference,
      paidAt: new Date(),
    };

    const first = await confirmFunding(reference, verification, 'callback');
    const second = await confirmFunding(reference, verification, 'callback');

    expect(first.status).toBe('SUCCESSFUL');
    expect(first.alreadyProcessed).toBe(false);
    expect(second.status).toBe('SUCCESSFUL');
    expect(second.alreadyProcessed).toBe(true);
    expect((await getWallet(String(user._id))).balanceMinor).toBe(15_000);
    expect(await LedgerEntry.countDocuments({ userId: user._id })).toBe(1);
  });
});

describe('manual bank funding', () => {
  async function enableManualFunding() {
    await updateSetting(
      'manualFunding',
      {
        enabled: true,
        bankName: 'Example Bank',
        accountName: 'SubPlug Limited',
        accountNumber: '0123456789',
      },
      undefined
    );
  }

  it('records submitted transfer details without crediting the wallet', async () => {
    await enableManualFunding();
    const user = await createUser();
    const input = {
      userId: String(user._id),
      amountMinor: 25_000,
      senderName: 'Customer Name',
      senderBank: 'Customer Bank',
      transferReference: 'TRF-123456789',
      idempotencyKey: uniqueReference('manual-fund'),
      req: fakeReq,
    };

    const result = await createManualFundingRequest(input);
    const stored = await WalletFunding.findOne({ reference: result.reference }).lean();

    expect(result).toMatchObject({ status: 'PENDING', duplicate: false });
    expect(stored).toMatchObject({
      gateway: 'manual',
      gatewayReference: 'TRF-123456789',
      gatewayPayload: { senderName: 'Customer Name', senderBank: 'Customer Bank' },
    });
    expect((await getWallet(String(user._id))).balanceMinor).toBe(0);
  });

  it('keeps receiving account details out of public settings', async () => {
    await enableManualFunding();

    const [publicSettings, manualFunding] = await Promise.all([getPublicSettings(), getManualFundingSettings()]);

    expect(publicSettings).not.toHaveProperty('manualFunding');
    expect(manualFunding).toMatchObject({
      enabled: true,
      bankName: 'Example Bank',
      accountName: 'SubPlug Limited',
      accountNumber: '0123456789',
    });
  });

  it('credits a manual transfer only after administrator approval, once', async () => {
    await enableManualFunding();
    const user = await createUser();
    const result = await createManualFundingRequest({
      userId: String(user._id),
      amountMinor: 25_000,
      senderName: 'Customer Name',
      senderBank: 'Customer Bank',
      transferReference: 'TRF-987654321',
      idempotencyKey: uniqueReference('manual-fund'),
      req: fakeReq,
    });

    const actor = { id: String(user._id), name: 'Administrator', role: 'ADMIN' };
    const first = await approveManualFunding(actor, result.reference, fakeReq);
    const second = await approveManualFunding(actor, result.reference, fakeReq);

    expect(first.status).toBe('SUCCESSFUL');
    expect(second).toMatchObject({ status: 'SUCCESSFUL', alreadyProcessed: true });
    expect((await WalletFunding.findOne({ reference: result.reference }).lean())?.gatewayReference).toBe(
      'TRF-987654321'
    );
    expect((await getWallet(String(user._id))).balanceMinor).toBe(25_000);
    expect(await LedgerEntry.countDocuments({ userId: user._id, type: 'FUNDING_CREDIT' })).toBe(1);
  });

  async function submitManualFunding(userId: string, transferReference = uniqueReference('TRF')) {
    return createManualFundingRequest({
      userId,
      amountMinor: 25_000,
      senderName: 'Customer Name',
      senderBank: 'Customer Bank',
      transferReference,
      idempotencyKey: uniqueReference('manual-fund'),
      req: fakeReq,
    });
  }

  it('shows a manual transfer in transaction history before and after approval', async () => {
    await enableManualFunding();
    const user = await createUser();
    const userId = String(user._id);
    const purchase = await Transaction.create({
      reference: uniqueReference('TXN'),
      userId: user._id,
      service: 'AIRTIME',
      amountMinor: 10_000,
      payableMinor: 10_000,
      status: 'SUCCESSFUL',
      provider: 'mock',
      idempotencyKey: uniqueReference('purchase'),
      requestHash: 'test',
      recipient: { phone: '08012345678', network: 'MTN' },
    });
    const funding = await submitManualFunding(userId, 'TRF-HISTORY-1');

    const pending = await listHistory({ ownerId: userId }, { page: 1, limit: 20 });
    expect(pending.pagination.total).toBe(2);
    // Newest first: the funding was submitted after the purchase.
    expect(pending.items.map((item) => [item.kind, item.reference])).toEqual([
      ['FUNDING', funding.reference],
      ['PURCHASE', purchase.reference],
    ]);
    expect(pending.items[0]).toMatchObject({
      kind: 'FUNDING',
      status: 'PENDING',
      gateway: 'manual',
      amountMinor: 25_000,
      transferReference: 'TRF-HISTORY-1',
    });

    await approveManualFunding({ id: userId, name: 'Administrator', role: 'ADMIN' }, funding.reference, fakeReq);
    const approved = await listHistory({ ownerId: userId }, { page: 1, limit: 20, kind: 'FUNDING' });
    expect(approved.items).toHaveLength(1);
    expect(approved.items[0]).toMatchObject({ reference: funding.reference, status: 'SUCCESSFUL' });
  });

  it('filters history by kind, service, status and transfer reference, per user', async () => {
    await enableManualFunding();
    const user = await createUser();
    const other = await createUser();
    const userId = String(user._id);
    await submitManualFunding(userId, 'TRF-FIND-ME');
    await submitManualFunding(String(other._id));

    expect((await listHistory({ ownerId: userId }, { page: 1, limit: 20 })).pagination.total).toBe(1);
    expect((await listHistory({ ownerId: userId }, { page: 1, limit: 20, kind: 'PURCHASE' })).items).toHaveLength(0);
    expect((await listHistory({ ownerId: userId }, { page: 1, limit: 20, service: 'DATA' })).items).toHaveLength(0);
    expect((await listHistory({ ownerId: userId }, { page: 1, limit: 20, status: 'PROCESSING' })).items).toHaveLength(0);
    expect((await listHistory({ ownerId: userId }, { page: 1, limit: 20, status: 'PENDING' })).items).toHaveLength(1);
    expect((await listHistory({ ownerId: userId }, { page: 1, limit: 20, search: 'find-me' })).items).toHaveLength(1);
    expect((await listHistory({ ownerId: userId }, { page: 1, limit: 20, search: 'nothing' })).items).toHaveLength(0);
  });

  it('reports a pending manual transfer on status check instead of failing', async () => {
    await enableManualFunding();
    const user = await createUser();
    const funding = await submitManualFunding(String(user._id));

    await expect(verifyFundingWithGateway(String(user._id), funding.reference)).resolves.toMatchObject({
      status: 'PENDING',
      reference: funding.reference,
    });
  });

  it('leaves manual transfers out of gateway reconciliation', async () => {
    await enableManualFunding();
    const user = await createUser();
    const funding = await submitManualFunding(String(user._id));
    await WalletFunding.collection.updateOne(
      { reference: funding.reference },
      { $set: { createdAt: new Date(Date.now() - 60 * 60 * 1000) } }
    );

    expect(await reconcileFundings()).toEqual({ checked: 0, credited: 0 });
    expect(await reconcilePendingFundings()).toEqual({ checked: 0, credited: 0 });
    expect((await WalletFunding.findOne({ reference: funding.reference }).lean())?.status).toBe('PENDING');
  });
});

describe('payment webhooks', () => {
  async function signedBody(payload: Record<string, unknown>) {
    const body = Buffer.from(JSON.stringify(payload));
    const signature = createHmac('sha512', env.JWT_ACCESS_SECRET).update(body).digest('hex');
    return { body, signature };
  }

  it('rejects webhooks with an invalid signature and does not credit the wallet', async () => {
    const user = await createUser();
    const funding = await startFunding(String(user._id));
    mockGateway().markPaid(funding.reference);

    const { body } = await signedBody({
      event: 'charge.success',
      eventId: uniqueReference('evt'),
      reference: funding.reference,
    });

    await expect(handlePaymentWebhook('mock', body, 'invalid-signature')).rejects.toMatchObject({
      code: 'INVALID_SIGNATURE',
    });

    expect(await PaymentEvent.countDocuments()).toBe(0);
    expect((await getWallet(String(user._id))).balanceMinor).toBe(0);
    expect((await WalletFunding.findOne({ reference: funding.reference }).lean())?.status).toBe(
      'PENDING'
    );
  });

  it('processes a signed charge.success event once and ignores duplicate deliveries', async () => {
    const user = await createUser();
    const funding = await startFunding(String(user._id));
    mockGateway().markPaid(funding.reference);

    const eventId = uniqueReference('evt');
    const { body, signature } = await signedBody({
      event: 'charge.success',
      eventId,
      reference: funding.reference,
    });

    const first = await handlePaymentWebhook('mock', body, signature);
    expect(first.received).toBe(true);
    expect(first).toMatchObject({ result: { status: 'SUCCESSFUL' } });
    expect((await getWallet(String(user._id))).balanceMinor).toBe(25_000);

    const duplicate = await handlePaymentWebhook('mock', body, signature);
    expect(duplicate).toMatchObject({ received: true, duplicate: true });
    expect((await getWallet(String(user._id))).balanceMinor).toBe(25_000);
    expect(await PaymentEvent.countDocuments({ eventId })).toBe(1);
  });

  it('acknowledges but ignores unrelated signed event types', async () => {
    const { body, signature } = await signedBody({
      event: 'transfer.success',
      eventId: uniqueReference('evt'),
      reference: uniqueReference('FUND'),
    });

    const result = await handlePaymentWebhook('mock', body, signature);

    expect(result).toMatchObject({ received: true, ignored: true });
    expect(await PaymentEvent.countDocuments({ eventType: 'transfer.success' })).toBe(1);
  });

  it('does not let one gateway confirm a funding created by another', async () => {
    const user = await createUser();
    const funding = await startFunding(String(user._id));

    const body = Buffer.from(
      JSON.stringify({
        event: 'charge.completed',
        data: { id: uniqueReference('flw'), tx_ref: funding.reference, status: 'successful' },
      })
    );
    const result = await handlePaymentWebhook('flutterwave', body, env.FLUTTERWAVE_WEBHOOK_SECRET_HASH);

    expect(result).toMatchObject({ received: true, ignored: true });
    expect((await getWallet(String(user._id))).balanceMinor).toBe(0);
    expect((await WalletFunding.findOne({ reference: funding.reference }).lean())?.status).toBe('PENDING');

    const event = await PaymentEvent.findOne({ gateway: 'flutterwave' }).lean();
    expect(event?.processingError).toContain('Gateway mismatch');
  });
});

describe('admin-controlled funding options', () => {
  afterEach(async () => {
    // Settings are cached in memory; restore defaults so later tests are unaffected.
    await updateSetting('fundingMethods', { blockedGateways: [], virtualAccountEnabled: true }, undefined);
  });

  it('stops new checkouts on a blocked gateway and hides it from customers', async () => {
    const user = await createUser();
    expect((await listOfferedPaymentMethods()).map((m) => m.key)).toContain('mock');

    await updateSetting('fundingMethods', { blockedGateways: ['mock'] }, undefined);

    expect((await listOfferedPaymentMethods()).map((m) => m.key)).not.toContain('mock');
    await expect(startFunding(String(user._id))).rejects.toMatchObject({ code: 'PAYMENT_METHOD_BLOCKED' });
  });

  it('still credits a payment that was already made before the block', async () => {
    const user = await createUser();
    const funding = await startFunding(String(user._id), 30_000);
    await updateSetting('fundingMethods', { blockedGateways: ['mock'] }, undefined);

    const result = await simulateSandboxPayment(String(user._id), funding.reference, 'success');
    expect(result.status).toBe('SUCCESSFUL');
    expect((await getWallet(String(user._id))).balanceMinor).toBe(30_000);
  });

  it('pauses dedicated virtual accounts', async () => {
    await updateSetting('fundingMethods', { virtualAccountEnabled: false }, undefined);
    expect(await isVirtualAccountOffered()).toBe(false);
    await expect(assertVirtualAccountOffered()).rejects.toMatchObject({ code: 'VIRTUAL_ACCOUNT_UNAVAILABLE' });
  });

  it('rejects unknown gateways when an admin saves the setting', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    await expect(
      saveSetting({ id: String(admin._id), name: 'Admin', role: 'ADMIN' }, 'fundingMethods', { blockedGateways: ['bitcoin'] }, fakeReq)
    ).rejects.toMatchObject({ code: 'INVALID_FUNDING_OPTIONS' });
  });
});
