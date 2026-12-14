import type { Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { AuditLog, User } from '../src/models';
import { createPasswordResetLink, getUserDetail, unlockUser } from '../src/services/adminService';
import { hashPassword, loginUser, resetPassword } from '../src/services/authService';
import { createUser } from './helpers';

const fakeReq = { ip: '127.0.0.1', get: () => 'vitest', headers: {} } as unknown as Request;
const fakeRes = { cookie: () => undefined, clearCookie: () => undefined } as unknown as Response;

async function adminActor() {
  const admin = await createUser({ role: 'ADMIN', fullName: 'Ops Admin' });
  return { id: String(admin._id), name: admin.fullName, role: 'ADMIN' };
}

async function lockedCustomer() {
  return createUser({
    passwordHash: await hashPassword('Correct-horse-1'),
    lockedUntil: new Date(Date.now() + 10 * 60 * 1000),
    failedLoginAttempts: 3,
  });
}

describe('admin sign-in help', () => {
  it('shows support that an account is locked', async () => {
    const customer = await lockedCustomer();
    const detail = await getUserDetail(String(customer._id));
    expect(detail.user.lockedUntil).toBeInstanceOf(Date);
    expect(detail.user.failedLoginAttempts).toBe(3);
  });

  it('unlocks an account so the right password works again', async () => {
    const customer = await lockedCustomer();
    await expect(loginUser(customer.email, 'Correct-horse-1', fakeReq, fakeRes)).rejects.toMatchObject({ code: 'ACCOUNT_LOCKED' });

    const actor = await adminActor();
    await unlockUser(actor, String(customer._id), fakeReq);

    const result = await loginUser(customer.email, 'Correct-horse-1', fakeReq, fakeRes);
    expect(result.user?.email).toBe(customer.email);
    expect(await AuditLog.exists({ action: 'USER_UNLOCKED', entityId: String(customer._id), actorId: actor.id })).toBeTruthy();
  });

  it('creates a one-time reset link that sets a new password', async () => {
    const customer = await lockedCustomer();
    const actor = await adminActor();

    const link = await createPasswordResetLink(actor, String(customer._id), fakeReq);
    expect(link.resetUrl).toMatch(/\/reset-password\?token=[A-Za-z0-9_-]+$/);
    expect(new Date(link.expiresAt).getTime()).toBeGreaterThan(Date.now() + 23 * 60 * 60 * 1000);

    const token = new URL(link.resetUrl).searchParams.get('token')!;
    await resetPassword(token, 'Brand-new-pass-2');
    const result = await loginUser(customer.email, 'Brand-new-pass-2', fakeReq, fakeRes);
    expect(result.user?.email).toBe(customer.email);

    await expect(resetPassword(token, 'Another-pass-3')).rejects.toMatchObject({ code: 'INVALID_RESET_TOKEN' });
    expect(await AuditLog.exists({ action: 'PASSWORD_RESET_LINK_CREATED', entityId: String(customer._id) })).toBeTruthy();
  });

  it('refuses to recover administrator accounts or the admin’s own account', async () => {
    const actor = await adminActor();
    const otherAdmin = await createUser({ role: 'ADMIN' });
    await expect(createPasswordResetLink(actor, String(otherAdmin._id), fakeReq)).rejects.toMatchObject({ code: 'ADMIN_TARGET' });
    await expect(createPasswordResetLink(actor, actor.id, fakeReq)).rejects.toMatchObject({ code: 'SELF_ACTION' });

    const customer = await createUser();
    await expect(
      createPasswordResetLink({ ...actor, role: 'SUPPORT' }, String(customer._id), fakeReq)
    ).rejects.toMatchObject({ statusCode: 403 });
    const unchanged = await User.findById(customer._id).select('+passwordResetTokenHash').lean();
    expect(unchanged?.passwordResetTokenHash ?? null).toBeNull();
  });
});
