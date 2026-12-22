import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
  process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-test-webhook-secret';
});

import request from 'supertest';
import app from '../../src/index.js';
import { getPool, closePool } from '../../src/db/pool.js';
import { closeRedis } from '../../src/db/redis.js';
import { seedLab, LAB_EVENT_ID, LAB_SEAT_ID, LAB_VENUE_ID } from '../../src/db/seedLab.js';
import { signToken } from '../../src/services/auth.service.js';
import { paymentService } from '../../src/services/payment.service.js';

const SECRET = 'test-webhook-secret-test-webhook-secret';
const USERS = {
  alice: '0191eb70-6666-7000-8000-000000000001',
  bob: '0191eb70-6666-7000-8000-000000000002',
};

function cookieFor(id: string, email: string) {
  const now = new Date().toISOString();
  return `sl_session=${signToken({ id, email, name: email, role: 'buyer', createdAt: now, updatedAt: now })}`;
}

const key = () => crypto.randomUUID();
let alice: string;
let bob: string;

/** A fresh one-seat event per test: the shared lab event collects extra seats from other suites. */
async function oneSeatEvent() {
  const eventId = crypto.randomUUID();
  const seatId = crypto.randomUUID();
  await getPool().query(
    `INSERT INTO events (id, venue_id, slug, title, starts_at, doors_at, status)
     VALUES ($1, $2, $3, 'Waitlist test', now() + interval '1 day', now() + interval '23 hours', 'on_sale')`,
    [eventId, LAB_VENUE_ID, `wl-${eventId}`]
  );
  await getPool().query(
    `INSERT INTO seats (id, event_id, section, row_label, seat_number, price_cents, version) VALUES ($1, $2, 'stalls', 'A', 1, 50000, 0)`,
    [seatId, eventId]
  );
  return { eventId, seatId };
}

async function bookLabSeat(cookie: string, eventId = LAB_EVENT_ID, seatId = LAB_SEAT_ID) {
  const hold = await request(app).post('/api/holds').set('Cookie', cookie).set('Idempotency-Key', key())
    .send({ eventId, seatIds: [seatId] });
  expect(hold.status).toBe(201);
  const booked = await request(app).post('/api/bookings').set('Cookie', cookie).set('Idempotency-Key', key())
    .send({ holdGroupId: hold.body.holdGroupId });
  expect(booked.status).toBe(201);
  return booked.body.booking;
}

function sendWebhook(evt: object, sig?: string) {
  const body = JSON.stringify(evt);
  return request(app).post('/api/payments/webhook').set('content-type', 'application/json')
    .set('x-payment-signature', sig ?? paymentService.sign(body, SECRET)).send(body);
}

