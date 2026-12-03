import { Request } from 'express';
import { FilterQuery, PipelineStage, Query, Types } from 'mongoose';
import { LedgerEntry, ServicePlan, Transaction, User, WalletFunding } from '../models';
import { IWalletFunding } from '../models/WalletFunding';
import { AppError } from '../utils/AppError';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { hashRequestPayload } from '../utils/crypto';
import { generateReference } from '../utils/reference';
import { formatNaira } from '../utils/money';
import { sanitizeProviderPayload } from '../utils/redact';
import { sanitiseCustomerCopy } from '../utils/customerCopy';
import { paginationMeta } from '../utils/pagination';
import { runInTransaction } from '../utils/transactionRunner';
import { debitWallet, refundTransaction } from './walletService';
import { cleanDataPlanName, quoteAirtime, getEnabledPlan } from './catalogueService';
import { resolvePricing } from './agentService';
import { attachCouponToTransaction, releaseCoupon, reserveCoupon } from './couponService';
import { agentPrice } from './pricingTier';
import { getSetting } from './settingsService';
import { getVtuProvider, getVtuProviderByKey, getVtuProviderForService } from '../providers';
import { ProviderPurchaseResult, ProviderStatusResult, ProviderPurchaseRequest } from '../providers/types';
import { normalizePhone } from './authService';
import { transitionTransaction } from './transactionStateMachine';
import { notify } from './notificationService';
import { sendPurchaseStatus } from './emailService';
import { qualifyReferral } from './referralService';
import { writeAudit } from './auditService';
import { ITransaction } from '../models/Transaction';
import {
  FUNDING_STATUSES,
  HistoryKind,
  HistoryStatus,
  PricingTier,
  TRANSACTION_STATUSES,
  TransactionStatus,
} from '../config/constants';

interface Actor {
  userId: string;
  role: string;
  req?: Request;
}

interface PreparedPurchase {
  service: 'AIRTIME' | 'DATA' | 'ELECTRICITY' | 'CABLE';
  amountMinor: number;
  payableMinor: number;
  feeMinor: number;
  discountMinor: number;
  costMinor: number;
  marginMinor: number;
  providerRequest: ProviderPurchaseRequest;
  recipient: ITransaction['recipient'];
  plan?: ITransaction['plan'];
  fulfillment?: ITransaction['fulfillment'];
  requestHash: string;
  description: string;
  isSandbox: boolean;
  /** Which price list was charged, and what an agent saved against it. */
  pricing: { tier: PricingTier; savingsMinor: number };
}

function selectWithToken<T extends Query<any, any>>(query: T): T {
  return query.select('+fulfillment.token +fulfillment.units') as T;
}

function serialise(transaction: ITransaction, includeAdmin = false) {
  const isSandbox = Boolean((transaction.metadata as Record<string, unknown> | null)?.isSandbox);
  const plan =
    transaction.plan && !includeAdmin && transaction.plan.name
      ? { ...transaction.plan, name: cleanDataPlanName(transaction.plan.name) }
      : transaction.plan;
  const failureReason = includeAdmin
    ? transaction.failureReason
    : isSandbox
      ? sanitiseCustomerCopy(transaction.failureReason)
      : transaction.failureReason
        ? 'The purchase could not be completed. Please contact support with your reference.'
        : null;
  const reviewReason = includeAdmin
    ? transaction.reviewReason
    : transaction.status === 'REQUIRES_REVIEW'
      ? sanitiseCustomerCopy(transaction.reviewReason) ??
        'This purchase is under review. Support will update you.'
      : null;
  return {
    id: String(transaction._id),
    reference: transaction.reference,
    userId: includeAdmin ? String(transaction.userId) : undefined,
    service: transaction.service,
    amountMinor: transaction.amountMinor,
    payableMinor: transaction.payableMinor,
    feeMinor: transaction.feeMinor,
    discountMinor: transaction.discountMinor,
    costMinor: includeAdmin ? transaction.costMinor : undefined,
    marginMinor: includeAdmin ? transaction.marginMinor : undefined,
    currency: transaction.currency,
    status: transaction.status,
    paymentMethod: transaction.paymentMethod,
    // Provider identity, status and reference are operational data. Customers
    // receive only the platform transaction reference.
    provider: includeAdmin ? transaction.provider : undefined,
    providerReference: includeAdmin ? transaction.providerReference : undefined,
    providerStatus: includeAdmin ? transaction.providerStatus ?? null : null,
    providerPayload: includeAdmin ? transaction.providerPayload : undefined,
    // Staff need this to know whether a refund risks a double delivery.
    sentToProvider: includeAdmin ? Boolean(transaction.providerSubmittedAt) : undefined,
    reviewReason,
    recipient: transaction.recipient,
    plan,
    fulfillment: {
      token: transaction.fulfillment?.token ?? null,
      units: transaction.fulfillment?.units ?? null,
      customerName: transaction.fulfillment?.customerName ?? null,
      customerAddress: transaction.fulfillment?.customerAddress ?? null,
    },
    failureReason,
    refundedAt: transaction.refundedAt,
    refundedAmountMinor: transaction.refundedAmountMinor,
    createdAt: transaction.createdAt,
    updatedAt: transaction.updatedAt,
    completedAt: transaction.completedAt,
    // Timeline reasons can contain provider messages. Customers get the state
    // and timestamp only; administrators get the operational note.
    statusHistory: transaction.statusHistory.map((event) => ({
      status: event.status,
      at: event.at,
      ...(includeAdmin && event.reason ? { note: event.reason } : {}),
    })),
    isSandbox,
    metadata: includeAdmin ? transaction.metadata : { isSandbox },
  };
}

function startOfLagosDay(): Date {
  const now = new Date();
  const lagosMillis = now.getTime() + 60 * 60 * 1000;
  const lagos = new Date(lagosMillis);
  lagos.setUTCHours(0, 0, 0, 0);
  return new Date(lagos.getTime() - 60 * 60 * 1000);
}

