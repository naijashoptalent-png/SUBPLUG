import { Request } from 'express';
import { Types } from 'mongoose';
import { Transaction, User } from '../models';
import { AppError } from '../utils/AppError';
import { paginationMeta } from '../utils/pagination';
import { AGENT_STATUSES, AgentStatus, AgentVolumeBand, DEFAULT_SETTINGS } from '../config/constants';
import { PricingContext, STANDARD_PRICING } from './pricingTier';
import { getSetting } from './settingsService';
import { notify } from './notificationService';
import { writeAudit } from './auditService';
import { getWallet } from './walletService';
import { listCablePackages, listCableProviders, listDataPlans } from './catalogueService';

export type AgentPricingSettings = typeof DEFAULT_SETTINGS.agentPricing;

function clampPercent(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 50) : 0;
}

function agentStatusOf(user: { agent?: { status?: AgentStatus } | null }): AgentStatus {
  return user.agent?.status ?? 'NONE';
}

/**
 * Agent pricing applies only to an active customer whose agent tier is
 * approved, and only while the platform-wide switch is on.
 */
export async function resolvePricing(userId: string | undefined): Promise<PricingContext> {
  if (!userId || !Types.ObjectId.isValid(userId)) return STANDARD_PRICING;
  const [settings, user] = await Promise.all([
    getSetting('agentPricing'),
    User.findById(userId).select('role status agent.status').lean(),
  ]);
  if (!settings.enabled || !user) return STANDARD_PRICING;
  if (user.role !== 'CUSTOMER' || user.status !== 'ACTIVE' || agentStatusOf(user) !== 'APPROVED') {
    return STANDARD_PRICING;
  }
  return {
    tier: 'AGENT',
    dataDiscountPercent: clampPercent(settings.dataDiscountPercent),
    cableDiscountPercent: clampPercent(settings.cableDiscountPercent),
    waiveFees: Boolean(settings.waiveFees),
  };
}

const VOLUME_LABELS: Record<AgentVolumeBand, string> = {
  UNDER_50K: 'Under ₦50,000',
  '50K_TO_200K': '₦50,000 – ₦200,000',
  '200K_TO_1M': '₦200,000 – ₦1,000,000',
  OVER_1M: 'Over ₦1,000,000',
};

function serialiseApplication(agent: NonNullable<Awaited<ReturnType<typeof loadUser>>>['agent']) {
  if (!agent) return null;
  return {
    status: agent.status,
    businessName: agent.businessName ?? null,
    businessPhone: agent.businessPhone ?? null,
    location: agent.location ?? null,
    expectedMonthlyVolume: agent.expectedMonthlyVolume ?? null,
    expectedMonthlyVolumeLabel: agent.expectedMonthlyVolume ? VOLUME_LABELS[agent.expectedMonthlyVolume] : null,
    note: agent.note ?? null,
    appliedAt: agent.appliedAt ?? null,
    reviewedAt: agent.reviewedAt ?? null,
    approvedAt: agent.approvedAt ?? null,
    decisionReason: agent.decisionReason ?? null,
  };
}

async function loadUser(userId: string) {
  return User.findById(userId).select('fullName email phone role status emailVerifiedAt agent').lean();
}

function publicBenefits(settings: AgentPricingSettings) {
  return {
    pricingEnabled: Boolean(settings.enabled),
    applicationsOpen: Boolean(settings.applicationsOpen),
    dataDiscountPercent: clampPercent(settings.dataDiscountPercent),
    cableDiscountPercent: clampPercent(settings.cableDiscountPercent),
    waiveFees: Boolean(settings.waiveFees),
  };
}

/** Status, application and benefits for the signed-in customer. */
export async function getAgentOverview(userId: string) {
  const [user, settings] = await Promise.all([loadUser(userId), getSetting('agentPricing')]);
  if (!user) throw AppError.notFound('User not found');
  return {
    status: agentStatusOf(user),
    eligible: user.role === 'CUSTOMER',
    application: serialiseApplication(user.agent),
    benefits: publicBenefits(settings),
  };
}

