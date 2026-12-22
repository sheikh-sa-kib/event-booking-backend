import type { PoolClient } from 'pg';
import crypto from 'node:crypto';
import { AppError, ErrorCode } from 'seatlock-shared';
import type { LockStrategy, AcquireInput, AcquireResult } from './types.js';
import { metrics } from '../services/metrics.service.js';

export const pessimisticStrategy: LockStrategy = {
  name: 'pessimistic' as const,

  async acquire(client: PoolClient, input: AcquireInput): Promise<AcquireResult> {
    // 1. MANDATORY: Sort seat IDs in ascending lexicographical order to prevent ABBA deadlocks
    const sortedSeatIds = [...input.seatIds].sort();
    const holdGroupId = input.holdGroupId ?? crypto.randomUUID();

    try {
      // 2. Lock the SEAT rows in strict sorted order for the duration of the transaction.
      // We lock the seats table because the seat row always exists, whereas holds do not.
      // MVCC ensures non-locking reads (seat map GETs) are NEVER blocked by this lock!
      const lockRes = await client.query(
        `
        SELECT id FROM seats
        WHERE id = ANY($1::uuid[])
        ORDER BY id
        FOR UPDATE;
        `,
        [sortedSeatIds]
      );

      if (lockRes.rows.length !== sortedSeatIds.length) {
        throw new AppError(ErrorCode.NOT_FOUND, 'One or more seats do not exist', 404);
      }

      // 3. Now holding exclusive row-level locks on all requested seats, verify availability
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
        const available = new Set(availRes.rows.map((r: { id: string }) => r.id));
        const missing = sortedSeatIds.filter((id) => !available.has(id));
        metrics.inc('holds_conflict_total');
        throw new AppError(
          ErrorCode.SEAT_UNAVAILABLE,
          'One or more seats were taken a moment ago. Pick another.',
          409,
          { seatIds: missing }
        );
      }

      // 4. Insert hold rows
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
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;

      const pgErr = err as { code?: string };
      if (pgErr.code === '40P01') {
        metrics.inc('deadlocks_total');
        console.error('⚠️ [CRITICAL DEFECT] Deadlock detected during pessimistic lock acquisition:', err);
        throw new AppError(ErrorCode.SEAT_UNAVAILABLE, 'Contention conflict. Please try again.', 409);
      }
      if (pgErr.code === '55P03') {
        // Lock not available (NOWAIT variant)
        metrics.inc('holds_conflict_total');
        throw new AppError(ErrorCode.SEAT_UNAVAILABLE, 'Seat is currently being locked by another buyer', 409);
      }

      throw err;
    }
  },
};