async function assertDailyLimit(userId: string, additionalMinor: number) {
  const limits = await getSetting('limits');
  const result = await Transaction.aggregate([
    {
      $match: {
        userId: new Types.ObjectId(userId),
        createdAt: { $gte: startOfLagosDay() },
        status: { $in: ['PENDING', 'PROCESSING', 'SUCCESSFUL', 'REQUIRES_REVIEW'] },
      },
    },
    { $group: { _id: null, total: { $sum: '$payableMinor' } } },
  ]);
  const spent = result[0]?.total ?? 0;
  if (spent + additionalMinor > limits.maxDailySpendMinor) {
    throw AppError.forbidden(
      `This purchase would exceed your daily spending limit of ${formatNaira(limits.maxDailySpendMinor)}. Contact support to request a higher limit.`,
      'DAILY_LIMIT_EXCEEDED'
    );
  }
}

async function findExisting(userId: string, idempotencyKey: string, requestHash: string) {
  const existing = await selectWithToken(Transaction.findOne({ userId, idempotencyKey }));
  if (!existing) return null;
  if (existing.requestHash !== requestHash) {
    throw AppError.conflict('Idempotency key was reused with different purchase details', 'IDEMPOTENCY_MISMATCH');
  }
  return { transaction: existing, serialized: serialise(existing) };
}

async function createPurchase(
  actor: Actor,
  draft: PreparedPurchase,
  idempotencyKey: string,
  couponCode?: string
) {
  const existing = await findExisting(actor.userId, idempotencyKey, draft.requestHash);
  if (existing) return { ...existing.serialized, duplicate: true };

  // A coupon is reserved before the wallet is touched and released again if
  // anything below fails, so a failed checkout never burns a customer's use.
  const coupon = couponCode?.trim()
    ? await reserveCoupon({ userId: actor.userId, code: couponCode, service: draft.service, orderMinor: draft.payableMinor })
    : null;
  const prepared: PreparedPurchase = coupon
    ? {
        ...draft,
        payableMinor: draft.payableMinor - coupon.discountMinor,
        discountMinor: draft.discountMinor + coupon.discountMinor,
        marginMinor: draft.marginMinor - coupon.discountMinor,
      }
    : draft;

  let transaction: ITransaction;
  try {
    await assertDailyLimit(actor.userId, prepared.payableMinor);

    const provider = getVtuProviderForService(prepared.service);
    // Fail before the wallet is touched if the routed provider is not certified
    // for live purchases (for example MaskawaSub before contract sign-off).
    provider.assertCanPurchase(prepared.service);
    transaction = await runInTransaction(async (session) => {
      const [created] = await Transaction.create(
        [
          {
            reference: generateReference('TXN'),
            userId: actor.userId,
            service: prepared.service,
            amountMinor: prepared.amountMinor,
            payableMinor: prepared.payableMinor,
            feeMinor: prepared.feeMinor,
            discountMinor: prepared.discountMinor,
            costMinor: prepared.costMinor,
            marginMinor: prepared.marginMinor,
            status: 'CREATED',
            statusHistory: [{ status: 'CREATED', at: new Date(), reason: 'Purchase requested' }],
            provider: provider.key,
            idempotencyKey,
            requestHash: prepared.requestHash,
            paymentMethod: 'WALLET',
            recipient: prepared.recipient,
            plan: prepared.plan,
            fulfillment: prepared.fulfillment,
            metadata: {
              isSandbox: prepared.isSandbox,
              description: prepared.description,
              pricingTier: prepared.pricing.tier,
              agentSavingsMinor: prepared.pricing.savingsMinor,
              providerRequest: prepared.providerRequest,
              ...(coupon ? { coupon: { code: coupon.code, discountMinor: coupon.discountMinor } } : {}),
            },
          },
        ],
        session ? { session } : {}
      );

      await debitWallet({
        userId: actor.userId,
        amountMinor: prepared.payableMinor,
        type: 'PURCHASE_DEBIT',
        idempotencyKey: `purchase-debit:${String(created._id)}`,
        description: prepared.description,
        transactionId: String(created._id),
        metadata: { service: prepared.service, reference: created.reference },
        session,
      });

      const result = await transitionTransaction(String(created._id), 'PENDING', {
        reason: 'Wallet debited; preparing provider request',
        session,
      });
      return result.transaction;
    }, `wallet:${actor.userId}`);
  } catch (error) {
    if (coupon) await releaseCoupon(coupon.redemptionId, 'Checkout did not complete');
    if ((error as { code?: number }).code === 11000) {
      const race = await findExisting(actor.userId, idempotencyKey, prepared.requestHash);
      if (race) return { ...race.serialized, duplicate: true };
    }
    throw error;
  }
  if (coupon) await attachCouponToTransaction(coupon.redemptionId, String(transaction._id));

  const limits = await getSetting('limits');
  if (prepared.payableMinor >= limits.manualReviewThresholdMinor) {
    const reviewed = await transitionTransaction(String(transaction._id), 'REQUIRES_REVIEW', {
      reason: `Held for manual approval: amount ${formatNaira(prepared.payableMinor)} meets review threshold`,
      set: {
        reviewReason: 'High-value purchase awaiting manual approval',
        nextReconcileAt: null,
      },
    });
    await notify({
      userId: actor.userId,
      type: 'PURCHASE',
      title: 'Purchase under review',
      body: `${prepared.description} is being reviewed before it is sent to the provider. ${formatNaira(prepared.payableMinor)} has been reserved from your wallet.`,
      link: `/dashboard/transactions/${transaction.reference}`,
    });
    return { ...serialise(reviewed.transaction), duplicate: false, heldForReview: true };
  }

  const completed = await submitToProvider(actor.userId, String(transaction._id));
  return { ...serialise(completed), duplicate: false };
}

