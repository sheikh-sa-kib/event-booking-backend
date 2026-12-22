import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../../src/index.js';
import { getPool, closePool } from '../../src/db/pool.js';
import { closeRedis } from '../../src/db/redis.js';
import { seedLab, LAB_EVENT_ID, LAB_SEAT_ID } from '../../src/db/seedLab.js';
import { signToken } from '../../src/services/auth.service.js';
import { paymentService } from '../../src/services/payment.service.js';
import { runReaperOnce } from '../../src/workers/reaper.js';
import { bookingService } from '../../src/services/booking.service.js';

describe('Booking Service, Payment & Reaper Tests (Tracker.md Phase 5)', () => {
  let buyerId = '0191eb70-5555-7000-8000-000000000001';
  let buyerCookie: string;

  beforeAll(async () => {
    const pool = getPool();
    const existing = await pool.query('SELECT id, email, role FROM users WHERE email = $1', ['buyer5@seatlock.test']);
    if (existing.rows.length > 0) {
      buyerId = existing.rows[0].id;
    } else {
      await pool.query(
        `
        INSERT INTO users (id, email, name, password_hash, role)
        VALUES ($1, 'buyer5@seatlock.test', 'Buyer Phase 5', 'hash', 'buyer')
        ON CONFLICT DO NOTHING;
        `,
        [buyerId]
      );
    }

    const token = signToken({
      id: buyerId,
      email: 'buyer5@seatlock.test',
      name: 'Buyer Phase 5',
      role: 'buyer',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    buyerCookie = `sl_session=${token}`;
  });

  beforeEach(async () => {
    paymentService.reset();
    await seedLab();
  });

  afterAll(async () => {
    await closePool();
    await closeRedis();
  });

  // 1. Happy path: Reserve -> Charge -> Settle
  it('T5.3: completes three-phase booking flow: hold -> booking -> payment -> confirmation', async () => {
    const pool = getPool();

    // Step 1: Create hold
    const holdKey = crypto.randomUUID();
    const holdRes = await request(app)
      .post('/api/holds')
      .set('Cookie', buyerCookie)
      .set('Idempotency-Key', holdKey)
      .send({ eventId: LAB_EVENT_ID, seatIds: [LAB_SEAT_ID] });

    expect(holdRes.status).toBe(201);
    const holdGroupId = holdRes.body.holdGroupId;

    // Step 2: Book via POST /api/bookings
    const bookingKey = crypto.randomUUID();
    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Cookie', buyerCookie)
      .set('Idempotency-Key', bookingKey)
      .send({ holdGroupId });

    if (bookRes.status !== 201) {
      console.error('bookRes error:', bookRes.status, JSON.stringify(bookRes.body));
    }
    expect(bookRes.status).toBe(201);
    const booking = bookRes.body.booking;

    expect(booking.reference).toMatch(/^BK-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);
    expect(booking.status).toBe('confirmed');
    expect(booking.paidAt).not.toBeNull();
    expect(booking.paymentRef).toMatch(/^ch_/);
    expect(booking.seats.length).toBe(1);
    expect(booking.seats[0].id).toBe(LAB_SEAT_ID);

    // Verify holds status transitioned to 'converted'
    const checkHold = await pool.query(
      `SELECT status, released_at FROM holds WHERE hold_group_id = $1`,
      [holdGroupId]
    );
    expect(checkHold.rows[0].status).toBe('converted');
    expect(checkHold.rows[0].released_at).not.toBeNull();

    // Verify ledger contains booking_pending and booking_confirmed
    const checkLedger = await pool.query(
      `SELECT kind FROM ledger WHERE seat_id = $1 ORDER BY id ASC`,
      [LAB_SEAT_ID]
    );
    const kinds = checkLedger.rows.map((r: { kind: string }) => r.kind);
    expect(kinds).toContain('hold_created');
    expect(kinds).toContain('booking_pending');
    expect(kinds).toContain('booking_confirmed');

    // Step 3: Verify GET /api/bookings/:reference and /api/bookings/mine
    const getRefRes = await request(app)
      .get(`/api/bookings/${booking.reference}`)
      .set('Cookie', buyerCookie);
    expect(getRefRes.status).toBe(200);
    expect(getRefRes.body.booking.id).toBe(booking.id);

    const getMineRes = await request(app)
      .get('/api/bookings/mine')
      .set('Cookie', buyerCookie);
    expect(getMineRes.status).toBe(200);
    expect(getMineRes.body.bookings.some((b: { id: string }) => b.id === booking.id)).toBe(true);

    // Step 4: Replay exact idempotency key returns exact same cached booking
    const replayRes = await request(app)
      .post('/api/bookings')
      .set('Cookie', buyerCookie)
      .set('Idempotency-Key', bookingKey)
      .send({ holdGroupId });

    expect(replayRes.status).toBe(201);
    expect(replayRes.body.booking.reference).toBe(booking.reference);
  });

  // 2. Expired hold returns 409 HOLD_EXPIRED
  it('rejects booking attempt if hold has expired with 409 HOLD_EXPIRED', async () => {
    const pool = getPool();

    const holdKey = crypto.randomUUID();
    const holdRes = await request(app)
      .post('/api/holds')
      .set('Cookie', buyerCookie)
      .set('Idempotency-Key', holdKey)
      .send({ eventId: LAB_EVENT_ID, seatIds: [LAB_SEAT_ID] });

    expect(holdRes.status).toBe(201);
    const holdGroupId = holdRes.body.holdGroupId;

    // Artificially expire the hold in the database
    await pool.query(
      `UPDATE holds SET created_at = now() - interval '10 minutes', expires_at = now() - interval '1 second' WHERE hold_group_id = $1`,
      [holdGroupId]
    );

    const bookingKey = crypto.randomUUID();
    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Cookie', buyerCookie)
      .set('Idempotency-Key', bookingKey)
      .send({ holdGroupId });

    expect(bookRes.status).toBe(409);
    expect(bookRes.body.error.code).toBe('HOLD_EXPIRED');
  });

  // 3. Payment declined: returns 402, hold stays active for THIS user
  it('handles payment decline: returns 402, sets booking failed, but keeps hold alive for buyer', async () => {
    const pool = getPool();

    const holdKey = crypto.randomUUID();
    const holdRes = await request(app)
      .post('/api/holds')
      .set('Cookie', buyerCookie)
      .set('Idempotency-Key', holdKey)
      .send({ eventId: LAB_EVENT_ID, seatIds: [LAB_SEAT_ID] });

    expect(holdRes.status).toBe(201);
    const holdGroupId = holdRes.body.holdGroupId;

    // Force 100% payment decline
    paymentService.setFailureRate(1.0);

    const bookingKey1 = crypto.randomUUID();
    const bookRes1 = await request(app)
      .post('/api/bookings')
      .set('Cookie', buyerCookie)
      .set('Idempotency-Key', bookingKey1)
      .send({ holdGroupId });

    expect(bookRes1.status).toBe(402);
    expect(bookRes1.body.error.code).toBe('PAYMENT_DECLINED');

    // Crucial invariant: Verify hold was returned to 'active' status
    const checkHold = await pool.query(
      `SELECT status, expires_at FROM holds WHERE hold_group_id = $1`,
      [holdGroupId]
    );
    expect(checkHold.rows[0].status).toBe('active');

    // Buyer retries with new payment attempt (reset failure rate to 0)
    paymentService.setFailureRate(0.0);
    const bookingKey2 = crypto.randomUUID();
    const bookRes2 = await request(app)
      .post('/api/bookings')
      .set('Cookie', buyerCookie)
      .set('Idempotency-Key', bookingKey2)
      .send({ holdGroupId });

    expect(bookRes2.status).toBe(201);
    expect(bookRes2.body.booking.status).toBe('confirmed');
  });

  // 4. T5.6 Crash recovery test (CRASH_AFTER_RESERVE)
  it('T5.6: recovers from crash after reserve: reaper marks stuck converting hold expired and booking abandoned', async () => {
    const pool = getPool();

    const holdKey = crypto.randomUUID();
    const holdRes = await request(app)
      .post('/api/holds')
      .set('Cookie', buyerCookie)
      .set('Idempotency-Key', holdKey)
      .send({ eventId: LAB_EVENT_ID, seatIds: [LAB_SEAT_ID] });

    expect(holdRes.status).toBe(201);
    const holdGroupId = holdRes.body.holdGroupId;

    // Simulate crash after Phase 1 reserve
    process.env.CRASH_AFTER_RESERVE = 'true';

    try {
      await bookingService.createBooking({
        userId: buyerId,
        holdGroupId,
        idempotencyKey: crypto.randomUUID(),
      });
      expect.fail('Expected simulated crash');
    } catch (err: unknown) {
      expect((err as Error).message).toContain('CRASH_AFTER_RESERVE');
    } finally {
      delete process.env.CRASH_AFTER_RESERVE;
    }

    // Verify hold is stuck in 'converting' and booking is stuck in 'pending'
    const holdCheck1 = await pool.query(
      `SELECT status FROM holds WHERE hold_group_id = $1`,
      [holdGroupId]
    );
    expect(holdCheck1.rows[0].status).toBe('converting');

    const bookingCheck1 = await pool.query(
      `SELECT status FROM bookings WHERE hold_group_id = $1`,
      [holdGroupId]
    );
    expect(bookingCheck1.rows[0].status).toBe('pending');

    // Set expires_at back so it exceeds the stuck-converting threshold
    await pool.query(
      `UPDATE holds SET created_at = now() - interval '15 minutes', expires_at = now() - interval '6 minutes' WHERE hold_group_id = $1`,
      [holdGroupId]
    );

    // Run reaper once (with 5-minute stuck converting window)
    const reaperResult = await runReaperOnce('reaper-crash-test', 5);
    expect(reaperResult.releasedStuckConvertingCount).toBeGreaterThanOrEqual(1);

    // Invariant: Hold must now be expired and booking abandoned!
    const holdCheck2 = await pool.query(
      `SELECT status FROM holds WHERE hold_group_id = $1`,
      [holdGroupId]
    );
    expect(holdCheck2.rows[0].status).toBe('expired');

    const bookingCheck2 = await pool.query(
      `SELECT status FROM bookings WHERE hold_group_id = $1`,
      [holdGroupId]
    );
    expect(bookingCheck2.rows[0].status).toBe('abandoned');
  });

  it('rejects holding seats that belong to a different event than the one named', async () => {
    const pool = getPool();
    const pausedEventId = '0191eb70-9999-7000-8000-0000000000e1';
    const pausedSeatId = '0191eb70-9999-7000-8000-0000000000e2';
    await pool.query(
      `INSERT INTO events (id, venue_id, slug, title, starts_at, status)
       VALUES ($1, (SELECT venue_id FROM events WHERE id = $2), 'lab-paused-cross-event', 'Paused', now() + interval '2 days', 'paused')
       ON CONFLICT (id) DO NOTHING`,
      [pausedEventId, LAB_EVENT_ID]
    );
    await pool.query(
      `INSERT INTO seats (id, event_id, row_label, seat_number, price_cents)
       VALUES ($1, $2, 'A', 1, 1000) ON CONFLICT (id) DO NOTHING`,
      [pausedSeatId, pausedEventId]
    );

    // Left in place (a paused event is never listed): the ledger's no-update rule makes
    // seats/events undeletable, so tests here upsert instead of cleaning up.
    const res = await request(app)
      .post('/api/holds')
      .set('Cookie', buyerCookie)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ eventId: LAB_EVENT_ID, seatIds: [pausedSeatId] });
    expect(res.status).toBe(404);
    const holds = await pool.query(`SELECT 1 FROM holds WHERE seat_id = $1`, [pausedSeatId]);
    expect(holds.rows.length).toBe(0);
  });

  // 5. T5.5 SKIP LOCKED Concurrency Proof
  it('T5.5: proves SKIP LOCKED with 2 concurrent reaper workers over 400 expired holds (disjoint sets summing to 400)', async () => {
    const pool = getPool();

    // 1. Create 400 test seats for the reaper experiment
    const seatValues: string[] = [];
    const holdValues: string[] = [];
    const seatIds: string[] = [];

    for (let i = 1; i <= 400; i++) {
      const sId = `0191eb70-7777-7000-8000-${String(i).padStart(12, '0')}`;
      const hId = `0191eb70-8888-7000-8000-${String(i).padStart(12, '0')}`;
      const gId = `0191eb70-9999-7000-8000-${String(i).padStart(12, '0')}`;
      seatIds.push(sId);

      seatValues.push(`('${sId}', '${LAB_EVENT_ID}', 'reaper_hall', 'R', ${i}, 1000)`);
      // Insert with created_at < expires_at, and expires_at already in the past
      holdValues.push(
        `('${hId}', '${gId}', '${sId}', '${LAB_EVENT_ID}', '${buyerId}', 'active', now() - interval '15 minutes', now() - interval '5 minutes')`
      );
    }

    await pool.query(`
      INSERT INTO seats (id, event_id, section, row_label, seat_number, price_cents)
      VALUES ${seatValues.join(', ')}
      ON CONFLICT (id) DO NOTHING;
    `);

    await pool.query(`
      INSERT INTO holds (id, hold_group_id, seat_id, event_id, user_id, status, created_at, expires_at)
      VALUES ${holdValues.join(', ')}
      ON CONFLICT (id) DO NOTHING;
    `);

    // Verify 400 active expired holds exist
    const countRes = await pool.query(
      `SELECT count(*) FROM holds WHERE status = 'active' AND expires_at <= now() AND seat_id = ANY($1::uuid[])`,
      [seatIds]
    );
    expect(parseInt(countRes.rows[0].count, 10)).toBe(400);

    // 2. Fire 2 concurrent reaper workers simultaneously
    // Each fetches LIMIT 200 with FOR UPDATE SKIP LOCKED
    const [worker1Result, worker2Result] = await Promise.all([
      runReaperOnce('reaper-replica-A'),
      runReaperOnce('reaper-replica-B'),
    ]);

    const set1 = new Set(worker1Result.releasedHoldIds);
    const set2 = new Set(worker2Result.releasedHoldIds);

    console.log(`Reaper Replica A released: ${set1.size} holds`);
    console.log(`Reaper Replica B released: ${set2.size} holds`);

    // Invariant 1: Exactly 400 holds released in total
    const totalReleased = set1.size + set2.size;
    expect(totalReleased).toBe(400);

    // Invariant 2: Disjoint sets! Zero overlap between replica A and replica B
    const intersection = new Set([...set1].filter((x) => set2.has(x)));
    expect(intersection.size).toBe(0);

    // Invariant 3: All 400 holds are now marked expired in the database
    const remainingRes = await pool.query(
      `SELECT count(*) FROM holds WHERE status = 'active' AND seat_id = ANY($1::uuid[])`,
      [seatIds]
    );
    expect(parseInt(remainingRes.rows[0].count, 10)).toBe(0);
  }, 30000);
});
