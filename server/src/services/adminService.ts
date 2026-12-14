import { Request } from 'express';
import { Types } from 'mongoose';
import {
  AuditLog,
  LedgerEntry,
  Provider,
  Transaction,
  User,
  Wallet,
  WalletFunding,
} from '../models';
import { AppError } from '../utils/AppError';
import { paginationMeta } from '../utils/pagination';
import {
  getConfiguredProviderKeys,
  getServiceProviderKey,
  getVtuProvider,
  getVtuProviderByKey,
  isSwitchableService,
  normaliseSwitchableProvider,
  setProviderRouting,
  type SwitchableProvider,
  type SwitchableService,
} from '../providers';
import { getPaymentProvider, listAvailablePaymentMethods } from '../providers/paymentIndex';
import { enabledPaymentGatewayKeys, env } from '../config/env';
import { logger } from '../config/logger';
import { writeAudit } from './auditService';
import { adminAdjustWallet } from './walletService';
import { revokeAllSessions } from './tokenService';
import { notify } from './notificationService';
import { sendPasswordResetEmail, sendSecurityAlert } from './emailService';
import { randomToken, sha256 } from '../utils/crypto';
import { getAllSettings, getSetting, updateSetting } from './settingsService';
import { SETTING_KEYS } from '../config/constants';
import { agentPricingSettingSchema, brandingSettingSchema, fundingMethodsSettingSchema } from '../validators/schemas';
import { checkAndConfirmFunding, confirmFunding } from './fundingService';
import { isServicePurchasable, listAdminPlans, syncCatalogue } from './catalogueService';
import { supportsTransactions } from '../config/db';

