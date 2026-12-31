import axios, { AxiosError } from 'axios';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { AppError } from '../utils/AppError';

/**
 * BillStack reserved (dedicated) accounts.
 * Docs: https://docs.billstack.co (create-account, webhooks, webhook-security).
 */

export type BillstackBank = '9PSB' | 'SAFEHAVEN' | 'PROVIDUS' | 'PALMPAY';

export interface BillstackAccountInput {
  reference: string;
  email: string;
  phone: string;
  firstName: string;
  lastName: string;
  bank: BillstackBank;
  /** Only PALMPAY asks for the customer's NIN or BVN. Never stored. */
  idType?: 'nin' | 'bvn';
  idNumber?: string;
}

export interface BillstackAccount {
  accountNumber: string;
  accountName: string;
  bankName: string;
  bankId: string;
  providerReference: string;
}

interface BillstackCreateResponse {
  status?: boolean;
  message?: string;
  data?: {
    reference?: string;
    account?: Array<{
      account_number?: string;
      account_name?: string;
      bank_name?: string;
      bank_id?: string;
    }>;
  };
}

export const BILLSTACK_BANK_NAMES: Record<BillstackBank, string> = {
  '9PSB': '9PSB Bank',
  SAFEHAVEN: 'Safe Haven MFB',
  PROVIDUS: 'Providus Bank',
  PALMPAY: 'PalmPay',
};

/** Webhooks older than this are refused, so a captured one cannot be replayed later. */
const MAX_WEBHOOK_AGE_SECONDS = 300;

export function isBillstackConfigured() {
  return Boolean(env.BILLSTACK_SECRET_KEY);
}

/** BillStack wants a local number (080...), not +234... */
export function toLocalPhone(phone: string) {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('234') && digits.length === 13) return `0${digits.slice(3)}`;
  return digits;
}

export function splitFullName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const firstName = parts[0] ?? 'Customer';
  const lastName = parts.length > 1 ? parts.slice(1).join(' ') : firstName;
  return { firstName, lastName };
}

export async function createReservedAccount(input: BillstackAccountInput): Promise<BillstackAccount> {
  if (!isBillstackConfigured()) {
    throw AppError.serviceUnavailable('BillStack is not configured.', 'BILLSTACK_NOT_CONFIGURED');
  }
  const body: Record<string, string> = {
    reference: input.reference,
    email: input.email,
    phone: toLocalPhone(input.phone),
    firstName: input.firstName,
    lastName: input.lastName,
    bank: input.bank,
  };
  if (input.idType && input.idNumber) {
    body.idType = input.idType;
    body.idNumber = input.idNumber;
  }

  let response;
  try {
    response = await axios.post<BillstackCreateResponse>(
      `${env.BILLSTACK_BASE_URL.replace(/\/$/, '')}/thirdparty/generateVirtualAccount/`,
      body,
      {
        timeout: 30_000,
        headers: {
          Authorization: `Bearer ${env.BILLSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
      }
    );
  } catch (error) {
    const axiosError = error as AxiosError<BillstackCreateResponse>;
    const status = axiosError.response?.status;
    // BillStack's message can include customer details: log the status only.
    logger.error({ status, providerMessage: axiosError.response?.data?.message }, 'BillStack account creation failed');
    if (status === 401 || status === 403) {
      throw AppError.serviceUnavailable(
        'Dedicated accounts are not available right now. Please use another funding method.',
        'BILLSTACK_AUTH_FAILED'
      );
    }
    throw AppError.serviceUnavailable(
      'We could not create your account number right now. Please try again in a few minutes.',
      'BILLSTACK_UNAVAILABLE'
    );
  }

  const data = response.data?.data;
  const account = data?.account?.find((item) => item.account_number) ?? data?.account?.[0];
  if (!response.data?.status || !account?.account_number) {
    logger.error({ providerMessage: response.data?.message }, 'BillStack returned no account');
    throw AppError.serviceUnavailable(
      'We could not create your account number right now. Please try again in a few minutes.',
      'BILLSTACK_NO_ACCOUNT'
    );
  }
  return {
    accountNumber: String(account.account_number),
    accountName: String(account.account_name ?? ''),
    bankName: String(account.bank_name ?? BILLSTACK_BANK_NAMES[input.bank]),
    bankId: String(account.bank_id ?? input.bank),
    providerReference: String(data?.reference ?? ''),
  };
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export type BillstackSignatureResult =
  | { valid: true; method: 'hmac' | 'legacy' }
  | { valid: false; reason: string };

/**
 * x-wiaxy-signature-256 = hex HMAC-SHA256 of "{x-wiaxy-timestamp}.{raw body}",
 * keyed with the secret key. The legacy x-wiaxy-signature is md5(secret key):
 * it never changes, so it is only honoured when explicitly allowed.
 */
export function verifyBillstackSignature(
  rawBody: Buffer,
  headers: { signature256?: string; timestamp?: string; legacySignature?: string },
  now = Date.now()
): BillstackSignatureResult {
  const secret = env.BILLSTACK_SECRET_KEY;
  if (!secret) return { valid: false, reason: 'BillStack is not configured' };

  if (headers.signature256) {
    const raw = Number(headers.timestamp);
    if (!headers.timestamp || !Number.isFinite(raw)) return { valid: false, reason: 'Missing x-wiaxy-timestamp header' };
    // Documented as Unix seconds; accept milliseconds too rather than refuse every payment.
    const timestamp = raw > 1e12 ? raw / 1000 : raw;
    const ageSeconds = Math.round(now / 1000 - timestamp);
    if (Math.abs(ageSeconds) > MAX_WEBHOOK_AGE_SECONDS) {
      return { valid: false, reason: `Webhook timestamp is ${ageSeconds}s from server time (limit ${MAX_WEBHOOK_AGE_SECONDS}s)` };
    }
    const expected = createHmac('sha256', secret).update(`${headers.timestamp}.`).update(rawBody).digest('hex');
    const given = headers.signature256.trim().toLowerCase().replace(/^sha256=/, '');
    return safeEqual(expected, given)
      ? { valid: true, method: 'hmac' }
      : { valid: false, reason: 'x-wiaxy-signature-256 does not match: BILLSTACK_SECRET_KEY is probably not the active secret key' };
  }

  if (headers.legacySignature) {
    const expected = createHash('md5').update(secret).digest('hex');
    const matches = safeEqual(expected, headers.legacySignature.trim().toLowerCase());
    if (!matches) {
      return { valid: false, reason: 'x-wiaxy-signature does not match: BILLSTACK_SECRET_KEY is probably not the active secret key' };
    }
    if (!env.BILLSTACK_ALLOW_LEGACY_SIGNATURE) {
      return {
        valid: false,
        reason: 'BillStack sent only the legacy x-wiaxy-signature header (it matches the key). Set BILLSTACK_ALLOW_LEGACY_SIGNATURE=true to accept it',
      };
    }
    return { valid: true, method: 'legacy' };
  }
  return { valid: false, reason: 'No BillStack signature header was sent' };
}

/** "1,500.00" / 1500 / "1500" naira → 150000 kobo. Null when it is not a positive amount. */
export function nairaToMinor(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.replace(/,/g, '').trim() : '';
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const minor = Math.round(Number(text) * 100);
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}
