import { Request } from 'express';
import { WalletFunding, PaymentEvent, User } from '../models';
import { AppError } from '../utils/AppError';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { generateReference } from '../utils/reference';
import { hashRequestPayload } from '../utils/crypto';
import { sanitizeProviderPayload } from '../utils/redact';
import { getPaymentProvider } from '../providers/paymentIndex';
import { assertGatewayOffered } from './fundingOptionsService';
import { isMobileClient } from './tokenService';
import { PaymentVerificationResult } from '../providers/paymentTypes';
import { creditWallet } from './walletService';
import { getSetting } from './settingsService';
import { notify } from './notificationService';
import { sendFundingReceipt } from './emailService';
import { writeAudit } from './auditService';
import { paginationMeta } from '../utils/pagination';
import { formatNaira } from '../utils/money';
import { FlutterwaveProvider } from '../providers/flutterwaveProvider';

/** Manual bank transfers are confirmed by an administrator, never a gateway. */
export const MANUAL_GATEWAY = 'manual';

function gatewayForFunding(funding: { gateway: string }) {
  return getPaymentProvider(funding.gateway);
}

export async function createManualFundingRequest(input: {
  userId: string;
  amountMinor: number;
  senderName: string;
  senderBank: string;
  transferReference: string;
  idempotencyKey: string;
  req: Request;
}) {
  const [limits, settings, user] = await Promise.all([
    getSetting('limits'),
    getSetting('manualFunding'),
    User.findById(input.userId),
  ]);
  if (
    !settings.enabled ||
    typeof settings.bankName !== 'string' ||
    !settings.bankName.trim() ||
    typeof settings.accountName !== 'string' ||
    !settings.accountName.trim() ||
    typeof settings.accountNumber !== 'string' ||
    !/^\d{6,20}$/.test(settings.accountNumber.trim())
  ) {
    throw AppError.serviceUnavailable('Manual bank transfer funding is not available right now.', 'MANUAL_FUNDING_UNAVAILABLE');
  }
  if (!user) throw AppError.notFound('User not found');
  if (user.status !== 'ACTIVE') throw AppError.forbidden('Account is not active', 'ACCOUNT_INACTIVE');
  if (
    !Number.isSafeInteger(input.amountMinor) ||
    input.amountMinor < limits.fundingMinMinor ||
    input.amountMinor > limits.fundingMaxMinor
  ) {
    throw AppError.badRequest(
      `Funding amount must be between ${formatNaira(limits.fundingMinMinor)} and ${formatNaira(limits.fundingMaxMinor)}`,
      'AMOUNT_OUT_OF_RANGE'
    );
  }

  const requestHash = hashRequestPayload({
    amountMinor: input.amountMinor,
    senderName: input.senderName,
    senderBank: input.senderBank,
    transferReference: input.transferReference,
  });
  const existing = await WalletFunding.findOne({ userId: input.userId, idempotencyKey: input.idempotencyKey });
  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw AppError.conflict('Idempotency key was reused with different payment details', 'IDEMPOTENCY_MISMATCH');
    }
    return { reference: existing.reference, amountMinor: existing.amountMinor, status: existing.status, duplicate: true };
  }

  const duplicateTransfer = await WalletFunding.exists({
    gateway: 'manual',
    gatewayReference: input.transferReference,
  });
  if (duplicateTransfer) {
    throw AppError.conflict('This bank transfer reference has already been submitted.', 'TRANSFER_REFERENCE_EXISTS');
  }

  const reference = generateReference('MANUAL');
  let funding;
  try {
    funding = await WalletFunding.create({
      reference,
      userId: input.userId,
      amountMinor: input.amountMinor,
      status: 'PENDING',
      gateway: 'manual',
      gatewayReference: input.transferReference,
      idempotencyKey: input.idempotencyKey,
      requestHash,
      isSandbox: false,
      gatewayPayload: {
        senderName: input.senderName,
        senderBank: input.senderBank,
        transferReference: input.transferReference,
      },
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw AppError.conflict('This bank transfer reference has already been submitted.', 'TRANSFER_REFERENCE_EXISTS');
    }
    throw error;
  }

  await writeAudit({
    actorId: input.userId,
    actorRole: user.role,
    action: 'MANUAL_FUNDING_SUBMITTED',
    entityType: 'WalletFunding',
    entityId: reference,
    metadata: { amountMinor: input.amountMinor },
    req: input.req,
  });
  return { reference: funding.reference, amountMinor: funding.amountMinor, status: funding.status, duplicate: false };
}

