import { createHash } from 'crypto';
import { PaymentEvent, User, WalletFunding } from '../models';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { AppError } from '../utils/AppError';
import { generateReference } from '../utils/reference';
import { hashRequestPayload } from '../utils/crypto';
import { sanitizeProviderPayload } from '../utils/redact';
import { formatNaira } from '../utils/money';
import {
  createReservedAccount,
  nairaToMinor,
  splitFullName,
  verifyBillstackSignature,
} from '../providers/billstackProvider';
import { assertBillstackOffered, isBillstackOffered } from './fundingOptionsService';
import { creditWallet } from './walletService';
import { notify } from './notificationService';
import { sendFundingReceipt } from './emailService';
import { writeAudit } from './auditService';

export const BILLSTACK_GATEWAY = 'billstack';

type StoredAccount = {
  status?: 'ACTIVE' | 'PENDING';
  accountNumber?: string;
  accountName?: string;
  bankName?: string;
  createdAt?: Date;
} | null | undefined;

function publicAccount(account: StoredAccount) {
  if (!account) return null;
  return {
    status: account.status,
    accountNumber: account.accountNumber,
    accountName: account.accountName,
    bankName: account.bankName,
    createdAt: account.createdAt,
  };
}

/** Our own stable reference for the customer's BillStack account. */
function accountReference(userId: string) {
  return `SPBS_${userId}`;
}

export function billstackNeedsId() {
  return env.BILLSTACK_BANK === 'PALMPAY';
}

export async function getBillstackAccount(userId: string) {
  const user = await User.findById(userId).select('billstackAccount').lean();
  if (!user) throw AppError.notFound('User not found');
  // While paused by an admin, hide the details so no new transfers are sent.
  // Transfers that still arrive are credited by the webhook as normal.
  if (!(await isBillstackOffered())) return null;
  return publicAccount(user.billstackAccount);
}

export async function createBillstackAccount(userId: string, nin?: string) {
  await assertBillstackOffered();
  if (billstackNeedsId() && !nin) {
    throw AppError.badRequest('Enter your 11-digit NIN to create this account.', 'NIN_REQUIRED');
  }

  const user = await User.findById(userId).select('fullName email phone status billstackAccount');
  if (!user) throw AppError.notFound('User not found');
  if (user.status !== 'ACTIVE') throw AppError.forbidden('Account is not active', 'ACCOUNT_INACTIVE');
  if (user.billstackAccount?.status === 'ACTIVE') return publicAccount(user.billstackAccount);

  // Claim creation first so two taps (or two tabs) cannot reserve two accounts.
  const claimed = await User.findOneAndUpdate(
    { _id: userId, billstackAccount: { $exists: false } },
    { $set: { billstackAccount: { status: 'PENDING', createdAt: new Date() } } },
    { new: true }
  );
  if (!claimed) {
    const current = await User.findById(userId).select('billstackAccount').lean();
    if (current?.billstackAccount?.status === 'ACTIVE') return publicAccount(current.billstackAccount);
    throw AppError.conflict('Your account number is already being created. Refresh in a moment.', 'BILLSTACK_ACCOUNT_PENDING');
  }

  const reference = accountReference(String(user._id));
  try {
    const { firstName, lastName } = splitFullName(user.fullName);
    const account = await createReservedAccount({
      reference,
      email: user.email,
      phone: user.phone,
      firstName,
      lastName,
      bank: env.BILLSTACK_BANK,
      ...(billstackNeedsId() && nin ? { idType: 'nin' as const, idNumber: nin } : {}),
    });
    const updated = await User.findByIdAndUpdate(
      userId,
      {
        $set: {
          billstackAccount: {
            status: 'ACTIVE',
            accountNumber: account.accountNumber,
            accountName: account.accountName,
            bankName: account.bankName,
            bankId: account.bankId,
            reference,
            providerReference: account.providerReference,
            createdAt: new Date(),
          },
        },
      },
      { new: true }
    ).select('billstackAccount');
    await writeAudit({
      actorId: userId,
      action: 'BILLSTACK_ACCOUNT_CREATED',
      entityType: 'User',
      entityId: userId,
      metadata: { bank: account.bankId },
    });
    return publicAccount(updated?.billstackAccount);
  } catch (error) {
    await User.updateOne({ _id: userId, 'billstackAccount.status': 'PENDING' }, { $unset: { billstackAccount: 1 } });
    throw error;
  }
}