export async function getOverview(days = 30) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [
    totalUsers,
    newUsers,
    statusAgg,
    serviceAgg,
    fundingAgg,
    revenueAgg,
    pendingCount,
    reviewFundings,
    providers,
    dailyAgg,
  ] = await Promise.all([
    User.countDocuments({ role: 'CUSTOMER' }),
    User.countDocuments({ role: 'CUSTOMER', createdAt: { $gte: since } }),
    Transaction.aggregate([{ $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$payableMinor' } } }]),
    Transaction.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: '$service', count: { $sum: 1 }, volumeMinor: { $sum: '$payableMinor' }, successful: { $sum: { $cond: [{ $eq: ['$status', 'SUCCESSFUL'] }, 1, 0] } } } },
    ]),
    WalletFunding.aggregate([
      { $match: { status: 'SUCCESSFUL', createdAt: { $gte: since } } },
      { $group: { _id: null, totalMinor: { $sum: '$amountMinor' }, count: { $sum: 1 } } },
    ]),
    Transaction.aggregate([
      { $match: { status: 'SUCCESSFUL', createdAt: { $gte: since } } },
      { $group: { _id: null, revenueMinor: { $sum: { $add: ['$marginMinor', '$feeMinor'] } }, volumeMinor: { $sum: '$payableMinor' } } },
    ]),
    Transaction.countDocuments({ status: { $in: ['PROCESSING', 'REQUIRES_REVIEW', 'PENDING'] } }),
    WalletFunding.countDocuments({ status: 'REQUIRES_REVIEW' }),
    Provider.find().lean(),
    Transaction.aggregate([
      { $match: { createdAt: { $gte: since } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          count: { $sum: 1 },
          volumeMinor: { $sum: '$payableMinor' },
          revenueMinor: { $sum: { $add: ['$marginMinor', '$feeMinor'] } },
          successful: { $sum: { $cond: [{ $eq: ['$status', 'SUCCESSFUL'] }, 1, 0] } },
          failed: { $sum: { $cond: [{ $in: ['$status', ['FAILED', 'REFUNDED']] }, 1, 0] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
  ]);

  const statuses = Object.fromEntries(statusAgg.map((s) => [s._id, s.count]));
  const successful = statuses.SUCCESSFUL ?? 0;
  const failed = (statuses.FAILED ?? 0) + (statuses.REFUNDED ?? 0);

  return {
    periodDays: days,
    users: { total: totalUsers, new: newUsers },
    transactions: {
      total: statusAgg.reduce((sum, s) => sum + s.count, 0),
      successful,
      failed,
      pending: pendingCount,
      successRate: successful + failed > 0 ? Math.round((successful / (successful + failed)) * 1000) / 10 : null,
      statuses,
    },
    funding: {
      totalMinor: fundingAgg[0]?.totalMinor ?? 0,
      count: fundingAgg[0]?.count ?? 0,
      reviewCount: reviewFundings,
    },
    revenue: {
      grossMarginMinor: revenueAgg[0]?.revenueMinor ?? 0,
      transactionVolumeMinor: revenueAgg[0]?.volumeMinor ?? 0,
    },
    services: serviceAgg.map((s) => ({
      service: s._id,
      count: s.count,
      volumeMinor: s.volumeMinor,
      successful: s.successful,
    })),
    daily: dailyAgg,
    providers: providers.map((p) => ({
      key: p.key,
      name: p.name,
      kind: p.kind,
      health: p.health,
      enabled: p.enabled,
      isSandbox: p.isSandbox,
      lastCheckedAt: p.lastCheckedAt,
      lastError: p.lastError,
    })),
  };
}

export async function listUsers(options: {
  page: number;
  limit: number;
  search?: string;
  status?: string;
  role?: string;
}) {
  const filter: Record<string, unknown> = {};
  if (options.status) filter.status = options.status;
  if (options.role) filter.role = options.role;
  if (options.search) {
    const safe = options.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { fullName: { $regex: safe, $options: 'i' } },
      { email: { $regex: safe, $options: 'i' } },
      { phone: { $regex: safe } },
      { referralCode: { $regex: safe, $options: 'i' } },
    ];
  }
  const [users, total] = await Promise.all([
    User.find(filter)
      .select('fullName email phone role status emailVerifiedAt createdAt lastLoginAt referralCode')
      .sort({ createdAt: -1 })
      .skip((options.page - 1) * options.limit)
      .limit(options.limit)
      .lean(),
    User.countDocuments(filter),
  ]);
  return { users, pagination: paginationMeta(total, options.page, options.limit) };
}

export async function getUserDetail(userId: string) {
  if (!Types.ObjectId.isValid(userId)) throw AppError.badRequest('Invalid user id');
  const [user, wallet, txCounts, recentTx, fundings] = await Promise.all([
    User.findById(userId).select('+failedLoginAttempts').lean(),
    Wallet.findOne({ userId }).lean(),
    Transaction.aggregate([{ $match: { userId: new Types.ObjectId(userId) } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Transaction.find({ userId }).sort({ createdAt: -1 }).limit(10).lean(),
    WalletFunding.find({ userId }).sort({ createdAt: -1 }).limit(10).lean(),
  ]);
  if (!user) throw AppError.notFound('User not found');
  return {
    user: {
      id: String(user._id),
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      status: user.status,
      emailVerified: Boolean(user.emailVerifiedAt),
      twoFactorEnabled: user.twoFactorEnabled,
      referralCode: user.referralCode,
      suspensionReason: user.suspensionReason,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      // Sign-in health, so support can see why someone cannot get in.
      lockedUntil: user.lockedUntil && user.lockedUntil.getTime() > Date.now() ? user.lockedUntil : null,
      failedLoginAttempts: user.failedLoginAttempts ?? 0,
    },
    wallet: wallet ? { balanceMinor: wallet.balanceMinor, status: wallet.status, currency: wallet.currency } : null,
    transactionCounts: Object.fromEntries(txCounts.map((t) => [t._id, t.count])),
    recentTransactions: recentTx.map((t) => ({ reference: t.reference, service: t.service, status: t.status, payableMinor: t.payableMinor, createdAt: t.createdAt })),
    recentFundings: fundings.map((f) => ({ reference: f.reference, amountMinor: f.amountMinor, status: f.status, createdAt: f.createdAt })),
  };
}

export async function setUserStatus(
  actorId: string,
  actorRole: string,
  actorName: string,
  userId: string,
  status: 'ACTIVE' | 'SUSPENDED',
  reason: string,
  req: Request
) {
  if (actorId === userId) throw AppError.badRequest('You cannot change your own account status', 'SELF_ACTION');
  const user = await User.findById(userId);
  if (!user) throw AppError.notFound('User not found');
  if (user.role === 'ADMIN' && actorRole !== 'ADMIN') throw AppError.forbidden('Only administrators can manage admin accounts');
  user.status = status;
  user.suspensionReason = status === 'SUSPENDED' ? reason : null;
  await user.save();
  if (status === 'SUSPENDED') {
    await revokeAllSessions(String(user._id));
    await notify({
      userId,
      type: 'SECURITY',
      title: 'Account suspended',
      body: reason,
    });
    await sendSecurityAlert(user.email, `Your account was suspended by support. Reason: ${reason}`);
  } else {
    await notify({ userId, type: 'SECURITY', title: 'Account reactivated', body: 'Your account has been reactivated.' });
  }
  await writeAudit({
    actorId,
    actorName,
    actorRole,
    action: status === 'SUSPENDED' ? 'USER_SUSPENDED' : 'USER_REACTIVATED',
    entityType: 'User',
    entityId: userId,
    metadata: { reason },
    req,
  });
  return { id: userId, status: user.status };
}

interface AdminActor {
  id: string;
  name: string;
  role: string;
}

/** Account an administrator may help sign in: never their own, never another admin's. */
async function findSupportableUser(actor: AdminActor, userId: string) {
  if (actor.role !== 'ADMIN') throw AppError.forbidden('Admin role required');
  if (!Types.ObjectId.isValid(userId)) throw AppError.badRequest('Invalid user id');
  if (actor.id === userId) throw AppError.badRequest('Use your own account settings for this', 'SELF_ACTION');
  const user = await User.findById(userId).select('+failedLoginAttempts');
  if (!user) throw AppError.notFound('User not found');
  if (user.role === 'ADMIN') throw AppError.forbidden('Administrator accounts cannot be recovered from here', 'ADMIN_TARGET');
  if (user.status === 'CLOSED') throw AppError.badRequest('This account is closed', 'ACCOUNT_CLOSED');
  return user;
}

/** Clears a lockout from repeated wrong passwords, so the person can try again now. */
export async function unlockUser(actor: AdminActor, userId: string, req: Request) {
  const user = await findSupportableUser(actor, userId);
  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  await user.save();
  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'USER_UNLOCKED',
    entityType: 'User',
    entityId: userId,
    req,
  });
  return { id: userId, unlocked: true };
}

const ADMIN_RESET_LINK_HOURS = 24;

/**
 * Creates a password reset link support can hand to the person directly
 * (for example on WhatsApp) when the reset email does not reach them. The
 * link is also emailed. It works once, expires in 24 hours, and replaces any
 * earlier link. Using it signs out every existing session.
 */
export async function createPasswordResetLink(actor: AdminActor, userId: string, req: Request) {
  const user = await findSupportableUser(actor, userId);
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + ADMIN_RESET_LINK_HOURS * 60 * 60 * 1000);
  user.passwordResetTokenHash = sha256(token);
  user.passwordResetExpiresAt = expiresAt;
  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  await user.save();

  const resetUrl = `${env.CLIENT_URL.replace(/\/$/, '')}/reset-password?token=${token}`;
  const emailed = await sendPasswordResetEmail(user.email, user.fullName, resetUrl, `${ADMIN_RESET_LINK_HOURS} hours`);
  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'PASSWORD_RESET_LINK_CREATED',
    entityType: 'User',
    entityId: userId,
    metadata: { emailed, expiresAt },
    req,
  });
  return { resetUrl, expiresAt, emailed };
}

export async function adjustWallet(
  actor: { id: string; name: string; role: string },
  input: { userId: string; amountMinor: number; direction: 'CREDIT' | 'DEBIT'; reason: string; idempotencyKey: string },
  req: Request
) {
  if (actor.role !== 'ADMIN') throw AppError.forbidden('Admin role required for wallet adjustments');
  const user = await User.findById(input.userId);
  if (!user) throw AppError.notFound('User not found');
  const entry = await adminAdjustWallet({
    userId: input.userId,
    amountMinor: input.amountMinor,
    direction: input.direction,
    reason: input.reason,
    idempotencyKey: input.idempotencyKey,
    adminId: actor.id,
  });
  await notify({
    userId: input.userId,
    type: 'SYSTEM',
    title: 'Wallet adjustment',
    body: `Your wallet was ${input.direction === 'CREDIT' ? 'credited' : 'debited'} by support. Reason: ${input.reason}`,
  });
  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'WALLET_ADJUSTED',
    entityType: 'Wallet',
    entityId: input.userId,
    metadata: { amountMinor: input.amountMinor, direction: input.direction, reason: input.reason, ledgerReference: entry.reference },
    req,
  });
  return entry;
}