async function confirmVirtualAccountTransfer(
  provider: FlutterwaveProvider,
  reference: string,
  payload: Record<string, unknown>
) {
  const account = await User.findOne({ 'virtualAccount.reference': reference }).select('_id email fullName virtualAccount');
  if (!account) return null;

  const data = (payload.data ?? {}) as Record<string, unknown>;
  const transactionId = data.id === undefined ? '' : String(data.id);
  if (!transactionId) return { status: 'PENDING' as const, reason: 'Missing Flutterwave transaction ID' };

  const verification = await provider.verifyTransaction(transactionId);
  return creditVirtualAccountTransfer(provider, String(account._id), reference, verification, true);
}

async function creditVirtualAccountTransfer(
  provider: FlutterwaveProvider,
  userId: string,
  reference: string,
  verification: PaymentVerificationResult,
  sendNotification = false
) {
  if (verification.outcome !== 'SUCCESSFUL') return { status: verification.outcome, reason: verification.message };
  if (!verification.amountMinor || verification.amountMinor <= 0 || verification.currency !== 'NGN') {
    return { status: 'REQUIRES_REVIEW' as const, reason: 'Invalid virtual-account payment amount or currency' };
  }
  if (verification.gatewayReference !== reference || !verification.gatewayTransactionId) {
    return { status: 'REQUIRES_REVIEW' as const, reason: 'Virtual-account payment reference mismatch' };
  }

  // Virtual-account payments do not go through initializeFunding(), so create
  // their funding record here. Without this, the ledger is credited but the
  // payment is absent from the customer's and admin's funding history.
  const idempotencyKey = `flutterwave-virtual-account:${verification.gatewayTransactionId}`;
  let funding = await WalletFunding.findOne({ userId, idempotencyKey });
  if (!funding) {
    try {
      funding = await WalletFunding.create({
        reference: generateReference('FUND'),
        userId,
        amountMinor: verification.amountMinor,
        status: 'PENDING',
        gateway: 'flutterwave',
        gatewayReference: verification.gatewayTransactionId,
        idempotencyKey,
        requestHash: hashRequestPayload({
          virtualAccountReference: reference,
          transactionId: verification.gatewayTransactionId,
          amountMinor: verification.amountMinor,
        }),
        isSandbox: provider.isSandbox,
        gatewayPayload: sanitizeProviderPayload(verification.raw) as Record<string, unknown>,
      });
    } catch (error) {
      // The unique (userId, idempotencyKey) index makes concurrent webhook
      // deliveries safe. Reuse the record written by the winning request.
      if ((error as { code?: number }).code !== 11000) throw error;
      funding = await WalletFunding.findOne({ userId, idempotencyKey });
      if (!funding) throw error;
    }
  }

  if (funding.status === 'SUCCESSFUL') {
    return { status: 'SUCCESSFUL' as const, amountMinor: funding.amountMinor };
  }

  await creditWallet({
    userId,
    amountMinor: verification.amountMinor,
    type: 'FUNDING_CREDIT',
    idempotencyKey,
    description: 'Flutterwave bank transfer funding',
    metadata: { gateway: 'flutterwave', transactionId: verification.gatewayTransactionId, virtualAccountReference: reference },
  });
  await WalletFunding.updateOne(
    { _id: funding._id, status: { $ne: 'SUCCESSFUL' } },
    {
      $set: {
        status: 'SUCCESSFUL',
        paidAt: verification.paidAt ?? new Date(),
        verifiedAt: new Date(),
        creditedAt: new Date(),
        failureReason: null,
        reviewReason: null,
      },
    }
  );
  if (sendNotification) {
    await notify({
      userId,
      type: 'FUNDING',
      title: 'Wallet funded',
      body: `${formatNaira(verification.amountMinor)} was added from your bank transfer.`,
      link: '/dashboard/wallet',
    });
  }
  return { status: 'SUCCESSFUL' as const, amountMinor: verification.amountMinor };
}

