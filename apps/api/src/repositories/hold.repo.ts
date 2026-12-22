import type { PoolClient } from 'pg';
import { getPool } from '../db/pool.js';

export interface HoldRecord {
  id: string;
  holdGroupId: string;
  seatId: string;
  eventId: string;
  userId: string;
  status: 'active' | 'converting' | 'converted' | 'released' | 'expired';
  expiresAt: string;
  createdAt: string;
  seatLabel: string;
  priceCents: number;
}

export const holdRepo = {
  async findByGroupId(client: PoolClient | null, holdGroupId: string): Promise<HoldRecord[]> {
    const runner = client ?? getPool();

    const query = `
      SELECT 
        h.id,
        h.hold_group_id,
        h.seat_id,
        h.event_id,
        h.user_id,
        h.status,
        h.expires_at,
        h.created_at,
        s.label AS seat_label,
        s.price_cents
      FROM holds h
      JOIN seats s ON s.id = h.seat_id
      WHERE h.hold_group_id = $1::uuid
      ORDER BY s.row_label, s.seat_number;
    `;

    const { rows } = await runner.query(query, [holdGroupId]);
    return rows.map((r) => ({
      id: r.id,
      holdGroupId: r.hold_group_id,
      seatId: r.seat_id,
      eventId: r.event_id,
      userId: r.user_id,
      status: r.status,
      expiresAt: r.expires_at.toISOString(),
      createdAt: r.created_at.toISOString(),
      seatLabel: r.seat_label,
      priceCents: r.price_cents,
    }));
  },

  async findActiveByUser(
    userId: string
  ): Promise<(HoldRecord & { eventTitle: string; venueName: string; startsAt: string })[]> {
    const pool = getPool();

    const query = `
      SELECT
        h.id,
        h.hold_group_id,
        h.seat_id,
        h.event_id,
        h.user_id,
        h.status,
        h.expires_at,
        h.created_at,
        s.label AS seat_label,
        s.price_cents,
        e.title AS event_title,
        e.starts_at,
        v.name AS venue_name
      FROM holds h
      JOIN seats s ON s.id = h.seat_id
      JOIN events e ON e.id = h.event_id
      JOIN venues v ON v.id = e.venue_id
      WHERE h.user_id = $1::uuid
        AND h.status IN ('active', 'converting')
        AND h.expires_at > now()
      ORDER BY h.created_at DESC, s.row_label, s.seat_number;
    `;

    const { rows } = await pool.query(query, [userId]);
    return rows.map((r) => ({
      id: r.id,
      holdGroupId: r.hold_group_id,
      seatId: r.seat_id,
      eventId: r.event_id,
      userId: r.user_id,
      status: r.status,
      expiresAt: r.expires_at.toISOString(),
      createdAt: r.created_at.toISOString(),
      seatLabel: r.seat_label,
      priceCents: r.price_cents,
      eventTitle: r.event_title,
      venueName: r.venue_name,
      startsAt: r.starts_at.toISOString(),
    }));
  },

  async releaseGroup(
    client: PoolClient,
    userId: string,
    holdGroupId: string,
    requestId?: string
  ): Promise<HoldRecord[]> {
    const query = `
      UPDATE holds
      SET status = 'released', released_at = now()
      WHERE hold_group_id = $1::uuid
        AND user_id = $2::uuid
        AND status IN ('active', 'converting')
      RETURNING id, hold_group_id, seat_id, event_id, user_id, status, expires_at, created_at;
    `;

    const { rows } = await client.query(query, [holdGroupId, userId]);
    if (rows.length === 0) return [];

    // Append to ledger for auditability
    for (const r of rows) {
      await client.query(
        `
        INSERT INTO ledger (actor_user_id, kind, event_id, seat_id, hold_id, request_id, payload)
        VALUES ($1::uuid, 'hold_released', $2::uuid, $3::uuid, $4::uuid, $5, $6::jsonb);
        `,
        [userId, r.event_id, r.seat_id, r.id, requestId ?? null, JSON.stringify({ holdGroupId })]
      );
    }

    return rows.map((r) => ({
      id: r.id,
      holdGroupId: r.hold_group_id,
      seatId: r.seat_id,
      eventId: r.event_id,
      userId: r.user_id,
      status: r.status,
      expiresAt: r.expires_at.toISOString(),
      createdAt: r.created_at.toISOString(),
      seatLabel: '',
      priceCents: 0,
    }));
  },
};
