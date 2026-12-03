import { Request } from 'express';
import { Types } from 'mongoose';
import { Coupon, CouponRedemption, Transaction, User } from '../models';
import { ICoupon } from '../models/Coupon';
import { ServiceType } from '../config/constants';
import { AppError } from '../utils/AppError';
import { formatNaira, percentOf } from '../utils/money';
import { paginationMeta } from '../utils/pagination';
import { logger } from '../config/logger';
import { writeAudit } from './auditService';

/** A customer always pays at least ₦1, so a coupon can never zero an order. */
const MIN_PAYABLE_MINOR = 100;

export function normaliseCode(code: string) {
  return code.trim().toUpperCase().replace(/\s+/g, '');
}

function discountFor(coupon: Pick<ICoupon, 'discountType' | 'discountValue' | 'maxDiscountMinor'>, orderMinor: number) {
  let discount =
    coupon.discountType === 'PERCENT' ? percentOf(orderMinor, coupon.discountValue) : coupon.discountValue;
  if (coupon.discountType === 'PERCENT' && coupon.maxDiscountMinor) discount = Math.min(discount, coupon.maxDiscountMinor);
  return Math.max(0, Math.min(discount, orderMinor - MIN_PAYABLE_MINOR));
}

const SERVICE_NAMES: Record<ServiceType, string> = {
  AIRTIME: 'airtime',
  DATA: 'data',
  ELECTRICITY: 'electricity',
  CABLE: 'cable TV',
};

/** Rules that do not depend on the customer's own usage. */
function assertUsable(coupon: ICoupon | null, service: ServiceType, orderMinor: number): asserts coupon is ICoupon {
  const now = Date.now();
  if (!coupon || !coupon.active) throw AppError.badRequest('This coupon code is not valid.', 'COUPON_INVALID');
  if (coupon.startsAt && coupon.startsAt.getTime() > now) {
    throw AppError.badRequest('This coupon is not active yet.', 'COUPON_NOT_STARTED');
  }
  if (coupon.expiresAt && coupon.expiresAt.getTime() <= now) {
    throw AppError.badRequest('This coupon has expired.', 'COUPON_EXPIRED');
  }
  if (coupon.services.length && !coupon.services.includes(service)) {
    throw AppError.badRequest(
      `This coupon only works for ${coupon.services.map((s) => SERVICE_NAMES[s]).join(', ')}.`,
      'COUPON_WRONG_SERVICE'
    );
  }
  if (orderMinor < coupon.minOrderMinor) {
    throw AppError.badRequest(
      `This coupon needs an order of at least ${formatNaira(coupon.minOrderMinor)}.`,
      'COUPON_MIN_ORDER'
    );
  }
  if (coupon.maxRedemptions && coupon.redeemedCount >= coupon.maxRedemptions) {
    throw AppError.badRequest('This coupon has been fully used.', 'COUPON_EXHAUSTED');
  }
}

/** Dry run for the checkout screen. Nothing is reserved. */
export async function checkCoupon(input: { userId: string; code: string; service: ServiceType; orderMinor: number }) {
  const coupon = await Coupon.findOne({ code: normaliseCode(input.code) });
  assertUsable(coupon, input.service, input.orderMinor);
  const used = await CouponRedemption.countDocuments({ couponId: coupon._id, userId: input.userId, status: 'APPLIED' });
  if (used >= coupon.perUserLimit) {
    throw AppError.badRequest('You have already used this coupon.', 'COUPON_ALREADY_USED');
  }
  const discountMinor = discountFor(coupon, input.orderMinor);
  if (discountMinor <= 0) throw AppError.badRequest('This coupon does not reduce this order.', 'COUPON_NO_DISCOUNT');
  return {
    code: coupon.code,
    description: coupon.description ?? null,
    discountMinor,
    payableMinor: input.orderMinor - discountMinor,
  };
}

export interface ReservedCoupon {
  redemptionId: string;
  couponId: string;
  code: string;
  discountMinor: number;
}

/**
 * Reserves one use of a coupon for an order. Both limits are enforced by the
 * database: the global count by a conditional increment, the per-customer
 * count by a unique (coupon, user, slot) index on active redemptions.
 */
