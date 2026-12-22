import type { PoolClient } from 'pg';
import { AppError, ErrorCode } from 'seatlock-shared';
import { getPool } from '../db/pool.js';
import { withTransaction } from '../db/tx.js';
import { eventRepo } from '../repositories/event.repo.js';

export const waitlistService = {
  async join(userId: string, eventId: string) {
    const stats = await eventRepo.getStats(eventId);
    if (!stats) throw new AppError(ErrorCode.NOT_FOUND, 'Event not found', 404);
    if (stats.available > 0) {
      throw new AppError(ErrorCode.SEATS_STILL_AVAILABLE, 'Seats are still available — book one instead.', 409, {
        availableSeats: stats.available,
      });
    }
    await getPool().query(
      `INSERT INTO waitlist_entries (event_id, user_id) VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING`,
      [eventId, userId]
    );
    return this.status(userId, eventId);
  },

  async leave(userId: string, eventId: string) {
    await getPool().query(`DELETE FROM waitlist_entries WHERE event_id = $1::uuid AND user_id = $2::uuid`, [
      eventId,
      userId,
    ]);
  },

  async status(userId: string, eventId: string) {
    const { rows } = await getPool().query(
      `SELECT w.created_at, w.notified_at,
              (SELECT count(*)::int FROM waitlist_entries x
                WHERE x.event_id = w.event_id AND x.notified_at IS NULL AND x.created_at <= w.created_at) AS position
         FROM waitlist_entries w WHERE w.event_id = $1::uuid AND w.user_id = $2::uuid`,
      [eventId, userId]
    );
    const r = rows[0];
    return r
      ? { joined: true, position: r.notified_at ? 0 : r.position, notifiedAt: r.notified_at as string | null }
      : { joined: false, position: null, notifiedAt: null };
  },

  /**
   * Tells the next `count` waiting users that seats were freed. Runs inside the caller's
   * transaction so a rolled-back cancellation never sends a notification.
   * shortcut: a notification is not a reservation — first to book wins; reserve-on-behalf if fairness matters.
   */
  async notifyNext(client: PoolClient, eventId: string, count: number, requestId: string | null): Promise<number> {
    if (count <= 0) return 0;
    const { rows } = await client.query(
      `UPDATE waitlist_entries w SET notified_at = now()
         FROM (SELECT event_id, user_id FROM waitlist_entries
                WHERE event_id = $1::uuid AND notified_at IS NULL
                ORDER BY created_at LIMIT $2 FOR UPDATE SKIP LOCKED) next
        WHERE w.event_id = next.event_id AND w.user_id = next.user_id
        RETURNING w.user_id`,
      [eventId, count]
    );
    for (const r of rows) {
      await client.query(
        `INSERT INTO notifications (user_id, kind, payload) VALUES ($1::uuid, 'waitlist_seat_available', $2::jsonb)`,
        [r.user_id, JSON.stringify({ eventId })]
      );
      await client.query(
        `INSERT INTO ledger (actor_user_id, kind, event_id, request_id, payload)
         VALUES ($1::uuid, 'waitlist_notified', $2::uuid, $3, '{}'::jsonb)`,
        [r.user_id, eventId, requestId]
      );
    }
    return rows.length;
  },

  /** Used by the reaper after expiring holds: one notification per freed seat, per event. */
  async notifyForFreedSeats(freed: { event_id: string }[], requestId: string): Promise<void> {
    const perEvent = new Map<string, number>();
    for (const f of freed) perEvent.set(f.event_id, (perEvent.get(f.event_id) ?? 0) + 1);
    for (const [eventId, n] of perEvent) {
      await withTransaction((client) => this.notifyNext(client, eventId, n, requestId));
    }
  },
};
