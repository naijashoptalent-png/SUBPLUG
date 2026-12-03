import { Schema, model, Document, Types } from 'mongoose';

export const ANNOUNCEMENT_AUDIENCES = ['ALL', 'CUSTOMERS', 'AGENTS', 'STAFF'] as const;
export type AnnouncementAudience = (typeof ANNOUNCEMENT_AUDIENCES)[number];
export const ANNOUNCEMENT_TONES = ['INFO', 'SUCCESS', 'WARNING', 'CRITICAL'] as const;
export type AnnouncementTone = (typeof ANNOUNCEMENT_TONES)[number];

export interface IAnnouncement extends Document {
  _id: Types.ObjectId;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  tone: AnnouncementTone;
  link?: string | null;
  linkLabel?: string | null;
  sendInApp: boolean;
  showBanner: boolean;
  bannerEndsAt?: Date | null;
  sendEmail: boolean;
  /** ACTIVE while the banner may show; ENDED once an admin ends it. */
  status: 'ACTIVE' | 'ENDED';
  inAppRecipients: number;
  email: {
    status: 'NONE' | 'QUEUED' | 'SENDING' | 'DONE';
    total: number;
    sent: number;
    /** Last user _id processed, so a restart resumes rather than repeats. */
    cursor?: Types.ObjectId | null;
    leaseUntil?: Date | null;
    finishedAt?: Date | null;
  };
  createdBy: Types.ObjectId;
  createdByName?: string | null;
  endedAt?: Date | null;
  endedBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const announcementSchema = new Schema<IAnnouncement>(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    audience: { type: String, enum: ANNOUNCEMENT_AUDIENCES, required: true },
    tone: { type: String, enum: ANNOUNCEMENT_TONES, default: 'INFO' },
    link: { type: String, default: null, maxlength: 300 },
    linkLabel: { type: String, default: null, maxlength: 40 },
    sendInApp: { type: Boolean, default: true },
    showBanner: { type: Boolean, default: false },
    bannerEndsAt: { type: Date, default: null },
    sendEmail: { type: Boolean, default: false },
    status: { type: String, enum: ['ACTIVE', 'ENDED'], default: 'ACTIVE', index: true },
    inAppRecipients: { type: Number, default: 0 },
    email: {
      status: { type: String, enum: ['NONE', 'QUEUED', 'SENDING', 'DONE'], default: 'NONE' },
      total: { type: Number, default: 0 },
      sent: { type: Number, default: 0 },
      cursor: { type: Schema.Types.ObjectId, default: null },
      leaseUntil: { type: Date, default: null },
      finishedAt: { type: Date, default: null },
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdByName: { type: String, default: null },
    endedAt: { type: Date, default: null },
    endedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

announcementSchema.index({ status: 1, showBanner: 1, createdAt: -1 });
announcementSchema.index({ 'email.status': 1 });

export const Announcement = model<IAnnouncement>('Announcement', announcementSchema);
