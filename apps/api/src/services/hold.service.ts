import { AppError, ErrorCode } from 'seatlock-shared';
import { cfg } from '../config.js';
import { withTransaction } from '../db/tx.js';
import { getPool } from '../db/pool.js';
import { getStrategy } from '../strategies/index.js';
import { OptimisticClashError } from '../strategies/optimistic.js';
import { metrics } from './metrics.service.js';
import { holdRepo } from '../repositories/hold.repo.js';
import { eventRepo } from '../repositories/event.repo.js';

export interface CreateHoldResult {
  holdGroupId: string;
  eventId: string;
  seats: {
    id: string;
    label: string;
    priceCents: number;
  }[];
  expiresAt: string;
  serverTime: string;
}

export const holdService = {
  async createHold(
    userId: string,
    input: { eventId: string; seatIds: string[] },
    requestId?: string
  ): Promise<CreateHoldResult> {
    // 1. Validate seat limits per TechSpec §8 & PRD
    if (!input.seatIds || input.seatIds.length === 0) {
      throw new AppError(ErrorCode.VALIDATION_FAILED, 'At least 1 seat must be selected', 400);
    }
    if (input.seatIds.length > 6) {
      throw new AppError(
        ErrorCode.HOLD_LIMIT_EXCEEDED,
        'Cannot hold more than 6 seats in a single transaction',
        422,
        { maxSeats: 6, requested: input.seatIds.length }
      );
    }

    // 2. Validate event status
    const event = await eventRepo.findBySlugOrId(input.eventId);
    if (!event) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Event not found', 404);
    }
    if (event.status !== 'on_sale') {
      throw new AppError(ErrorCode.VALIDATION_FAILED, `Event is not on sale (current status: ${event.status})`, 400);
    }

    // Seats must belong to this event, or a caller could hold seats of a paused/draft event by
    // naming any on-sale one (and the hold/booking would carry the wrong event_id). A seat's
    // event never changes, so checking outside the lock transaction is safe.
    const owned = await getPool().query(
      `SELECT id FROM seats WHERE id = ANY($1::uuid[]) AND event_id = $2::uuid`,
      [input.seatIds, event.id]
    );
    if (owned.rows.length !== input.seatIds.length) {
      const found = new Set(owned.rows.map((r: { id: string }) => r.id));
      throw new AppError(ErrorCode.NOT_FOUND, 'One or more seats do not exist for this event', 404, {
        seatIds: input.seatIds.filter((id) => !found.has(id)),
      });
    }

    const strategy = getStrategy();
    const maxAttempts = strategy.name === 'optimistic' ? 3 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        // 3. Execute hold placement inside transaction with statement_timeout and lock_timeout
        const result = await withTransaction(async (client) => {
          const acquireResult = await strategy.acquire(client, {
            userId,
            eventId: event.id,
            seatIds: input.seatIds,
            ttlMinutes: cfg.HOLD_TTL_MINUTES,
          });

          // Write ledger entries for each seat in the hold group
          for (const seatId of acquireResult.seatIds) {
            await client.query(
              `
              INSERT INTO ledger (actor_user_id, kind, event_id, seat_id, request_id, lock_strategy, payload)
              VALUES ($1::uuid, 'hold_created', $2::uuid, $3::uuid, $4, $5, $6::jsonb);
              `,
              [
                userId,
                event.id,
                seatId,
                requestId ?? null,
                strategy.name,
                JSON.stringify({ holdGroupId: acquireResult.holdGroupId }),
              ]
            );
          }

          // Fetch seat details (labels and prices) for the response
          const seatRows = await client.query(
            `
            SELECT id, label, price_cents
            FROM seats
            WHERE id = ANY($1::uuid[])
            ORDER BY row_label, seat_number;
            `,
            [acquireResult.seatIds]
          );

          return {
            holdGroupId: acquireResult.holdGroupId,
            eventId: event.id,
            seats: seatRows.rows.map((s) => ({
              id: s.id,
              label: s.label,
              priceCents: s.price_cents,
            })),
            expiresAt: acquireResult.expiresAt.toISOString(),
            serverTime: new Date().toISOString(),
          };
        });

        return result;
      } catch (err: unknown) {
        if (err instanceof OptimisticClashError) {
          metrics.inc('optimistic_retries_total');
          if (attempt < maxAttempts - 1) {
            // Full jitter backoff: random(0, min(100 * 2^attempt, 800))
            const maxBackoff = Math.min(100 * Math.pow(2, attempt), 800);
            const jitter = Math.floor(Math.random() * maxBackoff);
            await new Promise((resolve) => setTimeout(resolve, jitter));
            continue;
          }
          metrics.inc('holds_conflict_total');
          throw new AppError(
            ErrorCode.SEAT_UNAVAILABLE,
            'Contention conflict: seat version changed during hold placement. Please try again.',
            409,
            { seatIds: input.seatIds }
          );
        }
        throw err;
      }
    }

    throw new AppError(ErrorCode.SEAT_UNAVAILABLE, 'Contention conflict', 409);
  },

  async releaseHold(userId: string, holdGroupId: string, requestId?: string): Promise<void> {
    await withTransaction(async (client) => {
      const released = await holdRepo.releaseGroup(client, userId, holdGroupId, requestId);
      if (released.length === 0) {
        throw new AppError(ErrorCode.NOT_FOUND, 'Hold group not found or already released', 404);
      }
    });
  },

  async getMyHolds(userId: string) {
    return holdRepo.findActiveByUser(userId);
  },
};