export async function reserveCoupon(input: {
  userId: string;
  code: string;
  service: ServiceType;
  orderMinor: number;
}): Promise<ReservedCoupon> {
  const coupon = await Coupon.findOne({ code: normaliseCode(input.code) });
  assertUsable(coupon, input.service, input.orderMinor);
  const discountMinor = discountFor(coupon, input.orderMinor);
  if (discountMinor <= 0) throw AppError.badRequest('This coupon does not reduce this order.', 'COUPON_NO_DISCOUNT');

  let redemption = null;
  for (let slot = 1; slot <= coupon.perUserLimit && !redemption; slot += 1) {
    try {
      redemption = await CouponRedemption.create({
        couponId: coupon._id,
        code: coupon.code,
        userId: input.userId,
        slot,
        service: input.service,
        orderMinor: input.orderMinor,
        discountMinor,
      });
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }
  if (!redemption) throw AppError.badRequest('You have already used this coupon.', 'COUPON_ALREADY_USED');

  const counted = await Coupon.findOneAndUpdate(
    {
      _id: coupon._id,
      active: true,
      $or: [{ maxRedemptions: null }, { $expr: { $lt: ['$redeemedCount', '$maxRedemptions'] } }],
    },
    { $inc: { redeemedCount: 1, discountGivenMinor: discountMinor } },
    { new: true }
  );
  if (!counted) {
    await CouponRedemption.updateOne(
      { _id: redemption._id },
      { $set: { status: 'RELEASED', releasedAt: new Date(), releaseReason: 'Coupon fully used' } }
    );
    throw AppError.badRequest('This coupon has been fully used.', 'COUPON_EXHAUSTED');
  }
  return { redemptionId: String(redemption._id), couponId: String(coupon._id), code: coupon.code, discountMinor };
}

export async function attachCouponToTransaction(redemptionId: string, transactionId: string) {
  await CouponRedemption.updateOne({ _id: redemptionId }, { $set: { transactionId } });
}

/** Gives a use back. Safe to call more than once. */
export async function releaseCoupon(redemptionId: string, reason: string) {
  const released = await CouponRedemption.findOneAndUpdate(
    { _id: redemptionId, status: 'APPLIED' },
    { $set: { status: 'RELEASED', releasedAt: new Date(), releaseReason: reason.slice(0, 200) } },
    { new: true }
  );
  if (!released) return;
  await Coupon.updateOne(
    { _id: released.couponId },
    { $inc: { redeemedCount: -1, discountGivenMinor: -released.discountMinor } }
  );
}

/** A refunded order gives its coupon use back to the customer. */
export async function releaseCouponForTransaction(transactionId: string, reason: string) {
  try {
    const redemption = await CouponRedemption.findOne({ transactionId, status: 'APPLIED' }).select('_id').lean();
    if (redemption) await releaseCoupon(String(redemption._id), reason);
  } catch (error) {
    // Never let coupon bookkeeping break a refund.
    logger.error({ err: error, transactionId }, 'Could not release coupon for refunded transaction');
  }
}

// ---------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------

export interface CouponInput {
  code: string;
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

function serialiseCoupon(c: Pick<
  ICoupon,
  | 'code' | 'description' | 'discountType' | 'discountValue' | 'maxDiscountMinor' | 'minOrderMinor' | 'services'
  | 'maxRedemptions' | 'perUserLimit' | 'startsAt' | 'expiresAt' | 'active' | 'redeemedCount'
  | 'discountGivenMinor' | 'createdAt'
> & { _id: unknown }) {
  const now = Date.now();
  const state = !c.active
    ? 'PAUSED'
    : c.expiresAt && c.expiresAt.getTime() <= now
      ? 'EXPIRED'
      : c.startsAt && c.startsAt.getTime() > now
        ? 'SCHEDULED'
        : c.maxRedemptions && c.redeemedCount >= c.maxRedemptions
          ? 'USED_UP'
          : 'LIVE';
  return {
    id: String(c._id),
    code: c.code,
    description: c.description ?? null,
    discountType: c.discountType,
    discountValue: c.discountValue,
    maxDiscountMinor: c.maxDiscountMinor ?? null,
    minOrderMinor: c.minOrderMinor,
    services: c.services,
    maxRedemptions: c.maxRedemptions ?? null,
    perUserLimit: c.perUserLimit,
    startsAt: c.startsAt ?? null,
    expiresAt: c.expiresAt ?? null,
    active: c.active,
    state,
    redeemedCount: c.redeemedCount,
    discountGivenMinor: c.discountGivenMinor,
    createdAt: c.createdAt,
  };
}

function validateInput(input: Partial<CouponInput>) {
  if (input.discountType === 'PERCENT' && input.discountValue !== undefined && input.discountValue > 100) {
    throw AppError.badRequest('A percentage discount cannot exceed 100%.', 'INVALID_COUPON');
  }
  if (input.startsAt && input.expiresAt && new Date(input.expiresAt) <= new Date(input.startsAt)) {
    throw AppError.badRequest('The expiry date must be after the start date.', 'INVALID_COUPON');
  }
}

function toDocument(input: Partial<CouponInput>) {
  const doc: Record<string, unknown> = {};
  if (input.description !== undefined) doc.description = input.description?.trim() || null;
  if (input.discountType !== undefined) doc.discountType = input.discountType;
  if (input.discountValue !== undefined) doc.discountValue = input.discountValue;
  if (input.maxDiscountMinor !== undefined) doc.maxDiscountMinor = input.maxDiscountMinor || null;
  if (input.minOrderMinor !== undefined) doc.minOrderMinor = input.minOrderMinor;
  if (input.services !== undefined) doc.services = input.services;
  if (input.maxRedemptions !== undefined) doc.maxRedemptions = input.maxRedemptions || null;
  if (input.perUserLimit !== undefined) doc.perUserLimit = input.perUserLimit;
  if (input.startsAt !== undefined) doc.startsAt = input.startsAt ? new Date(input.startsAt) : null;
  if (input.expiresAt !== undefined) doc.expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
  if (input.active !== undefined) doc.active = input.active;
  return doc;
}

type Actor = { id: string; name: string; role: string };

export async function createCoupon(actor: Actor, input: CouponInput, req: Request) {
  validateInput(input);
  const code = normaliseCode(input.code);
  try {
    const coupon = await Coupon.create({ ...toDocument(input), code, createdBy: new Types.ObjectId(actor.id) });
    await writeAudit({
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'COUPON_CREATED',
      entityType: 'Coupon',
      entityId: String(coupon._id),
      metadata: { code, discountType: input.discountType, discountValue: input.discountValue },
      req,
    });
    return serialiseCoupon(coupon);
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw AppError.conflict(`A coupon with the code ${code} already exists.`, 'COUPON_CODE_EXISTS');
    }
    throw error;
  }
}

/** The code is permanent; everything else can change and applies to future orders only. */
export async function updateCoupon(actor: Actor, id: string, input: Partial<CouponInput>, req: Request) {
  if (!Types.ObjectId.isValid(id)) throw AppError.badRequest('Invalid coupon id');
  const current = await Coupon.findById(id);
  if (!current) throw AppError.notFound('Coupon not found');
  validateInput({ discountType: current.discountType, ...input });
  const updated = await Coupon.findByIdAndUpdate(
    id,
    { $set: { ...toDocument(input), updatedBy: new Types.ObjectId(actor.id) } },
    { new: true }
  );
  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'COUPON_UPDATED',
    entityType: 'Coupon',
    entityId: id,
    metadata: { code: current.code, fields: Object.keys(input) },
    req,
  });
  return serialiseCoupon(updated!);
}

