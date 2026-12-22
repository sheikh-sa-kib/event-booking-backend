import type { Request, Response, NextFunction } from 'express';
import { AppError, ErrorCode } from 'seatlock-shared';
import { computeFingerprint } from '../domain/canonicalJson.js';
import { getPool } from '../db/pool.js';
import { getRedis } from '../db/redis.js';
import { idempotencyRepo } from '../repositories/idempotency.repo.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function idempotencyMiddleware() {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // Only apply to mutating methods under /api
    const method = req.method.toUpperCase();
    if (!['POST', 'PATCH', 'DELETE'].includes(method)) {
      return next();
    }

    // Exclude paths where idempotency is not applicable per TechSpec §7
    const fullPath = (req.originalUrl || req.url || '').split('?')[0] ?? '';
    if (
      fullPath === '/api/auth/login' ||
      fullPath === '/api/auth/logout' ||
      fullPath.startsWith('/api/lab')
    ) {
      return next();
    }

    const key = req.header('Idempotency-Key');
    if (!key) {
      throw new AppError(
        ErrorCode.IDEMPOTENCY_KEY_REQUIRED,
        'Idempotency-Key header is required for mutating requests',
        400
      );
    }

    if (!UUID_REGEX.test(key)) {
      throw new AppError(
        ErrorCode.IDEMPOTENCY_KEY_INVALID,
        'Idempotency-Key must be a valid UUID',
        400
      );
    }

    const userId = req.user?.id ?? 'anonymous';
    const fingerprint = computeFingerprint(method, req.path, userId, req.body ?? {});

    // 1. Redis fast path
    try {
      const redis = getRedis();
      const cached = await redis.get(`idem:${key}`);
      if (cached) {
        const parsed = JSON.parse(cached) as {
          fingerprint: string;
          status: number;
          body: unknown;
        };

        if (parsed.fingerprint !== fingerprint) {
          throw new AppError(
            ErrorCode.IDEMPOTENCY_KEY_REUSED,
            'Idempotency key was previously used with a different request payload',
            422
          );
        }

        res.setHeader('Idempotent-Replay', 'true');
        res.status(parsed.status).json(parsed.body);
        return;
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      // Redis errors fall through to Postgres
    }

    // 2. Postgres claim in its own committed transaction
    const pool = getPool();
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      const inserted = await idempotencyRepo.claim(
        client,
        key,
        req.user?.id ?? null,
        fingerprint
      );

      if (!inserted) {
        const row = await idempotencyRepo.findForUpdate(client, key);
        if (!row) {
          await client.query('ROLLBACK');
          throw new AppError(ErrorCode.INTERNAL, 'Idempotency key conflict', 500);
        }

        if (row.fingerprint !== fingerprint) {
          await client.query('ROLLBACK');
          throw new AppError(
            ErrorCode.IDEMPOTENCY_KEY_REUSED,
            'Idempotency key was previously used with a different request payload',
            422
          );
        }

        if (row.status === 'in_progress') {
          await client.query('ROLLBACK');
          res.setHeader('Retry-After', '1');
          throw new AppError(
            ErrorCode.REQUEST_IN_PROGRESS,
            'A request with this idempotency key is currently in progress',
            409
          );
        }

        if (row.status === 'completed') {
          await client.query('COMMIT');
          // Cache in Redis
          try {
            const redis = getRedis();
            await redis.setex(
              `idem:${key}`,
              86400,
              JSON.stringify({
                fingerprint: row.fingerprint,
                status: row.response_status,
                body: row.response_body,
              })
            );
          } catch {
            // Ignore Redis write errors
          }

          res.setHeader('Idempotent-Replay', 'true');
          res.status(row.response_status ?? 200).json(row.response_body);
          return;
        }
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    // 3. Intercept response to store result or clean on 5xx
    const originalJson = res.json.bind(res);
    const originalSend = res.send.bind(res);

    let completed = false;

    const handleOutcome = async (statusCode: number, body: unknown) => {
      if (completed) return;
      completed = true;

      if (statusCode >= 500) {
        // Delete key on 5xx so client can genuinely retry
        try {
          await idempotencyRepo.delete(key);
          const redis = getRedis();
          await redis.del(`idem:${key}`);
        } catch (e) {
          console.error(`Failed to delete idempotency key ${key} on 5xx:`, e);
        }
      } else {
        // 2xx, 3xx, 4xx are recorded and replayed
        try {
          await idempotencyRepo.markCompleted(key, statusCode, body);
          const redis = getRedis();
          await redis.setex(
            `idem:${key}`,
            86400,
            JSON.stringify({
              fingerprint,
              status: statusCode,
              body,
            })
          );
        } catch (e) {
          console.error(`Failed to mark idempotency key ${key} completed:`, e);
        }
      }
    };

    res.json = function (body: unknown): Response {
      void handleOutcome(res.statusCode, body);
      return originalJson(body);
    };

    res.send = function (body: unknown): Response {
      if (typeof body === 'string') {
        try {
          const parsed = JSON.parse(body);
          void handleOutcome(res.statusCode, parsed);
        } catch {
          void handleOutcome(res.statusCode, body);
        }
      } else {
        void handleOutcome(res.statusCode, body);
      }
      return originalSend(body);
    };

    next();
  };
}
