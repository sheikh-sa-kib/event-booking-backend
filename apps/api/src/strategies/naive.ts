import type { PoolClient } from 'pg';
import crypto from 'node:crypto';
import { AppError, ErrorCode } from 'seatlock-shared';
import type { LockStrategy, AcquireInput, AcquireResult } from './types.js';
import { cfg } from '../config.js';
import { metrics } from '../services/metrics.service.js';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * NAIVE STRATEGY (Deliberately Broken)
 * 
 * Exists solely to teach and demonstrate concurrency races.
 * Does NOT use locks (FOR UPDATE), does NOT use version checking, and ensures
 * database unique constraints are omitted so that concurrent requests race.
 * 
 * Step 1: SELECT availability without locks
 * Step 2: Artificial race delay (NAIVE_RACE_DELAY_MS) widening the window
 * Step 3: INSERT into holds
 * 
 * Result: Concurrent requests both observe the seat as available and both insert holds,
 * causing double-booking / overselling.
 */
export const naiveStrategy: LockStrategy = {
  name: 'naive' as const,

  async acquire(client: PoolClient, input: AcquireInput): Promise<AcquireResult> {
    const sortedSeatIds = [...input.seatIds].sort();
    const holdGroupId = input.holdGroupId ?? crypto.randomUUID();

    // Step 1: SELECT availability without any lock or serialisation
    const availRes = await client.query(
      `
      SELECT s.id
      FROM seats s
      LEFT JOIN holds h 
        ON h.seat_id = s.id 
       AND h.status IN ('active', 'converting') 
       AND h.expires_at > now()
      LEFT JOIN booking_seats bs 
        ON bs.seat_id = s.id 
       AND bs.booking_status IN ('pending', 'confirmed')
      WHERE s.id = ANY($1::uuid[]) 
        AND h.id IS NULL 
        AND bs.seat_id IS NULL;
      `,
      [sortedSeatIds]
    );

    if (availRes.rows.length !== sortedSeatIds.length) {
      metrics.inc('holds_conflict_total');
      const available = new Set(availRes.rows.map((r: { id: string }) => r.id));
      const missing = sortedSeatIds.filter((id) => !available.has(id));
      throw new AppError(
        ErrorCode.SEAT_UNAVAILABLE,
        'One or more seats were taken a moment ago. Pick another.',
        409,
        { seatIds: missing }
      );
    }

    // Step 2: ARTIFICIALLY WIDENED RACE WINDOW
    // This sleep simulates real-world network latency or multi-worker contention,
    // making the race 100% reproducible for test and demo purposes.
    if (process.env.NODE_ENV !== 'production' && cfg.NAIVE_RACE_DELAY_MS > 0) {
      await sleep(cfg.NAIVE_RACE_DELAY_MS);
    }

    // Step 3: Blind INSERT without locks or constraints
    const insertRes = await client.query(
      `
      INSERT INTO holds (id, hold_group_id, seat_id, user_id, event_id, status, expires_at)
      SELECT 
        uuid_generate_v7(),
        $1::uuid,
        s.id,
        $2::uuid,
        $3::uuid,
        'active',
        now() + ($4 || ' minutes')::interval
      FROM seats s
      WHERE s.id = ANY($5::uuid[])
      RETURNING seat_id, expires_at;
      `,
      [holdGroupId, input.userId, input.eventId, input.ttlMinutes, sortedSeatIds]
    );

    metrics.inc('holds_created_total', sortedSeatIds.length);

    return {
      holdGroupId,
      seatIds: sortedSeatIds,
      expiresAt: new Date(insertRes.rows[0].expires_at),
    };
  },
};