export async function listCoupons(options: { page: number; limit: number; search?: string }) {
  const filter: Record<string, unknown> = {};
  if (options.search) filter.code = { $regex: normaliseCode(options.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') };
  const [coupons, total, totals] = await Promise.all([
    Coupon.find(filter).sort({ createdAt: -1 }).skip((options.page - 1) * options.limit).limit(options.limit).lean(),
    Coupon.countDocuments(filter),
    Coupon.aggregate<{ redeemed: number; given: number; live: number }>([
      {
        $group: {
          _id: null,
          redeemed: { $sum: '$redeemedCount' },
          given: { $sum: '$discountGivenMinor' },
          live: { $sum: { $cond: ['$active', 1, 0] } },
        },
      },
    ]),
  ]);
  return {
    coupons: coupons.map((c) => serialiseCoupon(c)),
    totals: {
      coupons: await Coupon.estimatedDocumentCount(),
      active: totals[0]?.live ?? 0,
      redemptions: totals[0]?.redeemed ?? 0,
      discountGivenMinor: totals[0]?.given ?? 0,
    },
    pagination: paginationMeta(total, options.page, options.limit),
  };
}

export async function listRedemptions(couponId: string, options: { page: number; limit: number }) {
  if (!Types.ObjectId.isValid(couponId)) throw AppError.badRequest('Invalid coupon id');
  const filter = { couponId: new Types.ObjectId(couponId) };
  const [redemptions, total] = await Promise.all([
    CouponRedemption.find(filter)
      .sort({ createdAt: -1 })
      .skip((options.page - 1) * options.limit)
      .limit(options.limit)
      .lean(),
    CouponRedemption.countDocuments(filter),
  ]);
  const [users, transactions] = await Promise.all([
    User.find({ _id: { $in: redemptions.map((r) => r.userId) } }).select('fullName email phone').lean(),
    Transaction.find({ _id: { $in: redemptions.map((r) => r.transactionId).filter(Boolean) } })
      .select('reference status payableMinor')
      .lean(),
  ]);
  const userById = new Map(users.map((u) => [String(u._id), u]));
  const txById = new Map(transactions.map((t) => [String(t._id), t]));
  return {
    redemptions: redemptions.map((r) => {
      const user = userById.get(String(r.userId));
      const tx = r.transactionId ? txById.get(String(r.transactionId)) : undefined;
      return {
        id: String(r._id),
        status: r.status,
        releaseReason: r.releaseReason ?? null,
        service: r.service,
        orderMinor: r.orderMinor,
        discountMinor: r.discountMinor,
        customer: { id: String(r.userId), fullName: user?.fullName ?? 'Deleted user', email: user?.email ?? null },
        transaction: tx ? { reference: tx.reference, status: tx.status, payableMinor: tx.payableMinor } : null,
        createdAt: r.createdAt,
      };
    }),
    pagination: paginationMeta(total, options.page, options.limit),
  };
}
