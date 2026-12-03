import { Types } from 'mongoose';
import { BulkOrder, Transaction } from '../models';
import { AppError } from '../utils/AppError';
import { formatNaira } from '../utils/money';
import { generateReference } from '../utils/reference';
import { hashRequestPayload } from '../utils/crypto';
import { paginationMeta } from '../utils/pagination';
import { logger } from '../config/logger';
import { env } from '../config/env';
import { normalizePhone } from './authService';
import { getEnabledPlan, quoteAirtime } from './catalogueService';
import { resolvePricing } from './agentService';
import { agentPrice } from './pricingTier';
import { getWallet } from './walletService';
import { notify } from './notificationService';
import { purchaseAirtime, purchaseData } from './purchaseService';

export const MAX_BULK_ITEMS = 100;
const LEASE_MS = 2 * 60 * 1000;
/** Errors that will fail every remaining number too, so the rest are skipped. */
const STOP_CODES = new Set(['INSUFFICIENT_BALANCE', 'DAILY_LIMIT_EXCEEDED', 'WALLET_FROZEN', 'ACCOUNT_INACTIVE']);

export async function createBulkOrder(
  actor: { userId: string; role: string },
  input: {
    service: 'AIRTIME' | 'DATA';
    network: string;
    providerPlanId?: string;
    amountMinor?: number;
    phones: string[];
    idempotencyKey: string;
  }
) {
  const network = input.network.toUpperCase();
  const invalid: string[] = [];
  const phones: string[] = [];
  for (const raw of input.phones) {
    try {
      const phone = normalizePhone(raw);
      if (!phones.includes(phone)) phones.push(phone);
    } catch {
      invalid.push(raw);
    }
  }
  if (invalid.length) {
    throw AppError.badRequest(
      `${invalid.length} number${invalid.length === 1 ? ' is' : 's are'} not valid: ${invalid.slice(0, 5).join(', ')}`,
      'INVALID_PHONE'
    );
  }
  if (phones.length > MAX_BULK_ITEMS) {
    throw AppError.badRequest(`Up to ${MAX_BULK_ITEMS} numbers per bulk order.`, 'TOO_MANY_ITEMS');
  }

  const requestHash = hashRequestPayload({
    service: input.service,
    network,
    providerPlanId: input.providerPlanId ?? null,
    amountMinor: input.amountMinor ?? null,
    phones,
  });
  const existing = await BulkOrder.findOne({ userId: actor.userId, idempotencyKey: input.idempotencyKey });
  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw AppError.conflict('Idempotency key was reused with a different bulk order', 'IDEMPOTENCY_MISMATCH');
    }
    return getBulkOrder(actor.userId, existing.reference);
  }

  // Price each unit exactly as a single purchase would (agent prices apply).
  const pricing = await resolvePricing(actor.userId);
  let unitPriceMinor: number;
  let planName: string | null = null;
  if (input.service === 'DATA') {
    const plan = await getEnabledPlan('DATA', input.providerPlanId!);
    if (plan.network !== network) {
      throw AppError.badRequest('Selected plan does not belong to this network', 'PLAN_NETWORK_MISMATCH');
    }
    unitPriceMinor =
      pricing.tier === 'AGENT'
        ? agentPrice(plan.sellingPriceMinor, plan.costMinor, pricing.dataDiscountPercent)
        : plan.sellingPriceMinor;
    planName = plan.name;
  } else {
    unitPriceMinor = (await quoteAirtime(network, input.amountMinor!, pricing)).payableMinor;
  }

  // Fail fast rather than half-filling an order the wallet cannot cover.
  const totalMinor = unitPriceMinor * phones.length;
  const wallet = await getWallet(actor.userId);
  if (wallet.balanceMinor < totalMinor) {
    throw new AppError(
      402,
      'INSUFFICIENT_BALANCE',
      `This bulk order costs ${formatNaira(totalMinor)} but your wallet has ${formatNaira(wallet.balanceMinor)}.`
    );
  }

  let order;
  try {
    order = await BulkOrder.create({
      reference: generateReference('BULK'),
      userId: actor.userId,
      service: input.service,
      network,
      providerPlanId: input.providerPlanId ?? null,
      planName,
      amountMinor: input.amountMinor ?? null,
      unitPriceMinor,
      idempotencyKey: input.idempotencyKey,
      requestHash,
      items: phones.map((phone) => ({ phone })),
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      const race = await BulkOrder.findOne({ userId: actor.userId, idempotencyKey: input.idempotencyKey });
      if (race) return getBulkOrder(actor.userId, race.reference);
    }
    throw error;
  }

  // Start straight away; the scheduler resumes it if this process stops.
  // Tests drive processing explicitly instead of racing a background run.
  if (env.NODE_ENV !== 'test') {
    setImmediate(() => {
      processBulkOrder(String(order._id)).catch((error) =>
        logger.error({ err: error, reference: order.reference }, 'Bulk order processing failed')
      );
    });
  }
  return getBulkOrder(actor.userId, order.reference);
}

