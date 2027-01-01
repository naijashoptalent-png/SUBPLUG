import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { handlePaymentWebhook } from '../services/fundingService';
import { handleBillstackWebhook, RetryableWebhookError } from '../services/billstackService';
import { AppError } from '../utils/AppError';
import { logger } from '../config/logger';
import { writeAudit } from '../services/auditService';
import type { PaymentGatewayKey } from '../config/paymentGateways';

function paymentWebhook(gateway: PaymentGatewayKey, signatureHeader: string) {
  return asyncHandler(async (req: Request, res: Response) => {
    if (!req.rawBody) {
      throw AppError.badRequest('Raw body unavailable for signature verification', 'RAW_BODY_MISSING');
    }
    const result = await handlePaymentWebhook(gateway, req.rawBody, req.get(signatureHeader));
    // Always acknowledge signed events quickly; internal failures are recorded for reconciliation.
    res.status(200).json({ ...result, received: true });
  });
}

export const paystackWebhook = paymentWebhook('paystack', 'x-paystack-signature');
export const flutterwaveWebhook = paymentWebhook('flutterwave', 'verif-hash');

/**
 * BillStack expects HTTP 200 with {"status": true, "message": "successful"}
 * and retries anything else. Only problems a retry can fix (e.g. a database
 * outage) answer 5xx; bad signatures answer 401 and are not credited.
 */
export const billstackWebhook = asyncHandler(async (req: Request, res: Response) => {
  // Record every call (header names and size only, never values or the body),
  // so support can always see whether BillStack reached us at all.
  const received = {
    gateway: 'billstack',
    contentType: req.get('content-type') ?? null,
    headerNames: Object.keys(req.headers).sort(),
    bodyBytes: req.rawBody?.length ?? 0,
  };
  logger.info(received, 'BillStack webhook received');
  await writeAudit({
    action: 'BILLSTACK_WEBHOOK_RECEIVED',
    entityType: 'PaymentEvent',
    entityId: 'billstack',
    metadata: received,
  });
  if (!req.rawBody?.length) throw AppError.badRequest('Webhook body is empty', 'RAW_BODY_MISSING');
  try {
    await handleBillstackWebhook(req.rawBody, {
      signature256: req.get('x-wiaxy-signature-256'),
      timestamp: req.get('x-wiaxy-timestamp'),
      legacySignature: req.get('x-wiaxy-signature'),
      headerNames: Object.keys(req.headers).sort(),
    });
  } catch (error) {
    if (error instanceof RetryableWebhookError) {
      res.status(503).json({ status: false, message: 'retry' });
      return;
    }
    throw error;
  }
  res.status(200).json({ status: true, message: 'successful' });
});

export const markSandboxPayment = asyncHandler(async (req: Request, _res: Response) => {
  // Sandbox helper is not a webhook; handled via authenticated dev routes.
  logger.warn({ ip: req.ip }, 'Sandbox webhook endpoint called');
  throw AppError.notFound('Sandbox webhooks are not supported. Use the sandbox checkout.');
});