export async function listAuditLogs(options: {
  page: number;
  limit: number;
  action?: string;
  actorId?: string;
  entityType?: string;
  from?: string;
  to?: string;
}) {
  const filter: Record<string, unknown> = {};
  if (options.action) filter.action = options.action;
  if (options.actorId && Types.ObjectId.isValid(options.actorId)) filter.actorId = options.actorId;
  if (options.entityType) filter.entityType = options.entityType;
  if (options.from || options.to) {
    filter.createdAt = {
      ...(options.from ? { $gte: new Date(options.from) } : {}),
      ...(options.to ? { $lte: new Date(options.to) } : {}),
    };
  }
  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip((options.page - 1) * options.limit).limit(options.limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  return { logs, pagination: paginationMeta(total, options.page, options.limit) };
}

const ROUTE_SERVICES = ['AIRTIME', 'DATA', 'ELECTRICITY', 'CABLE'] as const;

function providerDisplayName(key: string): string {
  if (key === 'sme') return 'SME API';
  if (key === 'maskawasub') return 'MaskawaSub';
  if (key === 'mock') return 'Sandbox provider';
  return key;
}

function buildServiceRoutes() {
  return ROUTE_SERVICES.map((service) => {
    const current = getServiceProviderKey(service);
    const toggleable = isSwitchableService(service);
    const options = toggleable
      ? (['sme', 'maskawasub'] as const).map((key) => {
          let configured = false;
          let purchasable = false;
          let name = providerDisplayName(key);
          let reason: string | undefined;
          try {
            const provider = getVtuProviderByKey(key);
            configured = true;
            name = provider.name;
            try {
              provider.assertCanPurchase(service);
              purchasable = true;
            } catch (error) {
              reason = error instanceof Error ? error.message : 'This provider cannot fulfil the service.';
            }
          } catch (error) {
            reason = error instanceof Error ? error.message : 'This provider is not configured.';
          }
          return { key, name, configured, purchasable, reason };
        })
      : [];

    return {
      service,
      current,
      toggleable,
      fixed: !toggleable,
      purchasable: isServicePurchasable(service),
      options,
    };
  });
}

export async function listProviders() {
  const [providers, vtu] = await Promise.all([Provider.find().lean(), Promise.resolve(getVtuProvider())]);
  const payments = listAvailablePaymentMethods();
  const defaultPayment = payments.find((payment) => payment.key === env.PAYMENT_GATEWAY) ?? payments[0];

  const configuredVtu = getConfiguredProviderKeys().map((key) => {
    try {
      const instance = getVtuProviderByKey(key);
      return { key: instance.key, name: instance.name, isSandbox: instance.isSandbox, configured: true };
    } catch {
      return { key, name: key, isSandbox: false, configured: false };
    }
  });
  const serviceRoutes = buildServiceRoutes();
  const routes = Object.fromEntries(serviceRoutes.map((route) => [route.service, route.current]));

  return {
    providers: providers.map((p) => ({
      key: p.key,
      name: p.name,
      kind: p.kind,
      adapter: p.adapter,
      enabled: p.enabled,
      isSandbox: p.isSandbox,
      health: p.health,
      lastCheckedAt: p.lastCheckedAt,
      lastBalanceMinor: p.lastBalanceMinor,
      lastBalanceCheckedAt: p.lastBalanceCheckedAt,
      lastError: p.lastError,
      errorCount: p.errorCount,
    })),
    activeVtu: { key: vtu.key, name: vtu.name, isSandbox: vtu.isSandbox },
    configuredVtu,
    routes,
    serviceRoutes,
    payment: {
      key: defaultPayment?.key ?? 'unconfigured',
      isSandbox: defaultPayment?.isSandbox ?? false,
      configured: Boolean(defaultPayment),
    },
    payments,
  };
}

function currentRoutingSetting(): { airtimeProvider: string; dataProvider: string } {
  const airtime = getServiceProviderKey('AIRTIME');
  const data = getServiceProviderKey('DATA');
  // Only persist a live adapter. Anything else (for example the sandbox route
  // in development) is represented by an empty value so it continues to fall
  // back to the environment configuration.
  return {
    airtimeProvider: normaliseSwitchableProvider(airtime) ?? '',
    dataProvider: normaliseSwitchableProvider(data) ?? '',
  };
}

export async function switchProviderRoute(
  actor: { id: string; name: string; role: string },
  service: SwitchableService,
  provider: SwitchableProvider,
  req: Request
) {
  if (!isSwitchableService(service)) {
    throw AppError.badRequest('Only airtime and data routes can be switched.', 'ROUTE_NOT_SWITCHABLE');
  }

  const previous = currentRoutingSetting();
  const current = service === 'AIRTIME' ? getServiceProviderKey('AIRTIME') : getServiceProviderKey('DATA');
  if (current === provider) {
    const serviceRoutes = buildServiceRoutes();
    return {
      service,
      provider,
      previous: current,
      changed: false,
      purchasable: isServicePurchasable(service),
      routes: Object.fromEntries(serviceRoutes.map((route) => [route.service, route.current])),
      serviceRoutes,
      sync: null,
    };
  }

  let target;
  try {
    target = getVtuProviderByKey(provider);
  } catch {
    throw AppError.serviceUnavailable('The selected provider is not configured.', 'VTU_NOT_CONFIGURED');
  }

  // Prove the target can return the products before committing the route. This
  // is a read-only provider call; it never creates an order.
  try {
    const networks = await target.getNetworks();
    if (!networks.length) throw new Error('provider returned no networks');
    if (service === 'DATA') {
      let planCount = 0;
      for (const network of networks) {
        planCount += (await target.getDataPlans(network.code)).length;
      }
      if (!planCount) throw new Error('provider returned no data plans');
    }
  } catch (error) {
    logger.error({ err: error, service, provider }, 'Provider route preflight failed');
    throw AppError.serviceUnavailable(
      'The selected provider catalogue could not be loaded. The route was not changed.',
      'PROVIDER_ROUTE_PREFLIGHT_FAILED'
    );
  }

  const next = {
    ...previous,
    [service === 'AIRTIME' ? 'airtimeProvider' : 'dataProvider']: provider,
  };

  await updateSetting('providerRouting', next, actor.id);
  setProviderRouting({
    AIRTIME: normaliseSwitchableProvider(next.airtimeProvider),
    DATA: normaliseSwitchableProvider(next.dataProvider),
  });

  let sync: Awaited<ReturnType<typeof syncCatalogue>> | null = null;
  try {
    if (service === 'DATA') {
      sync = await syncCatalogue(actor.id, { requiredServices: ['DATA'] });
    }
  } catch (error) {
    logger.error({ err: error, service, provider }, 'Provider route switch failed; rolling back');
    setProviderRouting({
      AIRTIME: normaliseSwitchableProvider(previous.airtimeProvider),
      DATA: normaliseSwitchableProvider(previous.dataProvider),
    });
    try {
      await updateSetting('providerRouting', previous, actor.id);
      await syncCatalogue(actor.id, {
        requiredServices: service === 'DATA' ? ['DATA'] : [],
      });
    } catch (rollbackError) {
      logger.error({ err: rollbackError, service, provider }, 'Provider route rollback persistence failed');
    }
    throw AppError.serviceUnavailable(
      'The provider switch failed and the previous route was restored.',
      'PROVIDER_SWITCH_FAILED'
    );
  }

  const purchasable = isServicePurchasable(service);
  const serviceRoutes = buildServiceRoutes();
  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'PROVIDER_ROUTE_CHANGED',
    entityType: 'SystemSetting',
    entityId: 'providerRouting',
    metadata: {
      service,
      from: current,
      to: provider,
      purchasable,
      synced: sync
        ? {
            counts: sync.counts,
            providers: sync.providers.map((result) => ({
              provider: result.provider,
              services: result.services,
              errors: result.errors,
            })),
          }
        : null,
    },
    req,
  });

  return {
    service,
    provider,
    previous: current,
    changed: true,
    purchasable,
    routes: Object.fromEntries(serviceRoutes.map((route) => [route.service, route.current])),
    serviceRoutes,
    sync: sync
      ? {
          counts: sync.counts,
          providers: sync.providers.map((result) => ({
            provider: result.provider,
            services: result.services,
            errors: result.errors,
          })),
        }
      : null,
  };
}

