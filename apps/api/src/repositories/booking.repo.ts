import type { PoolClient } from 'pg';
import { getPool } from '../db/pool.js';

export interface BookingDetail {
  id: string;
  reference: string;
  userId: string;
  eventId: string;
  holdGroupId: string | null;
  status: 'pending' | 'confirmed' | 'failed' | 'cancelled' | 'abandoned';
  totalCents: number;
  currency: string;
  paymentRef: string | null;
  failureReason: string | null;
  createdAt: string;
  paidAt: string | null;
  event: {
    id: string;
    slug: string;
    title: string;
    startsAt: string;
    doorsAt: string | null;
    venueName: string;
    venueCity: string;
  };
  seats: {
    id: string;
    section: string;
    rowLabel: string;
    seatNumber: number;
    label: string;
    priceCents: number;
  }[];
}

export const bookingRepo = {
  async findByReference(reference: string, client?: PoolClient): Promise<BookingDetail | null> {
    const runner = client ?? getPool();
    const res = await runner.query(
      `
      SELECT 
        b.id,
        b.reference,
        b.user_id as "userId",
        b.event_id as "eventId",
        b.hold_group_id as "holdGroupId",
        b.status,
        b.total_cents as "totalCents",
        b.currency,
        b.payment_ref as "paymentRef",
        b.failure_reason as "failureReason",
        b.created_at as "createdAt",
        b.paid_at as "paidAt",
        e.slug as "eventSlug",
        e.title as "eventTitle",
        e.starts_at as "eventStartsAt",
        e.doors_at as "eventDoorsAt",
        v.name as "venueName",
        v.city as "venueCity",
        coalesce(
          json_agg(
            json_build_object(
              'id', s.id,
              'section', s.section,
              'rowLabel', s.row_label,
              'seatNumber', s.seat_number,
              'label', s.label,
              'priceCents', bs.price_cents
            ) ORDER BY s.row_label, s.seat_number
          ) FILTER (WHERE s.id IS NOT NULL),
          '[]'::json
        ) as seats
      FROM bookings b
      JOIN events e ON e.id = b.event_id
      JOIN venues v ON v.id = e.venue_id
      LEFT JOIN booking_seats bs ON bs.booking_id = b.id
      LEFT JOIN seats s ON s.id = bs.seat_id
      WHERE b.reference = $1
      GROUP BY b.id, e.id, v.id;
      `,
      [reference]
    );

    if (res.rows.length === 0) return null;

    const row = res.rows[0];
    return {
      id: row.id,
      reference: row.reference,
      userId: row.userId,
      eventId: row.eventId,
      holdGroupId: row.holdGroupId,
      status: row.status,
      totalCents: row.totalCents,
      currency: row.currency,
      paymentRef: row.paymentRef,
      failureReason: row.failureReason,
      createdAt: new Date(row.createdAt).toISOString(),
      paidAt: row.paidAt ? new Date(row.paidAt).toISOString() : null,
      event: {
        id: row.eventId,
        slug: row.eventSlug,
        title: row.eventTitle,
        startsAt: new Date(row.eventStartsAt).toISOString(),
        doorsAt: row.eventDoorsAt ? new Date(row.eventDoorsAt).toISOString() : null,
        venueName: row.venueName,
        venueCity: row.venueCity,
      },
      seats: row.seats,
    };
  },

  async findByUser(userId: string): Promise<BookingDetail[]> {
    const pool = getPool();
    const res = await pool.query(
      `
      SELECT 
        b.id,
        b.reference,
        b.user_id as "userId",
        b.event_id as "eventId",
        b.hold_group_id as "holdGroupId",
        b.status,
        b.total_cents as "totalCents",
        b.currency,
        b.payment_ref as "paymentRef",
        b.failure_reason as "failureReason",
        b.created_at as "createdAt",
        b.paid_at as "paidAt",
        e.slug as "eventSlug",
        e.title as "eventTitle",
        e.starts_at as "eventStartsAt",
        e.doors_at as "eventDoorsAt",
        v.name as "venueName",
        v.city as "venueCity",
        coalesce(
          json_agg(
            json_build_object(
              'id', s.id,
              'section', s.section,
              'rowLabel', s.row_label,
              'seatNumber', s.seat_number,
              'label', s.label,
              'priceCents', bs.price_cents
            ) ORDER BY s.row_label, s.seat_number
          ) FILTER (WHERE s.id IS NOT NULL),
          '[]'::json
        ) as seats
      FROM bookings b
      JOIN events e ON e.id = b.event_id
      JOIN venues v ON v.id = e.venue_id
      LEFT JOIN booking_seats bs ON bs.booking_id = b.id
      LEFT JOIN seats s ON s.id = bs.seat_id
      WHERE b.user_id = $1
      GROUP BY b.id, e.id, v.id
      ORDER BY b.created_at DESC;
      `,
      [userId]
    );

    return res.rows.map((row: any) => ({
      id: row.id,
      reference: row.reference,
      userId: row.userId,
      eventId: row.eventId,
      holdGroupId: row.holdGroupId,
      status: row.status,
      totalCents: row.totalCents,
      currency: row.currency,
      paymentRef: row.paymentRef,
      failureReason: row.failureReason,
      createdAt: new Date(row.createdAt).toISOString(),
      paidAt: row.paidAt ? new Date(row.paidAt).toISOString() : null,
      event: {
        id: row.eventId,
        slug: row.eventSlug,
        title: row.eventTitle,
        startsAt: new Date(row.eventStartsAt).toISOString(),
        doorsAt: row.eventDoorsAt ? new Date(row.eventDoorsAt).toISOString() : null,
        venueName: row.venueName,
        venueCity: row.venueCity,
      },
      seats: row.seats,
    }));
  },
};
