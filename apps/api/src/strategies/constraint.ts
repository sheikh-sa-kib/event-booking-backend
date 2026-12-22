import type { PoolClient } from 'pg';
import crypto from 'node:crypto';
import { AppError, ErrorCode } from 'seatlock-shared';
import type { LockStrategy, AcquireInput, AcquireResult } from './types.js';
import { metrics } from '../services/metrics.service.js';

export const constraintStrategy: LockStrategy = {
  name: 'constraint' as const,

  async acquire(client: PoolClient, input: AcquireInput): Promise<AcquireResult> {
    // 1. Mandatory sort to prevent lock order inversion
    const sortedSeatIds = [...input.seatIds].sort();
    const holdGroupId = input.holdGroupId ?? crypto.randomUUID();

    try {
      // 2. Lazy expiry: reap expired holds for these specific seats in the same transaction
      await client.query(
        `
        UPDATE holds
        SET status = 'expired', released_at = now()
        WHERE seat_id = ANY($1::uuid[])
          AND status IN ('active', 'converting')
          AND expires_at <= now();
        `,
        [sortedSeatIds]
      );

      // 3. Atomic guarded insert
      const insertQuery = `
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
          AND NOT EXISTS (
            SELECT 1 FROM booking_seats bs
            WHERE bs.seat_id = s.id AND bs.booking_status IN ('pending', 'confirmed')
          )
          AND NOT EXISTS (
            SELECT 1 FROM holds h
            WHERE h.seat_id = s.id AND h.status IN ('active', 'converting') AND h.expires_at > now()
          )
        RETURNING seat_id, expires_at;
      `;

      const res = await client.query(insertQuery, [
        holdGroupId,
        input.userId,
        input.eventId,
        input.ttlMinutes,
        sortedSeatIds,
      ]);

      if (res.rows.length !== sortedSeatIds.length) {
        const acquired = new Set(res.rows.map((r: { seat_id: string }) => r.seat_id));
        const missing = sortedSeatIds.filter((id) => !acquired.has(id));
        metrics.inc('holds_conflict_total');
        throw new AppError(
          ErrorCode.SEAT_UNAVAILABLE,
          'One or more seats were taken a moment ago. Pick another.',
          409,
          { seatIds: missing }
        );
      }

      metrics.inc('holds_created_total', sortedSeatIds.length);

      return {
        holdGroupId,
        seatIds: sortedSeatIds,
        expiresAt: new Date(res.rows[0].expires_at),
      };
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;

      // Handle partial unique constraint violation (23505)
      const pgErr = err as { code?: string };
      if (pgErr.code === '23505') {
        metrics.inc('holds_conflict_total');
        throw new AppError(
          ErrorCode.SEAT_UNAVAILABLE,
          'One or more seats were taken a moment ago. Pick another.',
          409,
          { seatIds: sortedSeatIds }
        );
      }

      throw err;
    }
  },
};