export async function checkProviders(actorId: string, actorRole: string, actorName: string, req: Request) {
  const results: Array<Record<string, unknown>> = [];
  for (const key of getConfiguredProviderKeys()) {
    try {
      const vtu = getVtuProviderByKey(key);
      const health = await vtu.healthCheck();
      await Provider.findOneAndUpdate(
        { key: vtu.key },
        {
          $set: {
            name: vtu.name,
            kind: 'VTU',
            adapter: vtu.key,
            isSandbox: vtu.isSandbox,
            health: health.healthy ? 'HEALTHY' : 'DOWN',
            lastCheckedAt: new Date(),
            lastBalanceMinor: health.healthy && health.balanceMinor !== undefined ? health.balanceMinor : null,
            lastBalanceCheckedAt: health.healthy && health.balanceMinor !== undefined ? new Date() : null,
            lastError: health.healthy ? null : health.message?.slice(0, 500) ?? 'Unhealthy',
          },
          $inc: { errorCount: health.healthy ? 0 : 1 },
        },
        { upsert: true }
      );
      results.push({ provider: vtu.key, kind: 'VTU', ...health });
    } catch (error) {
      results.push({ provider: key, kind: 'VTU', healthy: false, message: error instanceof Error ? error.message : 'Error' });
    }
  }
  for (const key of enabledPaymentGatewayKeys) {
    try {
      const payment = getPaymentProvider(key);
      const health = await payment.healthCheck();
      await Provider.findOneAndUpdate(
        { key: payment.key },
        {
          $set: {
            name: payment.name,
            kind: 'PAYMENT',
            adapter: payment.key,
            isSandbox: payment.isSandbox,
            health: health.healthy ? 'HEALTHY' : 'DOWN',
            lastCheckedAt: new Date(),
            lastError: health.healthy ? null : health.message?.slice(0, 500) ?? 'Unhealthy',
          },
          $setOnInsert: { errorCount: 0 },
        },
        { upsert: true }
      );
      results.push({ provider: payment.key, kind: 'PAYMENT', ...health });
    } catch (error) {
      results.push({
        provider: key,
        kind: 'PAYMENT',
        healthy: false,
        message: error instanceof Error ? error.message : 'Error',
      });
    }
  }
  await writeAudit({
    actorId,
    actorName,
    actorRole,
    action: 'PROVIDER_HEALTH_CHECKED',
    entityType: 'Provider',
    metadata: { results },
    req,
  });
  return results;
}