async function submitToProvider(userId: string, transactionId: string): Promise<ITransaction> {
  let transaction = await selectWithToken(Transaction.findOne({ _id: transactionId, userId }));
  if (!transaction) throw AppError.notFound('Transaction not found');
  if (['SUCCESSFUL', 'FAILED', 'REFUNDED', 'REVERSED'].includes(transaction.status)) return transaction;

  if (transaction.status === 'PENDING') {
    transaction = (
      await transitionTransaction(transactionId, 'PROCESSING', {
        reason: 'Submitting to provider',
      })
    ).transaction;
  } else if (transaction.status === 'REQUIRES_REVIEW' && !transaction.providerSubmittedAt) {
    transaction = (
      await transitionTransaction(transactionId, 'PROCESSING', {
        reason: 'Manual review approved; submitting to provider',
      })
    ).transaction;
  } else if (transaction.status !== 'PROCESSING') {
    throw AppError.conflict(`Cannot submit a transaction in ${transaction.status} state`, 'INVALID_STATE');
  }

  // Claim submission atomically so two workers cannot call the provider twice.
  const claimed = await Transaction.findOneAndUpdate(
    { _id: transactionId, providerSubmittedAt: null, status: 'PROCESSING' },
    { $set: { providerSubmittedAt: new Date() } },
    { new: true }
  ).select('+fulfillment.token +fulfillment.units');

  if (!claimed) {
    const current = await selectWithToken(Transaction.findById(transactionId));
    if (!current) throw AppError.notFound('Transaction not found');
    return current;
  }
  transaction = claimed;

  const provider = getVtuProviderByKey(transaction.provider);
  let result: ProviderPurchaseResult;
  try {
    provider.assertCanPurchase(transaction.service);
    const storedRequest = transaction.metadata?.providerRequest as ProviderPurchaseRequest | undefined;
    if (!storedRequest) {
      throw new Error('Stored provider request is missing');
    }
    result = await provider.purchase({
      ...storedRequest,
      reference: transaction.reference,
    });
  } catch (error) {
    logger.error({ err: error, reference: transaction.reference }, 'Provider purchase threw — outcome unknown');
    result = {
      outcome: 'UNCERTAIN',
      providerStatus: 'REQUEST_EXCEPTION',
      message: 'Provider request failed without a definitive outcome. No retry was made.',
    };
  }

  await Transaction.updateOne(
    { _id: transactionId },
    {
      $set: {
        providerReference: result.providerReference ?? transaction.providerReference ?? null,
        providerStatus: result.providerStatus ?? result.outcome,
        providerPayload: sanitizeProviderPayload(result.raw ?? result) as Record<string, unknown>,
      },
    }
  );

  return applyProviderOutcome(userId, transactionId, result, 'purchase');
}