interface BillstackNotification {
  event?: string;
  data?: {
    type?: string;
    reference?: string;
    merchant_reference?: string;
    wiaxy_ref?: string;
    transaction_ref?: string;
    amount?: string | number;
    created_at?: string;
    account?: { account_number?: string; account_name?: string; bank_name?: string };
    payer?: { account_number?: string; first_name?: string; last_name?: string };
  };
}

export interface BillstackWebhookHeaders {
  signature256?: string;
  timestamp?: string;
  legacySignature?: string;
  /** Names (not values) of every header received, for diagnosing failures. */
  headerNames?: string[];
}

/** Thrown for problems BillStack should retry (e.g. the database is down). */
export class RetryableWebhookError extends Error {}

/**
 * Credits a customer's wallet for a transfer into their BillStack account.
 * BillStack has no "verify transaction" API, so the signed notification is
 * the proof of payment. Its transaction reference makes crediting idempotent:
 * repeated deliveries of the same transfer credit the wallet once.
 */
export async function handleBillstackWebhook(rawBody: Buffer, headers: BillstackWebhookHeaders) {
  const signature = verifyBillstackSignature(rawBody, headers);
  if (!signature.valid) {
    // Which headers arrived (never their values), so support can see why it failed.
    const sent = {
      signature256: Boolean(headers.signature256),
      timestamp: headers.timestamp ?? null,
      legacySignature: Boolean(headers.legacySignature),
      headerNames: headers.headerNames ?? [],
    };
    logger.error({ reason: signature.reason, sent }, 'BillStack webhook refused');
    await writeAudit({
      action: 'WEBHOOK_SIGNATURE_INVALID',
      entityType: 'PaymentEvent',
      entityId: 'billstack',
      metadata: { gateway: BILLSTACK_GATEWAY, reason: signature.reason, sent },
    });
    throw AppError.unauthorized('Invalid webhook signature', 'INVALID_SIGNATURE');
  }

  let payload: BillstackNotification;
  try {
    payload = JSON.parse(rawBody.toString('utf8')) as BillstackNotification;
  } catch {
    throw AppError.badRequest('Webhook body is not JSON', 'INVALID_WEBHOOK_BODY');
  }
  const data = payload.data ?? {};
  const transferId = String(data.transaction_ref || data.wiaxy_ref || '').trim();
  const eventId = transferId || `body:${createHash('sha256').update(rawBody).digest('hex')}`;
  const accountNumber = String(data.account?.account_number ?? '').trim();

  let event;
  try {
    event = await PaymentEvent.create({
      gateway: BILLSTACK_GATEWAY,
      eventId,
      eventType: String(payload.event ?? 'UNKNOWN'),
      reference: String(data.merchant_reference || data.reference || accountNumber || 'unknown'),
      signatureVerified: true,
      payload: sanitizeProviderPayload(payload) as Record<string, unknown>,
      processed: false,
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      // Already seen. If the first attempt credited, this is a harmless repeat;
      // if it failed part-way, crediting below is still idempotent.
      const previous = await PaymentEvent.findOne({ gateway: BILLSTACK_GATEWAY, eventId }).lean();
      if (previous?.processed) return { duplicate: true };
      event = previous;
    } else {
      throw new RetryableWebhookError('Could not record webhook');
    }
  }
  if (!event) throw new RetryableWebhookError('Could not record webhook');

  const finish = (processingError: string | null, processed = true) =>
    PaymentEvent.updateOne(
      { _id: event._id },
      { $set: { processed, processedAt: processed ? new Date() : null, processingError } }
    );

  if (payload.event !== 'PAYMENT_NOTIFICATION' || (data.type && data.type !== 'RESERVED_ACCOUNT_TRANSACTION')) {
    await finish('Ignored event type');
    return { ignored: true };
  }
  if (!transferId) {
    await finish('Missing transaction reference: needs manual review', false);
    logger.error({ eventId }, 'BillStack payment without a transaction reference');
    return { review: true };
  }

  // Match on the account number the money went into; fall back to the reference.
  const references = [data.merchant_reference, data.reference].filter((value): value is string => Boolean(value));
  const user =
    (accountNumber ? await User.findOne({ 'billstackAccount.accountNumber': accountNumber }).select('_id email role') : null) ??
    (references.length
      ? await User.findOne({
          $or: [
            { 'billstackAccount.reference': { $in: references } },
            { 'billstackAccount.providerReference': { $in: references } },
          ],
        }).select('_id email role')
      : null);
  if (!user) {
    await finish('No customer owns this account number: needs manual review', false);
    logger.error({ transferId, accountNumber }, 'BillStack payment to an unknown account');
    return { review: true };
  }

  const amountMinor = nairaToMinor(data.amount);
  if (amountMinor === null || amountMinor < 100) {
    await finish(`Unusable amount "${String(data.amount)}": needs manual review`, false);
    logger.error({ transferId, amount: data.amount }, 'BillStack payment with an unusable amount');
    return { review: true };
  }

  const userId = String(user._id);
  const idempotencyKey = `billstack:${transferId}`;
  try {
    let funding = await WalletFunding.findOne({ userId, idempotencyKey });
    if (!funding) {
      try {
        funding = await WalletFunding.create({
          reference: generateReference('FUND'),
          userId,
          amountMinor,
          status: 'PENDING',
          gateway: BILLSTACK_GATEWAY,
          gatewayReference: transferId,
          idempotencyKey,
          requestHash: hashRequestPayload({ transferId, accountNumber, amountMinor }),
          isSandbox: false,
          paidAt: data.created_at && !Number.isNaN(Date.parse(data.created_at)) ? new Date(data.created_at) : new Date(),
          gatewayPayload: sanitizeProviderPayload(payload) as Record<string, unknown>,
        });
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
        funding = await WalletFunding.findOne({ userId, idempotencyKey });
        if (!funding) throw error;
      }
    }
    if (funding.status === 'SUCCESSFUL') {
      await finish(null);
      return { credited: false, duplicate: true };
    }

    try {
      await creditWallet({
        userId,
        amountMinor: funding.amountMinor,
        type: 'FUNDING_CREDIT',
        idempotencyKey,
        description: 'Bank transfer to your BillStack account',
        metadata: { gateway: BILLSTACK_GATEWAY, transferId, accountNumber },
      });
    } catch (error) {
      if (error instanceof AppError && error.statusCode < 500) {
        // e.g. a frozen wallet: the money arrived, so support must resolve it.
        await WalletFunding.updateOne({ _id: funding._id }, { $set: { status: 'REQUIRES_REVIEW', reviewReason: error.message } });
        await finish(`Not credited: ${error.message}`, false);
        return { review: true };
      }
      throw error;
    }

    await WalletFunding.updateOne(
      { _id: funding._id, status: { $ne: 'SUCCESSFUL' } },
      { $set: { status: 'SUCCESSFUL', verifiedAt: new Date(), creditedAt: new Date(), failureReason: null, reviewReason: null } }
    );
    await finish(null);
    await notify({
      userId,
      type: 'FUNDING',
      title: 'Wallet funded',
      body: `${formatNaira(funding.amountMinor)} was added from your bank transfer.`,
      link: '/dashboard/wallet',
    });
    if (env.TRANSACTION_EMAIL_ALERTS) await sendFundingReceipt(user.email, funding.reference, funding.amountMinor);
    await writeAudit({
      actorId: userId,
      actorRole: user.role,
      action: 'FUNDING_CREDITED',
      entityType: 'WalletFunding',
      entityId: funding.reference,
      metadata: { gateway: BILLSTACK_GATEWAY, amountMinor: funding.amountMinor, transferId },
    });
    return { credited: true, amountMinor: funding.amountMinor };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : 'Processing failed';
    await finish(message, false).catch(() => undefined);
    logger.error({ err: error, transferId }, 'BillStack webhook processing failed');
    throw new RetryableWebhookError(message);
  }
}