/**
 * Works through a bulk order one number at a time. Each number is a normal
 * purchase with an idempotency key derived from the bulk order, so running
 * this twice (after a crash, or from two workers) can never charge twice.
 */
export async function processBulkOrder(bulkId?: string): Promise<{ processed: number }> {
  const now = new Date();
  const order = await BulkOrder.findOneAndUpdate(
    {
      ...(bulkId ? { _id: bulkId } : {}),
      status: { $in: ['QUEUED', 'PROCESSING'] },
      $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }],
    },
    { $set: { status: 'PROCESSING', leaseUntil: new Date(now.getTime() + LEASE_MS) } },
    { new: true, sort: { createdAt: 1 } }
  );
  if (!order) return { processed: 0 };
  if (!order.startedAt) await BulkOrder.updateOne({ _id: order._id, startedAt: null }, { $set: { startedAt: now } });

  const actor = { userId: String(order.userId), role: 'CUSTOMER' };
  let processed = 0;
  let stopReason: string | null = null;

  for (let index = 0; index < order.items.length; index += 1) {
    const item = order.items[index];
    if (item.status !== 'QUEUED') continue;
    const path = `items.${index}`;
    if (stopReason) {
      await BulkOrder.updateOne({ _id: order._id }, { $set: { [`${path}.status`]: 'SKIPPED', [`${path}.error`]: stopReason } });
      continue;
    }
    const idempotencyKey = `bulk:${String(order._id)}:${index}`;
    try {
      const result =
        order.service === 'DATA'
          ? await purchaseData(actor, {
              network: order.network,
              phone: item.phone,
              providerPlanId: order.providerPlanId!,
              idempotencyKey,
            })
          : await purchaseAirtime(actor, {
              network: order.network,
              phone: item.phone,
              amountMinor: order.amountMinor!,
              idempotencyKey,
            });
      await BulkOrder.updateOne(
        { _id: order._id },
        {
          $set: {
            [`${path}.status`]: 'SUBMITTED',
            [`${path}.transactionReference`]: result.reference,
            leaseUntil: new Date(Date.now() + LEASE_MS),
          },
        }
      );
    } catch (error) {
      const code = error instanceof AppError ? error.code : undefined;
      const message = error instanceof AppError ? error.message : 'Could not start this order';
      if (code && STOP_CODES.has(code)) stopReason = message;
      await BulkOrder.updateOne(
        { _id: order._id },
        {
          $set: {
            [`${path}.status`]: stopReason ? 'SKIPPED' : 'NOT_STARTED',
            [`${path}.error`]: message.slice(0, 300),
            leaseUntil: new Date(Date.now() + LEASE_MS),
          },
        }
      );
      if (!(error instanceof AppError)) logger.error({ err: error, bulk: order.reference, index }, 'Bulk item failed');
    }
    processed += 1;
  }

  await BulkOrder.updateOne(
    { _id: order._id },
    { $set: { status: 'COMPLETED', completedAt: new Date(), leaseUntil: null } }
  );
  const summary = await getBulkOrder(String(order.userId), order.reference);
  await notify({
    userId: String(order.userId),
    type: 'PURCHASE',
    title: 'Bulk order finished',
    body: `${summary.counts.successful} of ${summary.counts.total} ${order.service === 'DATA' ? 'data' : 'airtime'} orders were delivered${summary.counts.failed ? `; ${summary.counts.failed} failed and were refunded or not charged` : ''}.`,
    link: `/dashboard/bulk?ref=${order.reference}`,
  });
  return { processed };
}

