import { NextFunction, Request, Response } from 'express';
import { COOKIES } from '../config/constants';
import { verifyAccessToken } from '../services/tokenService';
import { User } from '../models';
import { AppError } from '../utils/AppError';

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const bearer = req.get('authorization');
    const token =
      req.cookies?.[COOKIES.access] ||
      (bearer?.startsWith('Bearer ') ? bearer.slice(7).trim() : undefined);

    if (!token) throw AppError.unauthorized('Sign in to continue', 'UNAUTHENTICATED');

    const payload = verifyAccessToken(token);
    const user = await User.findById(payload.sub);
    if (!user) throw AppError.unauthorized('Account no longer exists', 'ACCOUNT_NOT_FOUND');
    if (user.status === 'SUSPENDED') {
      throw AppError.forbidden(user.suspensionReason ?? 'Account suspended', 'ACCOUNT_SUSPENDED');
    }
    if (user.status !== 'ACTIVE') throw AppError.forbidden('Account is not active', 'ACCOUNT_INACTIVE');

    req.user = {
      id: String(user._id),
      name: user.fullName,
      email: user.email,
      role: user.role,
      emailVerifiedAt: user.emailVerifiedAt ?? null,
      status: user.status,
    };
    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Identifies the caller when a valid session is present, and otherwise lets
 * the request through anonymously. Unlike optionalAuth it never fails, so a
 * stale cookie cannot break a public page such as the price catalogue.
 */
export async function identifyIfPossible(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const bearer = req.get('authorization');
    const token =
      req.cookies?.[COOKIES.access] ||
      (bearer?.startsWith('Bearer ') ? bearer.slice(7).trim() : undefined);
    if (token) {
      const payload = verifyAccessToken(token);
      const user = await User.findById(payload.sub).select('fullName email role status emailVerifiedAt').lean();
      if (user && user.status === 'ACTIVE') {
        req.user = {
          id: String(user._id),
          name: user.fullName,
          email: user.email,
          role: user.role,
          emailVerifiedAt: user.emailVerifiedAt ?? null,
          status: user.status,
        };
      }
    }
  } catch {
    // An invalid or expired token simply means "anonymous" here.
  }
  next();
}

/** For routes that can work with or without auth (public pages). */
export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const bearer = req.get('authorization');
  if (!req.cookies?.[COOKIES.access] && !bearer) return next();
  return authenticate(req, _res, next);
}