export async function getSettings() {
  return getAllSettings();
}

export async function saveSetting(
  actor: { id: string; name: string; role: string },
  key: string,
  value: Record<string, unknown>,
  req: Request
) {
  if (!Object.values(SETTING_KEYS).includes(key as never)) {
    throw AppError.badRequest('Unknown settings key', 'INVALID_SETTING_KEY');
  }
  if (key === 'providerRouting') {
    throw AppError.badRequest(
      'Use the provider routing endpoint so the catalogue can be synchronized.',
      'USE_PROVIDER_ROUTE_ENDPOINT'
    );
  }
  if (key === 'branding') {
    const parsed = brandingSettingSchema.safeParse(value);
    if (!parsed.success) {
      throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid branding settings', 'INVALID_BRANDING');
    }
  }
  if (key === 'fundingMethods') {
    const parsed = fundingMethodsSettingSchema.safeParse(value);
    if (!parsed.success) {
      throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid funding options', 'INVALID_FUNDING_OPTIONS');
    }
  }
  if (key === 'agentPricing') {
    // Prices flow straight into purchases; reject anything malformed.
    const parsed = agentPricingSettingSchema.safeParse(value);
    if (!parsed.success) {
      throw AppError.badRequest(
        parsed.error.issues[0]?.message ?? 'Invalid agent pricing settings',
        'INVALID_AGENT_PRICING'
      );
    }
  }
  if (key === 'maintenance' && value.enabled === true) {
    // High-impact action still allowed, but audited with explicit metadata.
    await writeAudit({
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'MAINTENANCE_MODE_ENABLED',
      entityType: 'SystemSetting',
      entityId: key,
      metadata: { message: value.message },
      req,
    });
  }
  const updated = await updateSetting(key as never, value, actor.id);
  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'SYSTEM_SETTING_UPDATED',
    entityType: 'SystemSetting',
    entityId: key,
    metadata: { keys: Object.keys(value) },
    req,
  });
  return updated;
}

