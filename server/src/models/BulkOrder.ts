import { Schema, model, Document, Types } from 'mongoose';

export type BulkItemStatus = 'QUEUED' | 'SUBMITTED' | 'NOT_STARTED' | 'SKIPPED';

export interface IBulkItem {
  phone: string;
  /** QUEUED: waiting. SUBMITTED: a real order exists (see its transaction for the outcome). */
  status: BulkItemStatus;
  transactionReference?: string | null;
  error?: string | null;
}

export interface IBulkOrder extends Document {
  _id: Types.ObjectId;
  reference: string;
  userId: Types.ObjectId;
  service: 'AIRTIME' | 'DATA';
  network: string;
  providerPlanId?: string | null;
  planName?: string | null;
  amountMinor?: number | null;
  unitPriceMinor: number;
  idempotencyKey: string;
  requestHash: string;
  status: 'QUEUED' | 'PROCESSING' | 'COMPLETED';
  items: IBulkItem[];
  leaseUntil?: Date | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const bulkOrderSchema = new Schema<IBulkOrder>(
  {
    reference: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    service: { type: String, enum: ['AIRTIME', 'DATA'], required: true },
    network: { type: String, required: true },
    providerPlanId: { type: String, default: null },
    planName: { type: String, default: null },
    amountMinor: { type: Number, default: null },
    unitPriceMinor: { type: Number, required: true, min: 1 },
    idempotencyKey: { type: String, required: true },
    requestHash: { type: String, required: true },
    status: { type: String, enum: ['QUEUED', 'PROCESSING', 'COMPLETED'], default: 'QUEUED', index: true },
    items: [
      {
        _id: false,
        phone: { type: String, required: true },
        status: { type: String, enum: ['QUEUED', 'SUBMITTED', 'NOT_STARTED', 'SKIPPED'], default: 'QUEUED' },
        transactionReference: { type: String, default: null },
        error: { type: String, default: null, maxlength: 300 },
      },
    ],
    leaseUntil: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

bulkOrderSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true });
bulkOrderSchema.index({ userId: 1, createdAt: -1 });

export const BulkOrder = model<IBulkOrder>('BulkOrder', bulkOrderSchema);
