import type { PoolClient } from 'pg';
import crypto from 'node:crypto';
import { AppError, ErrorCode } from 'seatlock-shared';
import type { LockStrategy, AcquireInput, AcquireResult } from './types.js';
import { metrics } from '../services/metrics.service.js';

export class OptimisticClashError extends Error {
  constructor(message = 'Optimistic version clash') {
    super(message);
    this.name = 'OptimisticClashError';
  }
}

export const optimisticStrategy: LockStrategy = {
  name: 'optimistic' as const,

  async acquire(client: PoolClient, input: AcquireInput): Promise<AcquireResult> {
    const sortedSeatIds = [...input.seatIds].sort();
    const holdGroupId = input.holdGroupId ?? crypto.randomUUID();

    // 1. Read current version and verify availability
    const availRes = await client.query(
      `
      SELECT s.id, s.version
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

    // If any seat is already held or booked, fail immediately (not a version clash)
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

    // 2. Perform conditional version increment
    const seatVersions = availRes.rows as { id: string; version: number }[];
    const ids = seatVersions.map((s) => s.id);
    const versions = seatVersions.map((s) => s.version);

    const updateRes = await client.query(
      `
      UPDATE seats s
      SET version = s.version + 1
      FROM unnest($1::uuid[], $2::int[]) AS expected(id, version)
      WHERE s.id = expected.id AND s.version = expected.version
      RETURNING s.id;
      `,
      [ids, versions]
    );

    // Check if all seats were successfully version-incremented
    if (updateRes.rows.length !== sortedSeatIds.length) {
      throw new OptimisticClashError('Version clash on seat update');
    }

    // Version update won! Now insert holds
    try {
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
      const pgErr = err as { code?: string };
      if (pgErr.code === '23505') {
        throw new OptimisticClashError('Unique constraint conflict on hold insert');
      }
      throw err;
    }
  },
};