/**
 * Covers a missed or delayed webhook. Every credit is protected by the gateway
 * transaction ID, so repeated scans cannot double-credit a wallet.
 */
export async function reconcileVirtualAccountTransfers(limit = 100) {
  if (!env.FLUTTERWAVE_SECRET_KEY) return { checked: 0, credited: 0 };
  const users = await User.find({ 'virtualAccount.status': 'ACTIVE' })
    .select('_id virtualAccount')
    .limit(limit)
    .lean();
  const provider = new FlutterwaveProvider();
  let credited = 0;
  for (const user of users) {
    const reference = user.virtualAccount?.reference;
    if (!reference) continue;
    try {
      const verification = await provider.verify(reference);
      const result = await creditVirtualAccountTransfer(provider, String(user._id), reference, verification);
      if (result.status === 'SUCCESSFUL') credited += 1;
    } catch (error) {
      logger.warn({ err: error, userId: String(user._id) }, 'Virtual-account reconciliation failed');
    }
  }
  return { checked: users.length, credited };
}

export async function initializeFunding(input: {
  userId: string;
  amountMinor: number;
  idempotencyKey: string;
  gateway?: string;
  req: Request;
}) {
  const [limits] = await Promise.all([getSetting('limits')]);
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < limits.fundingMinMinor || input.amountMinor > limits.fundingMaxMinor) {
    throw AppError.badRequest(
      `Funding amount must be between ${formatNaira(limits.fundingMinMinor)} and ${formatNaira(limits.fundingMaxMinor)}`,
      'AMOUNT_OUT_OF_RANGE'
    );
  }

  const user = await User.findById(input.userId);
  if (!user) throw AppError.notFound('User not found');
  if (user.status !== 'ACTIVE') throw AppError.forbidden('Account is not active', 'ACCOUNT_INACTIVE');

  // The gateway is part of the request hash: reusing a key with another
  // payment method is a different request, not an idempotent replay.
  const gatewayKey = input.gateway ?? env.PAYMENT_GATEWAY;
  const requestHash = hashRequestPayload({ amountMinor: input.amountMinor, gateway: gatewayKey });
  const existing = await WalletFunding.findOne({ userId: input.userId, idempotencyKey: input.idempotencyKey });
  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw AppError.conflict('Idempotency key was reused with different payment details', 'IDEMPOTENCY_MISMATCH');
    }
    return {
      reference: existing.reference,
      amountMinor: existing.amountMinor,
      status: existing.status,
      authorizationUrl: existing.authorizationUrl,
      gateway: existing.gateway,
      isSandbox: existing.isSandbox,
      duplicate: true,
    };
  }

  // Configured on the server and not switched off by an admin.
  await assertGatewayOffered(gatewayKey);
  const provider = getPaymentProvider(gatewayKey);
  const reference = generateReference('FUND');
  const funding = await WalletFunding.create({
    reference,
    userId: input.userId,
    amountMinor: input.amountMinor,
    status: 'PENDING',
    gateway: provider.key,
    idempotencyKey: input.idempotencyKey,
    requestHash,
    isSandbox: provider.isSandbox,
  });

  try {
    const initialized = await provider.initialize({
      reference,
      email: user.email,
      amountMinor: input.amountMinor,
      currency: env.PAYMENT_CURRENCY,
      // Checkouts from the mobile app finish in a browser tab with no session,
      // so they return to a public "go back to the app" page instead.
      callbackUrl: isMobileClient(input.req)
        ? `${env.CLIENT_URL}/payment-complete`
        : `${env.CLIENT_URL}/wallet/funding/callback`,
      metadata: { userId: String(user._id), fundingReference: reference },
    });
    funding.authorizationUrl = initialized.authorizationUrl;
    funding.gatewayReference = initialized.gatewayReference;
    if (initialized.accessCode) funding.accessCode = initialized.accessCode;
    funding.isSandbox = initialized.isSandbox;
    await funding.save();

    await writeAudit({
      actorId: input.userId,
      actorRole: user.role,
      action: 'WALLET_FUNDING_INITIALIZED',
      entityType: 'WalletFunding',
      entityId: String(funding._id),
      metadata: { reference, amountMinor: input.amountMinor, gateway: provider.key, sandbox: initialized.isSandbox },
      req: input.req,
    });

    return {
      reference,
      amountMinor: funding.amountMinor,
      status: funding.status,
      authorizationUrl: initialized.authorizationUrl,
      gateway: provider.key,
      isSandbox: initialized.isSandbox,
      duplicate: false,
    };
  } catch (error) {
    funding.status = 'FAILED';
    funding.failureReason = error instanceof Error ? error.message.slice(0, 500) : 'Initialization failed';
    await funding.save();
    throw error;
  }
}

