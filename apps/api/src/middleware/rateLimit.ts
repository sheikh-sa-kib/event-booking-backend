import type { Request, Response, NextFunction } from 'express';
import { AppError, ErrorCode } from 'seatlock-shared';
import { getRedis } from '../db/redis.js';

interface RateLimitOptions {
  windowSeconds: number;
  maxRequests: number;
  keyPrefix: string;
  identifierFn: (req: Request) => string;
}

export function rateLimit(options: RateLimitOptions) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (process.env.NODE_ENV === 'test') {
      return next();
    }

    try {
      const redis = getRedis();
      const id = options.identifierFn(req);
      const key = `ratelimit:${options.keyPrefix}:${id}`;
      const now = Date.now();
      const windowStart = now - options.windowSeconds * 1000;

      // Sliding window using Redis sorted set
      const multi = redis.multi();
      multi.zremrangebyscore(key, 0, windowStart);
      multi.zadd(key, now, `${now}-${Math.random()}`);
      multi.zcard(key);
      multi.expire(key, options.windowSeconds);

      const results = await multi.exec();
      const currentCount = (results?.[2]?.[1] as number) ?? 0;

      if (currentCount > options.maxRequests) {
        res.setHeader('Retry-After', options.windowSeconds);
        throw new AppError(
          ErrorCode.RATE_LIMITED,
          'Too many requests. Please try again shortly.',
          429,
          { retryAfterSeconds: options.windowSeconds }
        );
      }

      next();
    } catch (err) {
      if (err instanceof AppError) throw err;
      // If Redis is unreachable, fail open to prevent taking down the service
      next();
    }
  };
}

// 100 req/min per IP
export const ipRateLimiter = rateLimit({
  windowSeconds: 60,
  maxRequests: 100,
  keyPrefix: 'ip',
  identifierFn: (req) => req.ip ?? req.socket.remoteAddress ?? 'unknown_ip',
});

// 20 hold attempts per user per minute
export const holdRateLimiter = rateLimit({
  windowSeconds: 60,
  maxRequests: 20,
  keyPrefix: 'holds',
  identifierFn: (req) => req.user?.id ?? req.ip ?? 'anon',
});
