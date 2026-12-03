import { Request } from 'express';
import { Types } from 'mongoose';
import { Announcement, Notification, User } from '../models';
import { AnnouncementAudience, AnnouncementTone, IAnnouncement } from '../models/Announcement';
import { AppError } from '../utils/AppError';
import { paginationMeta } from '../utils/pagination';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { writeAudit } from './auditService';
import { sendAnnouncementEmail } from './emailService';

const INSERT_BATCH = 500;
const EMAIL_BATCH = 40;
const EMAIL_LEASE_MS = 2 * 60 * 1000;

/** Active accounts in an audience. Suspended and closed accounts never receive broadcasts. */
function audienceFilter(audience: AnnouncementAudience): Record<string, unknown> {
  const base = { status: 'ACTIVE' };
  switch (audience) {
    case 'CUSTOMERS':
      return { ...base, role: 'CUSTOMER' };
    case 'AGENTS':
      return { ...base, role: 'CUSTOMER', 'agent.status': 'APPROVED' };
    case 'STAFF':
      return { ...base, role: { $in: ['SUPPORT', 'ADMIN'] } };
    default:
      return base;
  }
}

function inAudience(
  user: { role: string; agent?: { status?: string } | null },
  audience: AnnouncementAudience
): boolean {
  if (audience === 'ALL') return true;
  if (audience === 'STAFF') return user.role === 'SUPPORT' || user.role === 'ADMIN';
  if (audience === 'CUSTOMERS') return user.role === 'CUSTOMER';
  return user.role === 'CUSTOMER' && user.agent?.status === 'APPROVED';
}

/** Internal app paths or https links only; never javascript: or similar. */
function normaliseLink(link: string | undefined): string | null {
  const value = link?.trim();
  if (!value) return null;
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.toString();
  } catch {
    // fall through
  }
  throw AppError.badRequest('Links must be an app path such as /dashboard/data, or an https:// address.', 'INVALID_LINK');
}

function absoluteLink(link: string | null | undefined): string | null {
  if (!link) return null;
  return link.startsWith('/') ? `${env.CLIENT_URL.replace(/\/$/, '')}${link}` : link;
}

export async function getAudienceSizes() {
  const audiences: AnnouncementAudience[] = ['ALL', 'CUSTOMERS', 'AGENTS', 'STAFF'];
  const counts = await Promise.all(audiences.map((a) => User.countDocuments(audienceFilter(a))));
  return Object.fromEntries(audiences.map((a, i) => [a, counts[i]])) as Record<AnnouncementAudience, number>;
}

type AnnouncementRecord = Pick<
  IAnnouncement,
  | 'title' | 'body' | 'audience' | 'tone' | 'link' | 'linkLabel' | 'sendInApp' | 'showBanner'
  | 'bannerEndsAt' | 'sendEmail' | 'status' | 'inAppRecipients' | 'email' | 'createdByName'
  | 'createdAt' | 'endedAt'
> & { _id: unknown };

function serialise(a: AnnouncementRecord) {
  return {
    id: String(a._id),
    title: a.title,
    body: a.body,
    audience: a.audience,
    tone: a.tone,
    link: a.link ?? null,
    linkLabel: a.linkLabel ?? null,
    sendInApp: a.sendInApp,
    showBanner: a.showBanner,
    bannerEndsAt: a.bannerEndsAt ?? null,
    sendEmail: a.sendEmail,
    status: a.status,
    inAppRecipients: a.inAppRecipients,
    email: { status: a.email?.status ?? 'NONE', total: a.email?.total ?? 0, sent: a.email?.sent ?? 0 },
    createdByName: a.createdByName ?? null,
    createdAt: a.createdAt,
    endedAt: a.endedAt ?? null,
  };
}

export async function createAnnouncement(
  actor: { id: string; name: string; role: string },
  input: {
    title: string;
    body: string;
    audience: AnnouncementAudience;
    tone: AnnouncementTone;
    link?: string;
    linkLabel?: string;
    sendInApp: boolean;
    showBanner: boolean;
    bannerEndsAt?: string;
    sendEmail: boolean;
  },
  req: Request
) {
  if (!input.sendInApp && !input.showBanner && !input.sendEmail) {
    throw AppError.badRequest('Choose at least one way to deliver this announcement.', 'NO_CHANNEL');
  }
  const bannerEndsAt = input.showBanner && input.bannerEndsAt ? new Date(input.bannerEndsAt) : null;
  if (bannerEndsAt && bannerEndsAt.getTime() <= Date.now()) {
    throw AppError.badRequest('The banner end time must be in the future.', 'INVALID_BANNER_END');
  }
  const link = normaliseLink(input.link);
  const filter = audienceFilter(input.audience);
  const emailTotal = input.sendEmail
    ? await User.countDocuments({ ...filter, emailVerifiedAt: { $ne: null } })
    : 0;

  const announcement = await Announcement.create({
    title: input.title,
    body: input.body,
    audience: input.audience,
    tone: input.tone,
    link,
    linkLabel: link ? input.linkLabel?.trim() || null : null,
    sendInApp: input.sendInApp,
    showBanner: input.showBanner,
    bannerEndsAt,
    sendEmail: input.sendEmail,
    email: { status: input.sendEmail ? 'QUEUED' : 'NONE', total: emailTotal, sent: 0 },
    createdBy: new Types.ObjectId(actor.id),
    createdByName: actor.name,
  });

  // In-app notifications are written in batches straight away, so they show
  // up in every recipient's notification bell immediately.
  let inAppRecipients = 0;
  if (input.sendInApp) {
    let lastId: Types.ObjectId | null = null;
    for (;;) {
      const page: Array<{ _id: Types.ObjectId }> = await User.find({
        ...filter,
        ...(lastId ? { _id: { $gt: lastId } } : {}),
      })
        .sort({ _id: 1 })
        .limit(INSERT_BATCH)
        .select('_id')
        .lean();
      if (!page.length) break;
      await Notification.insertMany(
        page.map((user) => ({
          userId: user._id,
          type: 'SYSTEM',
          title: input.title.slice(0, 150),
          body: input.body.slice(0, 1000),
          link: link?.startsWith('/') ? link : null,
          metadata: { announcementId: String(announcement._id), tone: input.tone },
        })),
        { ordered: false }
      );
      inAppRecipients += page.length;
      lastId = page[page.length - 1]._id;
    }
    await Announcement.updateOne({ _id: announcement._id }, { $set: { inAppRecipients } });
  }

  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'ANNOUNCEMENT_SENT',
    entityType: 'Announcement',
    entityId: String(announcement._id),
    metadata: {
      title: input.title,
      audience: input.audience,
      inAppRecipients,
      emailRecipients: emailTotal,
      banner: input.showBanner,
    },
    req,
  });

  const saved = await Announcement.findById(announcement._id).lean();
  if (!saved) throw AppError.notFound('Announcement not found');
  return serialise(saved);
}

