import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import type { Response } from 'express';
import { cfg } from '../config.js';
import type { User } from 'seatlock-shared';

export const COOKIE_NAME = 'sl_session';

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  return argon2.verify(hash, plain);
}

export interface JwtPayload {
  userId: string;
  email: string;
  role: string;
}

export function signToken(user: User): string {
  const payload: JwtPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
  };

  return jwt.sign(payload, cfg.JWT_SECRET, {
    expiresIn: `${cfg.JWT_EXPIRY_HOURS}h`,
    algorithm: 'HS256',
  });
}

export function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, cfg.JWT_SECRET, {
    algorithms: ['HS256'],
  }) as JwtPayload;
}

export function setSessionCookie(res: Response, token: string): void {
  const maxAgeMs = cfg.JWT_EXPIRY_HOURS * 60 * 60 * 1000;
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: cfg.COOKIE_SECURE ? cfg.COOKIE_SECURE === 'true' : cfg.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookie(res: Response): void {
  res.cookie(COOKIE_NAME, '', {
    httpOnly: true,
    secure: cfg.COOKIE_SECURE ? cfg.COOKIE_SECURE === 'true' : cfg.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}