export async function applyProviderOutcome(
  userId: string,
  transactionId: string,
  result: ProviderStatusResult,
  source: 'purchase' | 'reconciliation' | 'admin'
): Promise<ITransaction> {
  let transaction = await selectWithToken(Transaction.findById(transactionId));
  if (!transaction) throw AppError.notFound('Transaction not found');

  const providerReference = result.providerReference ?? transaction.providerReference ?? null;
  const providerStatus = result.providerStatus ?? result.outcome;

  if (result.outcome === 'SUCCESS') {
    if (transaction.status === 'REFUNDED' || transaction.status === 'FAILED' || transaction.status === 'REVERSED') {
      logger.error(
        { reference: transaction.reference, status: transaction.status, providerReference },
        'CRITICAL: provider reports success after a terminal failure/refund. Manual reconciliation required.'
      );
      await Transaction.updateOne(
        { _id: transaction._id },
        {
          $set: {
            providerStatus,
            reviewReason: 'Provider reported success after local failure/refund — manual reconciliation required',
            status: 'REQUIRES_REVIEW',
            nextReconcileAt: null,
          },
          $push: {
            statusHistory: {
              status: 'REQUIRES_REVIEW',
              at: new Date(),
              reason: 'Late provider success — manual reconciliation required',
            },
          },
        }
      );
      throw AppError.conflict(
        'Provider reported a late success after refund. This requires manual reconciliation.',
        'LATE_PROVIDER_SUCCESS'
      );
    }

    const transition = await transitionTransaction(transactionId, 'SUCCESSFUL', {
      reason: `Provider confirmed success (${source})`,
      set: {
        providerReference,
        providerStatus,
        providerPayload: sanitizeProviderPayload(result.raw ?? result) as Record<string, unknown>,
        failureReason: null,
        reviewReason: null,
        reconciledAt: new Date(),
        nextReconcileAt: null,
        'fulfillment.token': result.token ?? transaction.fulfillment?.token ?? null,
        'fulfillment.units': result.units ?? transaction.fulfillment?.units ?? null,
        'fulfillment.customerName': result.customerName ?? transaction.fulfillment?.customerName ?? null,
      },
    });
    // The token and units fields are excluded by default, so re-read with the
    // explicit projection before serialising the receipt for the customer.
    const reloaded = await selectWithToken(Transaction.findById(transactionId));
    if (reloaded) transaction = reloaded;

    const metadata = (transaction.metadata ?? {}) as Record<string, unknown>;
    const description = String(metadata.description ?? `${transaction.service} purchase`);
    if (transition.changed) {
      await notify({
        userId,
        type: 'PURCHASE',
        title: 'Purchase successful',
        body: `${description} completed. Reference: ${transaction.reference}`,
        link: `/dashboard/transactions/${transaction.reference}`,
        metadata: { reference: transaction.reference },
      });
      if (env.TRANSACTION_EMAIL_ALERTS) {
        const user = await User.findById(userId).lean();
        if (user) await sendPurchaseStatus(user.email, transaction.reference, 'Successful', `${description} was confirmed by the provider.`);
      }
      await qualifyReferral(userId, transactionId, transaction.payableMinor);
    }
    return transaction;
  }

  if (result.outcome === 'FAILED') {
    if (transaction.status === 'FAILED' || transaction.status === 'REFUNDED') return transaction;
    if (transaction.status === 'SUCCESSFUL') {
      logger.error({ reference: transaction.reference }, 'Provider reports failure for a locally successful transaction');
      throw AppError.conflict('Provider status conflicts with a successful transaction. Manual review required.', 'STATUS_CONFLICT');
    }
    const transition = await transitionTransaction(transactionId, 'FAILED', {
      reason: result.message ?? 'Provider reported failure',
      set: {
        providerReference,
        providerStatus,
        providerPayload: sanitizeProviderPayload(result.raw ?? result) as Record<string, unknown>,
        failureReason: (result.message ?? 'Provider reported failure').slice(0, 500),
        reviewReason: null,
        reconciledAt: new Date(),
        nextReconcileAt: null,
      },
    });
    transaction = transition.transaction;

    try {
      await refundTransaction(transactionId, result.message ?? 'Provider confirmed failure');
    } catch (error) {
      logger.error({ err: error, reference: transaction.reference }, 'Automatic refund failed; retry job will attempt again');
    }

    const refunded = await selectWithToken(Transaction.findById(transactionId));
    const metadata = (transaction.metadata ?? {}) as Record<string, unknown>;
    const description = String(metadata.description ?? `${transaction.service} purchase`);
    if (transition.changed) {
      await notify({
        userId,
        type: 'REFUND',
        title: refunded?.status === 'REFUNDED' ? 'Purchase failed — refunded' : 'Purchase failed',
        body:
          refunded?.status === 'REFUNDED'
            ? `${description} could not be completed. ${formatNaira(transaction.payableMinor)} was returned to your wallet.`
            : `${description} failed at the provider. A refund is being processed.`,
        link: `/dashboard/transactions/${transaction.reference}`,
      });
    }
    return refunded ?? transaction;
  }

  if (result.outcome === 'PENDING') {
    await Transaction.updateOne(
      { _id: transaction._id },
      {
        $set: {
          status: transaction.status === 'CREATED' ? 'PROCESSING' : transaction.status,
          providerReference,
          providerStatus,
          providerPayload: sanitizeProviderPayload(result.raw ?? result) as Record<string, unknown>,
          nextReconcileAt: new Date(Date.now() + 5 * 60 * 1000),
          reconciledAt: new Date(),
        },
      }
    );
    return (await selectWithToken(Transaction.findById(transactionId)))!;
  }

  // UNCERTAIN: preserve funds, never retry the purchase, require reconciliation.
  if (transaction.status === 'PROCESSING') {
    const transition = await transitionTransaction(transactionId, 'REQUIRES_REVIEW', {
      reason: result.message ?? 'Uncertain provider outcome',
      set: {
        providerReference,
        providerStatus,
        providerPayload: sanitizeProviderPayload(result.raw ?? result) as Record<string, unknown>,
        reviewReason: 'Provider outcome uncertain — funds reserved, no automatic retry',
        nextReconcileAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });
    transaction = transition.transaction;
    await notify({
      userId,
      type: 'PURCHASE',
      title: 'Purchase is being confirmed',
      body: `${transaction.reference} is awaiting confirmation from the provider. Do not retry — support will reconcile it.`,
      link: `/dashboard/transactions/${transaction.reference}`,
    });
  } else if (transaction.status === 'REQUIRES_REVIEW') {
    await Transaction.updateOne(
      { _id: transaction._id },
      {
        $set: {
          providerReference,
          providerStatus,
          providerPayload: sanitizeProviderPayload(result.raw ?? result) as Record<string, unknown>,
          nextReconcileAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      }
    );
  } else {
    logger.warn({ reference: transaction.reference, status: transaction.status }, 'Uncertain provider outcome for terminal transaction');
  }
  return (await selectWithToken(Transaction.findById(transactionId)))!;
}

export async function purchaseAirtime(
  actor: Actor,
  input: { network: string; phone: string; amountMinor: number; idempotencyKey: string; couponCode?: string }
) {
  const network = input.network.toUpperCase();
  const phone = normalizePhone(input.phone);
  const pricing = await resolvePricing(actor.userId);
  const quote = await quoteAirtime(network, input.amountMinor, pricing);
  const provider = getVtuProviderForService('AIRTIME');
  const requestHash = hashRequestPayload({ service: 'AIRTIME', network, phone, amountMinor: input.amountMinor, version: 1 });
  return createPurchase(
    actor,
    {
      service: 'AIRTIME',
      amountMinor: quote.faceValueMinor,
      payableMinor: quote.payableMinor,
      feeMinor: quote.feeMinor,
      discountMinor: quote.discountMinor,
      // SME deducts the full face value for airtime. Record that observed cost
      // rather than assuming a provider discount.
      costMinor: quote.faceValueMinor,
      marginMinor: quote.payableMinor - quote.faceValueMinor,
      providerRequest: {
        reference: '',
        service: 'AIRTIME',
        network,
        phone,
        amountMinor: quote.faceValueMinor,
      },
      recipient: { phone, network },
      requestHash,
      description: `${network} airtime of ${formatNaira(quote.faceValueMinor)} to ${phone}`,
      isSandbox: provider.isSandbox,
      pricing: { tier: pricing.tier, savingsMinor: quote.waivedFeeMinor },
    },
    input.idempotencyKey,
    input.couponCode
  );
}

export async function purchaseData(
  actor: Actor,
  input: { network: string; phone: string; providerPlanId: string; idempotencyKey: string; couponCode?: string }
) {
  const network = input.network.toUpperCase();
  const phone = normalizePhone(input.phone);
  const plan = await getEnabledPlan('DATA', input.providerPlanId);
  if (plan.network !== network) throw AppError.badRequest('Selected plan does not belong to this network', 'PLAN_NETWORK_MISMATCH');
  const limits = await getSetting('limits');
  if (plan.sellingPriceMinor < limits.dataMinMinor || plan.sellingPriceMinor > limits.dataMaxMinor) {
    throw AppError.badRequest('This data plan is outside the allowed purchase limits', 'AMOUNT_OUT_OF_RANGE');
  }
  const provider = getVtuProviderForService('DATA');
  const pricing = await resolvePricing(actor.userId);
  const payableMinor =
    pricing.tier === 'AGENT' ? agentPrice(plan.sellingPriceMinor, plan.costMinor, pricing.dataDiscountPercent) : plan.sellingPriceMinor;
  const agentDiscountMinor = plan.sellingPriceMinor - payableMinor;
  const requestHash = hashRequestPayload({
    service: 'DATA',
    network,
    phone,
    providerPlanId: input.providerPlanId,
    version: 1,
  });
  return createPurchase(
    actor,
    {
      service: 'DATA',
      amountMinor: plan.sellingPriceMinor,
      payableMinor,
      feeMinor: 0,
      discountMinor: agentDiscountMinor,
      costMinor: plan.costMinor,
      marginMinor: payableMinor - plan.costMinor,
      pricing: { tier: pricing.tier, savingsMinor: agentDiscountMinor },
      providerRequest: {
        reference: '',
        service: 'DATA',
        network,
        phone,
        planCode: plan.providerPlanId,
        amountMinor: plan.sellingPriceMinor,
        packageCode: plan.providerPlanId,
      },
      recipient: { phone, network },
      plan: {
        code: plan.providerPlanId,
        name: plan.name,
        dataVolume: plan.dataVolume ?? undefined,
        validity: plan.validity ?? undefined,
      },
      requestHash,
      description: `${plan.name} (${plan.dataVolume}) for ${phone} on ${network}`,
      isSandbox: provider.isSandbox || plan.isSandbox,
    },
    input.idempotencyKey,
    input.couponCode
  );
}

export async function purchaseElectricity(
  actor: Actor,
  input: {
    disco: string;
    meterNumber: string;
    meterType: 'PREPAID' | 'POSTPAID';
    amountMinor: number;
    idempotencyKey: string;
    couponCode?: string;
  }
) {
  const disco = input.disco.toUpperCase();
  const meterNumber = input.meterNumber.replace(/\s/g, '');
  if (!/^\d{10,13}$/.test(meterNumber)) throw AppError.badRequest('Meter number must be 10–13 digits', 'INVALID_METER');
  const provider = getVtuProviderForService('ELECTRICITY');
  provider.assertCanPurchase('ELECTRICITY');
  const discoPlan = await ServicePlan.findOne({
    service: 'ELECTRICITY',
    providerPlanId: disco,
    provider: provider.key,
    enabled: true,
    'metadata.kind': 'DISCO',
  }).lean();
  if (!discoPlan) throw AppError.badRequest('This electricity provider is not available', 'INVALID_DISCO');

  const [limits, pricing] = await Promise.all([getSetting('limits'), getSetting('pricing')]);
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < limits.electricityMinMinor || input.amountMinor > limits.electricityMaxMinor) {
    throw AppError.badRequest(
      `Electricity amount must be between ${formatNaira(limits.electricityMinMinor)} and ${formatNaira(limits.electricityMaxMinor)}`,
      'AMOUNT_OUT_OF_RANGE'
    );
  }
  if (input.amountMinor % 100 !== 0) {
    throw AppError.badRequest('Electricity amount must be a whole Naira amount', 'INVALID_AMOUNT');
  }

  const requestHash = hashRequestPayload({
    service: 'ELECTRICITY',
    disco,
    meterNumber,
    meterType: input.meterType,
    amountMinor: input.amountMinor,
    version: 1,
  });
  const existing = await findExisting(actor.userId, input.idempotencyKey, requestHash);
  if (existing) return { ...existing.serialized, duplicate: true };

  const validation = await provider.validateMeter({ disco, meterNumber, meterType: input.meterType });
  if (!validation.valid) {
    throw AppError.badRequest(validation.message ?? 'Meter could not be validated', 'INVALID_METER');
  }
  const user = await User.findById(actor.userId).select('phone').lean();

  const tier = await resolvePricing(actor.userId);
  const waived = tier.tier === 'AGENT' && tier.waiveFees;
  const fee = waived ? 0 : pricing.electricityFeeMinor;
  return createPurchase(
    actor,
    {
      service: 'ELECTRICITY',
      pricing: { tier: tier.tier, savingsMinor: pricing.electricityFeeMinor - fee },
      amountMinor: input.amountMinor,
      payableMinor: input.amountMinor + fee,
      feeMinor: fee,
      discountMinor: 0,
      costMinor: input.amountMinor,
      marginMinor: fee,
      providerRequest: {
        reference: '',
        service: 'ELECTRICITY',
        amountMinor: input.amountMinor,
        meterNumber,
        meterType: input.meterType,
        disco,
        phone: user?.phone ?? undefined,
      },
      recipient: {
        meterNumber,
        meterType: input.meterType,
        disco,
        customerName: validation.customerName,
      },
      fulfillment: {
        customerName: validation.customerName ?? null,
        customerAddress: validation.customerAddress ?? null,
        token: null,
        units: null,
      },
      requestHash,
      description: `${input.meterType.toLowerCase()} electricity ${formatNaira(input.amountMinor)} for ${disco} meter ${meterNumber}`,
      isSandbox: provider.isSandbox,
    },
    input.idempotencyKey,
    input.couponCode
  );
}

export async function purchaseCable(
  actor: Actor,
  input: {
    cableProvider: string;
    smartcardNumber: string;
    providerPlanId: string;
    idempotencyKey: string;
    couponCode?: string;
  }
) {
  const cableProvider = input.cableProvider.toUpperCase();
  const smartcardNumber = input.smartcardNumber.replace(/\s/g, '');
  if (!/^\d{8,12}$/.test(smartcardNumber)) {
    throw AppError.badRequest('Smartcard/decoder number must be 8–12 digits', 'INVALID_SMARTCARD');
  }
  const provider = getVtuProviderForService('CABLE');
  provider.assertCanPurchase('CABLE');
  const network = await ServicePlan.findOne({
    service: 'CABLE',
    providerPlanId: `__NETWORK__:${cableProvider}`,
    provider: provider.key,
    enabled: true,
  }).lean();
  if (!network) throw AppError.badRequest('Cable provider is not available', 'INVALID_CABLE_PROVIDER');

  const plan = await getEnabledPlan('CABLE', input.providerPlanId);
  if (plan.network !== cableProvider) throw AppError.badRequest('Selected package does not belong to this provider', 'PLAN_NETWORK_MISMATCH');
  if ((plan.metadata as Record<string, unknown> | undefined)?.kind !== 'PACKAGE') {
    throw AppError.badRequest('Invalid cable package', 'INVALID_PLAN');
  }
  const pricing = await getSetting('pricing');
  const requestHash = hashRequestPayload({
    service: 'CABLE',
    cableProvider,
    smartcardNumber,
    providerPlanId: input.providerPlanId,
    version: 1,
  });
  const existing = await findExisting(actor.userId, input.idempotencyKey, requestHash);
  if (existing) return { ...existing.serialized, duplicate: true };

  const validation = await provider.validateSmartcard({ provider: cableProvider, smartcardNumber });
  if (!validation.valid) {
    throw AppError.badRequest(validation.message ?? 'Smartcard could not be validated', 'INVALID_SMARTCARD');
  }
  const user = await User.findById(actor.userId).select('phone').lean();

  const tier = await resolvePricing(actor.userId);
  const isAgent = tier.tier === 'AGENT';
  const fee = isAgent && tier.waiveFees ? 0 : pricing.cableFeeMinor;
  const packageMinor = isAgent
    ? agentPrice(plan.sellingPriceMinor, plan.costMinor, tier.cableDiscountPercent)
    : plan.sellingPriceMinor;
  const agentDiscountMinor = plan.sellingPriceMinor - packageMinor;
  return createPurchase(
    actor,
    {
      service: 'CABLE',
      amountMinor: plan.sellingPriceMinor,
      payableMinor: packageMinor + fee,
      feeMinor: fee,
      discountMinor: agentDiscountMinor,
      costMinor: plan.costMinor,
      marginMinor: packageMinor - plan.costMinor + fee,
      pricing: { tier: tier.tier, savingsMinor: agentDiscountMinor + (pricing.cableFeeMinor - fee) },
      providerRequest: {
        reference: '',
        service: 'CABLE',
        cableProvider,
        smartcardNumber,
        packageCode: plan.providerPlanId,
        planCode: plan.providerPlanId,
        phone: user?.phone ?? undefined,
      },
      recipient: {
        smartcardNumber,
        cableProvider,
        customerName: validation.customerName,
      },
      plan: {
        code: plan.providerPlanId,
        name: plan.name,
        validity: plan.validity ?? undefined,
      },
      fulfillment: {
        customerName: validation.customerName ?? null,
        token: null,
        units: null,
      },
      requestHash,
      description: `${plan.name} subscription for ${cableProvider} ${smartcardNumber}`,
      isSandbox: provider.isSandbox || plan.isSandbox,
    },
    input.idempotencyKey,
    input.couponCode
  );
}

export async function getTransaction(actor: Actor, reference: string) {
  const filter: FilterQuery<unknown> = { reference };
  if (actor.role === 'CUSTOMER' || actor.role === 'SUPPORT') {
    filter.userId = actor.userId;
  }
  const transaction = await selectWithToken(Transaction.findOne(filter));
  if (!transaction) throw AppError.notFound('Transaction not found');
  return serialise(transaction, actor.role === 'ADMIN');
}

export async function listTransactions(
  actor: Actor,
  options: {
    page: number;
    limit: number;
    service?: string;
    status?: string;
    search?: string;
    from?: string;
    to?: string;
    userId?: string;
    provider?: string;
  }
) {
  const filter: FilterQuery<unknown> = actor.role === 'ADMIN' ? {} : { userId: actor.userId };
  if (actor.role === 'ADMIN' && options.userId) {
    if (!Types.ObjectId.isValid(options.userId)) throw AppError.badRequest('Invalid user id');
    filter.userId = options.userId;
  }
  if (options.provider) filter.provider = options.provider;
  if (options.service) filter.service = options.service;
  if (options.status) filter.status = options.status;
  if (options.from || options.to) {
    filter.createdAt = {
      ...(options.from ? { $gte: new Date(options.from) } : {}),
      ...(options.to ? { $lte: new Date(options.to) } : {}),
    };
  }
  if (options.search) {
    const safe = options.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { reference: { $regex: safe, $options: 'i' } },
      { 'recipient.phone': { $regex: safe } },
      { 'recipient.meterNumber': { $regex: safe } },
      { 'recipient.smartcardNumber': { $regex: safe } },
      { providerReference: { $regex: safe, $options: 'i' } },
    ];
  }

  const [transactions, total] = await Promise.all([
    selectWithToken(Transaction.find(filter))
      .sort({ createdAt: -1 })
      .skip((options.page - 1) * options.limit)
      .limit(options.limit),
    Transaction.countDocuments(filter),
  ]);
  return {
    transactions: transactions.map((t) => serialise(t, actor.role === 'ADMIN')),
    pagination: paginationMeta(total, options.page, options.limit),
  };
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serialiseFundingActivity(funding: IWalletFunding, includeAdmin = false) {
  return {
    kind: 'FUNDING' as const,
    id: String(funding._id),
    userId: includeAdmin ? String(funding.userId) : undefined,
    gatewayReference: includeAdmin ? funding.gatewayReference ?? null : undefined,
    reference: funding.reference,
    amountMinor: funding.amountMinor,
    currency: funding.currency,
    status: funding.status,
    gateway: funding.gateway,
    isSandbox: funding.isSandbox,
    // For a manual transfer this is the customer's own bank reference.
    transferReference: funding.gateway === 'manual' ? funding.gatewayReference ?? null : null,
    authorizationUrl: funding.status === 'PENDING' ? funding.authorizationUrl ?? null : null,
    paidAt: funding.paidAt ?? null,
    creditedAt: funding.creditedAt ?? null,
    createdAt: funding.createdAt,
  };
}

/**
 * One feed of everything that moved a wallet: purchases and wallet fundings
 * (gateway, virtual-account and manual bank transfers). Customers always see
 * only their own records; administrators see every customer unless they
 * filter by one.
 *
 * The two collections are merged and paginated inside MongoDB with $unionWith
 * so page boundaries stay exact, then each page is hydrated with the same
 * serialisers used by the dedicated purchase and funding endpoints.
 */
export async function listHistory(
  scope: { ownerId?: string; admin?: boolean },
  options: {
    page: number;
    limit: number;
    kind?: HistoryKind;
    provider?: string;
    service?: string;
    status?: string;
    search?: string;
    from?: string;
    to?: string;
  }
) {
  const admin = Boolean(scope.admin);
  // Only staff may list across customers; a customer query must name its owner.
  if (!admin && !scope.ownerId) throw AppError.forbidden('A customer history needs an owner');
  if (scope.ownerId && !Types.ObjectId.isValid(scope.ownerId)) throw AppError.badRequest('Invalid user id');
  const ownerFilter = scope.ownerId ? { userId: new Types.ObjectId(scope.ownerId) } : {};
  const status = options.status as HistoryStatus | undefined;

  // Service and provider filters only apply to purchases; a status that exists
  // in just one collection (e.g. PROCESSING or ABANDONED) excludes the other.
  const includePurchases =
    options.kind !== 'FUNDING' && (!status || (TRANSACTION_STATUSES as readonly string[]).includes(status));
  const includeFundings =
    options.kind !== 'PURCHASE' &&
    !options.service &&
    !options.provider &&
    (!status || (FUNDING_STATUSES as readonly string[]).includes(status));

  const createdAt =
    options.from || options.to
      ? {
          ...(options.from ? { $gte: new Date(options.from) } : {}),
          ...(options.to ? { $lte: new Date(options.to) } : {}),
        }
      : undefined;
  const search = options.search ? escapeRegex(options.search) : undefined;

  const purchaseMatch: Record<string, unknown> = { ...ownerFilter };
  if (options.service) purchaseMatch.service = options.service;
  if (options.provider) purchaseMatch.provider = options.provider;
  if (status) purchaseMatch.status = status;
  if (createdAt) purchaseMatch.createdAt = createdAt;
  if (search) {
    purchaseMatch.$or = [
      { reference: { $regex: search, $options: 'i' } },
      { 'recipient.phone': { $regex: search } },
      { 'recipient.meterNumber': { $regex: search } },
      { 'recipient.smartcardNumber': { $regex: search } },
      // Provider references are operational data, searchable by staff only.
      ...(admin ? [{ providerReference: { $regex: search, $options: 'i' } }] : []),
    ];
  }

  const fundingMatch: Record<string, unknown> = { ...ownerFilter };
  if (status) fundingMatch.status = status;
  if (createdAt) fundingMatch.createdAt = createdAt;
  if (search) {
    fundingMatch.$or = [
      { reference: { $regex: search, $options: 'i' } },
      admin
        ? { gatewayReference: { $regex: search, $options: 'i' } }
        : { gateway: 'manual', gatewayReference: { $regex: search, $options: 'i' } },
    ];
  }

  if (!includePurchases && !includeFundings) {
    return { items: [], pagination: paginationMeta(0, options.page, options.limit) };
  }

  const keysOnly = (kind: HistoryKind): PipelineStage.Project => ({
    $project: { _id: 1, createdAt: 1, kind: { $literal: kind } },
  });
  const paginate: PipelineStage[] = [
    { $sort: { createdAt: -1, _id: -1 } },
    {
      $facet: {
        page: [{ $skip: (options.page - 1) * options.limit }, { $limit: options.limit }],
        total: [{ $count: 'count' }],
      },
    },
  ];
  type HistoryKey = { _id: Types.ObjectId; createdAt: Date; kind: HistoryKind };
  type HistoryPage = { page: HistoryKey[]; total: Array<{ count: number }> };

  let result: HistoryPage | undefined;
  if (includePurchases) {
    const stages: PipelineStage[] = [{ $match: purchaseMatch }, keysOnly('PURCHASE')];
    if (includeFundings) {
      stages.push({
        $unionWith: {
          coll: WalletFunding.collection.collectionName,
          pipeline: [{ $match: fundingMatch }, keysOnly('FUNDING')],
        },
      });
    }
    [result] = await Transaction.aggregate<HistoryPage>([...stages, ...paginate]);
  } else {
    [result] = await WalletFunding.aggregate<HistoryPage>([
      { $match: fundingMatch },
      keysOnly('FUNDING'),
      ...paginate,
    ]);
  }

  const keys = result?.page ?? [];
  const total = result?.total[0]?.count ?? 0;
  const purchaseIds = keys.filter((key) => key.kind === 'PURCHASE').map((key) => key._id);
  const fundingIds = keys.filter((key) => key.kind === 'FUNDING').map((key) => key._id);

  const [transactions, fundings] = await Promise.all([
    purchaseIds.length
      ? selectWithToken(Transaction.find({ _id: { $in: purchaseIds }, ...ownerFilter }))
      : Promise.resolve([]),
    fundingIds.length
      ? WalletFunding.find({ _id: { $in: fundingIds }, ...ownerFilter })
      : Promise.resolve([]),
  ]);
  const transactionById = new Map(transactions.map((t) => [String(t._id), t]));
  const fundingById = new Map(fundings.map((f) => [String(f._id), f]));

  type HistoryItem =
    | ({ kind: 'PURCHASE' } & ReturnType<typeof serialise>)
    | ReturnType<typeof serialiseFundingActivity>;
  const items = keys.flatMap((key): HistoryItem[] => {
    if (key.kind === 'PURCHASE') {
      const transaction = transactionById.get(String(key._id));
      return transaction ? [{ kind: 'PURCHASE' as const, ...serialise(transaction, admin) }] : [];
    }
    const funding = fundingById.get(String(key._id));
    return funding ? [serialiseFundingActivity(funding, admin)] : [];
  });

  return { items, pagination: paginationMeta(total, options.page, options.limit) };
}

export async function approveHeldTransaction(actor: Actor, reference: string) {
  const transaction = await Transaction.findOne({ reference });
  if (!transaction) throw AppError.notFound('Transaction not found');
  if (transaction.status !== 'REQUIRES_REVIEW' || transaction.providerSubmittedAt) {
    throw AppError.conflict(
      'Only purchases held before provider submission can be approved. Use "check provider status" for uncertain outcomes.',
      'REVIEW_NOT_APPROVABLE'
    );
  }
  await writeAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'PURCHASE_REVIEW_APPROVED',
    entityType: 'Transaction',
    entityId: String(transaction._id),
    metadata: { reference, heldAmountMinor: transaction.payableMinor },
    req: actor.req,
  });
  const result = await submitToProvider(String(transaction.userId), String(transaction._id));
  return serialise(result, true);
}

