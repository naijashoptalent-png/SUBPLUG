import { Types } from 'mongoose';
import { LedgerEntry, Referral, Transaction, User } from '../models';
import { AppError } from '../utils/AppError';
import { paginationMeta } from '../utils/pagination';
import { getSetting } from './settingsService';
import { creditWallet } from './walletService';
import { notify } from './notificationService';
import { logger } from '../config/logger';
import { formatNaira } from '../utils/money';

/**
 * Called after a confirmed successful purchase. Awards the referrer exactly
 * once, only after the configured qualifying purchase threshold is reached.
 * Ledger idempotency prevents duplicate payouts.
 */
export async function qualifyReferral(
  userId: string,
  transactionId: string,
  payableMinor: number
): Promise<void> {
  try {
    const settings = await getSetting('referrals');
    if (!settings.enabled) return;
    if (payableMinor < settings.qualifyingPurchaseMinor) return;

    const referral = await Referral.findOne({ referredUserId: userId, status: 'PENDING' });
    if (!referral) return;

    referral.status = 'QUALIFIED';
    referral.qualifyingTransactionId = transactionId as unknown as import('mongoose').Types.ObjectId;
    referral.qualifiedAt = new Date();
    await referral.save();

    const referrer = await User.findById(referral.referrerId).lean();
    if (!referrer || referrer.status !== 'ACTIVE') {
      referral.status = 'REJECTED';
      referral.statusReason = 'Referrer account was not active when the reward became due';
      await referral.save();
      return;
    }

    // Abuse guard: only real successful transactions qualify (caller guarantees this).
    const successfulCount = await Transaction.countDocuments({
      userId: referral.referredUserId,
      status: 'SUCCESSFUL',
    });
    if (successfulCount < 1) return;

    const referrerReferralCount = await Referral.countDocuments({
      referrerId: referral.referrerId,
      status: 'REWARDED',
    });
    if (referrerReferralCount >= settings.maxReferralsPerUser) {
      logger.warn({ referrerId: referral.referrerId }, 'Referral reward cap reached');
      referral.status = 'REJECTED';
      referral.statusReason = `Referrer reached the limit of ${settings.maxReferralsPerUser} paid referrals`;
      await referral.save();
      return;
    }

    const reward = settings.rewardMinor;
    if (reward <= 0) {
      referral.status = 'REJECTED';
      referral.statusReason = 'Referral reward was set to ₦0 at the time';
      await referral.save();
      return;
    }

    await creditWallet({
      userId: String(referral.referrerId),
      amountMinor: reward,
      type: 'REFERRAL_REWARD',
      idempotencyKey: `referral-reward:${String(referral._id)}`,
      description: `Referral reward for ${referral.code}`,
      metadata: { referredUserId: userId, transactionId },
    });

    referral.status = 'REWARDED';
    referral.rewardMinor = reward;
    referral.rewardedAt = new Date();
    await referral.save();

    await notify({
      userId: String(referral.referrerId),
      type: 'REFERRAL',
      title: 'Referral reward earned',
      body: `${formatNaira(reward)} was added to your wallet because your referral made a qualifying purchase.`,
      link: '/dashboard/referrals',
    });
  } catch (error) {
    // Referral failure must never affect a completed purchase.
    logger.error({ err: error, userId, transactionId }, 'Referral qualification failed');
  }
}