export async function applyForAgent(input: {
  userId: string;
  businessName: string;
  businessPhone?: string;
  location: string;
  expectedMonthlyVolume: AgentVolumeBand;
  note?: string;
  req: Request;
}) {
  const [user, settings] = await Promise.all([loadUser(input.userId), getSetting('agentPricing')]);
  if (!user) throw AppError.notFound('User not found');
  if (user.role !== 'CUSTOMER') {
    throw AppError.forbidden('Staff accounts cannot become agents.', 'AGENT_NOT_ELIGIBLE');
  }
  if (!settings.applicationsOpen) {
    throw AppError.serviceUnavailable('Agent applications are closed right now.', 'AGENT_APPLICATIONS_CLOSED');
  }
  if (!user.emailVerifiedAt) {
    throw AppError.forbidden('Verify your email address before applying.', 'EMAIL_NOT_VERIFIED');
  }
  const current = agentStatusOf(user);
  if (current === 'PENDING') throw AppError.conflict('Your application is already under review.', 'AGENT_APPLICATION_PENDING');
  if (current === 'APPROVED') throw AppError.conflict('You are already an agent.', 'AGENT_ALREADY_APPROVED');
  if (current === 'SUSPENDED') {
    throw AppError.forbidden('Your agent account is suspended. Contact support.', 'AGENT_SUSPENDED');
  }

  // The status precondition makes a double submit a no-op instead of a race.
  const updated = await User.findOneAndUpdate(
    { _id: input.userId, $or: [{ agent: null }, { 'agent.status': { $in: ['NONE', 'REJECTED'] } }] },
    {
      $set: {
        agent: {
          status: 'PENDING',
          businessName: input.businessName,
          businessPhone: input.businessPhone || undefined,
          location: input.location,
          expectedMonthlyVolume: input.expectedMonthlyVolume,
          note: input.note || undefined,
          appliedAt: new Date(),
        },
      },
    },
    { new: true }
  ).lean();
  if (!updated) throw AppError.conflict('Your application could not be submitted. Refresh and try again.', 'AGENT_STATE_CHANGED');

  await writeAudit({
    actorId: input.userId,
    actorRole: user.role,
    action: 'AGENT_APPLICATION_SUBMITTED',
    entityType: 'User',
    entityId: input.userId,
    metadata: { businessName: input.businessName, expectedMonthlyVolume: input.expectedMonthlyVolume },
    req: input.req,
  });
  await notify({
    userId: input.userId,
    type: 'SYSTEM',
    title: 'Agent application received',
    body: 'We are reviewing your application. You will be notified as soon as a decision is made.',
    link: '/dashboard/agent',
  });
  return getAgentOverview(input.userId);
}