export async function getAdminPlans(options: {
  service?: string;
  network?: string;
  search?: string;
  page: number;
  limit: number;
}) {
  return listAdminPlans(options);
}

export async function listFundingsAdmin(options: {
  page: number;
  limit: number;
  status?: string;
  search?: string;
  userId?: string;
}) {
  const filter: Record<string, unknown> = {};
  if (options.status) filter.status = options.status;
  if (options.userId && Types.ObjectId.isValid(options.userId)) filter.userId = options.userId;
  if (options.search) filter.reference = { $regex: options.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const [fundings, total] = await Promise.all([
    WalletFunding.find(filter).sort({ createdAt: -1 }).skip((options.page - 1) * options.limit).limit(options.limit).lean(),
    WalletFunding.countDocuments(filter),
  ]);
  return { fundings, pagination: paginationMeta(total, options.page, options.limit) };
}

export async function recheckFunding(
  actor: { id: string; name: string; role: string },
  reference: string,
  req: Request
) {
  const funding = await WalletFunding.findOne({ reference }).select('gateway');
  if (funding?.gateway === 'manual') {
    throw AppError.badRequest('Manual transfers must be approved after checking the bank transfer.', 'MANUAL_FUNDING_REQUIRES_REVIEW');
  }
  const result = await checkAndConfirmFunding(reference);
  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'FUNDING_RECHECKED',
    entityType: 'WalletFunding',
    entityId: reference,
    metadata: { outcome: result.status },
    req,
  });
  return result;
}