export async function rejectHeldTransaction(actor: Actor, reference: string, reason: string) {
  const transaction = await Transaction.findOne({ reference });
  if (!transaction) throw AppError.notFound('Transaction not found');
  if (transaction.status !== 'REQUIRES_REVIEW' || transaction.providerSubmittedAt) {
    throw AppError.conflict('Only purchases held before provider submission can be rejected', 'REVIEW_NOT_REJECTABLE');
  }
  const failed = await transitionTransaction(String(transaction._id), 'FAILED', {
    reason: `Manual review rejected: ${reason}`,
    actorId: actor.userId,
    set: { failureReason: reason, reviewReason: reason, nextReconcileAt: null },
  });
  await refundTransaction(String(transaction._id), `Manual review rejected: ${reason}`);
  await notify({
    userId: String(transaction.userId),
    type: 'REFUND',
    title: 'Purchase rejected — refunded',
    body: `Your purchase ${transaction.reference} was not approved. ${formatNaira(transaction.payableMinor)} was returned to your wallet.`,
    link: `/dashboard/transactions/${transaction.reference}`,
  });
  await writeAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'PURCHASE_REVIEW_REJECTED',
    entityType: 'Transaction',
    entityId: String(transaction._id),
    metadata: { reference, reason },
    req: actor.req,
  });
  return serialise(failed.transaction, true);
}

