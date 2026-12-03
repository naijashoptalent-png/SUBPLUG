import { Schema, model, Document, Types } from 'mongoose';
import { SERVICE_TYPES, ServiceType } from '../config/constants';

export type CouponDiscountType = 'PERCENT' | 'FIXED';

export interface ICoupon extends Document {
  _id: Types.ObjectId;
  code: string;
  description?: string | null;
  discountType: CouponDiscountType;
  /** Percent (1–100) for PERCENT, kobo for FIXED. */
  discountValue: number;
  /** Upper limit for a PERCENT discount, in kobo. */
  maxDiscountMinor?: number | null;
  minOrderMinor: number;
  /** Empty means every service. */
  services: ServiceType[];
  /** Total redemptions allowed across all customers; null is unlimited. */
  maxRedemptions?: number | null;
  perUserLimit: number;
  startsAt?: Date | null;
  expiresAt?: Date | null;
  active: boolean;
  redeemedCount: number;
  discountGivenMinor: number;
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const couponSchema = new Schema<ICoupon>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 30 },
    description: { type: String, default: null, maxlength: 200 },
    discountType: { type: String, enum: ['PERCENT', 'FIXED'], required: true },
    discountValue: { type: Number, required: true, min: 1 },
    maxDiscountMinor: { type: Number, default: null, min: 1 },
    minOrderMinor: { type: Number, default: 0, min: 0 },
    services: { type: [{ type: String, enum: SERVICE_TYPES }], default: [] },
    maxRedemptions: { type: Number, default: null, min: 1 },
    perUserLimit: { type: Number, default: 1, min: 1 },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    active: { type: Boolean, default: true, index: true },
    redeemedCount: { type: Number, default: 0, min: 0 },
    discountGivenMinor: { type: Number, default: 0, min: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

export const Coupon = model<ICoupon>('Coupon', couponSchema);

export interface ICouponRedemption extends Document {
  _id: Types.ObjectId;
  couponId: Types.ObjectId;
  code: string;
  userId: Types.ObjectId;
  transactionId?: Types.ObjectId | null;
  /** 1..perUserLimit. Unique per coupon/user while APPLIED, so concurrent checkouts cannot overrun the limit. */
  slot: number;
  service: ServiceType;
  orderMinor: number;
  discountMinor: number;
  status: 'APPLIED' | 'RELEASED';
  releasedAt?: Date | null;
  releaseReason?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const redemptionSchema = new Schema<ICouponRedemption>(
  {
    couponId: { type: Schema.Types.ObjectId, ref: 'Coupon', required: true, index: true },
    code: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    transactionId: { type: Schema.Types.ObjectId, ref: 'Transaction', default: null, index: true },
    slot: { type: Number, required: true, min: 1 },
    service: { type: String, enum: SERVICE_TYPES, required: true },
    orderMinor: { type: Number, required: true, min: 0 },
    discountMinor: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ['APPLIED', 'RELEASED'], default: 'APPLIED' },
    releasedAt: { type: Date, default: null },
    releaseReason: { type: String, default: null, maxlength: 200 },
  },
  { timestamps: true }
);

redemptionSchema.index(
  { couponId: 1, userId: 1, slot: 1 },
  { unique: true, partialFilterExpression: { status: 'APPLIED' } }
);
redemptionSchema.index({ couponId: 1, createdAt: -1 });

export const CouponRedemption = model<ICouponRedemption>('CouponRedemption', redemptionSchema);
