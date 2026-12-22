import { getPool } from '../db/pool.js';

export interface EventListItem {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  startsAt: string;
  doorsAt: string | null;
  status: string;
  venue: {
    id: string;
    name: string;
    city: string;
  };
  minPriceCents: number;
  maxPriceCents: number;
  totalSeats: number;
  bookedSeats: number;
  heldSeats: number;
  availableSeats: number;
}

export interface EventDetail {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  startsAt: string;
  doorsAt: string | null;
  status: string;
  venue: {
    id: string;
    name: string;
    city: string;
    timezone: string;
  };
}

export interface EventStats {
  total: number;
  available: number;
  held: number;
  booked: number;
  revenueCents: number;
}

export const eventRepo = {
  async listEvents(opts: { cursor?: [string, string] | undefined; limit?: number | undefined } = {}): Promise<{ items: EventListItem[]; nextCursor: string | null }> {
    const pool = getPool();
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);

    const query = `
      SELECT 
        e.id,
        e.slug,
        e.title,
        e.description,
        e.starts_at,
        e.doors_at,
        e.status,
        v.id AS venue_id,
        v.name AS venue_name,
        v.city AS venue_city,
        COALESCE(stats.min_price_cents, 0)::int AS min_price_cents,
        COALESCE(stats.max_price_cents, 0)::int AS max_price_cents,
        COALESCE(stats.total_seats, 0)::int AS total_seats,
        COALESCE(stats.booked_seats, 0)::int AS booked_seats,
        COALESCE(stats.held_seats, 0)::int AS held_seats,
        (COALESCE(stats.total_seats, 0) - COALESCE(stats.booked_seats, 0) - COALESCE(stats.held_seats, 0))::int AS available_seats
      FROM events e
      JOIN venues v ON v.id = e.venue_id
      LEFT JOIN LATERAL (
        SELECT 
          MIN(s.price_cents) AS min_price_cents,
          MAX(s.price_cents) AS max_price_cents,
          COUNT(s.id) AS total_seats,
          COUNT(DISTINCT bs.seat_id) AS booked_seats,
          -- a seat mid-checkout has a converting hold AND a pending booking: count it once, as booked
          COUNT(DISTINCT h.seat_id) FILTER (WHERE bs.seat_id IS NULL) AS held_seats
        FROM seats s
        LEFT JOIN booking_seats bs 
          ON bs.seat_id = s.id 
         AND bs.booking_status IN ('pending', 'confirmed')
        LEFT JOIN holds h 
          ON h.seat_id = s.id 
         AND h.status IN ('active', 'converting') 
         AND h.expires_at > now()
        WHERE s.event_id = e.id
      ) stats ON true
      WHERE e.status = 'on_sale'
        AND ($1::timestamptz IS NULL OR (e.starts_at, e.id) > ($1::timestamptz, $2::uuid))
      ORDER BY e.starts_at ASC, e.id ASC
      LIMIT $3;
    `;

    const { rows } = await pool.query(query, [opts.cursor?.[0] ?? null, opts.cursor?.[1] ?? null, limit + 1]);

    const hasMore = rows.length > limit;
    const itemsRows = hasMore ? rows.slice(0, limit) : rows;
    const last = itemsRows[itemsRows.length - 1];
    const nextCursor = hasMore ? `${last.starts_at.toISOString()},${last.id}` : null;

    const items: EventListItem[] = itemsRows.map((r) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      description: r.description,
      startsAt: r.starts_at.toISOString(),
      doorsAt: r.doors_at ? r.doors_at.toISOString() : null,
      status: r.status,
      venue: {
        id: r.venue_id,
        name: r.venue_name,
        city: r.venue_city,
      },
      minPriceCents: r.min_price_cents,
      maxPriceCents: r.max_price_cents,
      totalSeats: r.total_seats,
      bookedSeats: r.booked_seats,
      heldSeats: r.held_seats,
      availableSeats: r.available_seats,
    }));

    return { items, nextCursor };
  },

  async findBySlugOrId(identifier: string): Promise<EventDetail | null> {
    const pool = getPool();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identifier);

    const query = isUuid
      ? `
      SELECT 
        e.id,
        e.slug,
        e.title,
        e.description,
        e.starts_at,
        e.doors_at,
        e.status,
        v.id AS venue_id,
        v.name AS venue_name,
        v.city AS venue_city,
        v.timezone AS venue_timezone
      FROM events e
      JOIN venues v ON v.id = e.venue_id
      WHERE e.id = $1::uuid
      LIMIT 1;
    `
      : `
      SELECT 
        e.id,
        e.slug,
        e.title,
        e.description,
        e.starts_at,
        e.doors_at,
        e.status,
        v.id AS venue_id,
        v.name AS venue_name,
        v.city AS venue_city,
        v.timezone AS venue_timezone
      FROM events e
      JOIN venues v ON v.id = e.venue_id
      WHERE e.slug = $1
      LIMIT 1;
    `;

    const { rows } = await pool.query(query, [identifier]);
    if (rows.length === 0) return null;

    const r = rows[0];
    return {
      id: r.id,
      slug: r.slug,
      title: r.title,
      description: r.description,
      startsAt: r.starts_at.toISOString(),
      doorsAt: r.doors_at ? r.doors_at.toISOString() : null,
      status: r.status,
      venue: {
        id: r.venue_id,
        name: r.venue_name,
        city: r.venue_city,
        timezone: r.venue_timezone,
      },
    };
  },

  async getStats(eventId: string): Promise<EventStats | null> {
    const pool = getPool();

    const query = `
      SELECT 
        COALESCE(seat_counts.total, 0)::int AS total,
        COALESCE(seat_counts.booked, 0)::int AS booked,
        COALESCE(seat_counts.held, 0)::int AS held,
        (COALESCE(seat_counts.total, 0) - COALESCE(seat_counts.booked, 0) - COALESCE(seat_counts.held, 0))::int AS available,
        COALESCE(revenue.revenue_cents, 0)::int AS revenue_cents
      FROM (
        SELECT 
          COUNT(s.id) AS total,
          COUNT(DISTINCT bs.seat_id) AS booked,
          COUNT(DISTINCT h.seat_id) FILTER (WHERE bs.seat_id IS NULL) AS held
        FROM seats s
        LEFT JOIN booking_seats bs 
          ON bs.seat_id = s.id 
         AND bs.booking_status IN ('pending', 'confirmed')
        LEFT JOIN holds h 
          ON h.seat_id = s.id 
         AND h.status IN ('active', 'converting') 
         AND h.expires_at > now()
        WHERE s.event_id = $1::uuid
      ) seat_counts
      CROSS JOIN (
        SELECT COALESCE(SUM(total_cents), 0) AS revenue_cents
        FROM bookings
        WHERE event_id = $1::uuid AND status = 'confirmed'
      ) revenue;
    `;

    const { rows } = await pool.query(query, [eventId]);
    if (rows.length === 0) return null;

    const r = rows[0];
    return {
      total: r.total,
      available: r.available,
      held: r.held,
      booked: r.booked,
      revenueCents: r.revenue_cents,
    };
  },
};