/**
 * Administrator refund for a purchase that did not deliver.
 *
 * - FAILED (not yet refunded), or held/pending and never sent to the
 *   provider: refunded directly.
 * - Sent to the provider (PROCESSING / REQUIRES_REVIEW) or SUCCESSFUL: the
 *   provider might still deliver, or already did. The admin must confirm they
 *   checked with the provider that nothing was delivered. A successful order
 *   is REVERSED rather than rewritten as failed, so the history stays true.
 *
 * Money only moves through refundTransaction(), which refunds the recorded
 * wallet debit exactly once.
 */
export async function adminRefundTransaction(
  actor: Actor,
  reference: string,
  input: { reason: string; confirmNotDelivered?: boolean }
) {
  const reason = input.reason.trim();
  if (reason.length < 5) throw AppError.badRequest('Give a reason of at least 5 characters.', 'REASON_REQUIRED');
  const transaction = await Transaction.findOne({ reference });
  if (!transaction) throw AppError.notFound('Transaction not found');
  if (transaction.refundedAt) {
    throw AppError.conflict('This transaction has already been refunded.', 'ALREADY_REFUNDED');
  }
  const debit = await LedgerEntry.exists({ transactionId: transaction._id, type: 'PURCHASE_DEBIT' });
  if (!debit) {
    throw AppError.conflict('This order never charged the wallet, so there is nothing to refund.', 'NO_WALLET_DEBIT');
  }

  const previousStatus = transaction.status;
  const sentToProvider = Boolean(transaction.providerSubmittedAt);
  const needsConfirmation = previousStatus === 'SUCCESSFUL' || (sentToProvider && previousStatus !== 'FAILED');
  if (needsConfirmation && !input.confirmNotDelivered) {
    throw AppError.badRequest(
      'This order reached the provider. Confirm with the provider that it was not delivered before refunding.',
      'DELIVERY_CONFIRMATION_REQUIRED'
    );
  }

  const note = `Refunded by administrator: ${reason}`;
  if (previousStatus === 'SUCCESSFUL') {
    await transitionTransaction(String(transaction._id), 'REVERSED', {
      reason: note,
      actorId: actor.userId,
      set: { failureReason: reason, nextReconcileAt: null },
    });
  } else if (previousStatus !== 'FAILED' && previousStatus !== 'REVERSED') {
    if (previousStatus === 'REFUNDED') {
      throw AppError.conflict('This transaction has already been refunded.', 'ALREADY_REFUNDED');
    }
    await transitionTransaction(String(transaction._id), 'FAILED', {
      reason: note,
      actorId: actor.userId,
      set: { failureReason: reason, reviewReason: null, nextReconcileAt: null },
    });
  }

  const result = await refundTransaction(String(transaction._id), note, { actorId: actor.userId });
  await writeAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'TRANSACTION_REFUNDED_BY_ADMIN',
    entityType: 'Transaction',
    entityId: String(transaction._id),
    metadata: {
      reference,
      reason,
      previousStatus,
      sentToProvider,
      refundedMinor: result.refundedMinor,
      confirmedNotDelivered: Boolean(input.confirmNotDelivered),
    },
    req: actor.req,
  });
  if (result.refundedMinor > 0 && !result.alreadyRefunded) {
    await notify({
      userId: String(transaction.userId),
      type: 'REFUND',
      title: 'Refund completed',
      body: `${formatNaira(result.refundedMinor)} was returned to your wallet for ${transaction.reference}.`,
      link: `/dashboard/transactions/${transaction.reference}`,
    });
  }
  const updated = await selectWithToken(Transaction.findById(transaction._id));
  return serialise(updated!, true);
}

