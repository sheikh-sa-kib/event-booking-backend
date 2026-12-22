import { fileURLToPath } from 'node:url';
import type { PoolClient } from 'pg';
import { cfg } from '../config.js';
import { withTransaction } from '../db/tx.js';
import { metrics } from '../services/metrics.service.js';
import { waitlistService } from '../services/waitlist.service.js';

export interface ReaperCycleResult {
  workerId: string;
  releasedActiveCount: number;
  releasedStuckConvertingCount: number;
  releasedHoldIds: string[];
  durationMs: number;
}

/**
 * Runs a single cycle of the reaper worker.
 * Uses `FOR UPDATE SKIP LOCKED` to allow N concurrent replicas without conflict.
 */
export async function runReaperOnce(
  workerId = 'reaper-1',
  stuckConvertingMinutes = 5
): Promise<ReaperCycleResult> {
  const startTime = Date.now();
  const allReleasedIds: string[] = [];
  const freed: { event_id: string }[] = [];

  let releasedActiveCount = 0;
  let releasedStuckCount = 0;

  // 1. Clean expired active holds
  await withTransaction(async (client: PoolClient) => {
    const dueRes = await client.query(
      `
      SELECT id, seat_id, event_id, user_id, hold_group_id
      FROM holds
      WHERE status = 'active' AND expires_at <= now()
      ORDER BY expires_at
      LIMIT 200
      FOR UPDATE SKIP LOCKED;
      `
    );

    if (dueRes.rows.length === 0) return;

    const rows = dueRes.rows;
    const holdIds = rows.map((r: { id: string }) => r.id);
    releasedActiveCount = holdIds.length;
    allReleasedIds.push(...holdIds);
    freed.push(...rows);

    await client.query(
      `
      UPDATE holds
      SET status = 'expired', released_at = now()
      WHERE id = ANY($1::uuid[]);
      `,
      [holdIds]
    );

    // Write ledger entries for each expired hold
    for (const r of rows) {
      await client.query(
        `
        INSERT INTO ledger (actor_user_id, kind, event_id, seat_id, request_id, lock_strategy, payload)
        VALUES ($1::uuid, 'hold_expired', $2::uuid, $3::uuid, $4, 'reaper', $5::jsonb);
        `,
        [
          r.user_id,
          r.event_id,
          r.seat_id,
          workerId,
          JSON.stringify({ holdId: r.id, holdGroupId: r.hold_group_id, reason: 'ttl_expired' }),
        ]
      );
    }

    metrics.inc('holds_expired_total', holdIds.length);
  });

  // 2. Clean stuck converting holds (crash recovery rule)
  await withTransaction(async (client: PoolClient) => {
    const stuckRes = await client.query(
      `
      SELECT id, seat_id, event_id, user_id, hold_group_id
      FROM holds
      WHERE status = 'converting' 
        AND expires_at < now() - ($1 || ' minutes')::interval
      ORDER BY expires_at
      LIMIT 200
      FOR UPDATE SKIP LOCKED;
      `,
      [stuckConvertingMinutes]
    );

    if (stuckRes.rows.length === 0) return;

    const rows = stuckRes.rows;
    const holdIds = rows.map((r: { id: string }) => r.id);
    const holdGroupIds = Array.from(new Set(rows.map((r: { hold_group_id: string }) => r.hold_group_id)));
    releasedStuckCount = holdIds.length;
    allReleasedIds.push(...holdIds);
    freed.push(...rows);

    await client.query(
      `
      UPDATE holds
      SET status = 'expired', released_at = now()
      WHERE id = ANY($1::uuid[]);
      `,
      [holdIds]
    );

    // Mark associated pending bookings as abandoned
    if (holdGroupIds.length > 0) {
      await client.query(
        `
        UPDATE bookings
        SET status = 'abandoned'
        WHERE hold_group_id = ANY($1::uuid[]) AND status = 'pending';
        `,
        [holdGroupIds]
      );
    }

    for (const r of rows) {
      await client.query(
        `
        INSERT INTO ledger (actor_user_id, kind, event_id, seat_id, request_id, lock_strategy, payload)
        VALUES ($1::uuid, 'hold_expired', $2::uuid, $3::uuid, $4, 'reaper', $5::jsonb);
        `,
        [
          r.user_id,
          r.event_id,
          r.seat_id,
          workerId,
          JSON.stringify({
            holdId: r.id,
            holdGroupId: r.hold_group_id,
            reason: 'stuck_converting_abandoned',
          }),
        ]
      );
    }

    metrics.inc('holds_expired_total', holdIds.length);
  });

  await waitlistService.notifyForFreedSeats(freed, workerId);

  const durationMs = Date.now() - startTime;
  if (allReleasedIds.length > 0) {
    console.log(
      `[${workerId}] Cycle complete: released ${releasedActiveCount} active holds, ` +
        `${releasedStuckCount} stuck converting holds in ${durationMs}ms.`
    );
  }

  return {
    workerId,
    releasedActiveCount,
    releasedStuckConvertingCount: releasedStuckCount,
    releasedHoldIds: allReleasedIds,
    durationMs,
  };
}

let isRunning = false;

export async function startReaper(
  workerId = process.env.REAPER_WORKER_ID || `reaper-${process.pid}`,
  intervalMs = cfg.REAPER_INTERVAL_MS
): Promise<() => void> {
  isRunning = true;
  console.log(`🧹 Reaper worker [${workerId}] started (interval: ${intervalMs}ms ± 5000ms jitter)`);

  const loop = async () => {
    if (!isRunning) return;

    try {
      await runReaperOnce(workerId);
    } catch (err) {
      console.error(`[${workerId}] Error in reaper cycle:`, err);
    }

    if (isRunning) {
      // Jitter ±5000ms
      const jitter = Math.floor((Math.random() - 0.5) * 10000);
      const nextDelay = Math.max(5000, intervalMs + jitter);
      setTimeout(loop, nextDelay);
    }
  };

  loop();

  return () => {
    isRunning = false;
    console.log(`🧹 Reaper worker [${workerId}] stopped.`);
  };
}

// Start worker if run directly via CLI
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startReaper();
}