function startOfLagosDay(now = new Date()): Date {
  const lagos = new Date(now.getTime() + 60 * 60 * 1000);
  lagos.setUTCHours(0, 0, 0, 0);
  return new Date(lagos.getTime() - 60 * 60 * 1000);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Sales performance for an approved agent. Read-only. */
export async function getAgentDashboard(userId: string) {
  const user = await loadUser(userId);
  if (!user) throw AppError.notFound('User not found');
  if (agentStatusOf(user) !== 'APPROVED') {
    throw AppError.forbidden('The agent dashboard is available to approved agents only.', 'AGENT_REQUIRED');
  }

  const owner = new Types.ObjectId(userId);
  const today = startOfLagosDay();
  const since7 = new Date(today.getTime() - 6 * DAY_MS);
  const since30 = new Date(today.getTime() - 29 * DAY_MS);
  const savingsExpr = { $ifNull: ['$metadata.agentSavingsMinor', 0] };
  const sumWhen = (since: Date, field: unknown) => ({
    $sum: { $cond: [{ $gte: ['$createdAt', since] }, field, 0] },
  });

  const [wallet, settings, [stats], pendingCount, recent] = await Promise.all([
    getWallet(userId),
    getSetting('agentPricing'),
    Transaction.aggregate<{
      totals: Array<Record<string, number>>;
      byService: Array<{ _id: string; count: number; volumeMinor: number }>;
      daily: Array<{ _id: string; volumeMinor: number; count: number }>;
    }>([
      { $match: { userId: owner, status: 'SUCCESSFUL' } },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: null,
                todayCount: sumWhen(today, 1),
                todayVolumeMinor: sumWhen(today, '$payableMinor'),
                weekCount: sumWhen(since7, 1),
                weekVolumeMinor: sumWhen(since7, '$payableMinor'),
                monthCount: sumWhen(since30, 1),
                monthVolumeMinor: sumWhen(since30, '$payableMinor'),
                monthSavingsMinor: sumWhen(since30, savingsExpr),
                lifetimeCount: { $sum: 1 },
                lifetimeVolumeMinor: { $sum: '$payableMinor' },
                lifetimeSavingsMinor: { $sum: savingsExpr },
              },
            },
          ],
          byService: [
            { $match: { createdAt: { $gte: since30 } } },
            { $group: { _id: '$service', count: { $sum: 1 }, volumeMinor: { $sum: '$payableMinor' } } },
            { $sort: { volumeMinor: -1 } },
          ],
          daily: [
            { $match: { createdAt: { $gte: since30 } } },
            {
              $group: {
                _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Africa/Lagos' } },
                volumeMinor: { $sum: '$payableMinor' },
                count: { $sum: 1 },
              },
            },
            { $sort: { _id: 1 } },
          ],
        },
      },
    ]),
    Transaction.countDocuments({ userId: owner, status: { $in: ['PENDING', 'PROCESSING', 'REQUIRES_REVIEW'] } }),
    Transaction.find({ userId: owner })
      .sort({ createdAt: -1 })
      .limit(6)
      .select('reference service status payableMinor discountMinor recipient plan createdAt metadata.pricingTier')
      .lean(),
  ]);

  const totals = stats?.totals[0] ?? {};
  const pick = (key: string) => Number(totals[key] ?? 0);

  // Fill missing days so the chart shows a continuous 30-day axis.
  const byDay = new Map((stats?.daily ?? []).map((d) => [d._id, d]));
  const daily = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(since30.getTime() + index * DAY_MS + 60 * 60 * 1000).toISOString().slice(0, 10);
    const day = byDay.get(date);
    return { date, volumeMinor: day?.volumeMinor ?? 0, count: day?.count ?? 0 };
  });

  return {
    agent: {
      businessName: user.agent?.businessName ?? user.fullName,
      approvedAt: user.agent?.approvedAt ?? null,
    },
    wallet: { balanceMinor: wallet.balanceMinor, currency: wallet.currency, status: wallet.status },
    today: { count: pick('todayCount'), volumeMinor: pick('todayVolumeMinor') },
    week: { count: pick('weekCount'), volumeMinor: pick('weekVolumeMinor') },
    month: { count: pick('monthCount'), volumeMinor: pick('monthVolumeMinor'), savingsMinor: pick('monthSavingsMinor') },
    lifetime: {
      count: pick('lifetimeCount'),
      volumeMinor: pick('lifetimeVolumeMinor'),
      savingsMinor: pick('lifetimeSavingsMinor'),
    },
    pendingCount,
    byService: (stats?.byService ?? []).map((s) => ({ service: s._id, count: s.count, volumeMinor: s.volumeMinor })),
    daily,
    recent: recent.map((t) => ({
      reference: t.reference,
      service: t.service,
      status: t.status,
      payableMinor: t.payableMinor,
      discountMinor: t.discountMinor,
      agentPriced: (t.metadata as Record<string, unknown> | undefined)?.pricingTier === 'AGENT',
      recipient: t.recipient,
      planName: t.plan?.name ?? null,
      createdAt: t.createdAt,
    })),
    benefits: publicBenefits(settings),
  };
}

