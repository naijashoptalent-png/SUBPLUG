import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as catalogueService from '../services/catalogueService';
import { getPublicSettings, getSetting } from '../services/settingsService';
import { getVtuProvider, getVtuProviderForService } from '../providers';
import { env } from '../config/env';
import { isBillstackOffered, isVirtualAccountOffered, listOfferedPaymentMethods } from '../services/fundingOptionsService';
import { billstackNeedsId } from '../services/billstackService';
import { AppError } from '../utils/AppError';
import { sendContactMessage } from '../services/emailService';
import { writeAudit } from '../services/auditService';
import { sanitiseCustomerCopy } from '../utils/customerCopy';
import { resolvePricing } from '../services/agentService';

export const listServices = asyncHandler(async (_req: Request, res: Response) => {
  const services = await catalogueService.listServices();
  const vtu = getVtuProvider();
  // Provider identity is deliberately omitted from the customer-facing payload.
  res.json({ data: { services, provider: { isSandbox: vtu.isSandbox } } });
});

export const getNetworks = asyncHandler(async (_req: Request, res: Response) => {
  res.json({ data: await catalogueService.getNetworks() });
});

/**
 * Prices for whoever is asking. Per-user prices must never be stored by a
 * shared cache, so any identified response is marked private.
 */
async function callerPricing(req: Request, res: Response) {
  if (req.user) res.setHeader('Cache-Control', 'private, no-store');
  return resolvePricing(req.user?.id);
}

export const getDataPlans = asyncHandler(async (req: Request, res: Response) => {
  const network = typeof req.query.network === 'string' ? req.query.network : undefined;
  res.json({ data: await catalogueService.listDataPlans(network, await callerPricing(req, res)) });
});

export const getElectricityProviders = asyncHandler(async (req: Request, res: Response) => {
  const [pricing, tier] = await Promise.all([getSetting('pricing'), callerPricing(req, res)]);
  const feeMinor = tier.tier === 'AGENT' && tier.waiveFees ? 0 : pricing.electricityFeeMinor;
  res.json({ data: { providers: await catalogueService.listElectricityProviders(), feeMinor } });
});

export const getCableProviders = asyncHandler(async (_req: Request, res: Response) => {
  res.json({ data: await catalogueService.listCableProviders() });
});

export const getCablePackages = asyncHandler(async (req: Request, res: Response) => {
  const network = String(req.query.network ?? '');
  if (!network) throw AppError.badRequest('network query parameter is required');
  res.json({ data: await catalogueService.listCablePackages(network, await callerPricing(req, res)) });
});

export const quoteAirtime = asyncHandler(async (req: Request, res: Response) => {
  const network = String(req.query.network ?? '');
  const amountMinor = Number(req.query.amountMinor ?? 0);
  const quote = await catalogueService.quoteAirtime(network, amountMinor, await callerPricing(req, res));
  res.json({ data: quote });
});

export const validateMeter = asyncHandler(async (req: Request, res: Response) => {
  const provider = getVtuProviderForService('ELECTRICITY');
  const result = await provider.validateMeter({
    disco: req.body.disco,
    meterNumber: req.body.meterNumber,
    meterType: req.body.meterType,
  });
  res.json({ data: { ...result, message: sanitiseCustomerCopy(result.message) ?? undefined } });
});

export const validateSmartcard = asyncHandler(async (req: Request, res: Response) => {
  const provider = getVtuProviderForService('CABLE');
  const result = await provider.validateSmartcard({
    provider: req.body.cableProvider,
    smartcardNumber: req.body.smartcardNumber,
  });
  res.json({ data: { ...result, message: sanitiseCustomerCopy(result.message) ?? undefined } });
});

export const publicSettings = asyncHandler(async (_req: Request, res: Response) => {
  const [settings, paymentMethods, virtualAccountEnabled, billstackEnabled] = await Promise.all([
    getPublicSettings(),
    // Configured gateways minus any an admin has switched off.
    listOfferedPaymentMethods(),
    isVirtualAccountOffered(),
    isBillstackOffered(),
  ]);
  const defaultMethod = paymentMethods.find((method) => method.key === env.PAYMENT_GATEWAY) ?? paymentMethods[0];
  const vtu = getVtuProvider();
  res.json({
    data: {
      ...settings,
      environment: {
        vtuSandbox: vtu.isSandbox,
        // If any offered method is a sandbox, the UI must warn that test funds
        // are possible even when another method is live.
        paymentSandbox: paymentMethods.some((method) => method.isSandbox),
        paymentGateway: defaultMethod?.key ?? 'unconfigured',
        paymentMethods,
        virtualAccountEnabled,
        billstackEnabled,
        billstackNeedsNin: billstackEnabled && billstackNeedsId(),
      },
    },
  });
});

export const contact = asyncHandler(async (req: Request, res: Response) => {
  await sendContactMessage(req.body);
  await writeAudit({
    action: 'PUBLIC_CONTACT_SUBMITTED',
    entityType: 'Support',
    metadata: { subject: req.body.subject },
  });
  res.json({
    data: {
      message: 'Thanks — your message was received. Support will respond using the email address you provided.',
    },
  });
});
