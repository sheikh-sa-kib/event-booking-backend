import { AppError, ErrorCode } from 'seatlock-shared';
import { withTransaction } from '../db/tx.js';
import { bookingRepo, type BookingDetail } from '../repositories/booking.repo.js';
import { paymentService } from './payment.service.js';
import { generateBookingReference } from '../domain/reference.js';
import { metrics } from './metrics.service.js';
import { waitlistService } from './waitlist.service.js';
import type { PoolClient } from 'pg';

export interface CreateBookingInput {
  userId: string;
  holdGroupId: string;
  idempotencyKey: string;
  requestId?: string;
}

export const bookingService = {
  async createBooking(input: CreateBookingInput): Promise<BookingDetail> {
    const { userId, holdGroupId, idempotencyKey, requestId } = input;

    // ── PHASE 1: RESERVE THE RIGHT TO CHARGE (Short Transaction) ──
    const reserved = await withTransaction(async (client) => {
      // 1. Lock and validate holds
      const holdsRes = await client.query(
        `
        SELECT h.id, h.seat_id, h.event_id, h.status, h.expires_at, s.price_cents, s.label
        FROM holds h
        JOIN seats s ON s.id = h.seat_id
        WHERE h.hold_group_id = $1::uuid AND h.user_id = $2::uuid
        ORDER BY h.seat_id
        FOR UPDATE OF h;
        `,
        [holdGroupId, userId]
      );

      if (holdsRes.rows.length === 0) {
        throw new AppError(ErrorCode.NOT_FOUND, 'Hold group not found or belongs to another user', 404);
      }

      const rows = holdsRes.rows;
      const now = new Date();

      // Verify all holds are active and unexpired
      for (const h of rows) {
        if (h.status !== 'active' || new Date(h.expires_at) <= now) {
          throw new AppError(
            ErrorCode.HOLD_EXPIRED,
            'Your hold has expired. Please select your seats again.',
            409
          );
        }
      }

      const eventId = rows[0].event_id;
      const totalCents = rows.reduce((sum: number, r: { price_cents: number }) => sum + r.price_cents, 0);

      // 2. Extend the holds by 2 minutes and set status to 'converting'
      // This stops the reaper from expiring the hold while the card is being charged.
      await client.query(
        `
        UPDATE holds
        SET expires_at = greatest(expires_at, now() + interval '2 minutes'),
            status = 'converting'
        WHERE hold_group_id = $1::uuid;
        `,
        [holdGroupId]
      );

      // 3. Insert booking with collision-retry on reference
      let bookingId: string | null = null;
      let reference: string = '';
      const maxRefAttempts = 5;

      for (let attempt = 0; attempt < maxRefAttempts; attempt++) {
        try {
          reference = generateBookingReference();
          const bRes = await client.query(
            `
            INSERT INTO bookings (
              id, reference, user_id, event_id, hold_group_id, status, total_cents, currency
            )
            VALUES (
              uuid_generate_v7(), $1, $2::uuid, $3::uuid, $4::uuid, 'pending', $5, 'BDT'
            )
            RETURNING id, reference;
            `,
            [reference, userId, eventId, holdGroupId, totalCents]
          );

          bookingId = bRes.rows[0].id;
          break;
        } catch (err: unknown) {
          const pgErr = err as { code?: string };
          if (pgErr.code === '23505' && attempt < maxRefAttempts - 1) {
            continue; // Collision on reference, retry with new reference
          }
          throw err;
        }
      }

      if (!bookingId) {
        throw new AppError(ErrorCode.INTERNAL, 'Failed to generate unique booking reference', 500);
      }

      // 4. Insert booking_seats
      for (const row of rows) {
        await client.query(
          `
          INSERT INTO booking_seats (booking_id, seat_id, price_cents, booking_status)
          VALUES ($1::uuid, $2::uuid, $3, 'pending');
          `,
          [bookingId, row.seat_id, row.price_cents]
        );
      }

      // 5. Write ledger rows for booking_pending
      for (const row of rows) {
        await client.query(
          `
          INSERT INTO ledger (actor_user_id, kind, event_id, seat_id, request_id, lock_strategy, payload)
          VALUES ($1::uuid, 'booking_pending', $2::uuid, $3::uuid, $4, 'pessimistic', $5::jsonb);
          `,
          [
            userId,
            eventId,
            row.seat_id,
            requestId ?? null,
            JSON.stringify({ bookingId, reference, holdGroupId }),
          ]
        );
      }

      return {
        bookingId,
        reference,
        totalCents,
        eventId,
        seatIds: rows.map((r: { seat_id: string }) => r.seat_id),
      };
    });

    // ── CRASH RECOVERY HOOK (FOR T5.6 TEST) ──
    if (process.env.CRASH_AFTER_RESERVE === 'true') {
      console.warn('💥 [SIMULATED CRASH] Process halted after Phase 1 per CRASH_AFTER_RESERVE');
      throw new Error('CRASH_AFTER_RESERVE simulated crash');
    }

    // ── PHASE 2: CALL PAYMENT PROVIDER (NO Transaction, NO Database Locks) ──
    const chargeResult = await paymentService.charge({
      bookingId: reserved.bookingId,
      amountCents: reserved.totalCents,
      idempotencyKey,
    });

    // ── PHASE 3: SETTLE (Short Transaction) ──
    await withTransaction(async (client) => {
      if (chargeResult.ok) {
        // Payment succeeded: confirm booking and convert holds
        await client.query(
          `
          UPDATE bookings
          SET status = 'confirmed', paid_at = now(), payment_ref = $1
          WHERE id = $2::uuid AND status = 'pending';
          `,
          [chargeResult.paymentRef, reserved.bookingId]
        );

        await client.query(
          `
          UPDATE holds
          SET status = 'converted', released_at = now()
          WHERE hold_group_id = $1::uuid;
          `,
          [holdGroupId]
        );

        // Write ledger rows for booking_confirmed
        for (const seatId of reserved.seatIds) {
          await client.query(
            `
            INSERT INTO ledger (actor_user_id, kind, event_id, seat_id, request_id, lock_strategy, payload)
            VALUES ($1::uuid, 'booking_confirmed', $2::uuid, $3::uuid, $4, 'pessimistic', $5::jsonb);
            `,
            [
              userId,
              reserved.eventId,
              seatId,
              requestId ?? null,
              JSON.stringify({
                bookingId: reserved.bookingId,
                reference: reserved.reference,
                paymentRef: chargeResult.paymentRef,
              }),
            ]
          );
        }

        // Send booking confirmation notification
        await client.query(
          `
          INSERT INTO notifications (id, user_id, kind, payload)
          VALUES (uuid_generate_v7(), $1::uuid, 'booking_confirmed', $2::jsonb);
          `,
          [
            userId,
            JSON.stringify({
              bookingId: reserved.bookingId,
              reference: reserved.reference,
              totalCents: reserved.totalCents,
            }),
          ]
        );

        metrics.inc('bookings_confirmed_total');
      } else {
        // Payment declined: mark booking failed and restore holds to active
        // Giving the seat back to THIS user, not the pool per AppFlow.md §4 line 150
        await client.query(
          `
          UPDATE bookings
          SET status = 'failed', failure_reason = $1
          WHERE id = $2::uuid AND status = 'pending';
          `,
          [chargeResult.failureReason ?? 'card_declined', reserved.bookingId]
        );

        await client.query(
          `
          UPDATE holds
          SET status = 'active'
          WHERE hold_group_id = $1::uuid;
          `,
          [holdGroupId]
        );

        // Write ledger rows for payment_failed
        for (const seatId of reserved.seatIds) {
          await client.query(
            `
            INSERT INTO ledger (actor_user_id, kind, event_id, seat_id, request_id, lock_strategy, payload)
            VALUES ($1::uuid, 'payment_failed', $2::uuid, $3::uuid, $4, 'pessimistic', $5::jsonb);
            `,
            [
              userId,
              reserved.eventId,
              seatId,
              requestId ?? null,
              JSON.stringify({
                bookingId: reserved.bookingId,
                reference: reserved.reference,
                reason: chargeResult.failureReason,
              }),
            ]
          );
        }

        metrics.inc('payment_failures_total');
      }
    });

    if (!chargeResult.ok) {
      throw new AppError(
        ErrorCode.PAYMENT_DECLINED,
        'Payment was declined by the card issuer. Your seats are still held. Please try again.',
        402,
        {
          bookingId: reserved.bookingId,
          reference: reserved.reference,
          failureReason: chargeResult.failureReason,
        }
      );
    }

    const booking = await bookingRepo.findByReference(reserved.reference);
    if (!booking) {
      throw new AppError(ErrorCode.INTERNAL, 'Booking confirmed but could not be loaded', 500);
    }

    return booking;
  },

  /**
   * Cancels a confirmed booking. One transaction: lock the booking row, flip the status
   * (the bookings_status_sync trigger frees booking_seats, so the exclusion constraint
   * releases the seats atomically), write the ledger, notify the waiting list. The refund
   * runs after commit with a deterministic idempotency key, so a retry never refunds twice.
   */
  async cancelBooking(
    reference: string,
    currentUser: { id: string; role: string },
    requestId?: string
  ): Promise<BookingDetail> {
    const cancelled = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT b.id, b.user_id, b.event_id, b.status, b.payment_ref, e.starts_at
           FROM bookings b JOIN events e ON e.id = b.event_id
          WHERE b.reference = $1 FOR UPDATE OF b`,
        [reference]
      );
      const b = rows[0];
      if (!b) throw new AppError(ErrorCode.NOT_FOUND, 'Booking not found', 404);
      if (b.user_id !== currentUser.id && currentUser.role !== 'admin') {
        throw new AppError(ErrorCode.FORBIDDEN, 'Access denied to this booking', 403);
      }
      if (b.status === 'cancelled') return null; // already done: cancelling twice is a no-op
      if (b.status !== 'confirmed') {
        throw new AppError(ErrorCode.BOOKING_NOT_CANCELLABLE, `A ${b.status} booking cannot be cancelled.`, 409);
      }
      if (new Date(b.starts_at) <= new Date()) {
        throw new AppError(ErrorCode.BOOKING_NOT_CANCELLABLE, 'This event has already started.', 409);
      }

      await client.query(`UPDATE bookings SET status = 'cancelled', cancelled_at = now() WHERE id = $1::uuid`, [b.id]);
      const seats = await client.query(`SELECT seat_id FROM booking_seats WHERE booking_id = $1::uuid`, [b.id]);
      for (const s of seats.rows) {
        await client.query(
          `INSERT INTO ledger (actor_user_id, kind, event_id, seat_id, booking_id, request_id, payload)
           VALUES ($1::uuid, 'booking_cancelled', $2::uuid, $3::uuid, $4::uuid, $5, $6::jsonb)`,
          [currentUser.id, b.event_id, s.seat_id, b.id, requestId ?? null, JSON.stringify({ reference })]
        );
      }
      await waitlistService.notifyNext(client, b.event_id, seats.rows.length, requestId ?? null);
      return { id: b.id as string, eventId: b.event_id as string, paymentRef: b.payment_ref as string };
    });

    if (cancelled) {
      const refund = await paymentService.refund({
        paymentRef: cancelled.paymentRef,
        idempotencyKey: `refund:${cancelled.id}`,
      });
      await withTransaction(async (client) => {
        await client.query(`UPDATE bookings SET refund_ref = $1 WHERE id = $2::uuid AND refund_ref IS NULL`, [
          refund.paymentRef,
          cancelled.id,
        ]);
        await client.query(
          `INSERT INTO ledger (actor_user_id, kind, event_id, booking_id, request_id, payload)
           VALUES ($1::uuid, 'payment_refunded', $2::uuid, $3::uuid, $4, $5::jsonb)`,
          [currentUser.id, cancelled.eventId, cancelled.id, requestId ?? null, JSON.stringify({ refundRef: refund.paymentRef })]
        );
      });
      metrics.inc('bookings_cancelled_total');
    }

    const booking = await bookingRepo.findByReference(reference);
    if (!booking) throw new AppError(ErrorCode.INTERNAL, 'Booking cancelled but could not be loaded', 500);
    return booking;
  },

  /**
   * Applies a verified provider webhook exactly once. The insert into payment_events is the
   * idempotency gate: a redelivered event id conflicts and nothing else runs. The webhook is the
   * reconciliation path — the synchronous settle normally got there first, so "already confirmed"
   * is the common, correct outcome.
   */
  async processPaymentEvent(evt: {
    id: string;
    type: string;
    data: { bookingId?: string | undefined; paymentRef?: string | undefined; reason?: string | undefined };
  }): Promise<{ duplicate: boolean; outcome: string }> {
    return withTransaction(async (client: PoolClient) => {
      const bookingId = evt.data.bookingId ?? null;
      const claim = await client.query(
        `INSERT INTO payment_events (id, type, booking_id, payload, outcome)
         VALUES ($1, $2, $3::uuid, $4::jsonb, 'processing') ON CONFLICT (id) DO NOTHING RETURNING id`,
        [evt.id, evt.type, bookingId, JSON.stringify(evt)]
      );
      if (claim.rowCount === 0) return { duplicate: true, outcome: 'duplicate' };

      let outcome = 'ignored_unknown_type';
      const b = bookingId
        ? (await client.query(`SELECT id, status, user_id, event_id, hold_group_id FROM bookings WHERE id = $1::uuid FOR UPDATE`, [bookingId])).rows[0]
        : undefined;

      if (!b) {
        outcome = 'ignored_unknown_booking';
      } else if (evt.type === 'payment.succeeded') {
        if (b.status === 'pending') {
          await client.query(
            `UPDATE bookings SET status = 'confirmed', paid_at = now(), payment_ref = $1 WHERE id = $2::uuid`,
            [evt.data.paymentRef, b.id]
          );
          await client.query(
            `UPDATE holds SET status = 'converted', released_at = now() WHERE hold_group_id = $1::uuid AND status IN ('active','converting')`,
            [b.hold_group_id]
          );
          await client.query(
            `INSERT INTO ledger (actor_user_id, kind, event_id, booking_id, request_id, payload)
             VALUES ($1::uuid, 'payment_succeeded', $2::uuid, $3::uuid, $4, $5::jsonb)`,
            [b.user_id, b.event_id, b.id, evt.id, JSON.stringify({ via: 'webhook', paymentRef: evt.data.paymentRef })]
          );
          outcome = 'confirmed';
        } else {
          // confirmed: settle won the race. failed/abandoned/cancelled: money arrived for a dead booking.
          outcome = b.status === 'confirmed' ? 'already_confirmed' : `needs_refund_${b.status}`;
        }
      } else if (evt.type === 'payment.failed') {
        if (b.status === 'pending') {
          await client.query(`UPDATE bookings SET status = 'failed', failure_reason = $1 WHERE id = $2::uuid`, [
            evt.data.reason ?? 'payment_failed',
            b.id,
          ]);
          await client.query(
            `UPDATE holds SET status = 'released', released_at = now() WHERE hold_group_id = $1::uuid AND status IN ('active','converting')`,
            [b.hold_group_id]
          );
          outcome = 'failed';
        } else {
          outcome = `ignored_${b.status}`;
        }
      }

      await client.query(`UPDATE payment_events SET outcome = $1 WHERE id = $2`, [outcome, evt.id]);
      return { duplicate: false, outcome };
    });
  },

  async getBookingByReference(
    reference: string,
    currentUser: { id: string; role: string }
  ): Promise<BookingDetail> {
    const booking = await bookingRepo.findByReference(reference);
    if (!booking) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Booking not found', 404);
    }

    // Authorization: User can view own bookings, admin can view any
    if (booking.userId !== currentUser.id && currentUser.role !== 'admin') {
      throw new AppError(ErrorCode.FORBIDDEN, 'Access denied to this booking', 403);
    }

    return booking;
  },

  async getMyBookings(userId: string): Promise<BookingDetail[]> {
    return bookingRepo.findByUser(userId);
  },
};
