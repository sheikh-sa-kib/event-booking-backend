import { getPool } from '../db/pool.js';

export type SeatStatus = 'available' | 'held_by_me' | 'held' | 'booked';

export interface SeatMapItem {
  id: string;
  label: string;
  rowLabel: string;
  seatNumber: number;
  section: string;
  priceCents: number;
  status: SeatStatus;
  holdGroupId: string | null;
  expiresAt: string | null;
}

export const seatRepo = {
  /**
   * The single source of truth query for seat map display.
   * Defined in Schema.md §4.1 and AppFlow.md §10.
   * Must never take locks.
   */
  async mapForEvent(eventId: string, viewerId: string | null): Promise<SeatMapItem[]> {
    const pool = getPool();

    const query = `
      SELECT 
        s.id,
        s.label,
        s.row_label,
        s.seat_number,
        s.section,
        s.price_cents,
        CASE
          WHEN bs.seat_id IS NOT NULL THEN 'booked'
          WHEN h.id IS NOT NULL AND ($2::uuid IS NOT NULL AND h.user_id = $2::uuid) THEN 'held_by_me'
          WHEN h.id IS NOT NULL THEN 'held'
          ELSE 'available'
        END AS status,
        h.hold_group_id,
        h.expires_at
      FROM seats s
      LEFT JOIN holds h
        ON h.seat_id = s.id
       AND h.status IN ('active', 'converting')
       AND h.expires_at > now()
      LEFT JOIN booking_seats bs
        ON bs.seat_id = s.id
       AND bs.booking_status IN ('pending', 'confirmed')
      WHERE s.event_id = $1::uuid
      ORDER BY s.row_label, s.seat_number;
    `;

    const { rows } = await pool.query(query, [eventId, viewerId]);

    return rows.map((r) => ({
      id: r.id,
      label: r.label,
      rowLabel: r.row_label,
      seatNumber: r.seat_number,
      section: r.section,
      priceCents: r.price_cents,
      status: r.status as SeatStatus,
      holdGroupId: r.hold_group_id ?? null,
      expiresAt: r.expires_at ? r.expires_at.toISOString() : null,
    }));
  },
};