export async function getFunding(userId: string, reference: string) {
  const funding = await WalletFunding.findOne({ userId, reference }).lean();
  if (!funding) throw AppError.notFound('Funding record not found');
  return {
    reference: funding.reference,
    amountMinor: funding.amountMinor,
    currency: funding.currency,
    status: funding.status,
    gateway: funding.gateway,
    isSandbox: funding.isSandbox,
    authorizationUrl: funding.authorizationUrl,
    paidAt: funding.paidAt,
    creditedAt: funding.creditedAt,
    failureReason: funding.failureReason,
    reviewReason: funding.reviewReason,
    createdAt: funding.createdAt,
  };
}

export async function listFundings(userId: string, page: number, limit: number) {
  const [fundings, total] = await Promise.all([
    WalletFunding.find({ userId })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    WalletFunding.countDocuments({ userId }),
  ]);
  return {
    fundings: fundings.map((f) => ({
      reference: f.reference,
      amountMinor: f.amountMinor,
      status: f.status,
      gateway: f.gateway,
      isSandbox: f.isSandbox,
      createdAt: f.createdAt,
      paidAt: f.paidAt,
    })),
    pagination: paginationMeta(total, page, limit),
  };
}

async function markReview(fundingId: string, reason: string) {
  await WalletFunding.updateOne(
    { _id: fundingId },
    { $set: { status: 'REQUIRES_REVIEW', reviewReason: reason, verifiedAt: new Date() } }
  );
  logger.error({ fundingId, reason }, 'Funding requires manual review');
}

/**
 * Credits the wallet only after a verified gateway result that matches the
 * expected reference, amount, and currency. Idempotent at the ledger level.
 */
