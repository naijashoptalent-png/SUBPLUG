import request from 'supertest';
import { createHmac } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { PaymentEvent, User, Wallet, WalletFunding } from '../src/models';
import { nairaToMinor, toLocalPhone, verifyBillstackSignature } from '../src/providers/billstackProvider';
import { createUser } from './helpers';

const SECRET = 'Bill_Stack-SEC-KEY-test-secret';
const app = createApp();
const mutableEnv = env as unknown as Record<string, unknown>;
const original = { key: env.BILLSTACK_SECRET_KEY, legacy: env.BILLSTACK_ALLOW_LEGACY_SIGNATURE };

beforeAll(() => {
  mutableEnv.BILLSTACK_SECRET_KEY = SECRET;
  mutableEnv.BILLSTACK_ALLOW_LEGACY_SIGNATURE = false;
});
afterAll(() => {
  mutableEnv.BILLSTACK_SECRET_KEY = original.key;
  mutableEnv.BILLSTACK_ALLOW_LEGACY_SIGNATURE = original.legacy;
});

function notification(accountNumber: string, transferRef: string, amount: string) {
  return JSON.stringify({
    event: 'PAYMENT_NOTIFICATION',
    data: {
      type: 'RESERVED_ACCOUNT_TRANSACTION',
      reference: 'R-ABC123',
      merchant_reference: 'SPBS_x',
      wiaxy_ref: transferRef,
      transaction_ref: transferRef,
      amount,
      created_at: '2026-12-31 10:00:00',
      account: { account_number: accountNumber, account_name: 'Alias-Test Customer', bank_name: '9PSB Bank' },
      payer: { account_number: '0123456789', first_name: 'Ada', last_name: 'Obi' },
    },
  });
}

function signed(body: string, { secret = SECRET, timestamp = Math.floor(Date.now() / 1000) } = {}) {
  const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return { 'x-wiaxy-signature-256': signature, 'x-wiaxy-timestamp': String(timestamp) };
}

function send(body: string, headers: Record<string, string>) {
  return request(app).post('/api/v1/webhooks/billstack').set('Content-Type', 'application/json').set(headers).send(body);
}

async function customerWithAccount(accountNumber: string) {
  const user = await createUser();
  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        billstackAccount: {
          status: 'ACTIVE',
          accountNumber,
          accountName: 'Alias-Test Customer',
          bankName: '9PSB Bank',
          bankId: '9PSB',
          reference: `SPBS_${String(user._id)}`,
          createdAt: new Date(),
        },
      },
    }
  );
  return user;
}

const balance = async (userId: unknown) => (await Wallet.findOne({ userId }).lean())?.balanceMinor ?? 0;

describe('BillStack webhook', () => {
  beforeEach(async () => {
    await PaymentEvent.deleteMany({ gateway: 'billstack' });
  });

  it('credits the owner of the account once, however often BillStack repeats it', async () => {
    const user = await customerWithAccount('5012345678');
    const body = notification('5012345678', 'WIAXY-0001', '1500.00');

    const first = await send(body, signed(body));
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ status: true, message: 'successful' });
    expect(await balance(user._id)).toBe(150_000);

    const again = await send(body, signed(body));
    expect(again.status).toBe(200);
    expect(await balance(user._id)).toBe(150_000);

    const fundings = await WalletFunding.find({ userId: user._id, gateway: 'billstack' }).lean();
    expect(fundings).toHaveLength(1);
    expect(fundings[0]).toMatchObject({ status: 'SUCCESSFUL', amountMinor: 150_000, gatewayReference: 'WIAXY-0001' });
  });

  it('refuses a forged signature and credits nothing', async () => {
    const user = await customerWithAccount('5012345679');
    const body = notification('5012345679', 'WIAXY-0002', '5000');
    const response = await send(body, signed(body, { secret: 'not-the-secret' }));
    expect(response.status).toBe(401);
    expect(await balance(user._id)).toBe(0);
  });

  it('refuses an old (replayed) notification', async () => {
    const user = await customerWithAccount('5012345680');
    const body = notification('5012345680', 'WIAXY-0003', '5000');
    const response = await send(body, signed(body, { timestamp: Math.floor(Date.now() / 1000) - 3600 }));
    expect(response.status).toBe(401);
    expect(await balance(user._id)).toBe(0);
  });

  it('refuses the legacy md5 header unless it is switched on', async () => {
    const body = notification('5012345681', 'WIAXY-0004', '5000');
    const response = await send(body, { 'x-wiaxy-signature': 'anything' });
    expect(response.status).toBe(401);
  });

  it('keeps a payment to an unknown account for review instead of crediting anyone', async () => {
    const body = notification('5099999999', 'WIAXY-0005', '2000');
    const response = await send(body, signed(body));
    expect(response.status).toBe(200);
    const event = await PaymentEvent.findOne({ gateway: 'billstack', eventId: 'WIAXY-0005' }).lean();
    expect(event?.processed).toBe(false);
    expect(event?.processingError).toMatch(/manual review/);
    expect(await WalletFunding.countDocuments({ gateway: 'billstack', gatewayReference: 'WIAXY-0005' })).toBe(0);
  });
});

