import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { COOKIES } from '../config/constants';
import { generateCsrfToken } from '../utils/reference';
import {
  clearAuthCookies,
  deliverSession,
  isMobileClient,
  revokeAllSessions,
  revokeRefreshToken,
  rotateRefreshToken,
  setCsrfCookie,
} from '../services/tokenService';
import * as authService from '../services/authService';
import { getWallet } from '../services/walletService';
import { AppError } from '../utils/AppError';
import { writeAudit } from '../services/auditService';

export const getCsrf = asyncHandler(async (_req: Request, res: Response) => {
  const csrfToken = generateCsrfToken();
  // Never let a browser, CDN, or reverse proxy cache a token response. A cached
  // body served without its matching Set-Cookie causes persistent CSRF failures.
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  setCsrfCookie(res, csrfToken);
  res.json({ data: { csrfToken } });
});

export const register = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.registerUser(req.body, req);
  res.status(201).json({ data: result });
});

export const login = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.loginUser(req.body.email, req.body.password, req, res);
  res.json({ data: result });
});

export const twoFactorLogin = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.completeTwoFactorLogin(req.body.challengeToken, req.body.code, req, res);
  res.json({ data: result });
});

/** The website sends its refresh token as a cookie; the mobile app sends it in the body. */
function refreshTokenFrom(req: Request): string | undefined {
  if (isMobileClient(req)) {
    const token = (req.body as { refreshToken?: unknown } | undefined)?.refreshToken;
    return typeof token === 'string' && token.length <= 200 ? token : undefined;
  }
  return req.cookies?.[COOKIES.refresh];
}

export const logout = asyncHandler(async (req: Request, res: Response) => {
  await revokeRefreshToken(refreshTokenFrom(req));
  clearAuthCookies(res);
  if (req.user) {
    await writeAudit({
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'LOGOUT',
      entityType: 'User',
      entityId: req.user.id,
      req,
    });
  }
  res.json({ data: { success: true } });
});

export const refresh = asyncHandler(async (req: Request, res: Response) => {
  const token = refreshTokenFrom(req);
  if (!token) throw AppError.unauthorized('Session expired. Please sign in.', 'NO_REFRESH_TOKEN');
  try {
    const session = await rotateRefreshToken(token, req);
    res.json({ data: { refreshed: true, ...deliverSession(req, res, session) } });
  } catch (error) {
    clearAuthCookies(res);
    throw error;
  }
});

export const me = asyncHandler(async (req: Request, res: Response) => {
  const user = await authService.getProfile(req.user!.id);
  const wallet = await getWallet(req.user!.id);
  res.json({ data: { ...user, wallet } });
});

export const updateProfile = asyncHandler(async (req: Request, res: Response) => {
  const user = await authService.updateProfile(req.user!.id, req.body);
  res.json({ data: user });
});

export const forgotPassword = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.forgotPassword(req.body.email);
  res.json({
    data: {
      message: 'If an account exists for that email, a reset link has been sent.',
      ...(result.devResetUrl ? { devResetUrl: result.devResetUrl } : {}),
    },
  });
});

export const resetPassword = asyncHandler(async (req: Request, res: Response) => {
  await authService.resetPassword(req.body.token, req.body.password);
  res.json({ data: { success: true } });
});

export const changePassword = asyncHandler(async (req: Request, res: Response) => {
  await authService.changePassword(req.user!.id, req.body.currentPassword, req.body.newPassword);
  clearAuthCookies(res);
  res.json({ data: { success: true, reLoginRequired: true } });
});

export const setupTwoFactor = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.setupTwoFactor(req.user!.id);
  res.json({ data: result });
});

export const enableTwoFactor = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.enableTwoFactor(req.user!.id, req.body.code);
  res.json({ data: result });
});

export const disableTwoFactor = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.disableTwoFactor(req.user!.id, req.body.code, req.body.password);
  await revokeAllSessions(req.user!.id);
  clearAuthCookies(res);
  res.json({ data: { ...result, reLoginRequired: true } });
});