export async function checkProviderStatus(actor: Actor, reference: string) {
  const transaction = await Transaction.findOne({ reference });
  if (!transaction) throw AppError.notFound('Transaction not found');
  if (['SUCCESSFUL', 'FAILED', 'REFUNDED', 'REVERSED'].includes(transaction.status)) {
    return serialise(transaction, true);
  }
  if (!transaction.providerSubmittedAt) {
    throw AppError.conflict('This transaction was never submitted to the provider. Approve or reject the review instead.', 'NOT_SUBMITTED');
  }
  const provider = getVtuProviderByKey(transaction.provider);
  let result: ProviderStatusResult;
  try {
    result = await provider.queryStatus(transaction.reference);
  } catch (error) {
    throw AppError.serviceUnavailable('Provider status check failed. Try again later.', 'STATUS_CHECK_FAILED');
  }
  await Transaction.updateOne(
    { _id: transaction._id },
    { $inc: { reconciliationAttempts: 1 }, $set: { reconciledAt: new Date() } }
  );
  const updated = await applyProviderOutcome(String(transaction.userId), String(transaction._id), result, 'admin');
  await writeAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'PROVIDER_STATUS_CHECKED',
    entityType: 'Transaction',
    entityId: String(transaction._id),
    metadata: { reference, outcome: result.outcome },
    req: actor.req,
  });
  return serialise(updated, true);
}