export async function confirmFunding(
  fundingReference: string,
  verification: PaymentVerificationResult,
  source: 'webhook' | 'callback' | 'reconciliation' | 'admin'
) {
  const funding = await WalletFunding.findOne({ reference: fundingReference });
  if (!funding) throw AppError.notFound('Funding record not found');

  if (funding.status === 'SUCCESSFUL') {
    return { status: 'SUCCESSFUL' as const, reference: funding.reference, alreadyProcessed: true };
  }
  // A gateway mismatch is normally terminal, but it may be safely retried
  // after a provider adapter gains support for a fee-inclusive amount. Every
  // retry still verifies against the provider before a ledger credit is made.
  if (funding.status === 'REQUIRES_REVIEW' && !funding.reviewReason?.startsWith('Gateway mismatch:')) {
    return {
      status: 'REQUIRES_REVIEW' as const,
      reference: funding.reference,
      message: funding.reviewReason ?? 'This payment is under manual review.',
    };
  }

  if (verification.outcome === 'PENDING' || verification.outcome === 'UNCERTAIN') {
    await WalletFunding.updateOne(
      { _id: funding._id, status: { $nin: ['SUCCESSFUL', 'REQUIRES_REVIEW'] } },
      { $set: { verifiedAt: new Date() } }
    );
    return {
      status: 'PENDING' as const,
      reference: funding.reference,
      message: verification.message ?? 'Payment has not been confirmed by the gateway yet.',
    };
  }

  if (verification.outcome === 'FAILED') {
    await WalletFunding.updateOne(
      { _id: funding._id, status: { $ne: 'SUCCESSFUL' } },
      {
        $set: {
          status: 'FAILED',
          verifiedAt: new Date(),
          failureReason: (verification.message ?? 'Payment failed at gateway').slice(0, 500),
          gatewayPayload: sanitizeProviderPayload(verification.raw) as Record<string, unknown>,
        },
      }
    );
    return { status: 'FAILED' as const, reference: funding.reference, message: verification.message };
  }

  // Outcome is SUCCESSFUL. Validate everything before touching the ledger.
  // Paystack reports both the merchant-requested amount and the total amount
  // collected. For bank channels the latter includes Paystack's fee, which is
  // paid by the customer and must not inflate the wallet credit or trigger a
  // false review. Other providers fall back to their verified paid amount.
  const verifiedFundingAmountMinor = verification.requestedAmountMinor ?? verification.amountMinor;
  const amountMatches = verifiedFundingAmountMinor === funding.amountMinor;
  const currencyMatches = (verification.currency ?? env.PAYMENT_CURRENCY) === funding.currency;
  const referenceMatches = !verification.gatewayReference || verification.gatewayReference === funding.reference;

  if (!amountMatches || !currencyMatches || !referenceMatches) {
    await markReview(
      String(funding._id),
      `Gateway mismatch: expected ${funding.amountMinor} ${funding.currency} / ${funding.reference}; got ${verifiedFundingAmountMinor} ${verification.currency} / ${verification.gatewayReference}`
    );
    await writeAudit({
      action: 'FUNDING_REVIEW_REQUIRED',
      entityType: 'WalletFunding',
      entityId: String(funding._id),
      metadata: { source, reason: 'amount/currency/reference mismatch' },
    });
    return {
      status: 'REQUIRES_REVIEW' as const,
      reference: funding.reference,
      message: 'Payment details did not match. Support will review this payment.',
    };
  }

  const user = await User.findById(funding.userId).lean();
  if (!user) throw AppError.notFound('User not found');

  await creditWallet({
    userId: String(funding.userId),
    amountMinor: funding.amountMinor,
    type: 'FUNDING_CREDIT',
    idempotencyKey: `funding-credit:${String(funding._id)}`,
    description: `Wallet funding ${funding.reference}`,
    fundingId: String(funding._id),
    metadata: { gateway: funding.gateway, source },
  });

  await WalletFunding.updateOne(
    { _id: funding._id, status: { $ne: 'SUCCESSFUL' } },
    {
      $set: {
        status: 'SUCCESSFUL',
        paidAt: verification.paidAt ?? new Date(),
        verifiedAt: new Date(),
        creditedAt: new Date(),
        reviewReason: null,
        failureReason: null,
        gatewayReference: verification.gatewayReference ?? funding.gatewayReference,
        gatewayPayload: sanitizeProviderPayload(verification.raw) as Record<string, unknown>,
      },
    }
  );

  await notify({
    userId: String(funding.userId),
    type: 'FUNDING',
    title: 'Wallet funded',
    body: `${formatNaira(funding.amountMinor)} was added to your wallet. Reference: ${funding.reference}`,
    link: `/dashboard/wallet`,
    metadata: { reference: funding.reference, amountMinor: funding.amountMinor },
  });
  if (env.TRANSACTION_EMAIL_ALERTS) {
    await sendFundingReceipt(user.email, funding.reference, funding.amountMinor);
  }
  await writeAudit({
    actorId: String(funding.userId),
    actorRole: user.role,
    action: 'WALLET_FUNDED',
    entityType: 'WalletFunding',
    entityId: String(funding._id),
    metadata: { source, amountMinor: funding.amountMinor, reference: funding.reference },
  });

  return {
    status: 'SUCCESSFUL' as const,
    reference: funding.reference,
    amountMinor: funding.amountMinor,
    alreadyProcessed: false,
  };
}