describe('BillStack helpers', () => {
  it('reads naira amounts into kobo', () => {
    expect(nairaToMinor('1,500.50')).toBe(150_050);
    expect(nairaToMinor(200)).toBe(20_000);
    expect(nairaToMinor('-5')).toBeNull();
    expect(nairaToMinor('abc')).toBeNull();
  });

  it('sends local phone numbers', () => {
    expect(toLocalPhone('+2348031234567')).toBe('08031234567');
  });

  it('checks the HMAC over the timestamp and the raw body', () => {
    const body = Buffer.from('{"a":1}');
    const timestamp = '1767175200';
    const signature256 = createHmac('sha256', SECRET).update(`${timestamp}.{"a":1}`).digest('hex');
    expect(verifyBillstackSignature(body, { signature256, timestamp }, 1767175200_000).valid).toBe(true);
    expect(verifyBillstackSignature(Buffer.from('{"a":2}'), { signature256, timestamp }, 1767175200_000).valid).toBe(false);
  });
});

describe('creating a BillStack account', () => {
  it('reserves one account per customer and stores no ID number', async () => {
    const axios = (await import('axios')).default;
    const { vi } = await import('vitest');
    const { createBillstackAccount } = await import('../src/services/billstackService');
    const post = vi.spyOn(axios, 'post').mockResolvedValue({
      data: {
        status: true,
        message: 'Account reserved',
        data: {
          reference: 'R-TEST123',
          account: [{ account_number: '5011112222', account_name: 'Alias-Test Customer', bank_name: '9PSB Bank', bank_id: '9PSB' }],
        },
      },
    });
    try {
      const user = await createUser({ phone: '+2348031230000', fullName: 'Test Customer' });
      const account = await createBillstackAccount(String(user._id));
      expect(account).toMatchObject({ status: 'ACTIVE', accountNumber: '5011112222', bankName: '9PSB Bank' });

      const [url, body, config] = post.mock.calls[0] as [string, Record<string, string>, { headers: Record<string, string> }];
      expect(url).toBe('https://api.billstack.co/v2/thirdparty/generateVirtualAccount/');
      expect(body).toMatchObject({ reference: `SPBS_${String(user._id)}`, phone: '08031230000', firstName: 'Test', lastName: 'Customer', bank: '9PSB' });
      expect(config.headers.Authorization).toBe(`Bearer ${SECRET}`);

      const again = await createBillstackAccount(String(user._id));
      expect(again?.accountNumber).toBe('5011112222');
      expect(post).toHaveBeenCalledTimes(1);
    } finally {
      post.mockRestore();
    }
  });
});

describe('BillStack signature edge cases', () => {
  it('accepts a timestamp sent in milliseconds', () => {
    const body = Buffer.from('{"a":1}');
    const timestamp = '1767175200000';
    const signature256 = createHmac('sha256', SECRET).update(`${timestamp}.{"a":1}`).digest('hex');
    expect(verifyBillstackSignature(body, { signature256, timestamp }, 1767175200_000).valid).toBe(true);
  });

  it('explains when only the legacy header is sent', async () => {
    const { createHash } = await import('crypto');
    const legacySignature = createHash('md5').update(SECRET).digest('hex');
    const result = verifyBillstackSignature(Buffer.from('{}'), { legacySignature });
    expect(result).toMatchObject({ valid: false });
    expect(!result.valid && result.reason).toMatch(/BILLSTACK_ALLOW_LEGACY_SIGNATURE=true/);
  });
});

describe('BillStack webhook address', () => {
  it('answers a browser visit without processing anything', async () => {
    const response = await request(app).get('/api/v1/webhooks/billstack');
    expect(response.status).toBe(200);
    expect(response.body.status).toBe(true);
  });
});

describe('BillStack webhook content types', () => {
  it('credits a signed notification even when it is not labelled application/json', async () => {
    const user = await customerWithAccount('5012345690');
    const body = notification('5012345690', 'WIAXY-TEXT-1', '100');
    const response = await request(app)
      .post('/api/v1/webhooks/billstack')
      .set('Content-Type', 'text/plain')
      .set(signed(body))
      .send(body);
    expect(response.status).toBe(200);
    expect(await balance(user._id)).toBe(10_000);
  });

  it('logs every call in the audit trail', async () => {
    const { AuditLog } = await import('../src/models');
    await request(app).post('/api/v1/webhooks/billstack').set('Content-Type', 'application/json').send('{}');
    expect(await AuditLog.exists({ action: 'BILLSTACK_WEBHOOK_RECEIVED' })).toBeTruthy();
  });
});

describe('BillStack webhook origin', () => {
  it('is not turned away when BillStack sends an Origin header', async () => {
    const user = await customerWithAccount('5012345691');
    const body = notification('5012345691', 'WIAXY-ORIGIN-1', '100');
    const response = await request(app)
      .post('/api/v1/webhooks/billstack')
      .set('Origin', 'https://billstack.co')
      .set('Content-Type', 'application/json')
      .set(signed(body))
      .send(body);
    expect(response.status).toBe(200);
    expect(await balance(user._id)).toBe(10_000);
  });
});
