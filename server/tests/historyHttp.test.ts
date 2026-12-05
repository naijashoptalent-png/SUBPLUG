import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { COOKIES, Role } from '../src/config/constants';
import { Transaction, WalletFunding } from '../src/models';
import { signAccessToken } from '../src/services/tokenService';
import { createUser, uniqueReference } from './helpers';

/**
 * End-to-end checks of the history endpoints through the real Express app
 * (routing, validation, serialisation), exactly as the browser calls them.
 */
const app = createApp();

function cookieFor(user: { _id: unknown; role: Role }) {
  return `${COOKIES.access}=${signAccessToken(String(user._id), user.role)}`;
}

async function seed(userId: unknown) {
  await Transaction.create({
    reference: uniqueReference('TXN'),
    userId,
    service: 'AIRTIME',
    amountMinor: 10_000,
    payableMinor: 10_000,
    status: 'SUCCESSFUL',
    provider: 'mock',
    idempotencyKey: uniqueReference('k'),
    requestHash: 'h',
    recipient: { phone: '+2348012345678', network: 'MTN' },
    metadata: { isSandbox: true },
  });
  await WalletFunding.create({
    reference: uniqueReference('MANUAL'),
    userId,
    amountMinor: 25_000,
    status: 'PENDING',
    gateway: 'manual',
    gatewayReference: uniqueReference('TRF'),
    idempotencyKey: uniqueReference('f'),
    requestHash: 'h',
  });
}

describe('history endpoints over HTTP', () => {
  it.each([
    '/api/v1/purchases/history?page=1&limit=20',
    '/api/v1/purchases/history?page=1&limit=5',
    '/api/v1/purchases/history?page=1&limit=20&kind=FUNDING',
    '/api/v1/purchases/history?page=1&limit=20&status=SUCCESSFUL',
    '/api/v1/purchases/history?page=1&limit=20&service=DATA',
    '/api/v1/purchases/history?page=1&limit=20&search=TXN',
    `/api/v1/purchases/history?page=1&limit=20&from=${encodeURIComponent(new Date(Date.now() - 86_400_000).toISOString())}&to=${encodeURIComponent(new Date().toISOString())}`,
  ])('customer: %s', async (url) => {
    const user = await createUser();
    await seed(user._id);
    const response = await request(app).get(url).set('Cookie', cookieFor(user));
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(Array.isArray(response.body.data.items)).toBe(true);
  });

  it.each([
    '/api/v1/admin/history?page=1&limit=20',
    '/api/v1/admin/history?page=1&limit=20&kind=FUNDING',
    '/api/v1/admin/history?page=1&limit=20&status=PENDING',
  ])('admin: %s', async (url) => {
    const admin = await createUser({ role: 'ADMIN' });
    const customer = await createUser();
    await seed(customer._id);
    const response = await request(app).get(url).set('Cookie', cookieFor(admin));
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.data.items.length).toBeGreaterThan(0);
  });

  it('admin history with a user filter', async () => {
    const admin = await createUser({ role: 'ADMIN' });
    const customer = await createUser();
    await seed(customer._id);
    const response = await request(app)
      .get(`/api/v1/admin/history?page=1&limit=20&userId=${String(customer._id)}`)
      .set('Cookie', cookieFor(admin));
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.data.items).toHaveLength(2);
  });
});
