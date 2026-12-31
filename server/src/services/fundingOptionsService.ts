import { env } from '../config/env';
import { AppError } from '../utils/AppError';
import { isPaymentGatewayEnabled, listAvailablePaymentMethods } from '../providers/paymentIndex';
import { getManualFundingSettings, getSetting } from './settingsService';

/**
 * Which funding options customers may start right now.
 *
 * "Configured" comes from the server environment (credentials present).
 * "Blocked" is an admin choice in Settings → Funding options. Blocking stops
 * new payments only: a checkout already paid, or a transfer already sent to a
 * customer's dedicated account, is still verified and credited.
 */
async function blockedGateways(): Promise<Set<string>> {
  const settings = await getSetting('fundingMethods');
  return new Set(Array.isArray(settings.blockedGateways) ? settings.blockedGateways : []);
}

export async function listOfferedPaymentMethods() {
  const blocked = await blockedGateways();
  return listAvailablePaymentMethods().filter((method) => !blocked.has(method.key));
}

export async function isVirtualAccountOffered(): Promise<boolean> {
  if (!env.FLUTTERWAVE_SECRET_KEY) return false;
  const settings = await getSetting('fundingMethods');
  return settings.virtualAccountEnabled !== false;
}

/** BillStack reserved accounts: configured by BILLSTACK_SECRET_KEY, paused from admin settings. */
export async function isBillstackOffered(): Promise<boolean> {
  if (!env.BILLSTACK_SECRET_KEY) return false;
  const settings = await getSetting('fundingMethods');
  return settings.billstackEnabled !== false;
}

export async function assertBillstackOffered() {
  if (!(await isBillstackOffered())) {
    throw AppError.serviceUnavailable(
      'This funding account is not available right now. Please use another funding method.',
      'BILLSTACK_UNAVAILABLE'
    );
  }
}

export async function assertGatewayOffered(key: string) {
  if (!isPaymentGatewayEnabled(key)) {
    throw AppError.badRequest('That payment method is not available.', 'PAYMENT_GATEWAY_UNAVAILABLE');
  }
  if ((await blockedGateways()).has(key)) {
    throw AppError.badRequest(
      'This payment method is temporarily unavailable. Please choose another way to fund your wallet.',
      'PAYMENT_METHOD_BLOCKED'
    );
  }
}

export async function assertVirtualAccountOffered() {
  if (!(await isVirtualAccountOffered())) {
    throw AppError.serviceUnavailable(
      'Dedicated bank-account funding is not available right now. Please use another funding method.',
      'VIRTUAL_ACCOUNT_UNAVAILABLE'
    );
  }
}

/** Everything the admin settings page needs to show and switch. */
export async function getAdminFundingOptions() {
  const [blocked, settings, manual] = await Promise.all([
    blockedGateways(),
    getSetting('fundingMethods'),
    getManualFundingSettings(),
  ]);
  return {
    gateways: listAvailablePaymentMethods().map((method) => ({
      key: method.key,
      name: method.name,
      isSandbox: method.isSandbox,
      blocked: blocked.has(method.key),
    })),
    virtualAccount: {
      configured: Boolean(env.FLUTTERWAVE_SECRET_KEY),
      enabled: settings.virtualAccountEnabled !== false,
    },
    billstack: {
      configured: Boolean(env.BILLSTACK_SECRET_KEY),
      enabled: settings.billstackEnabled !== false,
      bank: env.BILLSTACK_BANK,
    },
    manual: { enabled: manual.enabled },
  };
}