/** Live view: each started item reflects its transaction's current status. */
export async function getBulkOrder(userId: string, reference: string) {
  const order = await BulkOrder.findOne({ userId: new Types.ObjectId(userId), reference }).lean();
  if (!order) throw AppError.notFound('Bulk order not found');
  const refs = order.items.map((i) => i.transactionReference).filter((r): r is string => Boolean(r));
  const transactions = refs.length
    ? await Transaction.find({ reference: { $in: refs }, userId: order.userId })
        .select('reference status payableMinor refundedAt refundedAmountMinor')
        .lean()
    : [];
  const byRef = new Map(transactions.map((t) => [t.reference, t]));

  const counts = { total: order.items.length, successful: 0, inProgress: 0, failed: 0, waiting: 0 };
  let chargedMinor = 0;
  const items = order.items.map((item) => {
    const tx = item.transactionReference ? byRef.get(item.transactionReference) : undefined;
    let outcome: 'WAITING' | 'SUCCESSFUL' | 'IN_PROGRESS' | 'FAILED';
    if (item.status === 'QUEUED') outcome = 'WAITING';
    else if (!tx) outcome = 'FAILED';
    else if (tx.status === 'SUCCESSFUL') outcome = 'SUCCESSFUL';
    else if (['FAILED', 'REFUNDED', 'REVERSED'].includes(tx.status)) outcome = 'FAILED';
    else outcome = 'IN_PROGRESS';
    if (outcome === 'SUCCESSFUL') counts.successful += 1;
    else if (outcome === 'IN_PROGRESS') counts.inProgress += 1;
    else if (outcome === 'FAILED') counts.failed += 1;
    else counts.waiting += 1;
    if (tx) chargedMinor += tx.payableMinor - (tx.refundedAmountMinor ?? 0);
    return {
      phone: item.phone,
      outcome,
      transactionReference: item.transactionReference ?? null,
      transactionStatus: tx?.status ?? null,
      error: item.error ?? null,
    };
  });

  return {
    reference: order.reference,
    service: order.service,
    network: order.network,
    planName: order.planName ?? null,
    amountMinor: order.amountMinor ?? null,
    unitPriceMinor: order.unitPriceMinor,
    estimatedTotalMinor: order.unitPriceMinor * order.items.length,
    chargedMinor,
    status: order.status,
    counts,
    items,
    createdAt: order.createdAt,
    completedAt: order.completedAt ?? null,
  };
}

export async function listBulkOrders(userId: string, options: { page: number; limit: number }) {
  const filter = { userId: new Types.ObjectId(userId) };
  const [orders, total] = await Promise.all([
    BulkOrder.find(filter)
      .sort({ createdAt: -1 })
      .skip((options.page - 1) * options.limit)
      .limit(options.limit)
      .select('reference service network planName amountMinor unitPriceMinor status items.status createdAt completedAt')
      .lean(),
    BulkOrder.countDocuments(filter),
  ]);
  return {
    orders: orders.map((o) => ({
      reference: o.reference,
      service: o.service,
      network: o.network,
      planName: o.planName ?? null,
      amountMinor: o.amountMinor ?? null,
      count: o.items.length,
      estimatedTotalMinor: o.unitPriceMinor * o.items.length,
      status: o.status,
      createdAt: o.createdAt,
      completedAt: o.completedAt ?? null,
    })),
    pagination: paginationMeta(total, options.page, options.limit),
  };
}
