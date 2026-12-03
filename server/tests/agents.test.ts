import type { Request } from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ServicePlan, Transaction, Wallet } from '../src/models';
import { setVtuProviderForTests } from '../src/providers';
import { MockVtuProvider } from '../src/providers/mockVtuProvider';
import {
  applyForAgent,
  getAgentDashboard,
  getAgentOverview,
  listAgents,
  resolvePricing,
  reviewAgent,
} from '../src/services/agentService';
import { agentPrice } from '../src/services/pricingTier';
import { listDataPlans } from '../src/services/catalogueService';
import { purchaseData } from '../src/services/purchaseService';
import { creditWallet } from '../src/services/walletService';
import { updateSetting } from '../src/services/settingsService';
import { saveSetting } from '../src/services/adminService';
import { DEFAULT_SETTINGS } from '../src/config/constants';
import { createUser, uniqueReference } from './helpers';

const fakeReq = { ip: '127.0.0.1', get: () => 'vitest' } as unknown as Request;

async function adminActor() {
  const admin = await createUser({ role: 'ADMIN' });
  return { id: String(admin._id), name: 'Administrator', role: 'ADMIN' };
}

async function fundedCustomer(amountMinor = 500_000) {
  const user = await createUser();
  await creditWallet({
    userId: String(user._id),
    amountMinor,
    type: 'FUNDING_CREDIT',
    idempotencyKey: uniqueReference('funding'),
    description: 'Test wallet funding',
  });
  return user;
}

function application(userId: string) {
  return {
    userId,
    businessName: 'Corner Shop Ventures',
    location: 'Ikeja, Lagos',
    expectedMonthlyVolume: '50K_TO_200K' as const,
    req: fakeReq,
  };
}

async function approvedAgent() {
  const user = await fundedCustomer();
  await applyForAgent(application(String(user._id)));
  await reviewAgent(await adminActor(), String(user._id), 'APPROVE', undefined, fakeReq);
  return user;
}

async function createDataPlan(costMinor: number, sellingPriceMinor: number) {
  return ServicePlan.create({
    provider: 'mock',
    service: 'DATA',
    network: 'MTN',
    providerPlanId: uniqueReference('PLAN'),
    name: '1GB',
    dataVolume: '1GB',
    validity: '30 days',
    costMinor,
    sellingPriceMinor,
    enabled: true,
    isSandbox: true,
  });
}

function buyData(userId: string, providerPlanId: string) {
  return purchaseData(
    { userId, role: 'CUSTOMER' },
    { network: 'MTN', phone: '08012345678', providerPlanId, idempotencyKey: uniqueReference('data') }
  );
}

beforeEach(() => setVtuProviderForTests(new MockVtuProvider()));
afterEach(async () => {
  setVtuProviderForTests(null);
  // Settings are cached in memory for a few seconds; restore the defaults so a
  // test that changes agent pricing cannot leak into the next one.
  await updateSetting('agentPricing', { ...DEFAULT_SETTINGS.agentPricing }, undefined);
});

describe('agent pricing rules', () => {
  it('discounts from the selling price but never below provider cost', () => {
    expect(agentPrice(100_000, 90_000, 4)).toBe(96_000);
    expect(agentPrice(100_000, 98_000, 4)).toBe(98_000); // floored at cost
    expect(agentPrice(100_000, 120_000, 4)).toBe(100_000); // never above selling
    expect(agentPrice(100_000, 90_000, 0)).toBe(100_000);
  });
});

describe('agent applications', () => {
  it('moves a verified customer to PENDING once, and refuses staff', async () => {
    const user = await createUser();
    const overview = await applyForAgent(application(String(user._id)));
    expect(overview.status).toBe('PENDING');
    expect(overview.application).toMatchObject({ businessName: 'Corner Shop Ventures', location: 'Ikeja, Lagos' });

    await expect(applyForAgent(application(String(user._id)))).rejects.toMatchObject({
      code: 'AGENT_APPLICATION_PENDING',
    });

    const staff = await createUser({ role: 'SUPPORT' });
    await expect(applyForAgent(application(String(staff._id)))).rejects.toMatchObject({ code: 'AGENT_NOT_ELIGIBLE' });
  });

  it('requires a reason to reject, allows reapplying, and blocks invalid transitions', async () => {
    const admin = await adminActor();
    const user = await createUser();
    const userId = String(user._id);
    await applyForAgent(application(userId));

    await expect(reviewAgent(admin, userId, 'REJECT', '  ', fakeReq)).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    await reviewAgent(admin, userId, 'REJECT', 'Business details could not be verified', fakeReq);
    expect((await getAgentOverview(userId)).application?.decisionReason).toBe('Business details could not be verified');

    // Cannot suspend someone who is not an approved agent.
    await expect(reviewAgent(admin, userId, 'SUSPEND', 'x', fakeReq)).rejects.toMatchObject({
      code: 'AGENT_STATE_CHANGED',
    });

    expect((await applyForAgent(application(userId))).status).toBe('PENDING');
  });

  it('lists agents for administrators with status counts', async () => {
    await approvedAgent();
    const pending = await createUser();
    await applyForAgent(application(String(pending._id)));

    const all = await listAgents({ page: 1, limit: 20 });
    expect(all.agents).toHaveLength(2);
    expect(all.counts).toMatchObject({ APPROVED: 1, PENDING: 1 });
    expect((await listAgents({ page: 1, limit: 20, status: 'PENDING' })).agents).toHaveLength(1);
  });
});