export async function verifyFundingWithGateway(
  userId: string,
  reference: string,
  source: 'callback' | 'reconciliation' = 'callback'
) {
  const funding = await WalletFunding.findOne({ userId, reference });
  if (!funding) throw AppError.notFound('Funding record not found');
  if (funding.status === 'SUCCESSFUL') {
    return { status: 'SUCCESSFUL' as const, reference, alreadyProcessed: true };
  }
  // A manual bank transfer has no gateway to ask; only an administrator can
  // confirm it. Report its current state instead of failing the lookup.
  if (funding.gateway === MANUAL_GATEWAY) {
    return {
      status: funding.status,
      reference,
      message:
        funding.status === 'PENDING'
          ? 'Your transfer is awaiting confirmation. Your wallet is credited as soon as it is approved.'
          : undefined,
    };
  }
  const provider = gatewayForFunding(funding);
  const verification = await provider.verify(reference);
  return confirmFunding(reference, verification, source);
}

export async function handlePaymentWebhook(
  gatewayKey: string,
  rawBody: Buffer,
  signature: string | undefined
) {
  const provider = getPaymentProvider(gatewayKey);
  const validation = provider.parseWebhook(rawBody, signature);
  if (!validation.valid) {
    await writeAudit({
      action: 'WEBHOOK_SIGNATURE_INVALID',
      entityType: 'PaymentEvent',
      entityId: validation.eventId,
      metadata: { gateway: provider.key, eventType: validation.eventType },
    });
    throw AppError.unauthorized('Invalid webhook signature', 'INVALID_SIGNATURE');
  }

  let event;
  try {
    event = await PaymentEvent.create({
      gateway: provider.key,
      eventId: validation.eventId,
      eventType: validation.eventType,
      reference: validation.reference,
      signatureVerified: true,
      payload: sanitizeProviderPayload(validation.payload) as Record<string, unknown>,
      processed: false,
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      return { received: true, duplicate: true };
    }
    throw error;
  }

  if (!provider.paymentEventTypes.includes(validation.eventType)) {
    await PaymentEvent.updateOne(
      { _id: event._id },
      { $set: { processed: true, processedAt: new Date(), processingError: 'Ignored event type' } }
    );
    return { received: true, ignored: true };
  }

  if (!validation.reference) {
    await PaymentEvent.updateOne(
      { _id: event._id },
      { $set: { processed: false, processingError: 'Missing reference' } }
    );
    return { received: true, pending: true };
  }

  const funding = await WalletFunding.findOne({ reference: validation.reference }).lean();
  if (!funding) {
    if (provider instanceof FlutterwaveProvider) {
      const result = await confirmVirtualAccountTransfer(provider, validation.reference, validation.payload);
      if (result) {
        const processed = result.status === 'SUCCESSFUL' || result.status === 'FAILED' || result.status === 'REQUIRES_REVIEW';
        await PaymentEvent.updateOne(
          { _id: event._id },
          { $set: { processed, processedAt: processed ? new Date() : null, processingError: processed ? null : result.reason ?? `Outcome: ${result.status}` } }
        );
        return { received: true, result };
      }
    }
    await PaymentEvent.updateOne(
      { _id: event._id },
      { $set: { processed: true, processedAt: new Date(), processingError: 'Funding record not found' } }
    );
    logger.warn({ gateway: provider.key, reference: validation.reference }, 'Webhook references an unknown funding');
    return { received: true, ignored: true };
  }
  // Never let one gateway confirm a funding created by another gateway.
  if (funding.gateway !== provider.key) {
    await PaymentEvent.updateOne(
      { _id: event._id },
      {
        $set: {
          processed: true,
          processedAt: new Date(),
          processingError: `Gateway mismatch: funding uses ${funding.gateway}`,
        },
      }
    );
    await writeAudit({
      action: 'WEBHOOK_GATEWAY_MISMATCH',
      entityType: 'WalletFunding',
      entityId: String(funding._id),
      metadata: { gateway: provider.key, fundingGateway: funding.gateway, reference: funding.reference },
    });
    logger.error(
      { gateway: provider.key, fundingGateway: funding.gateway, reference: funding.reference },
      'Webhook gateway does not match the funding record'
    );
    return { received: true, ignored: true };
  }

  try {
    const verification = await provider.verify(validation.reference);
    const result = await confirmFunding(validation.reference, verification, 'webhook');
    const fullyProcessed = result.status === 'SUCCESSFUL' || result.status === 'FAILED' || result.status === 'REQUIRES_REVIEW';
    await PaymentEvent.updateOne(
      { _id: event._id },
      {
        $set: {
          processed: fullyProcessed,
          processedAt: fullyProcessed ? new Date() : null,
          processingError: fullyProcessed ? null : `Outcome: ${result.status}`,
        },
      }
    );
    return { received: true, result };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : 'Webhook processing failed';
    await PaymentEvent.updateOne(
      { _id: event._id },
      { $set: { processed: false, processingError: message } }
    );
    logger.error({ err: error, reference: validation.reference }, 'Webhook processing failed');
    return { received: true, pending: true };
  }
}

export async function reconcilePendingFundings(limit = 25) {
  const pending = await WalletFunding.find({
    status: 'PENDING',
    // Manual transfers wait for an administrator. Including them would fail
    // every cycle and, once enough pile up, crowd gateway fundings out of
    // the batch entirely.
    gateway: { $ne: MANUAL_GATEWAY },
    createdAt: { $lte: new Date(Date.now() - 2 * 60 * 1000) },
  })
    .sort({ createdAt: 1 })
    .limit(limit);

  let checked = 0;
  let credited = 0;
  for (const funding of pending) {
    checked += 1;
    try {
      const provider = gatewayForFunding(funding);
      const verification = await provider.verify(funding.reference);
      const result = await confirmFunding(funding.reference, verification, 'reconciliation');
      if (result.status === 'SUCCESSFUL') credited += 1;
    } catch (error) {
      logger.warn({ err: error, reference: funding.reference }, 'Pending funding reconciliation failed');
    }
  }
  return { checked, credited };
}

/** Re-checks a funding with the gateway. Never credits without a verified match. */
export async function checkAndConfirmFunding(reference: string) {
  const funding = await WalletFunding.findOne({ reference });
  if (!funding) throw AppError.notFound('Funding record not found');
  const provider = gatewayForFunding(funding);
  const verification = await provider.verify(reference);
  return confirmFunding(reference, verification, 'admin');
}

/** Test-only: marks a mock payment and runs the real verification path. */
export async function simulateSandboxPayment(userId: string, reference: string, outcome: 'success' | 'failed' = 'success') {
  if (env.NODE_ENV !== 'test' || !env.ALLOW_MOCK_PAYMENTS) {
    throw AppError.forbidden('Sandbox payment simulation is disabled', 'SANDBOX_DISABLED');
  }
  const funding = await WalletFunding.findOne({ reference, userId, isSandbox: true });
  if (!funding) throw AppError.notFound('Sandbox funding record not found');
  const provider = gatewayForFunding(funding);
  if (provider.key !== 'mock') throw AppError.forbidden('Sandbox simulation only works with the mock gateway', 'NOT_SANDBOX');
  const mock = provider as unknown as {
    markPaid: (ref: string) => boolean;
    markFailed: (ref: string) => boolean;
  };
  const marked = outcome === 'failed' ? mock.markFailed(reference) : mock.markPaid(reference);
  if (!marked) {
    throw AppError.conflict(
      'Sandbox payment is not available in memory (server may have restarted). Start a new funding request.',
      'SANDBOX_SESSION_LOST'
    );
  }
  const verification = await provider.verify(reference);
  return confirmFunding(reference, verification, 'callback');
}