export async function getReferralSummary(userId: string) {
  const [settings, referrals, user] = await Promise.all([
    getSetting('referrals'),
    Referral.find({ referrerId: userId }).populate('referredUserId', 'fullName createdAt').sort({ createdAt: -1 }).lean(),
    User.findById(userId).select('referralCode').lean(),
  ]);
  const rewarded = referrals.filter((r) => r.status === 'REWARDED');
  const pending = referrals.filter((r) => r.status === 'PENDING' || r.status === 'QUALIFIED');
  return {
    enabled: settings.enabled,
    code: user?.referralCode ?? '',
    rewardMinor: settings.rewardMinor,
    qualifyingPurchaseMinor: settings.qualifyingPurchaseMinor,
    totals: {
      referrals: referrals.length,
      pending: pending.length,
      rewarded: rewarded.length,
      earnedMinor: rewarded.reduce((sum, r) => sum + (r.rewardMinor ?? 0), 0),
    },
    referrals: referrals.map((r) => {
      const referred = r.referredUserId as unknown as { fullName?: string; createdAt?: Date } | null;
      return {
        id: String(r._id),
        referredName: referred?.fullName ?? 'User',
        status: r.status,
        rewardMinor: r.rewardMinor,
        createdAt: r.createdAt,
        rewardedAt: r.rewardedAt,
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------

type AdminReferralStatus = 'PENDING' | 'QUALIFIED' | 'REWARDED' | 'REJECTED';

/** Users whose name, email, phone or referral code matches a search term. */
async function matchingUserIds(search: string): Promise<Types.ObjectId[]> {
  const safe = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const users = await User.find({
    $or: [
      { fullName: { $regex: safe, $options: 'i' } },
      { email: { $regex: safe, $options: 'i' } },
      { phone: { $regex: safe } },
      { referralCode: { $regex: safe, $options: 'i' } },
    ],
  })
    .select('_id')
    .limit(500)
    .lean();
  return users.map((u) => u._id);
}

/** Programme-wide totals, cross-checked against the ledger. */
export async function getReferralProgrammeSummary() {
  const [settings, byStatus, referrers, ledger] = await Promise.all([
    getSetting('referrals'),
    Referral.aggregate<{ _id: AdminReferralStatus; count: number; rewardMinor: number }>([
      { $group: { _id: '$status', count: { $sum: 1 }, rewardMinor: { $sum: '$rewardMinor' } } },
    ]),
    Referral.distinct('referrerId'),
    LedgerEntry.aggregate<{ total: number }>([
      { $match: { type: 'REFERRAL_REWARD' } },
      { $group: { _id: null, total: { $sum: '$amountMinor' } } },
    ]),
  ]);
  const get = (status: AdminReferralStatus) => byStatus.find((s) => s._id === status);
  return {
    settings: {
      enabled: settings.enabled,
      rewardMinor: settings.rewardMinor,
      qualifyingPurchaseMinor: settings.qualifyingPurchaseMinor,
      maxReferralsPerUser: settings.maxReferralsPerUser,
    },
    totalReferrals: byStatus.reduce((sum, s) => sum + s.count, 0),
    referrers: referrers.length,
    pending: (get('PENDING')?.count ?? 0) + (get('QUALIFIED')?.count ?? 0),
    rewarded: get('REWARDED')?.count ?? 0,
    rejected: get('REJECTED')?.count ?? 0,
    paidOutMinor: get('REWARDED')?.rewardMinor ?? 0,
    // Independent figure from the immutable ledger. It should equal
    // paidOutMinor; a difference means something needs investigating.
    ledgerPaidOutMinor: ledger[0]?.total ?? 0,
  };
}

/** One row per person who has referred anyone, with their earnings. */
export async function listReferrersAdmin(options: { page: number; limit: number; search?: string }) {
  const match: Record<string, unknown> = {};
  if (options.search) match.referrerId = { $in: await matchingUserIds(options.search) };

  const [rows, totalRows] = await Promise.all([
    Referral.aggregate<{
      _id: Types.ObjectId;
      total: number;
      rewarded: number;
      pending: number;
      rejected: number;
      earnedMinor: number;
      lastReferralAt: Date;
    }>([
      { $match: match },
      {
        $group: {
          _id: '$referrerId',
          total: { $sum: 1 },
          rewarded: { $sum: { $cond: [{ $eq: ['$status', 'REWARDED'] }, 1, 0] } },
          pending: { $sum: { $cond: [{ $in: ['$status', ['PENDING', 'QUALIFIED']] }, 1, 0] } },
          rejected: { $sum: { $cond: [{ $eq: ['$status', 'REJECTED'] }, 1, 0] } },
          earnedMinor: { $sum: { $cond: [{ $eq: ['$status', 'REWARDED'] }, '$rewardMinor', 0] } },
          lastReferralAt: { $max: '$createdAt' },
        },
      },
      { $sort: { earnedMinor: -1, total: -1, lastReferralAt: -1 } },
      { $skip: (options.page - 1) * options.limit },
      { $limit: options.limit },
    ]),
    Referral.aggregate<{ count: number }>([{ $match: match }, { $group: { _id: '$referrerId' } }, { $count: 'count' }]),
  ]);
  const users = await User.find({ _id: { $in: rows.map((r) => r._id) } })
    .select('fullName email phone referralCode status createdAt')
    .lean();
  const userById = new Map(users.map((u) => [String(u._id), u]));

  return {
    referrers: rows.map((row) => {
      const user = userById.get(String(row._id));
      return {
        id: String(row._id),
        fullName: user?.fullName ?? 'Deleted user',
        email: user?.email ?? null,
        phone: user?.phone ?? null,
        referralCode: user?.referralCode ?? null,
        accountStatus: user?.status ?? null,
        total: row.total,
        rewarded: row.rewarded,
        pending: row.pending,
        rejected: row.rejected,
        earnedMinor: row.earnedMinor,
        lastReferralAt: row.lastReferralAt,
      };
    }),
    pagination: paginationMeta(totalRows[0]?.count ?? 0, options.page, options.limit),
  };
}

/** Every referral with both people's details and the qualifying purchase. */
export async function listReferralsAdmin(options: {
  page: number;
  limit: number;
  status?: string;
  search?: string;
  referrerId?: string;
}) {
  const filter: Record<string, unknown> = {};
  if (options.status === 'PENDING') filter.status = { $in: ['PENDING', 'QUALIFIED'] };
  else if (options.status) filter.status = options.status;
  if (options.referrerId) {
    if (!Types.ObjectId.isValid(options.referrerId)) throw AppError.badRequest('Invalid referrer id');
    filter.referrerId = new Types.ObjectId(options.referrerId);
  }
  if (options.search) {
    const ids = await matchingUserIds(options.search);
    filter.$or = [{ referrerId: { $in: ids } }, { referredUserId: { $in: ids } }, { code: options.search.toUpperCase() }];
  }

  const [referrals, total] = await Promise.all([
    Referral.find(filter)
      .sort({ createdAt: -1 })
      .skip((options.page - 1) * options.limit)
      .limit(options.limit)
      .lean(),
    Referral.countDocuments(filter),
  ]);
  const userIds = referrals.flatMap((r) => [r.referrerId, r.referredUserId]);
  const txIds = referrals.map((r) => r.qualifyingTransactionId).filter(Boolean);
  const [users, transactions, settings] = await Promise.all([
    User.find({ _id: { $in: userIds } }).select('fullName email phone referralCode status createdAt').lean(),
    Transaction.find({ _id: { $in: txIds } }).select('reference service payableMinor status createdAt').lean(),
    getSetting('referrals'),
  ]);
  const userById = new Map(users.map((u) => [String(u._id), u]));
  const txById = new Map(transactions.map((t) => [String(t._id), t]));
  const person = (id: Types.ObjectId) => {
    const u = userById.get(String(id));
    return {
      id: String(id),
      fullName: u?.fullName ?? 'Deleted user',
      email: u?.email ?? null,
      phone: u?.phone ?? null,
      referralCode: u?.referralCode ?? null,
      accountStatus: u?.status ?? null,
      joinedAt: u?.createdAt ?? null,
    };
  };

  return {
    referrals: referrals.map((r) => {
      const tx = r.qualifyingTransactionId ? txById.get(String(r.qualifyingTransactionId)) : undefined;
      return {
        id: String(r._id),
        code: r.code,
        status: r.status,
        statusReason:
          r.statusReason ??
          (r.status === 'PENDING'
            ? `Waiting for a first purchase of at least ${formatNaira(settings.qualifyingPurchaseMinor)}`
            : null),
        rewardMinor: r.rewardMinor,
        referrer: person(r.referrerId),
        referred: person(r.referredUserId),
        qualifyingTransaction: tx
          ? {
              reference: tx.reference,
              service: tx.service,
              payableMinor: tx.payableMinor,
              status: tx.status,
              createdAt: tx.createdAt,
            }
          : null,
        createdAt: r.createdAt,
        qualifiedAt: r.qualifiedAt ?? null,
        rewardedAt: r.rewardedAt ?? null,
      };
    }),
    pagination: paginationMeta(total, options.page, options.limit),
  };
}