describe('agent purchases', () => {
  it('charges customers the standard price and approved agents the agent price', async () => {
    const plan = await createDataPlan(90_000, 100_000);
    const customer = await fundedCustomer();
    const agent = await approvedAgent();

    const standard = await buyData(String(customer._id), plan.providerPlanId);
    expect(standard).toMatchObject({ payableMinor: 100_000, discountMinor: 0 });

    const agentSale = await buyData(String(agent._id), plan.providerPlanId);
    expect(agentSale).toMatchObject({ status: 'SUCCESSFUL', amountMinor: 100_000, payableMinor: 96_000, discountMinor: 4_000 });
    expect((await Wallet.findOne({ userId: agent._id }).lean())?.balanceMinor).toBe(500_000 - 96_000);

    const stored = await Transaction.findOne({ reference: agentSale.reference }).lean();
    expect(stored?.metadata).toMatchObject({ pricingTier: 'AGENT', agentSavingsMinor: 4_000 });
    expect(stored?.marginMinor).toBe(6_000);
  });

  it('shows the agent price in the catalogue only to approved agents', async () => {
    await createDataPlan(90_000, 100_000);
    const agent = await approvedAgent();
    const customer = await createUser();

    const [asAgent] = await listDataPlans('MTN', await resolvePricing(String(agent._id)));
    const [asCustomer] = await listDataPlans('MTN', await resolvePricing(String(customer._id)));
    expect(asAgent).toMatchObject({ priceMinor: 96_000, standardPriceMinor: 100_000 });
    expect(asCustomer).toMatchObject({ priceMinor: 100_000 });
    expect(asCustomer).not.toHaveProperty('standardPriceMinor');
  });

  it('returns to standard pricing when suspended or when agent pricing is switched off', async () => {
    const plan = await createDataPlan(90_000, 100_000);
    const agent = await approvedAgent();
    const agentId = String(agent._id);

    await reviewAgent(await adminActor(), agentId, 'SUSPEND', 'Chargeback investigation', fakeReq);
    expect((await buyData(agentId, plan.providerPlanId)).payableMinor).toBe(100_000);

    await reviewAgent(await adminActor(), agentId, 'REINSTATE', undefined, fakeReq);
    expect((await resolvePricing(agentId)).tier).toBe('AGENT');

    await updateSetting('agentPricing', { enabled: false }, undefined);
    expect((await resolvePricing(agentId)).tier).toBe('STANDARD');
  });

  it('summarises sales and savings on the agent dashboard', async () => {
    const plan = await createDataPlan(90_000, 100_000);
    const agent = await approvedAgent();
    await buyData(String(agent._id), plan.providerPlanId);
    await buyData(String(agent._id), plan.providerPlanId);

    const dashboard = await getAgentDashboard(String(agent._id));
    expect(dashboard.today).toEqual({ count: 2, volumeMinor: 192_000 });
    expect(dashboard.month.savingsMinor).toBe(8_000);
    expect(dashboard.lifetime).toMatchObject({ count: 2, savingsMinor: 8_000 });
    expect(dashboard.byService).toEqual([{ service: 'DATA', count: 2, volumeMinor: 192_000 }]);
    expect(dashboard.daily).toHaveLength(30);
    expect(dashboard.recent[0]).toMatchObject({ agentPriced: true });

    const customer = await createUser();
    await expect(getAgentDashboard(String(customer._id))).rejects.toMatchObject({ code: 'AGENT_REQUIRED' });
  });

  it('rejects malformed agent pricing settings', async () => {
    const admin = await adminActor();
    await expect(saveSetting(admin, 'agentPricing', { dataDiscountPercent: 90 }, fakeReq)).rejects.toMatchObject({
      code: 'INVALID_AGENT_PRICING',
    });
    await expect(saveSetting(admin, 'agentPricing', { surprise: true }, fakeReq)).rejects.toMatchObject({
      code: 'INVALID_AGENT_PRICING',
    });
    const saved = await saveSetting(admin, 'agentPricing', { dataDiscountPercent: 5 }, fakeReq);
    expect(saved).toMatchObject({ dataDiscountPercent: 5 });
  });
});
