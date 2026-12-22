import type { Request, Response, NextFunction } from 'express';
import { AppError, ErrorCode, User } from 'seatlock-shared';
import { verifyToken, COOKIE_NAME } from '../services/auth.service.js';
import { userRepo } from '../repositories/user.repo.js';
import { setCurrentUserId } from './requestId.js';

declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

function extractToken(req: Request): string | null {
  const cookieToken = req.cookies?.[COOKIE_NAME];
  if (cookieToken) return cookieToken;

  const authHeader = req.header('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }

  return null;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = extractToken(req);
  if (!token) {
    throw new AppError(ErrorCode.UNAUTHENTICATED, 'Authentication required', 401);
  }

  try {
    const payload = verifyToken(token);
    const user = await userRepo.findById(payload.userId);
    if (!user) {
      throw new AppError(ErrorCode.UNAUTHENTICATED, 'User no longer exists', 401);
    }

    req.user = user;
    setCurrentUserId(user.id);
    next();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ErrorCode.UNAUTHENTICATED, 'Invalid or expired session token', 401);
  }
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = extractToken(req);
  if (!token) {
    return next();
  }

  try {
    const payload = verifyToken(token);
    const user = await userRepo.findById(payload.userId);
    if (user) {
      req.user = user;
      setCurrentUserId(user.id);
    }
  } catch {
    // Optional auth silently ignores invalid tokens
  }

  next();
}