/** Standard and agent prices side by side, for an approved agent. */
export async function getAgentPriceList(userId: string) {
  const user = await loadUser(userId);
  if (!user) throw AppError.notFound('User not found');
  if (agentStatusOf(user) !== 'APPROVED') {
    throw AppError.forbidden('The agent price list is available to approved agents only.', 'AGENT_REQUIRED');
  }
  const pricing = await resolvePricing(userId);
  const [pricingSettings, discounts, dataPlans, cableProviders] = await Promise.all([
    getSetting('pricing'),
    getSetting('discounts'),
    listDataPlans(undefined, pricing),
    listCableProviders(),
  ]);
  const cable = await Promise.all(
    cableProviders.map(async (provider) => ({
      provider: provider.code,
      name: provider.name,
      packages: await listCablePackages(provider.code, pricing),
    }))
  );
  return {
    tier: pricing.tier,
    data: dataPlans,
    cable,
    fees: {
      waived: pricing.waiveFees,
      airtimeServiceFeePercent: discounts.serviceFeePercent,
      electricityFeeMinor: pricingSettings.electricityFeeMinor,
      cableFeeMinor: pricingSettings.cableFeeMinor,
    },
  };
}

// ---------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------

export async function listAgents(options: { page: number; limit: number; status?: string; search?: string }) {
  const filter: Record<string, unknown> = {
    'agent.status': options.status && options.status !== 'NONE' ? options.status : { $in: AGENT_STATUSES.filter((s) => s !== 'NONE') },
  };
  if (options.search) {
    const safe = options.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { fullName: { $regex: safe, $options: 'i' } },
      { email: { $regex: safe, $options: 'i' } },
      { phone: { $regex: safe } },
      { 'agent.businessName': { $regex: safe, $options: 'i' } },
    ];
  }
  const [users, total, counts] = await Promise.all([
    User.find(filter)
      .sort({ 'agent.appliedAt': -1 })
      .skip((options.page - 1) * options.limit)
      .limit(options.limit)
      .select('fullName email phone status agent createdAt')
      .lean(),
    User.countDocuments(filter),
    User.aggregate<{ _id: AgentStatus; count: number }>([
      { $match: { 'agent.status': { $in: AGENT_STATUSES.filter((s) => s !== 'NONE') } } },
      { $group: { _id: '$agent.status', count: { $sum: 1 } } },
    ]),
  ]);

  const since30 = new Date(Date.now() - 30 * DAY_MS);
  const volumes = users.length
    ? await Transaction.aggregate<{ _id: Types.ObjectId; count: number; volumeMinor: number }>([
        { $match: { userId: { $in: users.map((u) => u._id) }, status: 'SUCCESSFUL', createdAt: { $gte: since30 } } },
        { $group: { _id: '$userId', count: { $sum: 1 }, volumeMinor: { $sum: '$payableMinor' } } },
      ])
    : [];
  const volumeByUser = new Map(volumes.map((v) => [String(v._id), v]));

  // Network-wide agent sales, independent of the page being viewed.
  const approvedIds = await User.find({ 'agent.status': 'APPROVED' }).distinct('_id');
  const [network] = approvedIds.length
    ? await Transaction.aggregate<{ count: number; volumeMinor: number }>([
        { $match: { userId: { $in: approvedIds }, status: 'SUCCESSFUL', createdAt: { $gte: since30 } } },
        { $group: { _id: null, count: { $sum: 1 }, volumeMinor: { $sum: '$payableMinor' } } },
      ])
    : [];

  return {
    network: { salesLast30Days: network?.count ?? 0, volumeLast30DaysMinor: network?.volumeMinor ?? 0 },
    agents: users.map((u) => ({
      id: String(u._id),
      fullName: u.fullName,
      email: u.email,
      phone: u.phone,
      accountStatus: u.status,
      application: serialiseApplication(u.agent),
      last30Days: {
        count: volumeByUser.get(String(u._id))?.count ?? 0,
        volumeMinor: volumeByUser.get(String(u._id))?.volumeMinor ?? 0,
      },
    })),
    counts: Object.fromEntries(counts.map((c) => [c._id, c.count])) as Partial<Record<AgentStatus, number>>,
    pagination: paginationMeta(total, options.page, options.limit),
  };
}