export async function listAnnouncements(options: { page: number; limit: number }) {
  const [items, total, audienceSizes] = await Promise.all([
    Announcement.find()
      .sort({ createdAt: -1 })
      .skip((options.page - 1) * options.limit)
      .limit(options.limit)
      .lean(),
    Announcement.countDocuments(),
    getAudienceSizes(),
  ]);
  return {
    announcements: items.map((a) => serialise(a)),
    audienceSizes,
    pagination: paginationMeta(total, options.page, options.limit),
  };
}

/** Stops the banner showing. Delivered notifications and emails stay delivered. */
export async function endAnnouncement(actor: { id: string; name: string; role: string }, id: string, req: Request) {
  if (!Types.ObjectId.isValid(id)) throw AppError.badRequest('Invalid announcement id');
  const updated = await Announcement.findOneAndUpdate(
    { _id: id, status: 'ACTIVE' },
    { $set: { status: 'ENDED', endedAt: new Date(), endedBy: new Types.ObjectId(actor.id) } },
    { new: true }
  ).lean();
  if (!updated) {
    const exists = await Announcement.exists({ _id: id });
    if (!exists) throw AppError.notFound('Announcement not found');
    throw AppError.conflict('This announcement has already ended.', 'ANNOUNCEMENT_ENDED');
  }
  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'ANNOUNCEMENT_ENDED',
    entityType: 'Announcement',
    entityId: id,
    req,
  });
  return serialise(updated);
}

/** Banners the signed-in user should currently see, newest first. */
export async function getActiveBanners(userId: string) {
  const user = await User.findById(userId).select('role agent.status').lean();
  if (!user) return [];
  const now = new Date();
  const banners = await Announcement.find({
    status: 'ACTIVE',
    showBanner: true,
    $or: [{ bannerEndsAt: null }, { bannerEndsAt: { $gt: now } }],
  })
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();
  return banners
    .filter((a) => inAudience(user, a.audience))
    .slice(0, 3)
    .map((a) => ({
      id: String(a._id),
      title: a.title,
      body: a.body,
      tone: a.tone,
      link: a.link ?? null,
      linkLabel: a.linkLabel ?? null,
      createdAt: a.createdAt,
    }));
}

/**
 * Sends one batch of queued announcement emails. Called by the scheduler.
 * A lease stops two workers sending the same batch, and the cursor means a
 * restart resumes where it stopped instead of emailing people twice.
 */
export async function processAnnouncementEmails(): Promise<{ sent: number }> {
  const now = new Date();
  const claimed = await Announcement.findOneAndUpdate(
    {
      'email.status': { $in: ['QUEUED', 'SENDING'] },
      $or: [{ 'email.leaseUntil': null }, { 'email.leaseUntil': { $lt: now } }],
    },
    { $set: { 'email.status': 'SENDING', 'email.leaseUntil': new Date(now.getTime() + EMAIL_LEASE_MS) } },
    { new: true, sort: { createdAt: 1 } }
  ).lean();
  if (!claimed) return { sent: 0 };

  const cursor = claimed.email?.cursor ?? null;
  const recipients = await User.find({
    ...audienceFilter(claimed.audience),
    emailVerifiedAt: { $ne: null },
    ...(cursor ? { _id: { $gt: cursor } } : {}),
  })
    .sort({ _id: 1 })
    .limit(EMAIL_BATCH)
    .select('_id email fullName')
    .lean();

  if (!recipients.length) {
    await Announcement.updateOne(
      { _id: claimed._id },
      { $set: { 'email.status': 'DONE', 'email.leaseUntil': null, 'email.finishedAt': new Date() } }
    );
    return { sent: 0 };
  }

  const linkUrl = absoluteLink(claimed.link);
  let sent = 0;
  for (const user of recipients) {
    try {
      await sendAnnouncementEmail({
        to: user.email,
        fullName: user.fullName,
        title: claimed.title,
        body: claimed.body,
        linkUrl,
        linkLabel: claimed.linkLabel,
      });
      sent += 1;
    } catch (error) {
      logger.error({ err: error, announcementId: String(claimed._id) }, 'Announcement email failed');
    }
  }
  await Announcement.updateOne(
    { _id: claimed._id },
    {
      $set: { 'email.cursor': recipients[recipients.length - 1]._id, 'email.leaseUntil': null },
      $inc: { 'email.sent': sent },
    }
  );
  return { sent };
}