export async function approveManualFunding(
  actor: { id: string; name: string; role: string },
  reference: string,
  req: Request
) {
  const funding = await WalletFunding.findOne({ reference, gateway: 'manual' });
  if (!funding) throw AppError.notFound('Manual funding request not found');
  if (funding.status === 'SUCCESSFUL') {
    return { status: 'SUCCESSFUL' as const, reference, alreadyProcessed: true };
  }
  if (funding.status !== 'PENDING') {
    throw AppError.conflict('Only pending manual funding requests can be approved', 'FUNDING_NOT_PENDING');
  }

  const result = await confirmFunding(
    reference,
    {
      outcome: 'SUCCESSFUL',
      amountMinor: funding.amountMinor,
      currency: funding.currency,
      paidAt: new Date(),
      message: 'Manually verified bank transfer',
      raw: funding.gatewayPayload,
    },
    'admin'
  );
  await writeAudit({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'MANUAL_FUNDING_APPROVED',
    entityType: 'WalletFunding',
    entityId: reference,
    metadata: { amountMinor: funding.amountMinor },
    req,
  });
  return result;
}

export async function getReconciliationSnapshot() {
  const [walletCount, ledgerCount, pendingTx, reviewTx, reviewFunding] = await Promise.all([
    Wallet.countDocuments(),
    LedgerEntry.countDocuments(),
    Transaction.countDocuments({ status: { $in: ['PENDING', 'PROCESSING'] } }),
    Transaction.countDocuments({ status: 'REQUIRES_REVIEW' }),
    WalletFunding.countDocuments({ status: 'REQUIRES_REVIEW' }),
  ]);
  return {
    walletCount,
    ledgerCount,
    pendingTransactions: pendingTx,
    transactionsInReview: reviewTx,
    fundingsInReview: reviewFunding,
    environment: { nodeEnv: env.NODE_ENV, mongoTransactions: supportsTransactions() },
  };
}