type ReviewAction = 'APPROVE' | 'REJECT' | 'SUSPEND' | 'REINSTATE';

const TRANSITIONS: Record<ReviewAction, { from: AgentStatus[]; to: AgentStatus; needsReason: boolean }> = {
  APPROVE: { from: ['PENDING'], to: 'APPROVED', needsReason: false },
  REJECT: { from: ['PENDING'], to: 'REJECTED', needsReason: true },
  SUSPEND: { from: ['APPROVED'], to: 'SUSPENDED', needsReason: true },
  REINSTATE: { from: ['SUSPENDED'], to: 'APPROVED', needsReason: false },
};

const DECISION_COPY: Record<ReviewAction, (reason?: string) => { title: string; body: string }> = {
  APPROVE: () => ({
    title: 'You are now a SubPlug agent',
    body: 'Your agent application was approved. Agent prices now apply to your purchases automatically.',
  }),
  REJECT: (reason) => ({
    title: 'Agent application not approved',
    body: `Your agent application was not approved${reason ? `: ${reason}` : '.'} You can update your details and apply again.`,
  }),
  SUSPEND: (reason) => ({
    title: 'Agent account suspended',
    body: `Agent pricing has been paused on your account${reason ? `: ${reason}` : '.'} Contact support for help.`,
  }),
  REINSTATE: () => ({
    title: 'Agent account reinstated',
    body: 'Agent pricing is active on your account again.',
  }),
};

export async function reviewAgent(
  actor: { id: string; name: string; role: string },
  userId: string,
  action: ReviewAction,
  reason: string | undefined,
  req: Request
) {
  if (!Types.ObjectId.isValid(userId)) throw AppError.badRequest('Invalid user id');
  const rule = TRANSITIONS[action];
  const trimmed = reason?.trim();
  if (rule.needsReason && !trimmed) {
    throw AppError.badRequest('Give a reason. The customer will see it.', 'REASON_REQUIRED');
  }
  const now = new Date();
  const set: Record<string, unknown> = {
    'agent.status': rule.to,
    'agent.reviewedAt': now,
    'agent.reviewedBy': new Types.ObjectId(actor.id),
    'agent.decisionReason': trimmed || null,
  };
  if (action === 'APPROVE') set['agent.approvedAt'] = now;

  // Conditional update: two admins acting at once cannot both win.
  const updated = await User.findOneAndUpdate(
    { _id: userId, role: 'CUSTOMER', 'agent.status': { $in: rule.from } },
    { $set: set },
    { new: true }
  ).lean();
  if (!updated) {
    const exists = await User.findById(userId).select('agent.status').lean();
    if (!exists) throw AppError.notFound('User not found');
    throw AppError.conflict(
      `This agent is ${agentStatusOf(exists).toLowerCase()}; that action is not available.`,
      'AGENT_STATE_CHANGED'
    );
  }

  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: `AGENT_${action}`,
    entityType: 'User',
    entityId: userId,
    metadata: { reason: trimmed ?? null, status: rule.to },
    req,
  });
  const copy = DECISION_COPY[action](trimmed);
  await notify({ userId, type: 'SYSTEM', title: copy.title, body: copy.body, link: '/dashboard/agent' });
  return { id: userId, status: rule.to, application: serialiseApplication(updated.agent) };
}