describe('Booking lifecycle: cancellation, waiting list, payment webhooks', () => {
  beforeAll(async () => {
    for (const [name, id] of Object.entries(USERS)) {
      await getPool().query(
        `INSERT INTO users (id, email, name, password_hash, role) VALUES ($1, $2, $3, 'hash', 'buyer') ON CONFLICT DO NOTHING`,
        [id, `${name}.lifecycle@seatlock.test`, name]
      );
    }
    alice = cookieFor(USERS.alice, 'alice.lifecycle@seatlock.test');
    bob = cookieFor(USERS.bob, 'bob.lifecycle@seatlock.test');
  });

  beforeEach(async () => {
    paymentService.reset();
    await seedLab();
  });

  afterAll(async () => {
    await closePool();
    await closeRedis();
  });

  it('cancels a confirmed booking once: seat back on sale, one refund, ledger trail', async () => {
    const booking = await bookLabSeat(alice);

    const first = await request(app).post(`/api/bookings/${booking.reference}/cancel`).set('Cookie', alice).set('Idempotency-Key', key());
    expect(first.status).toBe(200);
    expect(first.body.booking.status).toBe('cancelled');

    // A second cancel (new key, so not an idempotent replay) must not refund again
    const second = await request(app).post(`/api/bookings/${booking.reference}/cancel`).set('Cookie', alice).set('Idempotency-Key', key());
    expect(second.status).toBe(200);

    const seats = await request(app).get(`/api/events/${LAB_EVENT_ID}/seats`);
    expect(seats.body.seats.find((s: { id: string }) => s.id === LAB_SEAT_ID).status).toBe('available');

    const { rows } = await getPool().query(
      `SELECT kind, count(*)::int AS n FROM ledger WHERE booking_id = $1 GROUP BY kind`,
      [booking.id]
    );
    const kinds = Object.fromEntries(rows.map((r) => [r.kind, r.n]));
    expect(kinds).toMatchObject({ booking_cancelled: 1, payment_refunded: 1 });
    const refund = await getPool().query(`SELECT refund_ref FROM bookings WHERE id = $1`, [booking.id]);
    expect(refund.rows[0].refund_ref).toMatch(/^re_/);
  });

  it("refuses to cancel someone else's booking", async () => {
    const booking = await bookLabSeat(alice);
    const res = await request(app).post(`/api/bookings/${booking.reference}/cancel`).set('Cookie', bob).set('Idempotency-Key', key());
    expect(res.status).toBe(403);
  });

  it('waiting list: only for sold-out events, notified when a seat is released', async () => {
    const { eventId, seatId } = await oneSeatEvent();
    const early = await request(app).post(`/api/events/${eventId}/waitlist`).set('Cookie', bob).set('Idempotency-Key', key());
    expect(early.status).toBe(409);

    const booking = await bookLabSeat(alice, eventId, seatId);
    const joined = await request(app).post(`/api/events/${eventId}/waitlist`).set('Cookie', bob).set('Idempotency-Key', key());
    expect(joined.status).toBe(201);
    expect(joined.body).toMatchObject({ joined: true, position: 1, notifiedAt: null });

    await request(app).post(`/api/bookings/${booking.reference}/cancel`).set('Cookie', alice).set('Idempotency-Key', key());

    const status = await request(app).get(`/api/events/${eventId}/waitlist`).set('Cookie', bob);
    expect(status.body.notifiedAt).not.toBeNull();
    const notes = await getPool().query(
      `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND kind = 'waitlist_seat_available'`,
      [USERS.bob]
    );
    expect(notes.rows[0].n).toBeGreaterThanOrEqual(1);
  });

  it('webhook: rejects bad signatures, applies each event id exactly once, reconciles a pending booking', async () => {
    const bad = await sendWebhook({ id: 'evt_bad', type: 'payment.succeeded', data: {} }, 't=1,v1=00');
    expect(bad.status).toBe(400);

    // A booking stuck in `pending` (API crashed between reserving and settling)
    process.env.CRASH_AFTER_RESERVE = 'true';
    const hold = await request(app).post('/api/holds').set('Cookie', alice).set('Idempotency-Key', key())
      .send({ eventId: LAB_EVENT_ID, seatIds: [LAB_SEAT_ID] });
    await request(app).post('/api/bookings').set('Cookie', alice).set('Idempotency-Key', key())
      .send({ holdGroupId: hold.body.holdGroupId });
    delete process.env.CRASH_AFTER_RESERVE;
    const pending = await getPool().query(`SELECT id, status FROM bookings WHERE hold_group_id = $1`, [hold.body.holdGroupId]);
    expect(pending.rows[0].status).toBe('pending');
    const bookingId = pending.rows[0].id;

    const evt = { id: `evt_${crypto.randomUUID()}`, type: 'payment.succeeded', data: { bookingId, paymentRef: 'ch_webhook_1' } };
    const first = await sendWebhook(evt);
    expect(first.body).toEqual({ duplicate: false, outcome: 'confirmed' });
    const again = await sendWebhook(evt);
    expect(again.body).toEqual({ duplicate: true, outcome: 'duplicate' });

    const late = await sendWebhook({ ...evt, id: `evt_${crypto.randomUUID()}` });
    expect(late.body.outcome).toBe('already_confirmed');

    const final = await getPool().query(
      `SELECT b.status, b.payment_ref, (SELECT count(*)::int FROM holds h WHERE h.hold_group_id = b.hold_group_id AND h.status = 'converted') AS converted
         FROM bookings b WHERE b.id = $1`,
      [bookingId]
    );
    expect(final.rows[0]).toMatchObject({ status: 'confirmed', payment_ref: 'ch_webhook_1', converted: 1 });
  });

  it('only organizers can pause sales, and a paused event takes no holds', async () => {
    const { eventId, seatId } = await oneSeatEvent();
    const orgId = '0191eb70-6666-7000-8000-000000000003';
    await getPool().query(
      `INSERT INTO users (id, email, name, password_hash, role) VALUES ($1, 'org.lifecycle@seatlock.test', 'Org', 'hash', 'organizer') ON CONFLICT DO NOTHING`,
      [orgId]
    );
    const now = new Date().toISOString();
    const org = `sl_session=${signToken({ id: orgId, email: 'org.lifecycle@seatlock.test', name: 'Org', role: 'organizer', createdAt: now, updatedAt: now })}`;

    const denied = await request(app).patch(`/api/events/${eventId}/status`).set('Cookie', alice).set('Idempotency-Key', key()).send({ status: 'paused' });
    expect(denied.status).toBe(403);
    const paused = await request(app).patch(`/api/events/${eventId}/status`).set('Cookie', org).set('Idempotency-Key', key()).send({ status: 'paused' });
    expect(paused.body.status).toBe('paused');

    const hold = await request(app).post('/api/holds').set('Cookie', alice).set('Idempotency-Key', key()).send({ eventId, seatIds: [seatId] });
    expect(hold.status).toBeGreaterThanOrEqual(400);
  });
});