export async function getDashboardSummary(userId: string) {
  const provider = getVtuProvider();
  const [wallet, recent, counts, monthly] = await Promise.all([
    import('./walletService').then((m) => m.getWallet(userId)),
    selectWithToken(Transaction.find({ userId }).sort({ createdAt: -1 }).limit(5)),
    Transaction.aggregate([
      { $match: { userId: new Types.ObjectId(userId) } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Transaction.aggregate([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          createdAt: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
          status: 'SUCCESSFUL',
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          amountMinor: { $sum: '$payableMinor' },
        },
      },
      { $sort: { _id: 1 } },
    ]),
  ]);
  const statusMap = Object.fromEntries(counts.map((c) => [c._id, c.count]));
  return {
    wallet,
    recentTransactions: recent.map((t) => serialise(t)),
    statusCounts: {
      successful: statusMap.SUCCESSFUL ?? 0,
      pending: (statusMap.PENDING ?? 0) + (statusMap.PROCESSING ?? 0) + (statusMap.REQUIRES_REVIEW ?? 0),
      failed: (statusMap.FAILED ?? 0) + (statusMap.REFUNDED ?? 0),
    },
    monthlyActivity: monthly.map((m) => ({ date: m._id, amountMinor: m.amountMinor })),
    provider: { isSandbox: provider.isSandbox },
  };
}

export { serialise as serialiseTransaction };
